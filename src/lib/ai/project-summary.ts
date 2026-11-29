import "server-only";
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod/v4";
import type { ProjectSummary } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { toDateInputValue } from "@/lib/sprint-dates";

/**
 * AI status summaries of projects (Overview page): what was finished
 * recently, what is in progress, and what is coming up, at a high level.
 *
 * A summary is written by Claude from a snapshot of the project's board and
 * stored with a fingerprint ("revision") of the data it was written from, so
 * it is only regenerated when the project has changed.
 */

export const SUMMARY_MODEL = "claude-opus-5-5";

/**
 * A changed project's summary is regenerated automatically only once it is
 * this old, so a burst of board edits doesn't trigger one request per edit.
 * Refresh regenerates at any time.
 */
export const AUTO_REFRESH_AFTER_MS = 10 * 60 * 1000;

export function aiSummariesEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

// ---------------------------------------------------------------------------
// Change detection
// ---------------------------------------------------------------------------

/**
 * A fingerprint of everything a summary is written from, per project: its
 * name and description, plus row counts and newest `updatedAt` of its
 * issues, sprints, epics and comments. Any edit, move, create or delete
 * changes it; closing or reopening the project doesn't.
 */
export async function projectRevisions(projectIds: string[]): Promise<Map<string, string>> {
  if (projectIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<{ id: string; state: string }[]>`
    SELECT p."id", concat_ws('|',
      p."name", p."description",
      (SELECT concat_ws(':', count(*), max(i."updatedAt")) FROM "Issue" i WHERE i."projectId" = p."id"),
      (SELECT concat_ws(':', count(*), max(s."updatedAt")) FROM "Sprint" s WHERE s."projectId" = p."id"),
      (SELECT concat_ws(':', count(*), max(e."updatedAt")) FROM "Epic" e WHERE e."projectId" = p."id"),
      (SELECT concat_ws(':', count(*), max(c."updatedAt"))
         FROM "Comment" c JOIN "Issue" ci ON ci."id" = c."issueId" WHERE ci."projectId" = p."id")
    ) AS state
    FROM "Project" p
    WHERE p."id" = ANY(${projectIds}::text[])`;
  return new Map(
    rows.map((row) => [row.id, createHash("sha1").update(row.state).digest("base64url").slice(0, 20)]),
  );
}

/** Whether a stored summary should be regenerated without being asked. */
export function needsAutoRefresh(
  summary: Pick<ProjectSummary, "revision" | "generatedAt"> | null,
  revision: string,
  now = Date.now(),
): boolean {
  if (!summary) return true;
  if (summary.revision === revision) return false;
  return now - summary.generatedAt.getTime() >= AUTO_REFRESH_AFTER_MS;
}

// ---------------------------------------------------------------------------
// Snapshot: what Claude reads
// ---------------------------------------------------------------------------

const RECENT_DONE = 15;
const ACTIVE_WORK = 40;
const UP_NEXT_SPRINT = 30;
const UP_NEXT_PLANNED = 20;
const UP_NEXT_BACKLOG = 20;
const RECENT_COMMENTS = 8;
const EXCERPT = 240;

const issueSelect = {
  number: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  updatedAt: true,
  epic: { select: { name: true } },
  sprint: { select: { name: true, status: true } },
  parent: { select: { number: true } },
  _count: { select: { children: true } },
} as const;

type SnapshotIssue = Awaited<ReturnType<typeof loadIssues>>[number];

function loadIssues(args: Parameters<typeof prisma.issue.findMany>[0]) {
  return prisma.issue.findMany({ ...args, select: issueSelect });
}

function excerpt(text: string | null | undefined, max = EXCERPT): string {
  if (!text) return "";
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function issueLine(issue: SnapshotIssue, { showStatus = false, showDate = false } = {}): string {
  const tags = [
    showStatus ? issue.status : null,
    issue.priority,
    issue.epic ? `epic: ${issue.epic.name}` : null,
    issue.sprint ? `sprint: ${issue.sprint.name}` : "backlog",
    issue.parent ? `subtask of #${issue.parent.number}` : null,
    issue._count.children > 0 ? `${issue._count.children} subtasks` : null,
    showDate ? `updated ${toDateInputValue(issue.updatedAt)}` : null,
  ].filter(Boolean);
  const desc = excerpt(issue.description);
  return `- #${issue.number} ${issue.title} [${tags.join(", ")}]${desc ? `\n  ${desc}` : ""}`;
}

function section(title: string, lines: string[], empty = "(none)"): string {
  return `## ${title}\n${lines.length ? lines.join("\n") : empty}`;
}

/** The project's board as text, plus counts for context. */
export async function buildProjectSnapshot(projectId: string, today = new Date()): Promise<string> {
  const project = await prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    select: {
      name: true,
      description: true,
      sprints: {
        where: { status: { in: ["ACTIVE", "PLANNED"] } },
        orderBy: { number: "asc" },
        select: { id: true, name: true, goal: true, status: true, startDate: true, endDate: true },
      },
      epics: { select: { name: true, issues: { select: { status: true } } } },
    },
  });
  const active = project.sprints.find((sprint) => sprint.status === "ACTIVE") ?? null;
  const planned = project.sprints.filter((sprint) => sprint.status === "PLANNED");

  const [statusCounts, recentDone, activeWork, sprintTodo, plannedTodo, backlogTodo, comments] =
    await Promise.all([
      prisma.issue.groupBy({ by: ["status"], where: { projectId }, _count: { _all: true } }),
      loadIssues({ where: { projectId, status: "DONE" }, orderBy: { updatedAt: "desc" }, take: RECENT_DONE }),
      loadIssues({
        where: { projectId, status: { in: ["IN_PROGRESS", "REVIEW"] } },
        orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
        take: ACTIVE_WORK,
      }),
      active
        ? loadIssues({
            where: { projectId, sprintId: active.id, status: "OPEN" },
            orderBy: [{ priority: "desc" }, { order: "asc" }],
            take: UP_NEXT_SPRINT,
          })
        : Promise.resolve([]),
      planned.length
        ? loadIssues({
            where: { projectId, sprintId: { in: planned.map((sprint) => sprint.id) }, status: "OPEN" },
            orderBy: [{ priority: "desc" }, { order: "asc" }],
            take: UP_NEXT_PLANNED,
          })
        : Promise.resolve([]),
      loadIssues({
        where: { projectId, sprintId: null, status: "OPEN" },
        orderBy: [{ priority: "desc" }, { order: "asc" }],
        take: UP_NEXT_BACKLOG,
      }),
      prisma.comment.findMany({
        where: { issue: { projectId } },
        orderBy: { createdAt: "desc" },
        take: RECENT_COMMENTS,
        select: { body: true, createdAt: true, issue: { select: { number: true, title: true } } },
      }),
    ]);

  const counts = Object.fromEntries(statusCounts.map((row) => [row.status, row._count._all]));
  const sprintLine = (sprint: (typeof project.sprints)[number]) =>
    [
      `${sprint.name} (${sprint.status.toLowerCase()})`,
      sprint.startDate || sprint.endDate
        ? `${toDateInputValue(sprint.startDate) || "?"} to ${toDateInputValue(sprint.endDate) || "?"}`
        : null,
      sprint.goal ? `goal: ${excerpt(sprint.goal, 300)}` : null,
    ]
      .filter(Boolean)
      .join(" — ");

  return [
    `# Project: ${project.name}`,
    project.description ? `Description: ${excerpt(project.description, 600)}` : null,
    `Today: ${toDateInputValue(today)}`,
    `Issue counts: open ${counts.OPEN ?? 0}, in progress ${counts.IN_PROGRESS ?? 0}, in review ${counts.REVIEW ?? 0}, done ${counts.DONE ?? 0}`,
    section("Sprints", [...(active ? [active] : []), ...planned].map((sprint) => `- ${sprintLine(sprint)}`)),
    section(
      "Epics (done / total issues)",
      project.epics.map(
        (epic) => `- ${epic.name}: ${epic.issues.filter((i) => i.status === "DONE").length}/${epic.issues.length}`,
      ),
    ),
    section("Most recently finished (DONE, newest first)", recentDone.map((i) => issueLine(i, { showDate: true }))),
    section("In progress and in review", activeWork.map((i) => issueLine(i, { showStatus: true, showDate: true }))),
    section("Not started, in the active sprint", sprintTodo.map((i) => issueLine(i))),
    section("Not started, in planned sprints", plannedTodo.map((i) => issueLine(i))),
    section("Backlog, highest priority first", backlogTodo.map((i) => issueLine(i))),
    section(
      "Recent comments (newest first)",
      comments.map(
        (c) => `- on #${c.issue.number} ${c.issue.title} (${toDateInputValue(c.createdAt)}): ${excerpt(c.body, 300)}`,
      ),
    ),
  ]
    .filter(Boolean)
    .join("\n\n");
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

const SummarySchema = z.object({
  headline: z.string().describe("One sentence on where the project stands overall."),
  recentlyCompleted: z.array(z.string()).describe("What was finished most recently."),
  inProgress: z.array(z.string()).describe("What is being worked on now."),
  upNext: z.array(z.string()).describe("What is coming next."),
});

export type SummaryContent = z.infer<typeof SummarySchema>;

const SYSTEM_PROMPT = `You write short status summaries of projects tracked on a personal kanban board. The board's owner reads them on an overview page to see, at a glance, where each project stands. They know their projects well, so skip anything generic.

You get a snapshot of one project: its sprints, epics, recently finished issues, work in progress, work not started yet, and recent comments.

Write:
- headline: one sentence, at most about 20 words, on where the project stands (momentum, focus, or what it is waiting on).
- recentlyCompleted: up to 4 bullets on what was finished most recently.
- inProgress: up to 4 bullets on what is being worked on now (in progress or in review).
- upNext: up to 4 bullets on what comes next: the active sprint's remaining work first, then planned sprints, then the most important backlog items.

Each bullet is one short line, about 15 words at most. Summarize at a high level: group related issues into a theme ("Finished the login and session work (#12, #14)") instead of listing tickets one by one, and cite a few issue numbers where they help. Use only what the snapshot shows; never invent work. If a section has nothing, return an empty list for it. Plain text only: no markdown, no leading bullet characters.`;

export class SummaryError extends Error {}

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  client ??= new Anthropic();
  return client;
}

/** Ask Claude for a summary of a project snapshot. */
export async function writeSummary(snapshot: string): Promise<{ content: SummaryContent; model: string }> {
  let response;
  try {
    response = await anthropic().beta.messages.parse({
      model: SUMMARY_MODEL,
      max_tokens: 4000,
      // A declined request is re-run on Anthropic's recommended fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(SummarySchema) },
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: snapshot }],
    });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      throw new SummaryError("The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.");
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new SummaryError("Claude is rate limited right now. Try again in a minute.");
    }
    if (error instanceof Anthropic.APIError) {
      console.error("Project summary request failed:", error.status, error.message);
      throw new SummaryError("Couldn't reach Claude to write the summary. Try again.");
    }
    throw error;
  }

  if (response.stop_reason === "refusal") {
    throw new SummaryError("Claude declined to summarize this project.");
  }
  if (response.stop_reason === "max_tokens" || !response.parsed_output) {
    throw new SummaryError("Claude's summary came back incomplete. Try again.");
  }

  const clean = (items: string[]) =>
    items
      .map((item) => item.replace(/^\s*[-*•]\s*/, "").trim())
      .filter(Boolean)
      .slice(0, 4);
  const out = response.parsed_output;
  return {
    content: {
      headline: out.headline.trim(),
      recentlyCompleted: clean(out.recentlyCompleted),
      inProgress: clean(out.inProgress),
      upNext: clean(out.upNext),
    },
    model: response.model,
  };
}

/** Write a fresh summary for a project and store it. */
export async function generateProjectSummary(projectId: string): Promise<ProjectSummary> {
  if (!aiSummariesEnabled()) {
    throw new SummaryError("AI summaries are off: set ANTHROPIC_API_KEY on the server.");
  }
  // Fingerprint first: edits made while Claude is writing make it stale again.
  const revision = (await projectRevisions([projectId])).get(projectId);
  if (!revision) throw new SummaryError("Project not found.");

  const { content, model } = await writeSummary(await buildProjectSnapshot(projectId));
  const data = { ...content, revision, model, generatedAt: new Date() };
  return prisma.projectSummary.upsert({
    where: { projectId },
    create: { projectId, ...data },
    update: data,
  });
}

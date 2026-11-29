"use server";

import type { ProjectSummary } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { ActionResult } from "@/types";
import type { SummaryView } from "@/lib/ai/summary-view";
import {
  generateProjectSummary,
  needsAutoRefresh,
  projectRevisions,
  SummaryError,
} from "@/lib/ai/project-summary";

function toView(summary: ProjectSummary, revision: string): SummaryView {
  return {
    headline: summary.headline,
    recentlyCompleted: summary.recentlyCompleted,
    inProgress: summary.inProgress,
    upNext: summary.upNext,
    generatedAt: summary.generatedAt.toISOString(),
    stale: summary.revision !== revision,
  };
}

// One generation per project at a time on this server, however many tabs ask.
const inFlight = new Map<string, Promise<ProjectSummary>>();

/**
 * The project's AI summary, regenerated when needed. Without `force` the
 * stored summary is returned unless the project changed and the summary is
 * old enough to auto-refresh (see AUTO_REFRESH_AFTER_MS).
 */
export async function refreshProjectSummary(
  projectId: string,
  { force = false }: { force?: boolean } = {},
): Promise<ActionResult<SummaryView>> {
  try {
    const [existing, revisions] = await Promise.all([
      prisma.projectSummary.findUnique({ where: { projectId } }),
      projectRevisions([projectId]),
    ]);
    const revision = revisions.get(projectId);
    if (!revision) return { ok: false, error: "Project not found." };
    if (!force && existing && !needsAutoRefresh(existing, revision)) {
      return { ok: true, data: toView(existing, revision) };
    }

    let request = inFlight.get(projectId);
    if (!request) {
      request = generateProjectSummary(projectId).finally(() => inFlight.delete(projectId));
      inFlight.set(projectId, request);
    }
    const summary = await request;
    // Edits made while Claude was writing leave it marked out of date.
    const latest = (await projectRevisions([projectId])).get(projectId) ?? summary.revision;
    return { ok: true, data: toView(summary, latest) };
  } catch (error) {
    if (error instanceof SummaryError) return { ok: false, error: error.message };
    console.error("refreshProjectSummary failed:", error);
    return { ok: false, error: "Couldn't write the summary. Try again." };
  }
}

/** Stored summaries for the Overview page, with what still needs (re)writing. */
export async function getProjectSummaries(projectIds: string[]): Promise<
  Record<string, { summary: SummaryView | null; autoRefresh: boolean }>
> {
  const [summaries, revisions] = await Promise.all([
    prisma.projectSummary.findMany({ where: { projectId: { in: projectIds } } }),
    projectRevisions(projectIds),
  ]);
  const byProject = new Map(summaries.map((summary) => [summary.projectId, summary]));
  return Object.fromEntries(
    projectIds.map((id) => {
      const summary = byProject.get(id) ?? null;
      const revision = revisions.get(id) ?? "";
      return [
        id,
        {
          summary: summary && toView(summary, revision),
          autoRefresh: needsAutoRefresh(summary, revision),
        },
      ];
    }),
  );
}

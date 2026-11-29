"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { refreshProjectSummary } from "@/actions/summary-actions";
import type { SummaryView } from "@/lib/ai/summary-view";
import { RelativeTime } from "@/components/comments/RelativeTime";
import { focusRingClass } from "@/components/sprints/sprint-ui";

export interface ProjectStatusInput {
  id: string;
  name: string;
  summary: SummaryView | null;
  /** Missing, or out of date and old enough: write it when the page opens. */
  autoRefresh: boolean;
}

interface CardState {
  summary: SummaryView | null;
  loading: boolean;
  error: string | null;
}

/** At most this many summaries are written at once when the page opens. */
const CONCURRENCY = 3;

/**
 * AI status summary per open project: a headline, then what was finished
 * recently, what is in progress and what is up next. Summaries are stored;
 * missing or out-of-date ones are rewritten when the page opens, and each
 * card has a Refresh button.
 */
export function ProjectStatusCards({ projects, enabled }: { projects: ProjectStatusInput[]; enabled: boolean }) {
  const [cards, setCards] = useState<Record<string, CardState>>(() =>
    Object.fromEntries(projects.map((p) => [p.id, { summary: p.summary, loading: false, error: null }])),
  );

  // Follow refreshed server data (live updates) for cards not being written.
  const serverKey = projects.map((p) => `${p.id}:${p.summary?.generatedAt ?? ""}:${p.summary?.stale}`).join("|");
  const [lastServerKey, setLastServerKey] = useState(serverKey);
  if (serverKey !== lastServerKey) {
    setLastServerKey(serverKey);
    setCards((prev) =>
      Object.fromEntries(
        projects.map((p) => {
          const current = prev[p.id];
          if (current?.loading) return [p.id, current];
          const newer =
            !current?.summary || (p.summary && p.summary.generatedAt >= current.summary.generatedAt);
          return [p.id, { summary: newer ? p.summary : current.summary, loading: false, error: current?.error ?? null }];
        }),
      ),
    );
  }

  const refresh = useCallback(async (projectId: string, force: boolean) => {
    setCards((prev) => ({ ...prev, [projectId]: { ...prev[projectId], loading: true, error: null } }));
    let result: Awaited<ReturnType<typeof refreshProjectSummary>>;
    try {
      result = await refreshProjectSummary(projectId, { force });
    } catch (err) {
      console.error("Failed to refresh summary:", err);
      result = { ok: false, error: "Couldn't reach the server. Check your connection and try again." };
    }
    setCards((prev) => ({
      ...prev,
      [projectId]: result.ok
        ? { summary: result.data, loading: false, error: null }
        : { ...prev[projectId], loading: false, error: result.error },
    }));
  }, []);

  // Write missing / out-of-date summaries once per page view, a few at a
  // time. The queue outlives re-renders (live updates hand us new props).
  const queued = useRef(new Set<string>());
  const queue = useRef<string[]>([]);
  const workers = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!enabled) return;
    for (const p of projects) {
      if (p.autoRefresh && !queued.current.has(p.id)) {
        queued.current.add(p.id);
        queue.current.push(p.id);
      }
    }
    const worker = async () => {
      workers.current += 1;
      try {
        for (let id = queue.current.shift(); id && mounted.current; id = queue.current.shift()) {
          await refresh(id, false);
        }
      } finally {
        workers.current -= 1;
      }
    };
    while (workers.current < CONCURRENCY && queue.current.length > 0) void worker();
  }, [projects, enabled, refresh]);

  return (
    <section aria-labelledby="overview-status-heading">
      <div className="mb-3 flex items-baseline gap-2">
        <h2
          id="overview-status-heading"
          className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          Project status
        </h2>
        <span className="text-xs text-muted-foreground">AI summaries by Claude</span>
      </div>

      {!enabled ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
          AI summaries are off. Set <code className="font-mono text-xs">ANTHROPIC_API_KEY</code> on the server to
          turn them on.
        </p>
      ) : projects.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
          No open projects.
        </p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {projects.map((project) => (
            <li key={project.id}>
              <StatusCard
                project={project}
                state={cards[project.id] ?? { summary: null, loading: false, error: null }}
                onRefresh={() => refresh(project.id, true)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StatusCard({
  project,
  state,
  onRefresh,
}: {
  project: ProjectStatusInput;
  state: CardState;
  onRefresh: () => void;
}) {
  const { summary, loading, error } = state;
  return (
    <article
      aria-busy={loading}
      className="flex h-full flex-col gap-3 rounded-lg border border-border bg-background p-4"
    >
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-foreground [overflow-wrap:anywhere]">
            <Link href={`/projects/${project.id}/board`} className={`rounded hover:underline ${focusRingClass}`}>
              {project.name}
            </Link>
          </h3>
          {summary && <p className="mt-0.5 text-sm text-foreground/90">{summary.headline}</p>}
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label={`Refresh summary for ${project.name}`}
          title="Write a fresh summary"
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50 pointer-fine:h-8 pointer-fine:w-8 ${focusRingClass}`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className={`h-4 w-4 ${loading ? "animate-spin motion-reduce:animate-none" : ""}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M20 12a8 8 0 1 1-2.34-5.66" />
            <path d="M20 4v4h-4" />
          </svg>
        </button>
      </header>

      {summary ? (
        <div className={`grid gap-3 sm:grid-cols-3 ${loading ? "opacity-60" : ""}`}>
          <Column title="Recently completed" items={summary.recentlyCompleted} empty="Nothing finished lately." />
          <Column title="In progress" items={summary.inProgress} empty="Nothing in progress." />
          <Column title="Up next" items={summary.upNext} empty="Nothing planned yet." />
        </div>
      ) : loading ? (
        <div className="flex flex-col gap-2" aria-label="Writing summary">
          <div className="h-3 w-3/4 animate-pulse rounded bg-muted motion-reduce:animate-none" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-muted motion-reduce:animate-none" />
          <div className="h-3 w-2/3 animate-pulse rounded bg-muted motion-reduce:animate-none" />
          <span className="text-xs text-muted-foreground">Claude is writing a summary…</span>
        </div>
      ) : !error ? (
        <p className="text-sm text-muted-foreground">No summary yet.</p>
      ) : null}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {summary && (
        <footer className="mt-auto flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span>
            {loading ? "Updating…" : <>Updated <RelativeTime date={summary.generatedAt} /></>}
          </span>
          {summary.stale && !loading && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
              Project changed since
            </span>
          )}
        </footer>
      )}
    </article>
  );
}

function Column({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <div className="min-w-0">
      <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</h4>
      {items.length > 0 ? (
        <ul className="flex list-disc flex-col gap-1 pl-4 text-sm text-foreground marker:text-muted-foreground">
          {items.map((item, i) => (
            <li key={i} className="[overflow-wrap:anywhere]">
              {item}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </div>
  );
}

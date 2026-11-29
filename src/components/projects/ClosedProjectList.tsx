"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { reopenProject } from "@/actions/project-actions";
import { isNavigationError } from "@/components/layout/navigation-error";
import { LocalDate } from "@/components/common/LocalDate";

interface ClosedProject {
  id: string;
  name: string;
  description: string | null;
  /** ISO timestamp. */
  closedAt: string;
  issueCount: number;
}

export function ClosedProjectList({ projects }: { projects: ClosedProject[] }) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const [, startTransition] = useTransition();

  if (projects.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
        No closed projects. Close a project from its Settings page when you&apos;re done with it.
      </p>
    );
  }

  const handleReopen = (id: string) => {
    setPendingId(id);
    setError(null);
    startTransition(async () => {
      try {
        // Reopens and goes to the project's board.
        await reopenProject(id);
      } catch (err) {
        if (isNavigationError(err)) throw err;
        console.error("Failed to reopen project:", err);
        setError({ id, message: "Couldn't reopen the project. Try again." });
        setPendingId(null);
      }
    });
  };

  return (
    <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-background">
      {projects.map((project) => (
        <li key={project.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
          <div className="min-w-0 flex-1">
            <p className="font-medium text-foreground [overflow-wrap:anywhere]">{project.name}</p>
            {project.description && (
              <p className="line-clamp-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                {project.description}
              </p>
            )}
            <p className="mt-0.5 text-xs text-muted-foreground">
              {project.issueCount} issue{project.issueCount === 1 ? "" : "s"} · closed{" "}
              <LocalDate date={project.closedAt} />
            </p>
            {error?.id === project.id && (
              <p role="alert" className="mt-1 text-sm text-destructive">
                {error.message}
              </p>
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            <Link
              href={`/projects/${project.id}/board`}
              className="inline-flex h-9 items-center rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              View
            </Link>
            <button
              type="button"
              onClick={() => handleReopen(project.id)}
              disabled={pendingId !== null}
              aria-label={`Reopen ${project.name}`}
              className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-white hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {pendingId === project.id ? "Reopening…" : "Reopen"}
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

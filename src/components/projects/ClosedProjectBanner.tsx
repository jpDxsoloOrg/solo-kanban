"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { reopenProject } from "@/actions/project-actions";

/** Shown above every page of a closed project, with a way to reopen it. */
export function ClosedProjectBanner({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleReopen = () => {
    setError(null);
    startTransition(async () => {
      try {
        await reopenProject(projectId, { navigate: false });
        router.refresh();
      } catch (err) {
        console.error("Failed to reopen project:", err);
        setError("Couldn't reopen the project. Try again.");
      }
    });
  };

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
    >
      <span className="font-medium">This project is closed.</span>
      <span className="text-amber-800/80 dark:text-amber-200/80">
        It&apos;s hidden from the project list and the Overview.
      </span>
      <span className="ml-auto flex items-center gap-2">
        <Link
          href="/closed-projects"
          className="rounded px-1 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          All closed projects
        </Link>
        <button
          type="button"
          onClick={handleReopen}
          disabled={pending}
          className="inline-flex h-8 items-center rounded-md border border-amber-300 bg-background px-3 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 dark:border-amber-500/40"
        >
          {pending ? "Reopening…" : "Reopen project"}
        </button>
      </span>
      {error && (
        <p role="alert" className="w-full text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

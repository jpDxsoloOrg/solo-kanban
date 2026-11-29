import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { AppIcon } from "@/components/layout/AppIcon";
import { ClosedProjectList } from "@/components/projects/ClosedProjectList";

export const metadata: Metadata = {
  title: "Closed projects",
};

export const dynamic = "force-dynamic";

/** Closed projects, most recently closed first, with Open and Reopen actions. */
export default async function ClosedProjectsPage() {
  const [projects, firstOpen] = await Promise.all([
    prisma.project.findMany({
      where: { closedAt: { not: null } },
      orderBy: [{ closedAt: "desc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        description: true,
        closedAt: true,
        _count: { select: { issues: true } },
      },
    }),
    prisma.project.findFirst({
      where: { closedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true },
    }),
  ]);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-6 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
      <div>
        <Link
          href={firstOpen ? `/projects/${firstOpen.id}/board` : "/"}
          className="-mx-1 inline-flex min-h-9 items-center rounded px-1 text-sm text-muted-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          ← Back to your board
        </Link>
      </div>
      <header className="flex items-center gap-3">
        <AppIcon className="h-8 w-8" />
        <div>
          <h1 className="text-xl font-semibold text-foreground">Closed projects</h1>
          <p className="text-sm text-muted-foreground">
            Closed projects are hidden from the project list and the Overview. Reopen one to bring it back.
          </p>
        </div>
      </header>
      <ClosedProjectList
        projects={projects.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          closedAt: p.closedAt!.toISOString(),
          issueCount: p._count.issues,
        }))}
      />
    </main>
  );
}

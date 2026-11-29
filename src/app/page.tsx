import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import Link from "next/link";
import { CreateFirstProject } from "@/components/layout/CreateFirstProject";

export const dynamic = "force-dynamic";

export default async function Home() {
  const project = await prisma.project.findFirst({
    where: { closedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  if (project) {
    redirect(`/projects/${project.id}/board`);
  }

  // No open project: create one, or reopen a closed one.
  const closedCount = await prisma.project.count({ where: { closedAt: { not: null } } });

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="flex w-full max-w-md flex-col items-center gap-4">
        <CreateFirstProject />
        {closedCount > 0 && (
          <Link
            href="/closed-projects"
            className="rounded text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Or reopen one of your {closedCount} closed project{closedCount === 1 ? "" : "s"}
          </Link>
        )}
      </div>
    </main>
  );
}
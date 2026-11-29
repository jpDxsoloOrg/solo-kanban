import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { Sidebar } from "@/components/layout/Sidebar";
import { getProjects } from "@/actions/project-actions";
import { getComments } from "@/actions/comment-actions";
import { IssueView } from "@/components/board/IssueView";
import { issueViewInclude } from "@/lib/issue-include";

interface IssuePageProps {
  params: Promise<{ projectId: string; number: string }>;
}

export default async function IssuePage({ params }: IssuePageProps) {
  const { projectId, number } = await params;
  const numericNumber = Number.parseInt(number, 10);
  if (!Number.isFinite(numericNumber)) notFound();

  const [nav, project, issue, sprints] = await Promise.all([
    getProjects(projectId),
    prisma.project.findUnique({
      where: { id: projectId },
      include: { epics: true },
    }),
    prisma.issue.findUnique({
      where: { projectId_number: { projectId, number: numericNumber } },
      include: issueViewInclude,
    }),
    // Sprints an issue can be moved into (completed sprints are history).
    prisma.sprint.findMany({
      where: { projectId, status: { in: ["ACTIVE", "PLANNED"] } },
      include: { _count: { select: { issues: true } } },
      orderBy: { number: "asc" },
    }),
  ]);

  if (!project || !issue) notFound();

  const comments = await getComments(issue.id);

  return (
    <AppShell
      sidebar={
        <Sidebar
          projectId={projectId}
          projects={nav.projects}
          closedCount={nav.closedCount}
          epics={project.epics}
          epicFilter={null}
        />
      }
    >
      <IssueView
        issue={issue}
        projectId={projectId}
        comments={comments}
        sprints={sprints}
        epics={project.epics}
      />
    </AppShell>
  );
}

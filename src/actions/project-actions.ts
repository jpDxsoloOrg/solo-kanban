"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { insertProject } from "@/lib/projects";

export interface ProjectNavItem {
  id: string;
  name: string;
  closed: boolean;
}

export interface ProjectNav {
  /** Open projects, oldest first, plus the current project if it is closed. */
  projects: ProjectNavItem[];
  /** How many projects are closed (for the "Closed projects" entry). */
  closedCount: number;
}

/**
 * Projects for the project switcher. Closed projects are left out, except
 * `currentProjectId` when it is closed, so the switcher can still show it.
 */
export async function getProjects(currentProjectId?: string): Promise<ProjectNav> {
  const [rows, closedCount] = await Promise.all([
    prisma.project.findMany({
      where: {
        OR: [{ closedAt: null }, ...(currentProjectId ? [{ id: currentProjectId }] : [])],
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, name: true, closedAt: true },
    }),
    prisma.project.count({ where: { closedAt: { not: null } } }),
  ]);
  return {
    projects: rows.map(({ id, name, closedAt }) => ({ id, name, closed: closedAt !== null })),
    closedCount,
  };
}

/** The first open project's board, or the home page when none is open. */
async function firstOpenProjectPath(): Promise<string> {
  const next = await prisma.project.findFirst({
    where: { closedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  return next ? `/projects/${next.id}/board` : "/";
}

/**
 * `today` is the user's calendar date ("YYYY-MM-DD", browser time zone), so
 * Sprint 1 starts on their day rather than the server's UTC day.
 */
export async function createProject(name: string, description?: string, today?: string) {
  const project = await insertProject(name, description, today);
  redirect(`/projects/${project.id}/board`);
}

export async function deleteProject(projectId: string) {
  await prisma.project.delete({
    where: { id: projectId },
  });

  revalidatePath("/", "layout");
  redirect(await firstOpenProjectPath());
}

export async function updateProject(
  projectId: string,
  data: { name?: string; description?: string | null },
) {
  const project = await prisma.project.update({
    where: { id: projectId },
    data,
  });

  return project;
}

/**
 * Close a project: it leaves the project switcher and the Overview, and can
 * be reopened from the closed projects page. Goes to the next open project.
 */
export async function closeProject(projectId: string) {
  await prisma.project.update({ where: { id: projectId }, data: { closedAt: new Date() } });
  revalidatePath("/", "layout");
  redirect(await firstOpenProjectPath());
}

/** Reopen a closed project and go to its board. */
export async function reopenProject(projectId: string, { navigate = true } = {}) {
  await prisma.project.update({ where: { id: projectId }, data: { closedAt: null } });
  revalidatePath("/", "layout");
  if (navigate) redirect(`/projects/${projectId}/board`);
}

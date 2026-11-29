-- Closed projects
ALTER TABLE "Project" ADD COLUMN "closedAt" TIMESTAMP(3);
CREATE INDEX "Project_closedAt_idx" ON "Project"("closedAt");

-- AI project summaries
CREATE TABLE "ProjectSummary" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "recentlyCompleted" TEXT[],
    "inProgress" TEXT[],
    "upNext" TEXT[],
    "revision" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectSummary_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProjectSummary_projectId_key" ON "ProjectSummary"("projectId");
ALTER TABLE "ProjectSummary" ADD CONSTRAINT "ProjectSummary_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

/** A project summary as the Overview page shows it (safe for client components). */
export interface SummaryView {
  headline: string;
  recentlyCompleted: string[];
  inProgress: string[];
  upNext: string[];
  /** ISO timestamp. */
  generatedAt: string;
  /** The project changed since this summary was written. */
  stale: boolean;
}

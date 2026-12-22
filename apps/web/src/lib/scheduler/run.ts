import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { PRICE_HISTORY_DAYS } from "@/lib/listings/constants";
import {
  PRICE_CHECK_EVERY_HOURS,
  RESTOCK_EVERY_HOURS,
  SCHEDULER_CLAIM_LIMIT,
  SCHEDULER_CONCURRENCY,
  SCHEDULER_DEADLINE_MS,
  SCHEDULER_LEASE_SECONDS,
} from "@/lib/searches/constants";
import { CreditBudget } from "./budget";
import { monthlyCredits, scrapesPerMinute } from "./config";
import { runPriceJob } from "./jobs/price";
import { releaseRestock, runRestockJob, type RestockTarget } from "./jobs/restock";
import { releaseSearch, runSearchJob, type JobOutcome, type SavedSearchRow } from "./jobs/search";

/**
 * One scheduler run (called hourly by /api/cron/scheduled). Claims the saved searches,
 * restock checks and price checks that are due, with a lease so an overlapping run can't
 * take the same job, then works through them a few at a time. It stops starting jobs at the
 * deadline or when the month's credit budget is spent; anything not started is
 * released for the next run.
 */

type Job = { kind: "search"; search: SavedSearchRow } | { kind: "restock" | "price"; target: RestockTarget };

export interface RunSummary {
  claimed: { searches: number; restocks: number; prices: number };
  done: number;
  failed: number;
  released: number;
  creditsSpent: number;
  budget: { limit: number; usedThisMonth: number };
  stoppedBy: "deadline" | "budget" | null;
}

export async function runScheduled(options: { deadlineMs?: number } = {}): Promise<RunSummary | null> {
  const admin = createAdminClient();
  if (!admin) return null;
  const limit = monthlyCredits();
  const budget = (await CreditBudget.load(admin, limit)).pace(scrapesPerMinute());
  const startCredits = budget.spent;
  const summary: RunSummary = {
    claimed: { searches: 0, restocks: 0, prices: 0 },
    done: 0,
    failed: 0,
    released: 0,
    creditsSpent: 0,
    budget: { limit, usedThisMonth: startCredits },
    stoppedBy: null,
  };
  if (budget.exhausted) return { ...summary, stoppedBy: "budget" };

  const [searches, restocks] = await Promise.all([
    admin.rpc("claim_due_searches", { p_limit: SCHEDULER_CLAIM_LIMIT, p_lease_seconds: SCHEDULER_LEASE_SECONDS }),
    admin.rpc("claim_due_restocks", {
      p_limit: SCHEDULER_CLAIM_LIMIT,
      p_lease_seconds: SCHEDULER_LEASE_SECONDS,
      p_every_hours: RESTOCK_EVERY_HOURS,
    }),
  ]);
  // After the restock checks, which read the price too: a listing they've claimed isn't claimed again.
  const prices = await admin.rpc("claim_due_prices", {
    p_limit: SCHEDULER_CLAIM_LIMIT,
    p_lease_seconds: SCHEDULER_LEASE_SECONDS,
    p_every_hours: PRICE_CHECK_EVERY_HOURS,
    p_alert_days: PRICE_HISTORY_DAYS,
  });
  if (searches.error) console.error("Scheduler: couldn't claim searches", searches.error.message);
  if (restocks.error) console.error("Scheduler: couldn't claim restock checks", restocks.error.message);
  if (prices.error) console.error("Scheduler: couldn't claim price checks", prices.error.message);
  const jobs: Job[] = [
    ...(searches.data ?? []).map((search) => ({ kind: "search" as const, search })),
    ...(restocks.data ?? []).map((target) => ({ kind: "restock" as const, target })),
    ...(prices.data ?? []).map((target) => ({ kind: "price" as const, target })),
  ];
  summary.claimed = { searches: searches.data?.length ?? 0, restocks: restocks.data?.length ?? 0, prices: prices.data?.length ?? 0 };

  const started = Date.now();
  const deadline = options.deadlineMs ?? SCHEDULER_DEADLINE_MS;
  let next = 0;
  const run = (job: Job): Promise<JobOutcome> => {
    if (job.kind === "search") return runSearchJob(admin, job.search, budget);
    return job.kind === "restock" ? runRestockJob(admin, job.target, budget) : runPriceJob(admin, job.target, budget);
  };
  const release = (job: Job) => (job.kind === "search" ? releaseSearch(admin, job.search) : releaseRestock(admin, job.target));

  const worker = async () => {
    while (next < jobs.length) {
      if (Date.now() - started > deadline) {
        summary.stoppedBy ??= "deadline";
        return;
      }
      if (budget.exhausted) {
        summary.stoppedBy ??= "budget";
        return;
      }
      const job = jobs[next++];
      try {
        summary[await run(job)]++;
      } catch (error) {
        summary.failed++;
        console.error("Scheduler job failed", job.kind, job.kind === "search" ? job.search.id : job.target.id, error instanceof Error ? error.message : error);
        await release(job);
      }
    }
  };
  await Promise.all(Array.from({ length: SCHEDULER_CONCURRENCY }, worker));

  for (const job of jobs.slice(next)) {
    await release(job);
    summary.released++;
  }
  summary.creditsSpent = budget.spent - startCredits;
  summary.budget.usedThisMonth = budget.spent;
  return summary;
}

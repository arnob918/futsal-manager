import type { Prisma, PrismaClient } from "@prisma/client";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import {
  sendMatchSettledEmail,
  sendNotificationEmail,
  sendNegativeBalanceEmail,
  sendFundRequestEmail,
  sendFundApprovedEmail,
} from "@/lib/email";

export type EmailType =
  | "MATCH_SETTLED"
  | "NOTIFICATION"
  | "NEGATIVE_BALANCE"
  | "FUND_REQUEST"
  | "FUND_APPROVED";

export async function enqueueEmail(type: EmailType, payload: any) {
  await prisma.emailQueue.create({
    data: {
      type,
      payload,
    },
  });
}

export async function enqueueEmails(
  jobs: { type: EmailType; payload: any }[]
) {
  if (jobs.length === 0) return;
  await prisma.emailQueue.createMany({ data: jobs });
}

/**
 * Sends queued emails once the response has gone out. A bare un-awaited
 * processQueue() can be frozen mid-send when a serverless function returns;
 * after() keeps the function alive until it finishes.
 */
export function processQueueAfterResponse() {
  after(() =>
    processQueue().catch((err) =>
      console.error("Background queue processing failed", err)
    )
  );
}

const MAX_ATTEMPTS = 3;
// Longer than a send can take, so a job this old belongs to a run that died.
const STALE_AFTER_MS = 15 * 60 * 1000;

/**
 * Sends every job that is due, trying each at most once per run. Overlapping
 * runs are safe: a job is only sent by the run that claims it.
 */
export async function processQueue(
  db: PrismaClient = prisma,
  send: (type: EmailType, payload: any) => Promise<void> = sendEmailByType
) {
  const startedAt = new Date();
  const due: Prisma.EmailQueueWhereInput = {
    attempts: { lt: MAX_ATTEMPTS },
    OR: [
      { status: "PENDING", lastAttempt: null },
      // Skips jobs that already failed during this run
      { status: "PENDING", lastAttempt: { lt: startedAt } },
      {
        status: "PROCESSING",
        lastAttempt: { lt: new Date(startedAt.getTime() - STALE_AFTER_MS) },
      },
    ],
  };

  while (true) {
    const job = await db.emailQueue.findFirst({
      where: due,
      orderBy: { createdAt: "asc" },
    });
    if (!job) return;

    // Claim it, re-checking that it's still due in case another run got there
    // first. Counting the attempt here means one that crashes counts too.
    const { count } = await db.emailQueue.updateMany({
      where: { id: job.id, ...due },
      data: {
        status: "PROCESSING",
        lastAttempt: new Date(),
        attempts: { increment: 1 },
      },
    });
    if (count === 0) continue;

    try {
      await send(job.type as EmailType, job.payload);
      await db.emailQueue.update({
        where: { id: job.id },
        data: { status: "COMPLETED" },
      });
    } catch (error: any) {
      console.error(`Failed to process email job ${job.id}:`, error);
      await db.emailQueue.update({
        where: { id: job.id },
        data: {
          status: "PENDING", // Retried by a later run
          error: error?.message || "Unknown error",
        },
      });
    }
  }
}

async function sendEmailByType(type: EmailType, payload: any) {
  switch (type) {
    case "MATCH_SETTLED":
      await sendMatchSettledEmail(payload);
      break;
    case "NOTIFICATION":
      await sendNotificationEmail(payload);
      break;
    case "NEGATIVE_BALANCE":
      await sendNegativeBalanceEmail(payload);
      break;
    case "FUND_REQUEST":
      await sendFundRequestEmail(payload);
      break;
    case "FUND_APPROVED":
      await sendFundApprovedEmail(payload);
      break;
    default:
      throw new Error(`Unknown email type: ${type}`);
  }
}

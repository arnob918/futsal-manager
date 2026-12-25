"use server";
import { prisma } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { approvePendingRequest, rejectPendingRequest } from "@/lib/fundRequests";
import {
  enqueueEmail,
  enqueueEmails,
  processQueueAfterResponse,
} from "@/lib/queue";


export async function requestFund(amount: number, note?: string) {
  const session = await getServerSession(authOptions);
  if (!session) throw new Error("Unauthorized");
  const userId = (session.user as any).id as string;
  
  const [user] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { name: true },
    }),
    prisma.fundRequest.create({
      data: { userId, amount: amount, note },
    }),
  ]);

  const adminEmailsEnv = process.env.ADMIN_EMAIL_LIST;
  if (adminEmailsEnv) {
    let adminEmails: string[] = [];
    try {
      // Try parsing as JSON first
      adminEmails = JSON.parse(adminEmailsEnv);
    } catch {
      // Fallback to comma-separated
      adminEmails = adminEmailsEnv.split(",").map((e) => e.trim());
    }

    if (Array.isArray(adminEmails)) {
      await enqueueEmails(
        adminEmails.map((email) => ({
          type: "FUND_REQUEST" as const,
          payload: {
            to: email,
            requesterName: user?.name || "Unknown User",
            amount,
            note,
          },
        }))
      ).catch(console.error);

      // Trigger processing
      processQueueAfterResponse();
    }
  }
}

export async function approveFund(reqId: string) {
  const session = await getServerSession(authOptions);
  if (!session || (session.user as any).role !== "ADMIN")
    throw new Error("Unauthorized");
  
  const result = await approvePendingRequest(prisma, reqId);

  // Send confirmation email to user
  if (result.userEmail) {
    await enqueueEmail("FUND_APPROVED", {
      to: result.userEmail,
      playerName: result.userName,
      amount: result.amount,
      newBalance: result.newBalance,
    });
    processQueueAfterResponse();
  }
}

export async function rejectFund(reqId: string) {
  const session = await getServerSession(authOptions);
  if (!session || (session.user as any).role !== "ADMIN")
    throw new Error("Unauthorized");
  await rejectPendingRequest(prisma, reqId);
}

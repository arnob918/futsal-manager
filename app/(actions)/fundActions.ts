"use server";
import { prisma } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { recomputeBalances } from "@/lib/balance";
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
  
  const result = await prisma.$transaction(async (tx) => {
    const fr = await tx.fundRequest.update({
      where: { id: reqId },
      data: { status: "APPROVED" },
      include: { user: { select: { email: true, name: true } } },
    });
    await tx.transaction.create({
      data: {
        userId: fr.userId,
        amount: fr.amount,
        kind: "FUND_TOPUP",
        memo: "Fund top-up approved",
      },
    });
    const [updated] = await recomputeBalances(tx, [fr.userId]);
    const newBalance = updated?.balance ?? 0;
    
    return {
      userEmail: fr.user?.email,
      userName: fr.user?.name,
      amount: Number(fr.amount),
      newBalance: Number(newBalance),
    };
  });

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
  await prisma.fundRequest.update({
    where: { id: reqId },
    data: { status: "REJECTED" },
  });
}

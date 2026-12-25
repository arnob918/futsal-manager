import type { PrismaClient } from "@prisma/client";
import { BALANCE_TX_OPTIONS, recomputeBalances } from "@/lib/balance";

/** The request was already approved or rejected, or doesn't exist. */
export class FundRequestHandledError extends Error {
  constructor() {
    super("This request was already handled.");
    this.name = "FundRequestHandledError";
  }
}

// Both functions check for PENDING in the update itself, so repeated or
// simultaneous requests can't both succeed.

/** Approves a pending request and credits the player. */
export function approvePendingRequest(db: PrismaClient, id: string) {
  return db.$transaction(async (tx) => {
    const { count } = await tx.fundRequest.updateMany({
      where: { id, status: "PENDING" },
      data: { status: "APPROVED" },
    });
    if (count === 0) throw new FundRequestHandledError();

    const request = await tx.fundRequest.findUniqueOrThrow({
      where: { id },
      include: { user: { select: { email: true, name: true } } },
    });
    await tx.transaction.create({
      data: {
        userId: request.userId,
        amount: request.amount,
        kind: "FUND_TOPUP",
        memo: "Fund top-up approved",
      },
    });
    const [updated] = await recomputeBalances(tx, [request.userId]);

    return {
      userEmail: request.user.email,
      userName: request.user.name,
      amount: request.amount,
      newBalance: updated?.balance ?? 0,
    };
  }, BALANCE_TX_OPTIONS);
}

/** Rejects a pending request. */
export async function rejectPendingRequest(db: PrismaClient, id: string) {
  const { count } = await db.fundRequest.updateMany({
    where: { id, status: "PENDING" },
    data: { status: "REJECTED" },
  });
  if (count === 0) throw new FundRequestHandledError();
}

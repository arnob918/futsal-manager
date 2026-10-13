"use server";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { recomputeBalances } from "@/lib/balance";
import { enqueueEmails, processQueueAfterResponse } from "@/lib/queue";


const adminGuard = async () => {
  const session = await getServerSession(authOptions);
  if (!session || (session.user as any).role !== "ADMIN")
    throw new Error("Unauthorized");
  return session;
};

export async function createMatch(formData: FormData) {
  await adminGuard();
  const date = formData.get("date") as string; // ISO
  const location = (formData.get("location") as string) || null;
  // const parsed = z.string().datetime().safeParse(date);
  // if (!parsed.success) throw new Error("Invalid date");
  await prisma.match.create({ data: { date: new Date(date), location } });
}

export async function deleteMatch(
  matchId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  await adminGuard();

  // Settled matches own the debits behind everyone's balance, so only
  // unsettled ones may go. Checking `settled` in the delete itself means a
  // match settled in the meantime can't slip through. Participants cascade.
  const { count } = await prisma.match.deleteMany({
    where: { id: matchId, settled: false },
  });

  // Refresh either way: on a miss the list is stale and should drop the row.
  // The reason is returned rather than thrown because production builds
  // replace thrown Server Action messages with a generic one.
  for (const path of [
    "/admin/matches",
    "/admin/settle",
    "/admin",
    "/matches",
    "/dashboard",
  ]) {
    revalidatePath(path);
  }

  return count === 0
    ? { ok: false, error: "This match was already settled or deleted." }
    : { ok: true };
}

export async function settleMatch(
  matchId: string,
  totalCostCents: number,
  participantsData: { userId: string; guests: number }[]
) {
  await adminGuard();

  if (participantsData.length === 0) throw new Error("No participants");

  const totalHeads = participantsData.reduce(
    (acc, p) => acc + 1 + p.guests,
    0
  );

  const perHeadShare = Math.round(totalCostCents / totalHeads);
  const affected = participantsData.map((p) => p.userId);

  // Each statement in an interactive transaction is a separate round trip to
  // the database, so everything here is batched rather than done per player.
  const { match, participants } = await prisma.$transaction(
    async (tx) => {
      const m = await tx.match.findUnique({
        where: { id: matchId },
        select: { date: true, location: true },
      });
      if (!m) throw new Error("Match not found");

      await tx.match.update({
        where: { id: matchId },
        data: { totalCost: totalCostCents, settled: true },
      });

      // Ensure participant rows exist, then set guest counts — one update per
      // distinct count rather than one upsert per player.
      await tx.matchParticipant.createMany({
        data: participantsData.map((p) => ({
          matchId,
          userId: p.userId,
          guests: p.guests,
        })),
        skipDuplicates: true,
      });
      const byGuests = new Map<number, string[]>();
      for (const p of participantsData) {
        byGuests.set(p.guests, [...(byGuests.get(p.guests) ?? []), p.userId]);
      }
      for (const [guests, userIds] of byGuests) {
        await tx.matchParticipant.updateMany({
          where: { matchId, userId: { in: userIds } },
          data: { guests },
        });
      }

      // Debit participants with their share
      await tx.transaction.createMany({
        data: participantsData.map((p) => ({
          userId: p.userId,
          amount: -perHeadShare * (1 + p.guests),
          memo: `Share for match ${matchId} (${1 + p.guests} heads)`,
          kind: "MATCH_PARTICIPANT_DEBIT" as const,
          matchId,
        })),
      });

      // Refresh cached balances, getting back emails & names for notifications
      const users = await recomputeBalances(tx, affected);

      return { match: m, participants: users };
    },
    {
      maxWait: 10000,
      timeout: 30000,
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    }
  );

  // Send emails via queue: one insert for everyone, and the actual sending
  // runs after the response so the admin isn't left waiting on SMTP.
  await enqueueEmails(
    participants
      .filter((user) => user.email)
      .map((user) => {
        const pData = participantsData.find((p) => p.userId === user.id);
        const userHeads = 1 + (pData?.guests || 0);

        return {
          type: "MATCH_SETTLED" as const,
          payload: {
            to: user.email,
            playerName: user.name,
            matchDate: match.date,
            location: match.location,
            shareCents: perHeadShare * userHeads,
            totalCents: totalCostCents,
            playerCount: totalHeads,
            perHeadShare: perHeadShare,
            guestCount: pData?.guests || 0,
            updatedBalance: user.balance,
          },
        };
      })
  );
  processQueueAfterResponse();
}

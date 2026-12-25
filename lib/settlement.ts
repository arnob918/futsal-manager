import { Prisma, type PrismaClient } from "@prisma/client";
import { recomputeBalances } from "@/lib/balance";

export type ParticipantInput = { userId: string; guests: number };

/** Splits a match's cost per head; players also pay for the guests they bring. */
export function splitCost(totalCost: number, participants: ParticipantInput[]) {
  const totalHeads = participants.reduce((acc, p) => acc + 1 + p.guests, 0);
  const perHeadShare = totalHeads > 0 ? Math.round(totalCost / totalHeads) : 0;

  return {
    totalHeads,
    perHeadShare,
    charges: participants.map((p) => {
      const heads = 1 + p.guests;
      return { ...p, heads, amount: perHeadShare * heads };
    }),
  };
}

/**
 * Settles a match and debits its players. Returns null, changing nothing, if
 * the match was already settled or no longer exists.
 */
export function settleMatchOnce(
  db: PrismaClient,
  matchId: string,
  totalCost: number,
  participants: ParticipantInput[],
) {
  const { charges } = splitCost(totalCost, participants);

  // Each statement in an interactive transaction is a separate round trip to
  // the database, so everything here is batched rather than done per player.
  return db.$transaction(
    async (tx) => {
      // Claim the match first. Checking `settled` in the update itself means
      // two simultaneous requests can't both get past this point.
      const { count } = await tx.match.updateMany({
        where: { id: matchId, settled: false },
        data: { totalCost, settled: true },
      });
      if (count === 0) return null;

      const match = await tx.match.findUniqueOrThrow({
        where: { id: matchId },
        select: { date: true, location: true },
      });

      // Ensure participant rows exist, then set guest counts — one update per
      // distinct count rather than one upsert per player.
      await tx.matchParticipant.createMany({
        data: participants.map((p) => ({
          matchId,
          userId: p.userId,
          guests: p.guests,
        })),
        skipDuplicates: true,
      });
      const byGuests = new Map<number, string[]>();
      for (const p of participants) {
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
        data: charges.map((c) => ({
          userId: c.userId,
          amount: -c.amount,
          memo: `Share for match ${matchId} (${c.heads} heads)`,
          kind: "MATCH_PARTICIPANT_DEBIT" as const,
          matchId,
        })),
      });

      // Refresh cached balances, getting back emails & names for notifications
      const users = await recomputeBalances(
        tx,
        participants.map((p) => p.userId),
      );

      return { match, users };
    },
    {
      maxWait: 10000,
      timeout: 30000,
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    },
  );
}

import type { Prisma } from "@prisma/client";

/**
 * Re-derives each user's cached balance from their full transaction history
 * in a single statement, and returns the fresh rows.
 *
 * The previous per-user aggregate-then-update cost two round trips per user,
 * which inside an interactive transaction against a far-away database turned
 * settling a match into dozens of sequential network hops. Users without any
 * transactions are absent from the subquery, so they're left untouched.
 */
export function recomputeBalances(
  tx: Prisma.TransactionClient,
  userIds: string[],
) {
  return tx.$queryRaw<
    { id: string; email: string; name: string | null; balance: number }[]
  >`
    UPDATE "User" u
    SET balance = s.total
    FROM (
      SELECT "userId", COALESCE(SUM(amount), 0)::int AS total
      FROM "Transaction"
      WHERE "userId" = ANY(${userIds}::text[])
      GROUP BY "userId"
    ) s
    WHERE u.id = s."userId"
    RETURNING u.id, u.email, u.name, u.balance
  `;
}

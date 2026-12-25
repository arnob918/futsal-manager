import { Prisma } from "@prisma/client";

/**
 * Options for every transaction that calls recomputeBalances. It can wait on
 * another one's row locks, so Prisma's default 5s timeout is too short.
 */
export const BALANCE_TX_OPTIONS = {
  maxWait: 10000,
  timeout: 30000,
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
};

/**
 * Re-derives each user's cached balance from their full transaction history
 * in a single statement, and returns the fresh rows.
 *
 * The previous per-user aggregate-then-update cost two round trips per user,
 * which inside an interactive transaction against a far-away database turned
 * settling a match into dozens of sequential network hops. Users without any
 * transactions are absent from the subquery, so they're left untouched.
 *
 * The rows are locked first, in a statement of their own. Otherwise two
 * concurrent changes for one player each total the history without seeing the
 * other's transaction, and the last to commit saves a wrong balance. The lock
 * is NO KEY because inserting a transaction already holds a KEY SHARE lock on
 * its user, which a full FOR UPDATE would deadlock against.
 */
export async function recomputeBalances(
  tx: Prisma.TransactionClient,
  userIds: string[],
) {
  await tx.$queryRaw`
    SELECT id FROM "User"
    WHERE id = ANY(${userIds}::text[])
    ORDER BY id
    FOR NO KEY UPDATE
  `;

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

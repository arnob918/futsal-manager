"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { settleMatchOnce, splitCost } from "@/lib/settlement";
import { enqueueEmails, processQueueAfterResponse } from "@/lib/queue";


export async function createMatch(formData: FormData) {
  await requireAdmin();
  const date = formData.get("date") as string; // ISO
  const location = (formData.get("location") as string) || null;
  // const parsed = z.string().datetime().safeParse(date);
  // if (!parsed.success) throw new Error("Invalid date");
  await prisma.match.create({ data: { date: new Date(date), location } });
}

export async function deleteMatch(
  matchId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin();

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
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin();

  if (participantsData.length === 0) throw new Error("No participants");

  const { totalHeads, perHeadShare } = splitCost(
    totalCostCents,
    participantsData
  );
  const result = await settleMatchOnce(
    prisma,
    matchId,
    totalCostCents,
    participantsData
  );
  if (!result) {
    return { ok: false, error: "This match was already settled or deleted." };
  }
  const { match, users } = result;

  // Send emails via queue: one insert for everyone, and the actual sending
  // runs after the response so the admin isn't left waiting on SMTP. The
  // charges are already saved, so a queue failure mustn't report an error.
  await enqueueEmails(
    users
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
  ).catch((err) => console.error("Couldn't queue settlement emails", err));
  processQueueAfterResponse();

  return { ok: true };
}

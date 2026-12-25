// app/(dashboard)/funds/page.tsx
import { requestFund } from "@/app/(actions)/fundActions";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getPaymentMethods } from "@/lib/payment";
import FundsView from "./FundsView";
import { revalidatePath } from "next/cache";

const CHANNELS = ["Bank", "Bkash", "Cash", "Other"] as const;

export default async function Funds() {
  const session = await getSession();
  const userId = (session?.user as any)?.id as string;

  const [requests, transactions] = await Promise.all([
    prisma.fundRequest.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    }),
    prisma.transaction.findMany({
      where: { userId },
      select: {
        id: true,
        createdAt: true,
        amount: true,
        memo: true,
        kind: true,
        match: { select: { date: true, location: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const initialRequests = requests.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
  }));

  const initialTransactions = transactions.map((t) => ({
    ...t,
    createdAt: t.createdAt.toISOString(),
    match: t.match
      ? {
          ...t.match,
          date: t.match.date.toISOString(),
        }
      : null,
  }));

  async function action(formData: FormData) {
    "use server";
    const amount = Number(formData.get("amount"));
    const channel = String(formData.get("channel"));
    const userNoteRaw = (formData.get("userNote") as string) || "";

    if (!Number.isInteger(amount) || amount <= 0) {
      throw new Error("Please enter a whole amount above zero.");
    }
    if (!CHANNELS.includes(channel as any)) {
      throw new Error("Please select a valid payment method.");
    }

    const builtNote = userNoteRaw ? `${channel} — ${userNoteRaw}` : channel;

    await requestFund(amount, builtNote);

    // ✅ Ensure UI refreshes with the new request
    revalidatePath("/funds");
    return { ok: true };
  }

  return (
    <FundsView
      action={action}
      initialRequests={initialRequests}
      initialTransactions={initialTransactions}
      channels={[...CHANNELS]}
      paymentMethods={getPaymentMethods()}
    />
  );
}

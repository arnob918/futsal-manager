// app/(dashboard)/funds/page.tsx
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import FundsView from "./FundsView";

export default async function Funds({ params }: { params: { uid: string } }) {
  const session = await getSession();
  if (!session || (session.user as any).role !== "ADMIN") {
    redirect("/");
  }
  // Prefer UID from route params for this admin route. Fall back to session user id if missing.
  const userId = params.uid;

  const [user, requests, transactions] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, balance: true },
    }),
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

  return (
    <FundsView
      initialRequests={initialRequests}
      initialTransactions={initialTransactions}
      userBalance={user?.balance}
      userName={user?.name || "User"}
    />
  );
}

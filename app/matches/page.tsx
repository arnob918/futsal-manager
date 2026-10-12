// app/(dashboard)/matches/page.tsx  (or wherever your route lives)
import { prisma } from "@/lib/db";
import MatchesView from "./MatchView";

export default async function Matches() {
  const matches = await prisma.match.findMany({
    orderBy: { date: "desc" },
    // Only what the cards render. Full user rows used to ship every member's
    // email and balance in the page payload, and made it several hundred KB.
    select: {
      id: true,
      date: true,
      location: true,
      totalCost: true,
      settled: true,
      participants: {
        select: { id: true, userId: true, user: { select: { id: true, name: true } } },
      },
    },
  });

  // Serialize Date for client component
  const initialMatches = matches.map((m) => ({
    ...m,
    date: m.date.toISOString(),
  }));

  return <MatchesView initialMatches={initialMatches} />;
}

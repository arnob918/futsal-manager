// app/(dashboard)/matches/new/page.tsx
import { createMatch } from "@/app/(actions)/matchActions";
import { revalidatePath } from "next/cache";
import CreateMatchForm from "./CreateMatchForm";
import UnsettledMatches from "./UnsettledMatches";
import { string } from "zod/mini";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";

export default async function CreateMatchPage() {
  const session = await getSession();
  if (!session || (session.user as any).role !== "ADMIN") {
    redirect("/");
  }

  const unsettled = await prisma.match.findMany({
    where: { settled: false },
    orderBy: { date: "desc" },
    select: {
      id: true,
      date: true,
      location: true,
      _count: { select: { participants: true } },
    },
  });

  async function action(formData: FormData) {
    "use server";
    // Your createMatch should read: date (datetime-local) & location
    await createMatch(formData);

    // Refresh the matches listing
    revalidatePath("/admin/matches");

    // Return something the client can react to
    return { ok: true };
  }

  return (
    <div className="space-y-6">
      <CreateMatchForm action={action} />
      <UnsettledMatches
        matches={unsettled.map((m) => ({
          id: m.id,
          date: m.date.toISOString(),
          location: m.location,
          participantCount: m._count.participants,
        }))}
      />
    </div>
  );
}

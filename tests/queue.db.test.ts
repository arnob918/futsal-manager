import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { processQueue } from "@/lib/queue";
import { url } from "./testDatabase";

describe.skipIf(!url)("email queue", () => {
  const db = new PrismaClient({ datasourceUrl: url ?? "postgresql://unused" });

  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await db.emailQueue.deleteMany();
  });
  afterAll(() => db.$disconnect());

  const addJobs = (count: number) =>
    db.emailQueue.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        type: "NOTIFICATION",
        payload: { i },
      })),
    });
  const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

  it("sends every pending job in one run", async () => {
    await addJobs(12);
    const send = vi.fn(async () => {});
    await processQueue(db, send);
    expect(send).toHaveBeenCalledTimes(12);
    expect(await db.emailQueue.count({ where: { status: "COMPLETED" } })).toBe(12);
  });

  it("sends each job once when runs overlap", async () => {
    await addJobs(10);
    const send = vi.fn(async () => {});
    await Promise.all([1, 2, 3].map(() => processQueue(db, send)));
    expect(send).toHaveBeenCalledTimes(10);
  });

  it("tries a failing job once per run, three times in total", async () => {
    await addJobs(1);
    const send = vi.fn(async () => {
      throw new Error("SMTP down");
    });
    await processQueue(db, send);
    expect(send).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await processQueue(db, send);
    }
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("recovers interrupted jobs but leaves ones still sending", async () => {
    await db.emailQueue.createMany({
      data: [
        { id: "dead", lastAttempt: minutesAgo(20) },
        { id: "active", lastAttempt: minutesAgo(1) },
      ].map((job) => ({
        ...job,
        type: "NOTIFICATION",
        payload: { id: job.id },
        status: "PROCESSING" as const,
        attempts: 1,
      })),
    });
    const send = vi.fn(async () => {});
    await processQueue(db, send);
    expect(send.mock.calls).toEqual([["NOTIFICATION", { id: "dead" }]]);
  });
});

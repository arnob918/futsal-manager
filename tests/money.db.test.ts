import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  approvePendingRequest,
  FundRequestHandledError,
  rejectPendingRequest,
} from "@/lib/fundRequests";
import { settleMatchOnce } from "@/lib/settlement";
import { url } from "./testDatabase";


describe.skipIf(!url)("money operations", () => {
  const db = new PrismaClient({ datasourceUrl: url ?? "postgresql://unused" });

  beforeEach(async () => {
    await db.transaction.deleteMany();
    await db.fundRequest.deleteMany();
    await db.match.deleteMany();
    await db.user.deleteMany();
    await db.user.createMany({
      data: ["a", "b"].map((id) => ({ id, email: `${id}@example.com` })),
    });
  });
  afterAll(() => db.$disconnect());

  const balance = async (id: string) =>
    (await db.user.findUniqueOrThrow({ where: { id } })).balance;
  const players = [
    { userId: "a", guests: 1 },
    { userId: "b", guests: 0 },
  ];

  describe("settling a match", () => {
    beforeEach(async () => {
      await db.match.create({ data: { id: "m", date: new Date() } });
    });

    it("charges each player and marks the match settled", async () => {
      await settleMatchOnce(db, "m", 900, players);
      expect(await balance("a")).toBe(-600);
      expect(await balance("b")).toBe(-300);
      const match = await db.match.findUniqueOrThrow({ where: { id: "m" } });
      expect(match).toMatchObject({ settled: true, totalCost: 900 });
    });

    it("does nothing the second time", async () => {
      await settleMatchOnce(db, "m", 900, players);
      expect(await settleMatchOnce(db, "m", 5000, players)).toBeNull();
      expect(await balance("a")).toBe(-600);
      expect(await db.transaction.count()).toBe(2);
      const match = await db.match.findUniqueOrThrow({ where: { id: "m" } });
      expect(match.totalCost).toBe(900);
    });

    it("charges once when requests arrive together", async () => {
      const results = await Promise.all(
        Array.from({ length: 5 }, () => settleMatchOnce(db, "m", 900, players)),
      );
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await balance("a")).toBe(-600);
      expect(await db.transaction.count()).toBe(2);
    });

    it("adds up two matches settled together", async () => {
      await db.match.create({ data: { id: "m2", date: new Date() } });
      await Promise.all([
        settleMatchOnce(db, "m", 900, players),
        settleMatchOnce(db, "m2", 300, [...players].reverse()),
      ]);
      expect(await balance("a")).toBe(-800);
      expect(await balance("b")).toBe(-400);
    });

    it("returns null for a match that doesn't exist", async () => {
      expect(await settleMatchOnce(db, "nope", 900, players)).toBeNull();
      expect(await db.transaction.count()).toBe(0);
    });
  });

  describe("top-up requests", () => {
    const status = async () =>
      (await db.fundRequest.findUniqueOrThrow({ where: { id: "f" } })).status;

    beforeEach(async () => {
      await db.fundRequest.create({
        data: { id: "f", userId: "a", amount: 500 },
      });
    });

    it("credits the player on approval", async () => {
      const result = await approvePendingRequest(db, "f");
      expect(result).toMatchObject({ amount: 500, newBalance: 500 });
      expect(await balance("a")).toBe(500);
    });

    it("credits once when approvals arrive together", async () => {
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => approvePendingRequest(db, "f")),
      );
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(await balance("a")).toBe(500);
      expect(await db.transaction.count()).toBe(1);
    });

    it("adds up different top-ups approved together", async () => {
      const ids = ["f1", "f2", "f3", "f4"];
      await db.fundRequest.createMany({
        data: ids.map((id) => ({ id, userId: "a", amount: 100 })),
      });
      await Promise.all(ids.map((id) => approvePendingRequest(db, id)));
      expect(await balance("a")).toBe(400);
    });

    it("waits for a slow settlement instead of timing out", async () => {
      let locked!: () => void;
      const hasLock = new Promise<void>((resolve) => (locked = resolve));
      const slow = db.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "User" WHERE id = 'a' FOR NO KEY UPDATE`;
          locked();
          await new Promise((resolve) => setTimeout(resolve, 6000));
        },
        { timeout: 15000 },
      );
      await hasLock;
      await approvePendingRequest(db, "f");
      await slow;
      expect(await balance("a")).toBe(500);
    }, 20000);

    it("can't reject an approved request", async () => {
      await approvePendingRequest(db, "f");
      await expect(rejectPendingRequest(db, "f")).rejects.toThrow(
        FundRequestHandledError,
      );
      expect(await status()).toBe("APPROVED");
    });

    it("can't approve a rejected request", async () => {
      await rejectPendingRequest(db, "f");
      await expect(approvePendingRequest(db, "f")).rejects.toThrow(
        FundRequestHandledError,
      );
      expect(await status()).toBe("REJECTED");
      expect(await balance("a")).toBe(0);
    });
  });
});

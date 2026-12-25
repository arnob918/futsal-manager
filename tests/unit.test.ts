import { describe, expect, it } from "vitest";
import { getPaymentMethods } from "@/lib/payment";
import { splitCost } from "@/lib/settlement";

describe("splitCost", () => {
  it("splits evenly when nobody brings a guest", () => {
    const result = splitCost(1000, [
      { userId: "a", guests: 0 },
      { userId: "b", guests: 0 },
    ]);
    expect(result.perHeadShare).toBe(500);
    expect(result.charges.map((c) => c.amount)).toEqual([500, 500]);
  });

  it("charges players for their guests", () => {
    const result = splitCost(1200, [
      { userId: "a", guests: 2 },
      { userId: "b", guests: 0 },
    ]);
    expect(result.totalHeads).toBe(4);
    expect(result.charges.map((c) => c.amount)).toEqual([900, 300]);
  });

  it("rounds each share to whole taka", () => {
    const three = ["a", "b", "c"].map((userId) => ({ userId, guests: 0 }));
    expect(splitCost(1000, three).perHeadShare).toBe(333);
    expect(splitCost(1001, three).perHeadShare).toBe(334);
  });

  it("handles an empty list", () => {
    expect(splitCost(1000, [])).toEqual({
      totalHeads: 0,
      perHeadShare: 0,
      charges: [],
    });
  });
});

describe("getPaymentMethods", () => {
  it("hides methods that aren't configured", () => {
    expect(getPaymentMethods({})).toEqual({ bkash: null, bank: null });
    expect(
      getPaymentMethods({ PAYMENT_BKASH_NUMBER: " ", PAYMENT_BANK_NAME: "X" }),
    ).toEqual({ bkash: null, bank: null });
  });

  it("returns only the configured method", () => {
    expect(getPaymentMethods({ PAYMENT_BKASH_NUMBER: "000" })).toEqual({
      bkash: { number: "000", qrUrl: null },
      bank: null,
    });
  });
});

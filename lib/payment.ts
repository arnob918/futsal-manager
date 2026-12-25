export type PaymentMethods = {
  bkash: { number: string; qrUrl: string | null } | null;
  bank: {
    bankName: string;
    branchName: string | null;
    accountNumber: string;
    accountHolder: string | null;
  } | null;
};

/**
 * Where players send money. Read from the environment so nobody's account
 * details live in the repository. A method without its number is null.
 */
export function getPaymentMethods(
  env: Record<string, string | undefined> = process.env,
): PaymentMethods {
  const read = (key: string) => env[key]?.trim() || null;

  const bkashNumber = read("PAYMENT_BKASH_NUMBER");
  const accountNumber = read("PAYMENT_BANK_ACCOUNT_NUMBER");

  return {
    bkash: bkashNumber
      ? { number: bkashNumber, qrUrl: read("PAYMENT_BKASH_QR_URL") }
      : null,
    bank: accountNumber
      ? {
          bankName: read("PAYMENT_BANK_NAME") ?? "Bank",
          branchName: read("PAYMENT_BANK_BRANCH"),
          accountNumber,
          accountHolder: read("PAYMENT_BANK_ACCOUNT_HOLDER"),
        }
      : null,
  };
}

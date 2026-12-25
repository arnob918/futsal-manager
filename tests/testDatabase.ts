export const url = process.env.TEST_DATABASE_URL;

// The database tests delete every row, so only run them on a local database.
if (url && !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("TEST_DATABASE_URL must point to a local database.");
}

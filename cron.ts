// cron.ts
import { syncFilteredBooks } from "./DB2-DB3.ts";

// Schedule: "0 10 * * *" -> every day at 10:00 UTC (17:00 WIB/Jakarta time)
// WIB (Western Indonesian Time) = UTC+7
// So 17:00 WIB = 10:00 UTC

Deno.cron(
  "daily-db-sync",
  "0 10 * * *",  // Changed to 10:00 UTC which is 17:00 WIB
  {
    // optional retry backoff in milliseconds (1s, 5s, 10s)
    backoffSchedule: [1000, 5000, 10000],
  },
  async () => {
    const localTime = new Date().toLocaleString("id-ID", { 
      timeZone: "Asia/Jakarta",
      dateStyle: "short",
      timeStyle: "medium"
    });
    console.log(`[${new Date().toISOString()}] daily-db-sync started at ${localTime} WIB`);
    
    try {
      const result = await syncFilteredBooks();
      console.log(`[${new Date().toISOString()}] daily-db-sync finished: ${result}`);
    } catch (err) {
      console.error(`[${new Date().toISOString()}] daily-db-sync failed:`, err);
      // rethrow so Deno Deploy registers failure and triggers retries (if any)
      throw err;
    }
  },
);
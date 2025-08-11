// === IMPORT LIBRARIES ===
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Load .env only in local/dev mode (not in Deno Deploy)
if (!Deno.env.get("DENO_DEPLOYMENT_ID")) {
  try {
    await import("https://deno.land/std@0.168.0/dotenv/load.ts");
  } catch {
    // Silently ignore if dotenv fails (e.g., no .env file)
  }
}

// === DB2 CONFIG (source) ===
const db2Url = Deno.env.get("DB2_URL");
const db2Key = Deno.env.get("DB2_SERVICE_ROLE_KEY");

if (!db2Url || !db2Key) {
  console.error("Missing DB2 configuration");
  throw new Error("DB2_URL and DB2_SERVICE_ROLE_KEY must be set");
}

const db2 = createClient(db2Url, db2Key);

// === DB3 CONFIG (destination) ===
const db3Url = Deno.env.get("DB3_URL");
const db3Key = Deno.env.get("DB3_SERVICE_ROLE_KEY");

if (!db3Url || !db3Key) {
  console.error("Missing DB3 configuration");
  throw new Error("DB3_URL and DB3_SERVICE_ROLE_KEY must be set");
}

const db3 = createClient(db3Url, db3Key);

// === CORE SYNC FUNCTION ===
export async function syncFilteredBooks(): Promise<string> {
  console.log(`[${new Date().toISOString()}] 🔄 Starting syncFilteredBooks`);
  
  try {
    // 1. Fetch from DB2 (source) - get all records first, then filter more precisely
    console.log(`[${new Date().toISOString()}] 📥 Fetching from DB2...`);
    const { data: books, error: errorDb2 } = await db2
      .from("filtered_books")
      .select("id, title, author, genre, highlights");
    
    if (errorDb2) throw new Error(`DB2 Fetch Error: ${errorDb2.message}`);
    if (!books?.length) {
      console.log(`[${new Date().toISOString()}] ℹ️ No books found in DB2`);
      return "No books to sync.";
    }
    
    console.log(`[${new Date().toISOString()}] ✅ Found ${books.length} total books in DB2`);
    
    // 2. Fetch existing IDs from DB3 (destination)
    console.log(`[${new Date().toISOString()}] 📥 Fetching existing records from DB3...`);
    const { data: existing, error: errorDb3Fetch } = await db3
      .from("book_file")
      .select("id");
    
    if (errorDb3Fetch) throw new Error(`DB3 Fetch Error: ${errorDb3Fetch.message}`);
    
    const existingIds = new Set((existing ?? []).map((b) => b.id));
    console.log(`[${new Date().toISOString()}] ✅ Found ${existingIds.size} existing records in DB3`);
    
    // 3. Filter only new entries that have empty genre AND highlights
    const newBooks = books.filter((b) => {
      const hasEmptyGenre = !b.genre || b.genre.trim() === "";
      const hasEmptyHighlights = !b.highlights || b.highlights.trim() === "";
      const isNotInDB3 = !existingIds.has(b.id);
      
      return isNotInDB3 && hasEmptyGenre && hasEmptyHighlights;
    });
    
    // Log filtering results
    const alreadyExists = books.filter(b => existingIds.has(b.id)).length;
    const hasGenreOrHighlights = books.filter(b => 
      (b.genre && b.genre.trim() !== "") || (b.highlights && b.highlights.trim() !== "")
    ).length;
    
    console.log(`[${new Date().toISOString()}] 📊 Filter results:`);
    console.log(`  - Total books from DB2: ${books.length}`);
    console.log(`  - Already exist in DB3: ${alreadyExists}`);
    console.log(`  - Have genre/highlights filled: ${hasGenreOrHighlights}`);
    console.log(`  - New books to sync: ${newBooks.length}`);
    
    if (!newBooks.length) {
      console.log(`[${new Date().toISOString()}] ℹ️ No new books with empty genre and highlights to insert`);
      return "No new books to insert.";
    }
    
    // 4. Insert to DB3 (destination)
    console.log(`[${new Date().toISOString()}] 📤 Inserting ${newBooks.length} books to DB3...`);
    const { error: errorDb3Insert } = await db3
      .from("book_file")
      .insert(newBooks);
    
    if (errorDb3Insert) throw new Error(`DB3 Insert Error: ${errorDb3Insert.message}`);
    
    const successMessage = `✅ Synced ${newBooks.length} books with empty genre and highlights to DB3.`;
    console.log(`[${new Date().toISOString()}] ${successMessage}`);
    return successMessage;
    
  } catch (err: any) {
    console.error(`[${new Date().toISOString()}] ❌ syncFilteredBooks failed:`, err);
    return `❌ Error: ${err.message}`;
  }
}

// === CRON HANDLER ===
// This function will be called by Deno Deploy's cron scheduler
export async function syncBooks() {
  console.log(`[${new Date().toISOString()}] ⏰ Cron job triggered`);
  const result = await syncFilteredBooks();
  console.log(`[${new Date().toISOString()}] Cron result: ${result}`);
  return result;
}

// === HTTP HANDLER ===
Deno.serve(async (req) => {
  const url = new URL(req.url);
  
  // Manual trigger endpoint
  if (url.pathname === "/sync") {
    try {
      const result = await syncFilteredBooks();
      return new Response(result, { 
        status: 200,
        headers: { "Content-Type": "text/plain" }
      });
    } catch (error: any) {
      return new Response(`Error: ${error.message}`, { 
        status: 500,
        headers: { "Content-Type": "text/plain" }
      });
    }
  }
  
  // Health check endpoint
  if (url.pathname === "/health") {
    return new Response("OK", { 
      status: 200,
      headers: { "Content-Type": "text/plain" }
    });
  }
  
  // Default response
  return new Response(`
    Available endpoints:
    - GET /sync - Manually trigger sync
    - GET /health - Health check
    
    Syncs books from DB2 (filtered_books) to DB3 (book_file) where genre and highlights are empty.
    Automatic sync runs daily at 17:00 WIB (Indonesian Western Time)
  `, { 
    status: 200,
    headers: { "Content-Type": "text/plain" }
  });
});

// === LOCAL DEV MODE ===
// Run once if LOCAL_RUN=true (for testing locally)
if (!Deno.env.get("DENO_DEPLOYMENT_ID") && Deno.env.get("LOCAL_RUN") === "true") {
  try {
    const result = await syncFilteredBooks();
    console.log(result);
  } catch (error: any) {
    console.error("Local run failed:", error);
  }
}
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Build-time values (Vite bakes these into the bundle). Prod values arrive
// via CI build args from GitHub Actions secrets — never from the VPS .env,
// which the static bundle cannot read at runtime.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabasePublishableKey = import.meta.env
  .VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

/** True when the bundle was built with Supabase credentials. */
export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl && supabasePublishableKey);
}

let client: SupabaseClient | null = null;

/** Lazily creates the singleton on first use so importing this module
 *  never throws — a missing-key build degrades to an explicit notice
 *  instead of a blank screen. */
export function getSupabase(): SupabaseClient {
  if (!isSupabaseConfigured()) {
    throw new Error(
      "Supabase is not configured: rebuild with VITE_SUPABASE_URL and " +
        "VITE_SUPABASE_PUBLISHABLE_KEY (CI secrets in production, .env locally)."
    );
  }
  if (!client) {
    client = createClient(supabaseUrl!, supabasePublishableKey!);
  }
  return client;
}

/** Import-safe singleton: property access creates the client on first use.
 *  Prefer getSupabase() in new code. */
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const value = (getSupabase() as unknown as Record<string | symbol, unknown>)[prop];
    return typeof value === "function"
      ? (value as (...args: unknown[]) => unknown).bind(getSupabase())
      : value;
  },
});

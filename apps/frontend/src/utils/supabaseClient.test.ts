import { describe, it, expect, vi, afterEach } from "vitest";

// The module reads import.meta.env at load time, so each case re-imports it
// with a fresh stubbed environment.
async function loadClient(url: string, key: string) {
  vi.resetModules();
  vi.stubEnv("VITE_SUPABASE_URL", url);
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", key);
  return await import("./supabaseClient");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("supabaseClient", () => {
  it("imports without throwing when credentials are missing", async () => {
    const mod = await loadClient("", "");
    expect(mod.isSupabaseConfigured()).toBe(false);
  });

  it("throws a descriptive error only on first use when unconfigured", async () => {
    const mod = await loadClient("", "");
    expect(() => mod.getSupabase()).toThrow(/not configured/);
    // The exported singleton defers creation too — property access throws,
    // but the import itself stays safe.
    expect(() => (mod.supabase as unknown as { auth: unknown }).auth).toThrow(
      /not configured/
    );
  });

  it("creates and caches a client when configured", async () => {
    const mod = await loadClient(
      "https://xyzcompany.supabase.co",
      "dummy-publishable-key"
    );
    expect(mod.isSupabaseConfigured()).toBe(true);
    const first = mod.getSupabase();
    expect(mod.getSupabase()).toBe(first);
    expect(() =>
      (mod.supabase as unknown as { auth: unknown }).auth
    ).not.toThrow();
  });
});

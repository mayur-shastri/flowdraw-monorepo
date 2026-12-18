/**
 * Environment schema shared by deploy tooling and the backend entrypoint.
 * No secrets live here — only the key inventory plus a fail-fast checker
 * the server runs at boot (and CI runs against the committed examples).
 */

export interface ServerEnvSpec {
  /** Key, e.g. "DATABASE_URL". */
  key: string;
  /** Required in production; empty-string counts as missing. */
  required: boolean;
  /** Human note for docs/ENVS.md parity. */
  note: string;
}

export const SERVER_ENV_SPEC: ServerEnvSpec[] = [
  { key: "PORT", required: false, note: "API listen port; image default 5000." },
  { key: "DATABASE_URL", required: true, note: "Prisma Postgres connection (flowdraw user)." },
  { key: "REDIS_URL", required: false, note: "Socket.IO adapter; unset runs single-instance." },
  { key: "SUPABASE_URL", required: true, note: "Project URL (sb_ new-style keys supported)." },
  { key: "SUPABASE_SECRET_KEY", required: true, note: "sb_secret_; server-side only, never baked into images." },
  { key: "CORS_ORIGINS", required: true, note: "Comma-separated https origins; no stale default." },
  { key: "TURN_SECRET", required: false, note: "Empty = STUN-only collab." },
  { key: "TURN_URL", required: false, note: "Empty = STUN-only collab." },
];

export const CLIENT_ENV_SPEC: ServerEnvSpec[] = [
  { key: "VITE_BACKEND_URL", required: true, note: "Baked at build time from CI secrets." },
  { key: "VITE_SUPABASE_URL", required: true, note: "Baked at build time from CI secrets." },
  { key: "VITE_SUPABASE_PUBLISHABLE_KEY", required: true, note: "Baked at build time from CI secrets." },
  { key: "VITE_MCP_BACKEND_URL", required: false, note: "Empty disables AI generation." },
];

export const MCP_ENV_SPEC: ServerEnvSpec[] = [
  { key: "PORT", required: false, note: "MCP listen port; image default 5001." },
  { key: "GEMINI_API_KEY", required: true, note: "Google Generative AI key (server-side only)." },
  { key: "CORS_ORIGINS", required: false, note: "Defaults to same-origin via Caddy." },
];

/** Returns the required keys missing (or empty) in `env`. */
export function missingEnvKeys(
  spec: ServerEnvSpec[],
  env: Record<string, string | undefined>
): string[] {
  return spec
    .filter((s) => s.required)
    .map((s) => s.key)
    .filter((key) => !env[key]);
}

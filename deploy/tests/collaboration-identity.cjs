const http = require("node:http");
const roles = new Set(["owner", "editor", "viewer", "unrelated"]);
http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "http://127.0.0.1:8182");
  res.setHeader("Access-Control-Allow-Headers", "authorization, apikey, x-client-info, x-supabase-api-version, content-type");
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  let role;
  try {
    const [prefix, payload, suffix] = (req.headers.authorization?.slice(7) ?? "").split(".");
    if (prefix === "fixture" && suffix === "fixture") role = JSON.parse(Buffer.from(payload, "base64url")).sub;
  } catch { /* invalid fixture token */ }
  res.setHeader("Content-Type", "application/json");
  if (req.url !== "/auth/v1/user" || !roles.has(role)) {
    res.writeHead(401);
    return res.end(JSON.stringify({ message: "Unknown fixture account" }));
  }
  res.end(JSON.stringify({ id: role, email: role + "@example.invalid", role: "authenticated", aud: "authenticated",
    user_metadata: { name: role }, app_metadata: { provider: "email" }, email_confirmed_at: "2026-01-01T00:00:00Z" }));
}).listen(8183, "127.0.0.1");

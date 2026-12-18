/** Full-screen notice shown when the bundle was built without Supabase
 *  credentials. Replaces what used to be a blank screen: the client throws
 *  at module import when VITE_SUPABASE_* is empty, so without this guard
 *  nothing renders and there is no clue why. */
export function MissingConfiguration() {
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#0f1419",
        color: "#e6e9ee",
        fontFamily: "system-ui, sans-serif",
        padding: 24,
      }}
    >
      <div style={{ maxWidth: 520, textAlign: "center" }}>
        <h1 style={{ fontSize: 20, marginBottom: 12 }}>Service not configured</h1>
        <p style={{ fontSize: 14, lineHeight: 1.6, opacity: 0.85 }}>
          This build has no Supabase credentials. Rebuild with{" "}
          <code>VITE_SUPABASE_URL</code> and{" "}
          <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> set — via CI secrets in
          production, or a local <code>.env</code> file in development (see{" "}
          <code>.env.example</code>).
        </p>
      </div>
    </div>
  );
}

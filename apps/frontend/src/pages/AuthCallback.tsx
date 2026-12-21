import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import Brand from "../components/Brand";
import { getSessionForLoad, diagramRequestTimeout } from "../utils/diagramLoading";

export default function AuthCallback() {
  const navigate = useNavigate();
  const [issue, setIssue] = useState<"link" | "workspace" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function finish() {
      try {
        const { data, error } = await getSessionForLoad();
        if (controller.signal.aborted) return;
        if (error || !data.session) {
          setIssue("link");
          return;
        }
        await axios.post(`${import.meta.env.VITE_BACKEND_URL}/users/create`, undefined, {
          headers: { Authorization: `Bearer ${data.session.access_token}` },
          signal: controller.signal,
          timeout: diagramRequestTimeout,
        });
        if (!controller.signal.aborted) navigate("/dashboard", { replace: true });
      } catch {
        if (!controller.signal.aborted) setIssue("workspace");
      }
    }
    void finish();
    return () => controller.abort();
  }, [navigate, attempt]);

  return <div className="fd-product">
    <header className="fd-topbar"><Brand /><Link to="/">← Back to home</Link></header>
    <main className="fd-auth">
      <h1>Opening your workspace.</h1>
      {issue ? <>
        <p role="alert">{issue === "link" ? "Your sign-in link may have expired. Sign in again to continue." :
          "Couldn't open your workspace. Your diagrams haven't changed."}</p>
        {issue === "workspace" && <button className="fd-button fd-primary" onClick={() => { setIssue(null); setAttempt(attempt + 1); }}>Retry</button>}
        <Link to="/auth">Back to sign in</Link>
      </> : <p role="status">Checking your session…</p>}
    </main>
  </div>;
}

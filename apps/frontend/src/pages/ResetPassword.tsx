import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import Brand from "../components/Brand";
import { isSupabaseConfigured, supabase } from "../utils/supabaseClient";
import { MissingConfiguration } from "../components/MissingConfiguration";
import { getSessionForLoad } from "../utils/diagramLoading";

export default function ResetPassword() {
  return isSupabaseConfigured() ? <RecoveryForm /> : <MissingConfiguration />;
}

function RecoveryForm() {
  const navigate = useNavigate();
  const [challenge, setChallenge] = useState<"loading" | "ready" | "expired">("loading");
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  useEffect(() => {
    let active = true;
    let recoveryUser: string | undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" && session) {
        recoveryUser = session.user.id;
        setChallenge("ready");
      }
      if (recoveryUser && session?.user.id !== recoveryUser) setChallenge("expired");
    });
    void getSessionForLoad().then(() => {
      if (active) setChallenge(value => value === "loading" ? "expired" : value);
    }, () => {
      if (active) setChallenge(value => value === "loading" ? "expired" : value);
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || challenge !== "ready") return;
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get("password"));
    if (password !== fields.get("confirm")) {
      setIssue("The passwords don't match.");
      return;
    }
    setIssue("");
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      navigate("/auth/callback", { replace: true });
    } catch {
      setIssue("Couldn't update your password. Try a different password or request a new link.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="fd-product">
    <header className="fd-topbar"><Brand /><Link to="/">← Back to home</Link></header>
    <main className="fd-auth">
      <h1>Choose a new password.</h1>
      {challenge === "loading" && <p role="status">Checking your recovery link…</p>}
      {challenge === "expired" && <><p role="alert">Open a valid password reset link from your email to continue.</p>
        <Link className="fd-button" to="/auth?mode=recover">Request a new link</Link></>}
      {challenge === "ready" && <form className="fd-form" onSubmit={submit}>
        <label htmlFor="new-password">New password</label>
        <input id="new-password" name="password" autoComplete="new-password" required minLength={8} type="password" />
        <label htmlFor="confirm-password">Confirm password</label>
        <input id="confirm-password" name="confirm" autoComplete="new-password" required minLength={8} type="password" />
        {issue && <p className="fd-error" role="alert">{issue}</p>}
        <button className="fd-button fd-primary" disabled={busy}>{busy ? "Updating…" : "Update password"}</button>
      </form>}
    </main>
  </div>;
}

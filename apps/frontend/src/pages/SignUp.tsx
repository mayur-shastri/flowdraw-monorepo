import { useState, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import Brand from "../components/Brand";
import { isSupabaseConfigured, supabase } from "../utils/supabaseClient";
import { MissingConfiguration } from "../components/MissingConfiguration";

const headings = { signin: "Welcome back.", signup: "Create your account.", recover: "Reset your password." };

export default function SignUp() {
  const [params] = useSearchParams();
  if (!isSupabaseConfigured()) return <MissingConfiguration />;
  const mode = params.get("mode") === "signup" ? "signup" : params.get("mode") === "recover" ? "recover" : "signin";
  return <AuthForm key={mode} mode={mode} />;
}

function AuthForm({ mode }: { mode: keyof typeof headings }) {
  const navigate = useNavigate();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [issue, setIssue] = useState("");
  const callback = `${window.location.origin}/auth/callback`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get("email")).trim();
    const password = String(fields.get("password") ?? "");
    setBusy(true);
    setIssue("");
    setMessage("");
    try {
      if (mode === "recover") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/auth/reset`,
        });
        if (error && (!error.status || error.status >= 500 || error.status === 429)) throw error;
        setMessage("If this address can receive a recovery link, check your inbox for instructions.");
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: callback } });
        if (error && !["user_already_exists", "email_exists"].includes(error.code ?? "")) throw error;
        if (data.session) navigate("/auth/callback", { replace: true });
        else setMessage("Check your inbox for next steps. If you already have an account, you can sign in or request a reset link.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        navigate("/auth/callback", { replace: true });
      }
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? error.code : undefined;
      const status = typeof error === "object" && error && "status" in error ? error.status : undefined;
      if (status === 429) setIssue("Too many attempts. Wait a few minutes and try again.");
      else if (code === "weak_password") setIssue("Choose a longer password that is harder to guess.");
      else if (mode === "signin" && typeof status === "number" && status < 500) {
        setIssue("Couldn't sign in. Check your credentials and confirm your email if needed.");
      } else setIssue("Couldn't complete the request. Try again shortly.");
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    setBusy(true);
    setIssue("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: callback } });
      if (error) throw error;
    } catch {
      setIssue("Couldn't connect to Google. Try again.");
      setBusy(false);
    }
  }

  return <div className="fd-product">
    <header className="fd-topbar"><Brand /><Link to="/">← Back to home</Link></header>
    <main className="fd-auth">
      <h1>{headings[mode]}</h1>
      <p>{mode === "recover" ? "We'll email you a link to choose a new password." :
        mode === "signup" ? "Start designing in your FlowDraw workspace." : "Sign in to your FlowDraw workspace."}</p>
      {mode !== "recover" && <>
        <button className="fd-button" type="button" onClick={google} disabled={busy}>Continue with Google</button>
        <div className="fd-divider">or</div>
      </>}
      <form className="fd-form" onSubmit={submit}>
        <label htmlFor="auth-email">Email address</label>
        <input id="auth-email" name="email" type="email" required autoComplete="email" placeholder="you@example.com" />
        {mode !== "recover" && <>
          <div className="fd-label-row">
            <label htmlFor="auth-password">Password</label>
            {mode === "signin" && <Link to="/auth?mode=recover">Forgot password?</Link>}
          </div>
          <div className="fd-password">
            <input id="auth-password" name="password" type={visible ? "text" : "password"} required
              minLength={mode === "signup" ? 8 : undefined} autoComplete={mode === "signup" ? "new-password" : "current-password"} />
            <button type="button" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible(!visible)}>
              {visible ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </>}
        {issue && <p className="fd-error" role="alert">{issue}</p>}
        {message && <p className="fd-notice" role="status">{message}</p>}
        <button className="fd-button fd-primary" disabled={busy}>{busy ? "Please wait…" :
          mode === "recover" ? "Send reset link" : mode === "signup" ? "Create account" : "Sign in"}</button>
      </form>
      <p className="fd-auth-footer">{mode === "signin" ? <>New to FlowDraw? <Link to="/auth?mode=signup">Create an account</Link></> :
        <Link to="/auth">Back to sign in</Link>}</p>
    </main>
  </div>;
}

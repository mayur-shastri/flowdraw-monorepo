import { Navigate} from "react-router-dom";
import { useEffect, useState } from "react";
import { isSupabaseConfigured, supabase } from "../utils/supabaseClient";
import Loading from "./Loading";
import { MissingConfiguration } from "../components/MissingConfiguration";
import { getSessionForLoad } from "../utils/diagramLoading";
export default function PrivateRoute({ children }: { children: JSX.Element }) {
    if (!isSupabaseConfigured()) {
        return <MissingConfiguration />;
    }
    return <PrivateRouteInner>{children}</PrivateRouteInner>;
}

function PrivateRouteInner({ children }: { children: JSX.Element }) {
    const [status, setStatus] = useState<"loading" | "signed-in" | "signed-out" | "unavailable">("loading");
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let active = true;
        const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
            if (event === "SIGNED_OUT") setStatus("signed-out");
        });
        void getSessionForLoad().then(({ data, error }) => {
            if (active) setStatus(error ? "unavailable" : data.session ? "signed-in" : "signed-out");
        }).catch(() => {
            if (active) setStatus("unavailable");
        });
        return () => { active = false; subscription.unsubscribe(); };
    }, [attempt]);

    if (status === "loading") return <Loading />;
    if (status === "signed-out") return <Navigate to="/auth" />;
    if (status === "unavailable") return (
        <main className="mx-auto max-w-md p-8">
            <p role="alert">Could not check your sign-in session.</p>
            <button type="button" className="mt-4 underline" onClick={() => {
                setStatus("loading");
                setAttempt(value => value + 1);
            }}>Retry</button>
        </main>
    );

    return children;
}

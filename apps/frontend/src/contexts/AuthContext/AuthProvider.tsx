import { User } from "@supabase/supabase-js";
import { ReactNode, useEffect, useState } from "react";
import { isSupabaseConfigured, supabase } from "../../utils/supabaseClient";
import { AuthContext } from "./AuthContext";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

export const AuthProvider = ({ children }: { children: ReactNode }) => {
    return <AuthProviderInner>{children}</AuthProviderInner>;
};

const AuthProviderInner = ({ children }: { children: ReactNode }) => {
    const [user, setUser] = useState<User | null>(null);
    const navigate = useNavigate();
    useEffect(() => {
        if (!isSupabaseConfigured()) return;
        const {
            data: { subscription },
        } = supabase.auth.onAuthStateChange((_event, session) => {
            setUser(session?.user ?? null);
        });

        return () => {
            subscription.unsubscribe();
        };
    }, []);

    const handleSignOut = async () => {
        if (!isSupabaseConfigured()) return;
        const { error } = await supabase.auth.signOut();
        if (error) {
            toast.error("Error signing out");
            return;
        }
        try {
            for (const key of Object.keys(localStorage)) {
                if (key === "currentDiagramId" || /_(elements|connections)$/.test(key) || key.startsWith("flowdraw.assistant")) {
                    localStorage.removeItem(key);
                }
            }
        } catch {
            // The provider has already ended the session.
        }
        toast.success("Signed out successfully");
        navigate('/');
    };

    return (
        <AuthContext.Provider value={{ user, handleSignOut }}>
            {children}
        </AuthContext.Provider>
    );
};

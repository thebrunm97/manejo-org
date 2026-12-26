import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '../supabaseClient';
import { apagarDadosDeAbertura, usuarioDaUltimaSessao } from '../utils/semInternet';

interface AuthCoreContextType {
    user: User | null;
    session: Session | null;
    isLoading: boolean;
    signOut: () => Promise<void>;
    signIn: (email: string, pass: string) => Promise<{ error: any }>;
    signUp: (email: string, pass: string, metadata: any) => Promise<{ error: any }>;
    loginWithGoogle: () => Promise<void>;
    loginWithFacebook: () => Promise<void>;
}

const AuthCoreContext = createContext<AuthCoreContextType | undefined>(undefined);

export function AuthCoreProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [session, setSession] = useState<Session | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        const receber = (session: Session | null, saiu = false) => {
            setSession(session);
            // Sem sessão mas sem ter saído: o token venceu e não deu para
            // renovar (sem internet). A pessoa continua sendo a mesma.
            setUser(session?.user ?? (saiu ? null : usuarioDaUltimaSessao()));
            setIsLoading(false);
        };

        // Sem internet, getSession() insiste por até 30s antes de responder.
        if (!navigator.onLine && usuarioDaUltimaSessao()) receber(null);

        supabase.auth.getSession().then(({ data: { session } }) => receber(session));

        const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
            const saiu = event === 'SIGNED_OUT';
            if (saiu) apagarDadosDeAbertura();
            receber(session, saiu);
        });

        return () => subscription.unsubscribe();
    }, []);

    const signIn = useCallback(async (email: string, pass: string) => {
        const { error } = await supabase.auth.signInWithPassword({ email, password: pass });
        if (error) throw error;
        return { error };
    }, []);

    const signUp = useCallback(async (email: string, pass: string, metadata: any) => {
        const { error } = await supabase.auth.signUp({
            email,
            password: pass,
            options: { data: metadata }
        });
        if (error) throw error;
        return { error };
    }, []);

    const loginWithGoogle = useCallback(async () => {
        await supabase.auth.signInWithOAuth({ 
            provider: 'google',
            options: {
                redirectTo: `${window.location.origin}/dashboard`
            }
        });
    }, []);

    const loginWithFacebook = useCallback(async () => {
        await supabase.auth.signInWithOAuth({ 
            provider: 'facebook',
            options: {
                redirectTo: `${window.location.origin}/dashboard`
            }
        });
    }, []);

    const signOut = useCallback(async () => {
        await supabase.auth.signOut();
    }, []);

    const value = React.useMemo(() => ({
        user,
        session,
        isLoading,
        signOut,
        signIn,
        signUp,
        loginWithGoogle,
        loginWithFacebook
    }), [user, session, isLoading, signOut, signIn, signUp, loginWithGoogle, loginWithFacebook]);

    return (
        <AuthCoreContext.Provider value={value}>
            {children}
        </AuthCoreContext.Provider>
    );
}

export function useAuthCore() {
    const context = useContext(AuthCoreContext);
    if (context === undefined) {
        throw new Error('useAuthCore must be used within an AuthCoreProvider');
    }
    return context;
}

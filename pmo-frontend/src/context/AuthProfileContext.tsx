import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { supabase } from '../supabaseClient';
import { UserProfile, Propriedade } from '../domain/pmo/pmoTypes';
import { buscarPropriedades, updateActivePropriedade } from '../services/propriedadeService';
import { useAuthCore } from './AuthCoreContext';
import { guardarPerfil, perfilGuardado } from '../utils/semInternet';

interface AuthProfileContextType {
    profile: UserProfile | null;
    currentPropriedade: Propriedade | null;
    allPropriedades: Propriedade[];
    isAdmin: boolean;
    isLoadingProfile: boolean;
    /** Não deu para ler o perfil e não há cópia no aparelho. */
    profileError: boolean;
    propertyContextKey: string;
    refreshProfile: () => Promise<void>;
    switchPropriedade: (prop: Propriedade) => Promise<void>;
}

const AuthProfileContext = createContext<AuthProfileContextType | undefined>(undefined);

export function AuthProfileProvider({ children }: { children: ReactNode }) {
    const { user } = useAuthCore();
    const [profile, setProfile] = useState<UserProfile | null>(null);
    const [currentPropriedade, setCurrentPropriedade] = useState<Propriedade | null>(null);
    const [allPropriedades, setAllPropriedades] = useState<Propriedade[]>([]);
    const [isAdmin, setIsAdmin] = useState(false);
    // Profile starts as loading since we need to check if a user session exists first
    const [isLoadingProfile, setIsLoadingProfile] = useState(true);
    const [profileError, setProfileError] = useState(false);
    // Mostrando a cópia do aparelho: reler do servidor quando a internet voltar
    const [usandoCopia, setUsandoCopia] = useState(false);
    // Track last user fetched to ensure we don't show old data
    const [lastFetchedUserId, setLastFetchedUserId] = useState<string | null>(null);

    const propertyContextKey = currentPropriedade?.id
        ? String(currentPropriedade.id)
        : 'no-prop';

    const usarCopiaDoAparelho = useCallback((userId: string): boolean => {
        const copia = perfilGuardado(userId);
        if (!copia) return false;
        setProfile(copia.profile);
        setAllPropriedades(copia.propriedades);
        setCurrentPropriedade(
            copia.propriedades.find(p => p.id === copia.profile.propriedade_ativa_id)
            ?? (copia.propriedades.length === 1 ? copia.propriedades[0] : null)
        );
        setUsandoCopia(true);
        return true;
    }, []);

    /** `emSegundoPlano`: sem a tela de carregamento, que desmontaria o que a pessoa está preenchendo. */
    const loadProfileData = useCallback(async (userId: string, emSegundoPlano = false) => {
        if (!emSegundoPlano) setIsLoadingProfile(true);
        try {
            // Sem internet, a consulta insistiria por dezenas de segundos.
            if (!navigator.onLine && (emSegundoPlano || usarCopiaDoAparelho(userId))) return;

            // Fetch profile with only needed columns (SEC-04 partial fix)
            const { data: profileData, error } = await supabase
                .from('profiles')
                .select('id, nome, avatar_url, pmo_ativo_id, pmo_ativo:pmos(*), role, plan_tier, propriedade_ativa_id, telefone, consentimento_replay_sessao')
                .eq('id', userId)
                .single();
            if (error) throw error;

            const props = await buscarPropriedades(userId);
            const perfil = profileData as unknown as UserProfile;

            setProfile(perfil);
            setAllPropriedades(props);
            setProfileError(false);
            setUsandoCopia(false);
            guardarPerfil(perfil, props);

            // Fetch isAdmin
            const { data: adminData } = await supabase.rpc('is_admin');
            setIsAdmin(!!adminData);

            // Set current property from profile or first if only one
            if (perfil.propriedade_ativa_id) {
                const active = props.find(p => p.id === perfil.propriedade_ativa_id);
                if (active) setCurrentPropriedade(active);
            } else if (props.length === 1) {
                setCurrentPropriedade(props[0]);
                await updateActivePropriedade(userId, props[0].id);
            }
        } catch (erro) {
            console.error('Error fetching profile:', erro);
            if (!emSegundoPlano && !usarCopiaDoAparelho(userId)) setProfileError(true);
        } finally {
            setLastFetchedUserId(userId);
            setIsLoadingProfile(false);
        }
    }, [usarCopiaDoAparelho]);

    useEffect(() => {
        if (!usandoCopia || !user?.id) return;
        const reler = () => { loadProfileData(user.id, true); };
        window.addEventListener('online', reler);
        // A conexão pode ter voltado sem o evento, ou nunca ter caído de fato.
        const intervalo = setInterval(reler, 60_000);
        return () => {
            window.removeEventListener('online', reler);
            clearInterval(intervalo);
        };
    }, [usandoCopia, user?.id, loadProfileData]);

    useEffect(() => {
        if (user?.id) {
            // Se o usuário mudou, limpa dados antigos e garante carregamento
            if (user.id !== lastFetchedUserId) {
                setIsLoadingProfile(true);
                setProfile(null);
                setAllPropriedades([]);
                loadProfileData(user.id);
            }
        } else {
            setProfile(null);
            setCurrentPropriedade(null);
            setAllPropriedades([]);
            setIsAdmin(false);
            setProfileError(false);
            setUsandoCopia(false);
            setLastFetchedUserId(null);
            setIsLoadingProfile(false);
        }
    }, [user?.id, loadProfileData, lastFetchedUserId]);

    const refreshProfile = useCallback(async () => {
        if (user?.id) await loadProfileData(user.id);
    }, [user?.id, loadProfileData]);

    const switchPropriedade = useCallback(async (prop: Propriedade) => {
        setCurrentPropriedade(prop);
        if (profile) guardarPerfil({ ...profile, propriedade_ativa_id: prop.id }, allPropriedades);
        if (user?.id) {
            await updateActivePropriedade(user.id, prop.id);
        }
    }, [user?.id, profile, allPropriedades]);

    const value = React.useMemo(() => ({
        profile,
        currentPropriedade,
        allPropriedades,
        isAdmin,
        // Composite loading state: true if context is fetching OR if userId changed but we haven't fetched yet
        isLoadingProfile: isLoadingProfile || (!!user?.id && user.id !== lastFetchedUserId),
        profileError,
        propertyContextKey,
        refreshProfile,
        switchPropriedade
    }), [profile, currentPropriedade, allPropriedades, isAdmin, isLoadingProfile, profileError, user?.id, lastFetchedUserId, propertyContextKey, refreshProfile, switchPropriedade]);

    return (
        <AuthProfileContext.Provider value={value}>
            {children}
        </AuthProfileContext.Provider>
    );
}

export function useAuthProfile() {
    const context = useContext(AuthProfileContext);
    if (context === undefined) {
        throw new Error('useAuthProfile must be used within an AuthProfileProvider');
    }
    return context;
}

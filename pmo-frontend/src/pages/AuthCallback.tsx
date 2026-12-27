import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck, Loader2, AlertCircle, ArrowRight } from 'lucide-react';
import { goApiUrl } from '../services/goApiClient';
import { supabase } from '../supabaseClient';
import { clsx } from 'clsx';

// Destinos que o link do WhatsApp pode abrir depois do login. Lista fechada:
// aceitar qualquer caminho viraria redirecionamento aberto.
const DESTINOS_PERMITIDOS = ['/caderno', '/financeiro', '/dashboard', '/mapa'];

// Sem destino é o link do fim do cadastro, que promete o mapa. A raiz não serve:
// "/" leva à página de divulgação, mesmo com a pessoa já dentro da conta.
export function destinoSeguro(next: string | null): string {
    if (!next) return '/mapa';
    return DESTINOS_PERMITIDOS.includes(next) ? next : '/dashboard';
}

const AuthCallback: React.FC = () => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    
    const [code, setCode] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const urlCode = searchParams.get('code');
        if (!urlCode) {
            setError("Nenhum código de acesso fornecido na URL.");
        } else {
            setCode(urlCode);
        }
    }, [searchParams]);

    const handleLogin = async () => {
        if (!code) return;
        
        setIsLoading(true);
        setError(null);

        try {
            // Chamada ao backend para trocar o código opaco por uma sessão
            const response = await fetch(goApiUrl('/api/v1/auth/exchange'), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ code }),
            });

            let data;
            try {
                data = await response.json();
            } catch (e) {
                throw new Error("Erro de comunicação com o servidor.");
            }

            if (!response.ok) {
                // Rate limit, expirado ou falha
                throw new Error(data.error || "Código inválido ou expirado.");
            }

            // Backend retornou os tokens com sucesso
            const { access_token, refresh_token } = data;
            
            if (!access_token || !refresh_token) {
                throw new Error("Resposta inválida do servidor.");
            }

            // Injeta a sessão no cliente Supabase
            const { error: sessionError } = await supabase.auth.setSession({
                access_token,
                refresh_token
            });

            if (sessionError) {
                throw sessionError;
            }

            // Recarga completa em vez de navigate(): o AuthContext relê a sessão
            // recém-gravada ao subir, sem corrida com o RouteGuard, e o código
            // sai do histórico (replace).
            window.location.replace(destinoSeguro(searchParams.get('next')));

        } catch (err: any) {
            console.error("Erro na autenticação:", err);
            // Distingue erros de rede (fetch falhou) de erros da API (4xx/5xx)
            if (err instanceof TypeError) {
                setError("Falha de conexão. Verifique sua internet e tente novamente.");
            } else {
                setError(err.message || "Ocorreu um erro ao tentar acessar.");
            }
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
            <div className="max-w-md w-full bg-white rounded-2xl border border-stone-200 overflow-hidden">
                <div className="bg-emerald-700 p-6 text-center">
                    <div className="w-14 h-14 bg-white/15 rounded-2xl flex items-center justify-center mx-auto mb-3">
                        <ShieldCheck className="w-7 h-7 text-white" />
                    </div>
                    <h1 className="font-outfit text-2xl font-bold text-white">Acesso Seguro</h1>
                    <p className="text-emerald-100 mt-1 text-sm">
                        Manejo Orgânico App
                    </p>
                </div>

                <div className="p-6 sm:p-8 text-center">
                    {error ? (
                        <div className="flex flex-col items-center">
                            <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center mb-4">
                                <AlertCircle className="w-6 h-6 text-red-600" />
                            </div>
                            <h2 className="font-outfit text-lg font-bold text-stone-900 mb-2">Não foi possível entrar</h2>
                            <p className="text-sm text-stone-600 mb-6">{error}</p>
                            
                            <div className="bg-stone-50 p-4 rounded-xl border border-stone-200 text-sm text-stone-700 w-full text-left">
                                <p className="font-semibold text-stone-900 mb-1">Como resolver?</p>
                                <p>Cada link funciona uma vez só, por 10 minutos. Para receber outro, mande <strong>"quero o link do mapa"</strong> para o bot no WhatsApp.</p>
                            </div>
                            
                            <button 
                                onClick={() => navigate('/login')}
                                className="mt-5 min-h-11 px-4 text-sm text-emerald-700 font-semibold hover:text-emerald-800 transition-colors"
                            >
                                Voltar para o início
                            </button>
                        </div>
                    ) : (
                        <div className="flex flex-col items-center">
                            <h2 className="font-outfit text-xl font-bold text-stone-900 mb-2">Quase lá!</h2>
                            <p className="text-sm text-stone-600 mb-6">
                                Clique no botão abaixo para confirmar seu acesso. Isso garante que você está navegando de forma segura.
                            </p>
                            
                            <button
                                onClick={handleLogin}
                                disabled={isLoading || !code}
                                className={clsx(
                                    "w-full min-h-12 px-6 rounded-lg text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors",
                                    isLoading || !code
                                        ? "bg-stone-400 cursor-not-allowed"
                                        : "bg-emerald-700 hover:bg-emerald-800"
                                )}
                            >
                                {isLoading ? (
                                    <>
                                        <Loader2 className="w-5 h-5 animate-spin" />
                                        <span>Autenticando...</span>
                                    </>
                                ) : (
                                    <>
                                        <span>Entrar no App</span>
                                        <ArrowRight className="w-5 h-5" />
                                    </>
                                )}
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default AuthCallback;

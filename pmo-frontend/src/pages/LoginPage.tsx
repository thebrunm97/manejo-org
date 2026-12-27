import React, { useState, FormEvent } from 'react';
import {
    Mail,
    Lock,
    Chrome,
    Facebook,
    FlaskConical,
    Loader2,
    AlertCircle,
    Eye,
    EyeOff
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAppNavigation } from '../hooks/navigation/useAppNavigation';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { toast } from 'react-toastify';

const LoginPage: React.FC = () => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const { login, loginWithGoogle, loginWithFacebook } = useAuth();
    const { goHome, goToSignUp, goToLab } = useAppNavigation();
    const { t } = useTranslation('auth');

    const handleLogin = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setLoading(true);
        setError('');
        try {
            await login(email, password);
            goHome();
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : t('login.error');
            setError(message);
            setLoading(false);
        }
    };

    const handleSocialLogin = async (provider: 'google' | 'facebook') => {
        try {
            setError('');
            if (provider === 'google') await loginWithGoogle();
            if (provider === 'facebook') await loginWithFacebook();
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : `Falha ao fazer login com ${provider}.`;
            setError(message);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 flex">
            {/* Lado Esquerdo - Imagem Decorativa */}
            <div className="hidden lg:flex lg:w-[45%] relative bg-emerald-950 overflow-hidden">
                <img
                    src="https://images.unsplash.com/photo-1500937386664-56d1dfef3854?q=80&w=2561&auto=format&fit=crop"
                    alt="Manejo Orgânico"
                    className="absolute inset-0 w-full h-full object-cover opacity-75 mix-blend-overlay"
                />
                <div className="absolute inset-0 bg-emerald-950/75 mix-blend-multiply" />
                <div className="absolute inset-0 bg-gradient-to-t from-emerald-950 via-emerald-950/50 to-transparent" />
                
                <div className="relative z-10 flex flex-col justify-between p-12 h-full text-white">
                    <div className="w-14 h-14 bg-white rounded-2xl flex items-center justify-center text-emerald-800 font-outfit font-bold text-xl">
                        MO
                    </div>
                    
                    <div className="mb-12">
                        <h2 className="font-outfit text-4xl xl:text-5xl font-bold mb-5 tracking-tight leading-tight">
                            A sabedoria da terra<br/>na palma da mão.
                        </h2>
                        <p className="text-base text-white/85 max-w-md font-medium leading-relaxed">
                            Gerencie sua certificação, safras e equipe em um único ambiente digital focado em agricultura orgânica.
                        </p>
                    </div>
                </div>
            </div>

            {/* Lado Direito - Formulário */}
            <div className="w-full lg:w-[55%] flex flex-col justify-center items-center p-6 sm:p-12 relative overflow-y-auto">
                {/* Mobile Header / Logo */}
                <div className="lg:hidden absolute top-6 left-6">
                    <div className="w-11 h-11 bg-emerald-700 rounded-xl flex items-center justify-center text-white font-outfit font-bold text-lg">
                        MO
                    </div>
                </div>

                {/* Top Controls */}
                <div className="absolute top-6 right-6 flex items-center gap-4">
                    <LanguageSwitcher />
                </div>

                <div className="w-full max-w-[420px] mt-14 lg:mt-0 bg-white rounded-2xl border border-stone-200 p-6 sm:p-8">
                    <div className="mb-7 text-center lg:text-left">
                        <h1 className="font-outfit text-3xl font-bold text-stone-900 tracking-tight mb-2">{t('login.title')}</h1>
                        <p className="text-sm text-stone-600">Acesse sua gestão agrícola inteligente</p>
                    </div>

                    <form onSubmit={handleLogin} className="space-y-4">
                        {/* Email Field */}
                        <div className="space-y-1.5">
                            <label className="text-sm font-semibold text-stone-700">E-mail</label>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 group-focus-within:text-emerald-700 transition-colors">
                                    <Mail size={18} />
                                </div>
                                <input
                                    required
                                    type="email"
                                    id="email"
                                    name="email"
                                    placeholder="seu@email.com"
                                    autoComplete="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="block w-full min-h-11 pl-10 pr-4 py-2.5 bg-white border border-stone-300 rounded-xl text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors text-sm"
                                />
                            </div>
                        </div>

                        {/* Password Field */}
                        <div className="space-y-1.5">
                            <label className="text-sm font-semibold text-stone-700">{t('login.passwordLabel')}</label>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 group-focus-within:text-emerald-700 transition-colors">
                                    <Lock size={18} />
                                </div>
                                <input
                                    required
                                    type={showPassword ? "text" : "password"}
                                    id="password"
                                    name="password"
                                    placeholder="••••••••"
                                    autoComplete="current-password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    className="block w-full min-h-11 pl-10 pr-12 py-2.5 bg-white border border-stone-300 rounded-xl text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors text-sm"
                                />
                                <button
                                    type="button"
                                    aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                                    title={showPassword ? "Ocultar senha" : "Mostrar senha"}
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-stone-400 hover:text-stone-700 transition-colors"
                                >
                                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                                </button>
                            </div>
                        </div>

                        {/* Options Row */}
                        <div className="flex items-center justify-between pt-1 pb-2">
                            <label className="flex items-center gap-2 cursor-pointer group">
                                <div className="relative flex items-center">
                                    <input
                                        type="checkbox"
                                        className="peer h-4 w-4 appearance-none rounded border border-stone-300 bg-white checked:bg-emerald-700 checked:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 transition-all cursor-pointer"
                                    />
                                    <CheckCircle className="absolute inset-0 h-4 w-4 text-white p-0.5 opacity-0 peer-checked:opacity-100 transition-opacity pointer-events-none" />
                                </div>
                                <span className="text-sm font-medium text-stone-600 group-hover:text-stone-900 transition-colors">Lembrar-me</span>
                            </label>
                            <button 
                                type="button" 
                                onClick={() => toast.info('Caso tenha esquecido sua senha, contate o suporte da sua cooperativa.')}
                                className="text-sm font-semibold text-emerald-700 hover:text-emerald-800 transition-colors"
                            >
                                Esqueceu a senha?
                            </button>
                        </div>

                        {error && (
                            <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3 text-red-700 text-sm">
                                <AlertCircle size={18} className="shrink-0 mt-0.5" />
                                <span className="font-medium">{error}</span>
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full flex items-center justify-center min-h-11 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-70 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-lg transition-colors"
                        >
                            {loading ? <Loader2 className="animate-spin" size={20} /> : t('login.submit')}
                        </button>

                        <div className="flex items-center gap-3 my-5">
                            <div className="h-[1px] flex-1 bg-stone-200" />
                            <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider whitespace-nowrap">ou continue com</span>
                            <div className="h-[1px] flex-1 bg-stone-200" />
                        </div>

                        {/* Social Login Buttons */}
                        <div className="grid grid-cols-2 gap-3">
                            <button
                                type="button"
                                onClick={() => handleSocialLogin('google')}
                                className="flex items-center justify-center gap-2 min-h-11 bg-white hover:bg-stone-100 border border-stone-300 rounded-lg text-sm font-semibold text-stone-800 transition-colors"
                            >
                                <Chrome size={17} className="text-red-500" />
                                Google
                            </button>
                            <button
                                type="button"
                                onClick={() => handleSocialLogin('facebook')}
                                className="flex items-center justify-center gap-2 min-h-11 bg-white hover:bg-stone-100 border border-stone-300 rounded-lg text-sm font-semibold text-stone-800 transition-colors"
                            >
                                <Facebook size={17} className="text-blue-600" />
                                Facebook
                            </button>
                        </div>

                        {/* Registration Link */}
                        <div className="pt-4 text-center">
                            <p className="text-sm text-stone-600">
                                Não tem uma conta?{' '}
                                <button
                                    type="button"
                                    onClick={goToSignUp}
                                    className="text-emerald-700 font-semibold hover:text-emerald-800 transition-colors underline underline-offset-4"
                                >
                                    Cadastre-se grátis
                                </button>
                            </p>
                        </div>
                    </form>
                </div>

                {/* Footer */}
                <footer className="mt-8 text-center">
                    <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                        {import.meta.env.VITE_APP_NAME} © {new Date().getFullYear()}
                    </p>
                </footer>

                {/* Lab Button (Secret Access) */}
                <div className="fixed bottom-6 right-6 z-10">
                    <button
                        onClick={goToLab}
                        title="Design Lab"
                        className="p-3 bg-white hover:bg-stone-100 text-stone-500 hover:text-emerald-700 border border-stone-200 rounded-full transition-colors"
                    >
                        <FlaskConical size={20} />
                    </button>
                </div>
            </div>
        </div>
    );
};

// Simple helper icon for the checkbox
const CheckCircle: React.FC<{ className?: string }> = ({ className }) => (
    <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
    >
        <polyline points="20 6 9 17 4 12"></polyline>
    </svg>
);

export default LoginPage;
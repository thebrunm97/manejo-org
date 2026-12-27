import { diaLocal } from '../utils/datas';
import React, { useState, FormEvent, ChangeEvent } from 'react';
import {
    User,
    Mail,
    Lock,
    Calendar,
    Briefcase,
    Loader2,
    AlertCircle,
    ChevronDown,
    Eye,
    EyeOff
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAppNavigation } from '../hooks/navigation/useAppNavigation';
import { toast } from 'react-toastify';

const SignUpPage: React.FC = () => {
    const [gender, setGender] = useState('');
    const [birthDate, setBirthDate] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [fullName, setFullName] = useState('');
    const [profession, setProfession] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const { signUp } = useAuth();
    const { goToLogin } = useAppNavigation();

    const handleSignUp = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (password.length < 6 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
            setError('A senha deve ter no mínimo 6 caracteres, com letra minúscula, maiúscula e número.');
            return;
        }
        setLoading(true);
        setError('');

        const profileData = {
            full_name: fullName,
            profession: profession,
            gender: gender,
            birth_date: birthDate,
        };

        try {
            await signUp(email, password, profileData);
            toast.success('Cadastro realizado! Um link de confirmação foi enviado para o seu e-mail.');
            goToLogin();
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Falha ao realizar o cadastro.';
            setError(message);
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 flex flex-row-reverse">
            {/* Lado Direito - Imagem Decorativa */}
            <div className="hidden lg:flex lg:w-[45%] relative bg-emerald-950 overflow-hidden">
                {/* Imagem de Satélite / Plantio */}
                <img
                    src="https://images.unsplash.com/photo-1605000797499-95a51c5269ae?q=80&w=2000&auto=format&fit=crop"
                    alt="Lavouras Orgânicas"
                    className="absolute inset-0 w-full h-full object-cover opacity-75 mix-blend-overlay"
                />
                <div className="absolute inset-0 bg-emerald-950/75 mix-blend-multiply" />
                <div className="absolute inset-0 bg-gradient-to-t from-emerald-950 via-emerald-950/50 to-transparent" />
                
                <div className="relative z-10 flex flex-col justify-between p-12 h-full text-white">
                    <div className="flex justify-end">
                        <div className="w-14 h-14 bg-white rounded-2xl flex items-center justify-center text-emerald-800 font-outfit font-bold text-xl">
                            MO
                        </div>
                    </div>
                    
                    <div className="mb-12">
                        <h2 className="font-outfit text-4xl xl:text-5xl font-bold mb-5 tracking-tight leading-tight">
                            Junte-se à revolução<br/>agrícola.
                        </h2>
                        <p className="text-base text-white/85 max-w-md font-medium leading-relaxed">
                            Conecte sua propriedade aos princípios sintrópicos e ganhe eficiência no seu plano de manejo orgânico.
                        </p>
                    </div>
                </div>
            </div>

            {/* Lado Esquerdo - Formulário */}
            <div className="w-full lg:w-[55%] flex flex-col justify-center items-center p-6 sm:p-12 relative overflow-y-auto">
                {/* Mobile Header / Logo */}
                <div className="lg:hidden absolute top-6 left-6">
                    <div className="w-11 h-11 bg-emerald-700 rounded-xl flex items-center justify-center text-white font-outfit font-bold text-lg">
                        MO
                    </div>
                </div>

                <div className="w-full max-w-[500px] mt-14 lg:mt-0 bg-white rounded-2xl border border-stone-200 p-6 sm:p-8">
                    <div className="mb-7 text-center lg:text-left">
                        <h1 className="font-outfit text-3xl font-bold text-stone-900 tracking-tight mb-2">Cadastre-se</h1>
                        <p className="text-sm text-stone-600">Crie sua conta e comece a gerenciar hoje mesmo.</p>
                    </div>
                    
                    <form onSubmit={handleSignUp} className="space-y-5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {/* Full Name */}
                            <div className="sm:col-span-2 space-y-1.5">
                                <label className="text-sm font-semibold text-stone-700">Nome Completo</label>
                                <div className="relative group">
                                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 group-focus-within:text-emerald-700 transition-colors">
                                        <User size={18} />
                                    </div>
                                    <input
                                        required
                                        type="text"
                                        id="fullName"
                                        placeholder="Ex: João da Silva"
                                        autoFocus
                                        value={fullName}
                                        onChange={(e: ChangeEvent<HTMLInputElement>) => setFullName(e.target.value)}
                                        className="block w-full min-h-11 pl-10 pr-4 py-2.5 bg-white border border-stone-300 rounded-xl text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors text-sm"
                                    />
                                </div>
                            </div>

                            {/* Birth Date */}
                            <div className="space-y-1.5">
                                <label className="text-sm font-semibold text-stone-700">Data de Nasc.</label>
                                <div className="relative group">
                                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 group-focus-within:text-emerald-700 transition-colors">
                                        <Calendar size={18} />
                                    </div>
                                    <input
                                        required
                                        type="date"
                                        id="birthDate"
                                        max={diaLocal()}
                                        value={birthDate}
                                        onChange={(e: ChangeEvent<HTMLInputElement>) => setBirthDate(e.target.value)}
                                        className="block w-full min-h-11 pl-10 pr-4 py-2.5 bg-white border border-stone-300 rounded-xl text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors text-sm"
                                    />
                                </div>
                            </div>

                            {/* Gender Select */}
                            <div className="space-y-1.5">
                                <label className="text-sm font-semibold text-stone-700">Gênero</label>
                                <div className="relative group">
                                    <select
                                        required
                                        id="gender"
                                        aria-label="Gênero"
                                        value={gender}
                                        onChange={(e: ChangeEvent<HTMLSelectElement>) => setGender(e.target.value)}
                                        className="block w-full min-h-11 pl-4 pr-10 py-2.5 bg-white border border-stone-300 rounded-xl text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors text-sm appearance-none cursor-pointer"
                                    >
                                        <option value="" disabled>Selecione</option>
                                        <option value="feminino">Feminino</option>
                                        <option value="masculino">Masculino</option>
                                        <option value="nao_binario">Não-binário</option>
                                        <option value="outro">Outro</option>
                                        <option value="nao_informar">Prefiro não informar</option>
                                    </select>
                                    <div className="absolute inset-y-0 right-0 pr-3.5 flex items-center pointer-events-none text-stone-400 group-focus-within:text-emerald-700 transition-colors">
                                        <ChevronDown size={18} />
                                    </div>
                                </div>
                            </div>

                            {/* Profession Select */}
                            <div className="sm:col-span-2 space-y-1.5">
                                <label className="text-sm font-semibold text-stone-700">Profissão / Área de Atuação</label>
                                <div className="relative group">
                                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 group-focus-within:text-emerald-700 transition-colors">
                                        <Briefcase size={18} />
                                    </div>
                                    <select
                                        required
                                        id="profession"
                                        value={profession}
                                        onChange={(e: ChangeEvent<HTMLSelectElement>) => setProfession(e.target.value)}
                                        className="block w-full min-h-11 pl-10 pr-10 py-2.5 bg-white border border-stone-300 rounded-xl text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors text-sm appearance-none cursor-pointer"
                                    >
                                        <option value="" disabled>Selecione sua área</option>
                                        <option value="agricultor">Agricultor(a)</option>
                                        <option value="agronomo">Engenheiro(a) Agrônomo(a)</option>
                                        <option value="tecnico">Técnico(a) Agrícola</option>
                                        <option value="estudante">Estudante</option>
                                        <option value="consultor">Consultor(a)</option>
                                        <option value="outro">Outro</option>
                                    </select>
                                    <div className="absolute inset-y-0 right-0 pr-3.5 flex items-center pointer-events-none text-stone-400 group-focus-within:text-emerald-700 transition-colors">
                                        <ChevronDown size={18} />
                                    </div>
                                </div>
                            </div>

                            {/* Email Field */}
                            <div className="sm:col-span-2 space-y-1.5">
                                <label className="text-sm font-semibold text-stone-700">E-mail</label>
                                <div className="relative group">
                                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 group-focus-within:text-emerald-700 transition-colors">
                                        <Mail size={18} />
                                    </div>
                                    <input
                                        required
                                        type="email"
                                        id="email"
                                        placeholder="seu@email.com"
                                        autoComplete="email"
                                        value={email}
                                        onChange={(e: ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
                                        className="block w-full min-h-11 pl-10 pr-4 py-2.5 bg-white border border-stone-300 rounded-xl text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors text-sm"
                                    />
                                </div>
                            </div>

                            {/* Password Field */}
                            <div className="sm:col-span-2 space-y-1.5">
                                <label className="text-sm font-semibold text-stone-700">Senha</label>
                                <div className="relative group">
                                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400 group-focus-within:text-emerald-700 transition-colors">
                                        <Lock size={18} />
                                    </div>
                                    <input
                                        required
                                        type={showPassword ? "text" : "password"}
                                        id="password"
                                        placeholder="Mín. 6 caracteres, com maiúscula, minúscula e número"
                                        autoComplete="new-password"
                                        value={password}
                                        onChange={(e: ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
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
                            {loading ? <Loader2 className="animate-spin" size={20} /> : 'Cadastrar'}
                        </button>

                        <p className="text-xs text-stone-500 text-center leading-relaxed">
                            Ao cadastrar, você concorda com os{' '}
                            <a href="/termos" target="_blank" rel="noopener noreferrer" className="underline text-emerald-700">Termos de Uso</a>{' '}
                            e a{' '}
                            <a href="/privacidade" target="_blank" rel="noopener noreferrer" className="underline text-emerald-700">Política de Privacidade</a>.
                        </p>

                        {/* Login Link */}
                        <div className="pt-3 text-center">
                            <p className="text-sm text-stone-600">
                                Já tem uma conta?{' '}
                                <button
                                    type="button"
                                    onClick={goToLogin}
                                    className="text-emerald-700 font-semibold hover:text-emerald-800 transition-colors underline underline-offset-4"
                                >
                                    Faça o login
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
            </div>
        </div>
    );
};

export default SignUpPage;

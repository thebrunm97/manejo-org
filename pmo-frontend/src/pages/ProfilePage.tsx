import React, { useState, useEffect, useRef } from 'react';
import { User, Mail, Phone, Shield, MessageCircle, Save, Camera, Lock, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchUserProfile, updateUserProfile, uploadAvatar, obterUrlAssinadaAvatar } from '../services/profileService';
import { formatarTelefone } from '../utils/masks';
import WhatsappConnectDialog from '../components/Dashboard/WhatsappConnectDialog';
import { useAppNavigation } from '../hooks/navigation/useAppNavigation';
import { toast } from 'react-toastify';
import type { PreferenciaResposta } from '../domain/pmo/pmoTypes';
import { emailVisivel } from '../utils/emailTecnico';
import { ProductTour } from '../components/Common/ProductTour';

const RESPOSTAS = [
    { valor: 'texto', nome: 'Só texto', explicacao: 'Gasta menos internet' },
    { valor: 'audio', nome: 'Texto e áudio', explicacao: 'O áudio vem junto com o texto' }
] as const;

const ProfilePage: React.FC = () => {
    const { user } = useAuth();
    const { navigateTo } = useAppNavigation();

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [uploadingAvatar, setUploadingAvatar] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [formData, setFormData] = useState({
        nome: '',
        telefone: '',
        role: 'user',
        email: emailVisivel(user?.email),
        avatar_url: '',
        preferencia_resposta: 'texto' as PreferenciaResposta
    });
    const nomeSalvo = useRef('');
    const formatoSalvo = useRef<PreferenciaResposta>('texto');
    const [conectando, setConectando] = useState(false);
    const [avatarSrc, setAvatarSrc] = useState<string | null>(null);

    useEffect(() => {
        const loadProfile = async () => {
            if (!user?.id) return;

            try {
                const result = await fetchUserProfile(user.id);
                if (result.success && result.data) {
                    // Quem nunca escolheu recebe só texto (o padrão do bot).
                    formatoSalvo.current = result.data.preferencia_resposta === 'audio' ? 'audio' : 'texto';
                    nomeSalvo.current = result.data?.nome || '';
                    setFormData(prev => ({
                        ...prev,
                        nome: nomeSalvo.current,
                        telefone: result.data?.telefone || '',
                        role: (result.data as any).role || 'user',
                        avatar_url: result.data?.avatar_url || '',
                        preferencia_resposta: formatoSalvo.current
                    }));
                }
            } catch (error) {
                console.error('Erro ao carregar perfil:', error);
                toast.error('Erro ao carregar dados do perfil');
            } finally {
                setLoading(false);
            }
        };

        loadProfile();
    }, [user?.id]);

    useEffect(() => {
        let active = true;
        setAvatarSrc(null);
        obterUrlAssinadaAvatar(formData.avatar_url).then(src => {
            if (active) setAvatarSrc(src);
        });
        return () => {
            active = false;
        };
    }, [formData.avatar_url]);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    // Só o número: o que a pessoa já digitou e não salvou fica como está.
    const recarregarTelefone = async () => {
        if (!user?.id) return;
        const result = await fetchUserProfile(user.id);
        if (result.success && result.data) {
            const telefone = result.data.telefone || '';
            setFormData(prev => ({ ...prev, telefone }));
        }
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user?.id) return;

        const formatoMudou = formData.preferencia_resposta !== formatoSalvo.current;

        setSaving(true);
        try {
            const result = await updateUserProfile(user.id, {
                nome: formData.nome,
                avatar_url: formData.avatar_url,
                ...(formatoMudou && { preferencia_resposta: formData.preferencia_resposta })
            });

            if (result.success) {
                nomeSalvo.current = formData.nome;
                formatoSalvo.current = formData.preferencia_resposta;
                toast.success('Perfil atualizado com sucesso!');
            } else {
                toast.error(result.error || 'Erro ao atualizar perfil');
            }
        } catch (error) {
            toast.error('Ocorreu um erro ao salvar as alterações');
        } finally {
            setSaving(false);
        }
    };

    const handleAvatarClick = () => {
        fileInputRef.current?.click();
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!e.target.files || e.target.files.length === 0 || !user?.id) return;

        const file = e.target.files[0];

        if (!file.type.startsWith('image/')) {
            toast.warning('Por favor, selecione uma imagem válida (JPG, PNG).');
            return;
        }

        if (file.size > 2 * 1024 * 1024) {
            toast.warning('A imagem deve ter no máximo 2MB.');
            return;
        }

        setUploadingAvatar(true);
        try {
            const result = await uploadAvatar(user.id, file);
            if (result.success && result.data) {
                setFormData(prev => ({ ...prev, avatar_url: result.data! }));
                await updateUserProfile(user.id, { avatar_url: result.data });
                toast.success('Foto de perfil atualizada!');
            } else {
                toast.error(result.error || 'Erro ao fazer upload da imagem.');
            }
        } catch (error) {
            toast.error('Erro inesperado ao fazer upload.');
        } finally {
            setUploadingAvatar(false);
            if (fileInputRef.current) {
                fileInputRef.current.value = '';
            }
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-[60vh]">
                <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-emerald-700"></div>
            </div>
        );
    }

    const emailExibido = emailVisivel(user?.email);
    const temAlteracoes =
        formData.nome !== nomeSalvo.current ||
        formData.preferencia_resposta !== formatoSalvo.current;

    return (
        <div className="max-w-5xl mx-auto pb-12 space-y-6">
            <ProductTour tela="perfil" />

            {/* Cabeçalho */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                    <button
                        type="button"
                        onClick={() => navigateTo('home' as any)}
                        aria-label="Voltar para o início"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 transition-colors"
                    >
                        <ArrowLeft size={20} />
                    </button>
                    <div>
                        <h1 className="font-outfit text-2xl sm:text-3xl font-bold text-stone-900 tracking-tight">Meu Perfil</h1>
                        <p className="text-sm text-stone-600">Gerencie suas informações e preferências de conta</p>
                    </div>
                </div>

                <div className="inline-flex items-center gap-2 self-start sm:self-auto px-3.5 py-1.5 rounded-full border text-xs font-semibold bg-white border-stone-200 text-stone-700">
                    <span className={`h-2 w-2 rounded-full ${formData.telefone ? 'bg-emerald-600' : 'bg-amber-500'}`} />
                    {formData.telefone ? 'WhatsApp conectado' : 'WhatsApp não conectado'}
                </div>
            </div>

            {/* Faixa de identidade horizontal — elimina o vazio lateral da coluna antiga */}
            <section className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
                <div className="h-2 bg-emerald-700/15" />
                <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
                    <div className="flex items-center gap-4 sm:gap-5 min-w-0">
                        <div className="relative shrink-0">
                            <input
                                type="file"
                                ref={fileInputRef}
                                className="hidden"
                                accept="image/*"
                                onChange={handleFileChange}
                            />
                            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full border-4 border-stone-100 bg-stone-100 flex items-center justify-center overflow-hidden relative">
                                {avatarSrc ? (
                                    <img src={avatarSrc} alt="Avatar do Fazendeiro" className="w-full h-full object-cover" />
                                ) : (
                                    <User size={44} className="text-stone-300" />
                                )}
                                {uploadingAvatar && (
                                    <div className="absolute inset-0 bg-stone-900/30 flex items-center justify-center backdrop-blur-xs z-10">
                                        <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-white"></div>
                                    </div>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={handleAvatarClick}
                                disabled={uploadingAvatar}
                                className="absolute -bottom-0.5 -right-0.5 flex h-9 w-9 items-center justify-center bg-emerald-700 text-white rounded-full border-2 border-white hover:bg-emerald-800 transition-colors z-20 disabled:opacity-50"
                                aria-label="Alterar foto de perfil"
                            >
                                <Camera size={15} />
                            </button>
                        </div>

                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2.5">
                                <h2 className="font-outfit text-xl sm:text-2xl font-bold text-stone-900 truncate">
                                    {formData.nome || 'Usuário'}
                                </h2>
                                <span className="inline-flex items-center gap-1.5 px-3 py-0.5 bg-emerald-50 text-emerald-800 rounded-full text-xs font-semibold border border-emerald-200">
                                    <Shield size={12} />
                                    {formData.role === 'admin' ? 'Administrador' : 'Produtor'}
                                </span>
                            </div>
                            <p className="text-sm text-stone-600 truncate mt-0.5">
                                {emailExibido || 'Conta criada pelo WhatsApp'}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-start gap-3 rounded-xl bg-stone-50 border border-stone-200/80 px-4 py-3 md:max-w-xs shrink-0">
                        <Lock size={16} className="text-emerald-700 shrink-0 mt-0.5" />
                        <div>
                            <p className="font-outfit text-xs font-bold text-stone-900">Segurança da Conta</p>
                            <p className="text-xs text-stone-600 leading-relaxed mt-0.5">
                                Protegida pelo Supabase Auth. O tipo de conta é definido no cadastro.
                            </p>
                        </div>
                    </div>
                </div>
            </section>

            {/* Formulário em 2 colunas simétricas com mesma altura */}
            <form onSubmit={handleSave} className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                    {/* Coluna 1: Dados da conta */}
                    <section className="lg:col-span-6 bg-white rounded-2xl border border-stone-200 flex flex-col overflow-hidden">
                        <div className="px-6 py-4 border-b border-stone-100">
                            <h3 className="font-outfit text-base font-bold text-stone-900 flex items-center gap-2">
                                <User size={16} className="text-emerald-700" />
                                Dados da Conta
                            </h3>
                            <p className="text-xs text-stone-500 mt-0.5">Identificação usada no aplicativo e nos relatórios.</p>
                        </div>

                        <div className="p-6 space-y-5 flex-1">
                            {/* Nome Completo */}
                            <div className="space-y-1.5">
                                <label htmlFor="nome" className="text-sm font-semibold text-stone-700 flex items-center gap-2">
                                    <User size={15} className="text-stone-400" />
                                    Nome Completo
                                </label>
                                <input
                                    type="text"
                                    id="nome"
                                    name="nome"
                                    value={formData.nome}
                                    onChange={handleChange}
                                    placeholder="Seu nome completo"
                                    className="w-full min-h-11 px-4 py-2.5 rounded-xl border border-stone-300 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors bg-white"
                                />
                            </div>

                            {/* E-Mail (somente leitura) */}
                            <div className="space-y-1.5">
                                <label htmlFor="email" className="text-sm font-semibold text-stone-700 flex items-center gap-2">
                                    <Mail size={15} className="text-stone-400" />
                                    E-Mail
                                </label>
                                <div className="relative">
                                    <input
                                        type="email"
                                        id="email"
                                        value={formData.email}
                                        placeholder="Conta criada pelo WhatsApp, sem e-mail"
                                        readOnly
                                        className="w-full min-h-11 pl-4 pr-10 py-2.5 rounded-xl border border-stone-200 bg-stone-100 text-sm text-stone-600 cursor-not-allowed"
                                    />
                                    <div className="absolute right-3.5 top-1/2 -translate-y-1/2">
                                        <Lock size={14} className="text-stone-400" />
                                    </div>
                                </div>
                                <p className="text-xs text-stone-500">E-mail gerido pelo fornecedor de login.</p>
                            </div>

                            {/* Nível de Acesso (somente leitura) */}
                            <div className="space-y-1.5">
                                <label htmlFor="nivel-acesso" className="text-sm font-semibold text-stone-700 flex items-center gap-2">
                                    <Shield size={15} className="text-stone-400" />
                                    Nível de Acesso
                                </label>
                                <input
                                    type="text"
                                    id="nivel-acesso"
                                    value={formData.role === 'admin' ? 'Administrador (Full Access)' : 'Produtor Orgânico'}
                                    readOnly
                                    className="w-full min-h-11 px-4 py-2.5 rounded-xl border border-stone-200 bg-stone-100 text-sm text-stone-600 cursor-not-allowed"
                                />
                            </div>
                        </div>
                    </section>

                    {/* Coluna 2: WhatsApp e preferências do assistente */}
                    <section className="lg:col-span-6 bg-white rounded-2xl border border-stone-200 flex flex-col overflow-hidden">
                        <div className="px-6 py-4 border-b border-stone-100">
                            <h3 className="font-outfit text-base font-bold text-stone-900 flex items-center gap-2">
                                <MessageCircle size={16} className="text-emerald-700" />
                                WhatsApp e Assistente
                            </h3>
                            <p className="text-xs text-stone-500 mt-0.5">Número vinculado ao bot e formato das respostas.</p>
                        </div>

                        <div className="p-6 space-y-5 flex-1 flex flex-col justify-between">
                            {/* WhatsApp: muda só pelo código enviado do próprio número */}
                            <div className="space-y-2">
                                <label htmlFor="telefone" className="text-sm font-semibold text-stone-700 flex items-center gap-2">
                                    <Phone size={15} className="text-stone-400" />
                                    WhatsApp
                                </label>
                                <div className="flex flex-col sm:flex-row gap-2">
                                    <input
                                        type="text"
                                        id="telefone"
                                        value={formatarTelefone(formData.telefone)}
                                        placeholder="Nenhum número conectado"
                                        readOnly
                                        className="w-full min-h-11 px-4 py-2.5 rounded-xl border border-stone-200 bg-stone-100 text-sm text-stone-600 cursor-not-allowed"
                                    />
                                    <button
                                        type="button"
                                        data-guia="perfil-whatsapp"
                                        onClick={() => setConectando(true)}
                                        className="min-h-11 shrink-0 px-4 rounded-xl border border-stone-300 bg-white text-sm text-stone-800 font-semibold hover:bg-stone-100 transition-colors"
                                    >
                                        {formData.telefone ? 'Trocar número' : 'Conectar'}
                                    </button>
                                </div>
                                <div className="bg-emerald-50/80 px-3.5 py-2.5 rounded-xl border border-emerald-200/70">
                                    <p className="text-xs text-emerald-900 leading-relaxed">
                                        <strong>Dica:</strong> É por este número que o bot reconhece você. Para trocar, gere um código aqui e envie pelo WhatsApp do número novo.
                                    </p>
                                </div>
                            </div>

                            {/* Como o bot responde */}
                            <fieldset className="space-y-2.5">
                                <legend className="text-sm font-semibold text-stone-700 flex items-center gap-2">
                                    <MessageCircle size={15} className="text-stone-400" />
                                    Respostas do bot no WhatsApp
                                </legend>
                                <div data-guia="perfil-respostas" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {RESPOSTAS.map(({ valor, nome, explicacao }) => (
                                        <label
                                            key={valor}
                                            className="flex items-start gap-3 min-h-11 px-4 py-3 rounded-xl border border-stone-200 cursor-pointer transition-colors hover:border-stone-400 has-[:checked]:border-emerald-700 has-[:checked]:bg-emerald-50"
                                        >
                                            <input
                                                type="radio"
                                                name="preferencia_resposta"
                                                value={valor}
                                                checked={formData.preferencia_resposta === valor}
                                                onChange={handleChange}
                                                className="mt-1 accent-emerald-700"
                                            />
                                            <span>
                                                <span className="block text-sm font-semibold text-stone-900">{nome}</span>
                                                <span className="block text-xs text-stone-600 mt-0.5">{explicacao}</span>
                                            </span>
                                        </label>
                                    ))}
                                </div>
                            </fieldset>
                        </div>
                    </section>
                </div>

                {/* Barra de ação final */}
                <div className="bg-white rounded-2xl border border-stone-200 px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-stone-600">
                        <CheckCircle2 size={15} className={temAlteracoes ? 'text-amber-600 shrink-0' : 'text-emerald-700 shrink-0'} />
                        <span>
                            {temAlteracoes
                                ? 'Você tem alterações não salvas no perfil.'
                                : 'Nome e formato das respostas ficam salvos após clicar em Salvar Alterações.'}
                        </span>
                    </div>
                    <button
                        type="submit"
                        data-guia="perfil-salvar"
                        disabled={saving}
                        className={`flex min-h-11 items-center justify-center gap-2 px-6 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${saving ? 'animate-pulse' : ''}`}
                    >
                        {saving ? (
                            <>Salvando...</>
                        ) : (
                            <>
                                <Save size={17} />
                                Salvar Alterações
                            </>
                        )}
                    </button>
                </div>
            </form>

            <WhatsappConnectDialog
                open={conectando}
                onClose={() => setConectando(false)}
                userId={user?.id || ''}
                onSuccess={recarregarTelefone}
            />
        </div>
    );
};

export default ProfilePage;

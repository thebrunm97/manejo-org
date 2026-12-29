/**
 * @file PmoFormPage.tsx
 * @description View component for PMO (Plano de ManejoOrg) form.
 * 
 * ✅ REFACTORED: Zero MUI. All visual elements use native HTML + Tailwind CSS.
 * All logic extracted to usePmoFormLogic hook.
 */

import React, { useState, useMemo, useEffect, useRef, ChangeEvent, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Printer, X, Loader2 } from 'lucide-react';
import { useIsMobile } from '../hooks/useIsMobile';

// Hook with all business logic
import EscolherVersaoDoPlano from '../components/PmoForm/EscolherVersaoDoPlano';
import { usePmoFormLogic } from '../hooks/pmo/usePmoFormLogic';

// Validation functions (still needed for section config)
import * as validations from '../validation/pmoValidation';

// Form Components
import DesktopStepper from '../components/PmoForm/DesktopStepper';
import StepperNavigation from '../components/PmoForm/StepperNavigation';
import MobileBottomNav from '../components/PmoForm/MobileBottomNav';
import SectionsModal from '../components/PmoForm/SectionsModal';
import { PMOFormData } from '../domain/pmo/pmoTypes';
import PmoParaImpressao from '../components/PmoForm/PmoParaImpressao';

// Section Components
import DiarioDeCampo from '../components/DiarioDeCampo';
import Secao1 from '../components/PmoForm/Secao1';
import Secao2 from '../components/PmoForm/Secao2';
import Secao3 from '../components/PmoForm/Secao3';
import Secao4 from '../components/PmoForm/Secao4';
import Secao5 from '../components/PmoForm/Secao5';
import Secao6 from '../components/PmoForm/Secao6';
import Secao7 from '../components/PmoForm/Secao7';
import Secao8 from '../components/PmoForm/Secao8';
import Secao9 from '../components/PmoForm/Secao9';
import Secao10 from '../components/PmoForm/Secao10';
import Secao11 from '../components/PmoForm/Secao11';
import Secao12 from '../components/PmoForm/Secao12';
import Secao13 from '../components/PmoForm/Secao13';
import Secao14 from '../components/PmoForm/Secao14';
import Secao15 from '../components/PmoForm/Secao15';
import Secao16 from '../components/PmoForm/Secao16';
import Secao17 from '../components/PmoForm/Secao17';
import Secao18 from '../components/PmoForm/Secao18';

// ==================================================================
// ||                         TYPES                                ||
// ==================================================================

interface FormSection {
    id: number;
    key: keyof PMOFormData;
    Component: React.FC<any>;
    validate: (data: any) => boolean | Record<string, string>;
    label: string;
}

// ==================================================================
// ||                     MAIN COMPONENT                           ||
// ==================================================================

const PmoFormPage: React.FC = () => {
    const navigate = useNavigate();
    const isMobile = useIsMobile();

    // ─────────────────────────────────────────────────────────────────
    // HOOK: All business logic comes from here
    // ─────────────────────────────────────────────────────────────────
    const {
        formData,
        nomeIdentificador,
        currentStep,
        totalSteps,
        isLoading,
        isSaving,
        isDirty,
        isEditMode,
        saveStatus,
        error,
        sectionStatus,
        editablePmoId,
        setNomeIdentificador,
        updateSection,
        goToStep,
        nextStep,
        prevStep,
        clearError,
        saveDraft,
        submitFinal,
        conflito,
        resolverConflito,
        adiarConflito
    } = usePmoFormLogic();

    // ─────────────────────────────────────────────────────────────────
    // LOCAL UI STATE (only visual, not business logic)
    // ─────────────────────────────────────────────────────────────────
    const [isSectionsModalOpen, setSectionsModalOpen] = useState(false);
    const [isConfirmExitOpen, setConfirmExitOpen] = useState(false);
    const [isPrintMode, setIsPrintMode] = useState(false);
    const [toastMsg, setToastMsg] = useState<string | null>(null);

    // Auto-show toast when saveStatus changes
    useEffect(() => {
        if (saveStatus) setToastMsg(saveStatus);
    }, [saveStatus]);

    // Conta o tempo do aviso, não do saveStatus: ele se limpa antes dos 4 s, o
    // que cancelava o relógio e deixava o aviso preso na tela.
    useEffect(() => {
        if (!toastMsg) return;
        const timer = setTimeout(() => setToastMsg(null), 4000);
        return () => clearTimeout(timer);
    }, [toastMsg]);

    // ─────────────────────────────────────────────────────────────────
    // SECTION CONFIG (static, memoized)
    // ─────────────────────────────────────────────────────────────────
    const formSections: FormSection[] = useMemo(() => [
        { id: 1, key: 'secao_1_descricao_propriedade', Component: Secao1, validate: validations.validateSecao1, label: 'Propriedade' },
        { id: 2, key: 'secao_2_atividades_produtivas_organicas', Component: Secao2, validate: validations.validateSecao2, label: 'Atividades Orgânicas' },
        { id: 3, key: 'secao_3_atividades_produtivas_nao_organicas', Component: Secao3, validate: validations.validateSecao3, label: 'Atividades Não-Orgânicas' },
        { id: 4, key: 'secao_4_animais_servico_subsistencia_companhia', Component: Secao4, validate: validations.validateSecao4, label: 'Outros Animais' },
        { id: 5, key: 'secao_5_producao_terceirizada', Component: Secao5, validate: validations.validateSecao5, label: 'Terceiros' },
        { id: 6, key: 'secao_6_aspectos_ambientais', Component: Secao6, validate: validations.validateSecao6, label: 'Ambiental' },
        { id: 7, key: 'secao_7_aspectos_sociais', Component: Secao7, validate: validations.validateSecao7, label: 'Social' },
        { id: 8, key: 'secao_8_insumos_equipamentos', Component: Secao8, validate: validations.validateSecao8, label: 'Insumos' },
        { id: 9, key: 'secao_9_propagacao_vegetal', Component: Secao9, validate: validations.validateSecao9, label: 'Propagação' },
        { id: 10, key: 'secao_10_fitossanidade', Component: Secao10, validate: validations.validateSecao10, label: 'Fitossanidade' },
        { id: 11, key: 'secao_11_colheita', Component: Secao11, validate: validations.validateSecao11, label: 'Colheita' },
        { id: 12, key: 'secao_12_pos_colheita', Component: Secao12, validate: validations.validateSecao12, label: 'Pós-Colheita' },
        { id: 13, key: 'secao_13_producao_animal', Component: Secao13, validate: validations.validateSecao13, label: 'Produção Animal' },
        { id: 14, key: 'secao_14_comercializacao', Component: Secao14, validate: validations.validateSecao14, label: 'Comércio' },
        { id: 15, key: 'secao_15_rastreabilidade', Component: Secao15, validate: validations.validateSecao15, label: 'Rastreio' },
        { id: 16, key: 'secao_16_sac', Component: Secao16, validate: validations.validateSecao16, label: 'SAC' },
        { id: 17, key: 'secao_17_opiniao', Component: Secao17, validate: validations.validateSecao17, label: 'Opinião' },
        { id: 18, key: 'secao_18_anexos', Component: Secao18, validate: validations.validateSecao18, label: 'Anexos' },
        { id: 19, key: 'id' as any, Component: DiarioDeCampo, validate: () => true, label: 'Caderno de Campo' }
    ], []);

    const currentSectionConfig = formSections.find(sec => sec.id === currentStep);

    // ─────────────────────────────────────────────────────────────────
    // UI HANDLERS (simple, no business logic)
    // ─────────────────────────────────────────────────────────────────
    const handleAttemptExit = () => {
        if (isDirty) { setConfirmExitOpen(true); } else { navigate('/dashboard'); }
    };

    const handleCancelExit = () => setConfirmExitOpen(false);

    // Os campos entregam o texto ao plano com um pequeno atraso, ou ao perder o
    // foco. No iPhone, tocar num botão não tira o foco do campo: sem isto, o
    // que foi digitado por último ficava fora do salvamento.
    const confirmarCampo = () => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    };
    const salvar = useRef({ saveDraft, submitFinal });
    useEffect(() => { salvar.current = { saveDraft, submitFinal }; });
    const depoisDeConfirmar = async (acao: keyof typeof salvar.current) => {
        confirmarCampo();
        await new Promise(resolve => setTimeout(resolve)); // o React aplica o texto novo
        return salvar.current[acao]();
    };
    const irPara = (acao: () => void) => () => { confirmarCampo(); acao(); };

    const handleSaveDraft = async () => {
        const result = await depoisDeConfirmar('saveDraft');
        if (result.success && result.pmoId) { /* Navigation handled by hook */ }
    };

    const handleSubmitFinal = async () => { await depoisDeConfirmar('submitFinal'); };

    const handleSaveAndExit = async () => {
        const result = await depoisDeConfirmar('saveDraft');
        setConfirmExitOpen(false);
        if (result.conflito) return; // falta escolher qual versão vale
        navigate('/dashboard');
    };

    // ─────────────────────────────────────────────────────────────────
    // RENDER: Print Mode
    // ─────────────────────────────────────────────────────────────────
    if (isPrintMode) {
        return <PmoParaImpressao dadosPmo={formData as any} pmoId={editablePmoId} nomePlano={nomeIdentificador} onClose={() => setIsPrintMode(false)} />;
    }

    // ─────────────────────────────────────────────────────────────────
    // RENDER: Loading State
    // ─────────────────────────────────────────────────────────────────
    if (isLoading) {
        return (
            <div className="flex justify-center items-center h-screen">
                <Loader2 size={32} className="animate-spin text-green-600" />
                <span className="ml-3 text-gray-500">Carregando...</span>
            </div>
        );
    }

    // Progress percentage for mobile
    const progressPct = totalSteps > 0 ? ((currentStep) / totalSteps) * 100 : 0;

    // ─────────────────────────────────────────────────────────────────
    // RENDER: Main Form
    // ─────────────────────────────────────────────────────────────────
    return (
        <div key={editablePmoId || 'new-pmo'} className="max-w-[1200px] mx-auto p-1 sm:p-2 md:p-3 pb-20 md:pb-3">
            {/* Header */}
            <div className="p-2 mb-3 flex flex-col md:flex-row items-start md:items-center gap-3">
                <button type="button" onClick={handleAttemptExit} className="text-slate-500 hover:text-slate-900 p-0 transition-colors">
                    <ArrowLeft size={24} />
                </button>
                <div className="flex-1">
                    <span className="text-xs uppercase font-bold text-slate-400 tracking-wider">Planejamento</span>
                    <h1 className="text-2xl md:text-3xl font-extrabold text-slate-800 tracking-tight">
                        {isEditMode ? 'Editando Plano' : 'Novo Plano'}
                    </h1>
                </div>
                <button
                    type="button"
                    onClick={() => setIsPrintMode(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-sm border border-gray-200 rounded-md text-slate-500 hover:border-gray-300 hover:bg-gray-50 transition-colors"
                >
                    <Printer size={16} />
                    Visualizar Impressão
                </button>
                <div className="w-full md:w-[350px]">
                    <label className="text-xs font-medium text-gray-600 mb-1 block">Identificação *</label>
                    <input
                        required
                        placeholder="Nome da Propriedade / Ano"
                        value={nomeIdentificador}
                        onChange={(e: ChangeEvent<HTMLInputElement>) => setNomeIdentificador(e.target.value)}
                        className="w-full border border-gray-300 rounded-md p-2.5 text-sm bg-white text-gray-900 shadow-sm focus:ring-1 focus:ring-green-500 focus:border-green-500"
                    />
                </div>
            </div>

            {/* Stepper */}
            <div className="w-full mb-4">
                {isMobile ? (
                    <div className="bg-white shadow-sm rounded-md p-2">
                        <div className="w-full bg-gray-200 rounded-full h-2">
                            <div
                                className="bg-green-600 h-2 rounded-full transition-all duration-300"
                                style={{ width: `${progressPct}%` }}
                            />
                        </div>
                        <p className="text-xs text-gray-500 text-center mt-1">Seção {currentStep} de {totalSteps}{currentSectionConfig && `: ${currentSectionConfig.label}`}</p>
                    </div>
                ) : (
                    <DesktopStepper
                        sections={formSections}
                        currentStep={currentStep}
                        goToStep={(step: number) => { confirmarCampo(); goToStep(step); }}
                        sectionStatus={sectionStatus}
                    />
                )}
            </div>

            {/* Form Content */}
            <div>
                {/* O plano só é finalizado pelo botão "Finalizar e Salvar". Ligado ao envio do
                    formulário, qualquer botão sem type="button" numa seção o finalizava. */}
                <form onSubmit={(e: FormEvent) => e.preventDefault()}>
                    {currentSectionConfig && (
                        <currentSectionConfig.Component
                            key={currentSectionConfig.key}
                            data={formData[currentSectionConfig.key]}
                            formData={formData}
                            onSectionChange={(newData: any) => updateSection(currentSectionConfig.key, newData)}
                            errors={error ? { global: error } : {}}
                            pmoId={editablePmoId}
                        />
                    )}

                    {error && (
                        <div className="mt-2 p-3 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between">
                            <span className="text-sm text-red-700">{error}</span>
                            <button type="button" onClick={clearError} className="text-red-400 hover:text-red-600"><X size={16} /></button>
                        </div>
                    )}

                    {!isMobile && (
                        <StepperNavigation
                            currentStep={currentStep}
                            totalSteps={totalSteps}
                            isLoading={isLoading || isSaving}
                            saveStatus={saveStatus}
                            onPrev={irPara(prevStep)}
                            onSaveDraft={handleSaveDraft}
                            onNext={irPara(nextStep)}
                            onFinalSubmit={handleSubmitFinal}
                            onGoToStart={handleAttemptExit}
                        />
                    )}
                </form>
            </div>

            {/* Mobile Bottom Nav */}
            {isMobile && (
                <MobileBottomNav
                    onNext={irPara(nextStep)}
                    onPrev={irPara(prevStep)}
                    onSaveDraft={handleSaveDraft}
                    onGoToSections={() => setSectionsModalOpen(true)}
                    onFinish={currentStep === totalSteps ? handleSubmitFinal : undefined}
                    isNextDisabled={isLoading || isSaving}
                    isPrevDisabled={isLoading || isSaving || currentStep === 1}
                />
            )}

            {conflito && <EscolherVersaoDoPlano conflito={conflito} onEscolher={resolverConflito} onDepois={adiarConflito} />}

            {/* Sections Modal */}
            <SectionsModal
                open={isSectionsModalOpen}
                onClose={() => setSectionsModalOpen(false)}
                sections={formSections}
                currentStep={currentStep}
                onNavigate={(step: number) => { confirmarCampo(); goToStep(step); setSectionsModalOpen(false); }}
                sectionStatus={sectionStatus}
            />

            {/* Confirm Exit Dialog */}
            {isConfirmExitOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <div className="bg-white rounded-xl shadow-xl w-full max-w-md">
                        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
                            <h3 className="text-lg font-bold text-gray-800">Sair da Edição?</h3>
                            <button type="button" onClick={handleCancelExit} className="p-1 hover:bg-gray-100 rounded"><X size={20} /></button>
                        </div>
                        <div className="px-5 py-4">
                            <p className="text-sm text-gray-600">
                                Você tem alterações não salvas. Deseja salvá-las como rascunho antes de sair?
                            </p>
                        </div>
                        <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-200">
                            <button type="button" onClick={handleCancelExit} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-md">Cancelar</button>
                            <button type="button" onClick={() => { setConfirmExitOpen(false); navigate('/dashboard'); }} className="px-4 py-2 text-sm text-red-600 border border-red-200 hover:bg-red-50 rounded-md">
                                Sair sem Salvar
                            </button>
                            <button type="button" onClick={handleSaveAndExit} className="px-4 py-2 text-sm bg-green-600 text-white rounded-md hover:bg-green-700 font-medium">
                                Salvar e Sair
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Toast Notification (replaces MUI Snackbar) */}
            {toastMsg && (
                <div role="status" className="fixed inset-x-4 top-20 sm:left-auto sm:right-4 sm:top-4 z-[60] bg-gray-800 text-white px-4 py-3 rounded-lg shadow-lg text-sm animate-fade-in flex items-center justify-between gap-2">
                    <span>{toastMsg}</span>
                    <button type="button" aria-label="Fechar aviso" onClick={() => setToastMsg(null)} className="-my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-gray-300 hover:text-white"><X size={14} /></button>
                </div>
            )}
        </div>
    );
};

export default PmoFormPage;

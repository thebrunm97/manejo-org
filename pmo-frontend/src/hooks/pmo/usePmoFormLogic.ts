/**
 * @file usePmoFormLogic.ts
 * @description Hook central para gerenciar lógica do formulário PMO.
 * 
 * Este hook é AGNÓSTICO DE PLATAFORMA - pode ser usado em:
 *   - React Web (atual)
 *   - React Native (futuro)
 * 
 * Ele NÃO deve conter:
 *   - JSX
 *   - Componentes Material UI
 *   - Estilos ou CSS
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useParams, useLocation, useSearchParams } from 'react-router-dom';

// Domain Layer
import type {
    PMOFormData,
    SaveResult,
    SectionStatusMap,
    PmoStatus
} from '../../domain/pmo/pmoTypes';
import {
    cleanFormDataForSubmission,
    extractCulturasAnuais,
    extractManejoInsumos
} from '../../domain/pmo/pmoTransformers';

// Service Layer
import {
    fetchPmoById,
    updatePmo,
    syncCulturasAnuais,
    syncManejoInsumos
} from '../../services/pmoService';

// Utils
import { useAuthCore } from '../../context/AuthCoreContext';
import { localDb, SYNC_QUEUE_STORE } from '../../utils/db';
import {
    classificarErro,
    comTrava,
    criarPlanoUmaVez,
    ehIdLocal,
    enfileirar,
    novoIdLocal,
    tirarVersaoAntigaDaFila
} from '../../utils/filaOffline';
import { initialFormData } from '../../utils/formData';
import { deepMerge } from '../../utils/deepMerge';

// ==================================================================
// ||                        TYPES                                 ||
// ==================================================================

export interface UsePmoFormLogicOptions {
    /** ID do PMO (undefined = novo PMO) */
    pmoId?: string;
    /** Tab inicial (ex: 19 = Caderno de Campo) */
    initialTab?: number;
}

export interface UsePmoFormLogicReturn {
    // ─────────────────────────────────────────────────────────────────
    // STATE (Read-only para View)
    // ─────────────────────────────────────────────────────────────────
    formData: PMOFormData;
    nomeIdentificador: string;
    currentStep: number;
    totalSteps: number;
    isLoading: boolean;
    isSaving: boolean;
    isDirty: boolean;
    isEditMode: boolean;
    saveStatus: string;
    error: string | null;
    sectionStatus: SectionStatusMap;
    editablePmoId: string | null;

    // ─────────────────────────────────────────────────────────────────
    // ACTIONS (Chamadas pela View)
    // ─────────────────────────────────────────────────────────────────
    setNomeIdentificador: (nome: string) => void;
    updateSection: (sectionKey: string, data: unknown) => void;
    goToStep: (step: number) => void;
    nextStep: () => void;
    prevStep: () => void;
    clearError: () => void;

    // ─────────────────────────────────────────────────────────────────
    // PERSISTENCE
    // ─────────────────────────────────────────────────────────────────
    saveDraft: () => Promise<SaveResult>;
    submitFinal: () => Promise<SaveResult>;
}

// ==================================================================
// ||                    CONSTANTS                                 ||
// ==================================================================

const TOTAL_STEPS = 19; // 18 seções + Caderno de Campo

// ==================================================================
// ||                    MAIN HOOK                                 ||
// ==================================================================

export function usePmoFormLogic(options: UsePmoFormLogicOptions = {}): UsePmoFormLogicReturn {
    const { pmoId: optionsPmoId, initialTab } = options;

    const { user } = useAuthCore();
    const userId = user?.id;

    // Router hooks
    const navigate = useNavigate();
    const { pmoId: routePmoId } = useParams<{ pmoId: string }>();
    const location = useLocation();
    const [searchParams] = useSearchParams();

    // Use route param if available, otherwise use options
    const pmoId = routePmoId || optionsPmoId;

    // ─────────────────────────────────────────────────────────────────
    // STATE
    // ─────────────────────────────────────────────────────────────────
    const [formData, setFormData] = useState<PMOFormData>(initialFormData as PMOFormData);
    const [nomeIdentificador, setNomeIdentificadorState] = useState('');

    // Initialize state from URL params
    const [currentStep, setCurrentStep] = useState(() => {
        const stepParam = searchParams.get('step');
        if (stepParam) {
            const stepNum = parseInt(stepParam, 10);
            if (!isNaN(stepNum) && stepNum >= 1 && stepNum <= TOTAL_STEPS) {
                return stepNum;
            }
        }
        if (searchParams.get('aba') === 'caderno') {
            return 19;
        }
        return initialTab || 1;
    });

    const [editablePmoId, setEditablePmoId] = useState<string | null>(null);
    /** Id local dado a um plano novo aberto nesta tela: o conteúdo já está aqui. */
    const idCriadoAqui = useRef<string | null>(null);

    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [isDirty, setIsDirty] = useState(false);
    const [isEditMode, setIsEditMode] = useState(false);

    const [saveStatus, setSaveStatus] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [sectionStatus] = useState<SectionStatusMap>({});

    // ─────────────────────────────────────────────────────────────────
    // DERIVED VALUES
    // ─────────────────────────────────────────────────────────────────
    const totalSteps = TOTAL_STEPS;

    // ─────────────────────────────────────────────────────────────────
    // EFFECTS
    // ─────────────────────────────────────────────────────────────────

    // Update URL when step changes
    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const currentUrlStep = parseInt(params.get('step') || '0', 10);

        // Only update URL if it differs from state to avoid loops
        if (currentUrlStep !== currentStep) {
            params.set('step', currentStep.toString());
            // Use replace to avoid filling history stack with every step
            navigate({ search: params.toString() }, { replace: true });
        }
    }, [currentStep, navigate, location.search]);

    // Effect 3: Initialize edit mode based on pmoId
    useEffect(() => {
        setIsLoading(true);
        if (pmoId) {
            setIsEditMode(true);
            setEditablePmoId(pmoId);
        } else {
            idCriadoAqui.current = null;
            setIsEditMode(false);
            setEditablePmoId(null);
            setFormData(initialFormData as PMOFormData);
            setNomeIdentificadorState('');
            setIsLoading(false);
        }
    }, [pmoId]);

    // Effect 4: Fetch PMO data when editablePmoId changes
    useEffect(() => {
        const fetchPmoData = async () => {
            if (!editablePmoId || editablePmoId === idCriadoAqui.current) return;

            try {
                // O que foi salvo neste aparelho e ainda não subiu é mais novo
                // que o servidor.
                const naFila = await localDb.get(editablePmoId, SYNC_QUEUE_STORE);
                const offlineData = naFila?.payload;
                if (offlineData) {
                    setFormData(deepMerge(initialFormData, offlineData.form_data));
                    setNomeIdentificadorState(offlineData.nome_identificador);
                } else {
                    // Fetch from server
                    const result = await fetchPmoById(editablePmoId);
                    if (!result.success) {
                        setError(result.error || `PMO ${editablePmoId} não encontrado.`);
                        setTimeout(() => navigate('/'), 3000);
                        return;
                    }

                    if (result.data) {
                        setFormData(deepMerge(initialFormData, result.data.form_data));
                        setNomeIdentificadorState(result.data.nome_identificador);
                    }
                }
            } catch (err) {
                setError('Não foi possível carregar os dados do plano.');
            } finally {
                setIsLoading(false);
            }
        };

        fetchPmoData();
    }, [editablePmoId, navigate]);

    // ─────────────────────────────────────────────────────────────────
    // ACTIONS
    // ─────────────────────────────────────────────────────────────────

    const setNomeIdentificador = useCallback((nome: string) => {
        setNomeIdentificadorState(nome);
        setIsDirty(true);
    }, []);

    const updateSection = useCallback((sectionKey: string, data: unknown) => {
        setFormData(prevData => ({ ...prevData, [sectionKey]: data }));
        setIsDirty(true);
    }, []);

    const goToStep = useCallback((step: number) => {
        if (step >= 1 && step <= totalSteps) {
            setCurrentStep(step);
        }
    }, [totalSteps]);

    const nextStep = useCallback(() => {
        goToStep(currentStep + 1);
    }, [currentStep, goToStep]);

    const prevStep = useCallback(() => {
        goToStep(currentStep - 1);
    }, [currentStep, goToStep]);

    const clearError = useCallback(() => {
        setError(null);
    }, []);

    // ─────────────────────────────────────────────────────────────────
    // PERSISTENCE
    // ─────────────────────────────────────────────────────────────────

    const saveInternal = useCallback(async (status: PmoStatus): Promise<SaveResult> => {
        // Prevent multiple simultaneous saves
        if (isSaving) {
            console.warn('[usePmoFormLogic] Save already in progress, ignoring duplicate call');
            return { success: false, error: 'Salvamento em andamento' };
        }

        // Set saving flag immediately to block concurrent calls
        setIsSaving(true);

        // Validation
        if (!nomeIdentificador.trim()) {
            setIsSaving(false);
            setError('O "Nome de Identificação do Plano" é obrigatório.');
            return { success: false, error: 'Nome identificador obrigatório' };
        }

        const dados = {
            nome_identificador: nomeIdentificador,
            form_data: cleanFormDataForSubmission(formData),
            status
        };
        // Um plano novo recebe o id local UMA vez: é a chave com que o servidor
        // reconhece um reenvio, então tem de ser a mesma em toda tentativa.
        const pmoIdToSave = editablePmoId || idCriadoAqui.current || novoIdLocal();
        const ehNovo = ehIdLocal(pmoIdToSave);
        if (ehNovo && !editablePmoId) idCriadoAqui.current = pmoIdToSave;

        const guardarNoAparelho = async () => {
            await enfileirar('PMODATA_SAVE', { ...dados, id: pmoIdToSave }, userId);
            if (!editablePmoId) setEditablePmoId(pmoIdToSave);
        };

        try {
            // ── Sem internet ─────────────────────────────────────────
            if (!navigator.onLine) {
                setSaveStatus('Você está offline. Guardando neste aparelho...');
                try {
                    await guardarNoAparelho();
                } catch (err) {
                    const errorMessage = err instanceof Error ? err.message : 'Erro ao salvar offline';
                    setError(`Não foi possível salvar localmente. (${errorMessage})`);
                    return { success: false, error: errorMessage };
                }
                setIsDirty(false);
                setSaveStatus('Salvo neste aparelho! Será enviado quando a internet voltar.');
                return { success: true, isOffline: true };
            }

            // ── Com internet ─────────────────────────────────────────
            setSaveStatus('Salvando na nuvem...');
            try {
                const pmoIdSalvo = await comTrava(pmoIdToSave, async () => {
                    let id = pmoIdToSave;
                    if (ehNovo) {
                        id = await criarPlanoUmaVez(pmoIdToSave, dados);
                    } else {
                        const result = await updatePmo(pmoIdToSave, dados);
                        if (!result.success) {
                            throw Object.assign(new Error(result.error), {
                                code: result.errorCode,
                                status: result.errorStatus
                            });
                        }
                    }
                    await tirarVersaoAntigaDaFila(pmoIdToSave);
                    return id;
                });

                // Tabelas derivadas do plano: falhar aqui não desfaz o que já foi salvo.
                setSaveStatus('Sincronizando tabelas...');
                try {
                    const culturas = extractCulturasAnuais(formData);
                    if (culturas.length > 0) await syncCulturasAnuais(pmoIdSalvo, culturas);
                } catch (e) {
                    console.error('[usePmoFormLogic] culturas_anuais não sincronizadas:', e);
                }
                try {
                    const insumos = extractManejoInsumos(formData);
                    if (insumos.length > 0) await syncManejoInsumos(pmoIdSalvo, insumos);
                } catch (e) {
                    console.error('[usePmoFormLogic] insumos de manejo não sincronizados:', e);
                }

                if (ehNovo) {
                    navigate(`/pmo/${pmoIdSalvo}/editar`, { replace: true });
                    setEditablePmoId(pmoIdSalvo);
                    setIsEditMode(true);
                }

                setSaveStatus(status === 'RASCUNHO' ? 'Rascunho salvo com sucesso!' : 'Plano finalizado!');
                setIsDirty(false);

                if (status !== 'RASCUNHO') {
                    setTimeout(() => navigate('/'), 2000);
                }

                return { success: true, pmoId: pmoIdSalvo };
            } catch (err) {
                const errorMessage = err instanceof Error ? err.message : 'Erro desconhecido';
                console.error('Erro ao salvar:', err);

                await guardarNoAparelho();
                setIsDirty(false);
                setSaveStatus('Guardado neste aparelho. Vamos tentar enviar de novo.');
                setError(classificarErro(err) === 'rede'
                    ? 'A internet falhou. O plano ficou guardado neste aparelho e será enviado sozinho.'
                    : `O servidor não aceitou o plano agora (${errorMessage}). Ele ficou guardado neste aparelho.`);

                return { success: false, error: errorMessage, isOffline: true };
            }
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'Erro desconhecido';
            setError(`Não foi possível salvar o plano, nem na nuvem nem neste aparelho. (${errorMessage})`);
            return { success: false, error: errorMessage };
        } finally {
            setIsSaving(false);
            setTimeout(() => setSaveStatus(''), 3000);
        }
    }, [
        isSaving,
        nomeIdentificador,
        formData,
        editablePmoId,
        navigate,
        userId
    ]);

    const saveDraft = useCallback(() => saveInternal('RASCUNHO'), [saveInternal]);
    const submitFinal = useCallback(() => saveInternal('CONCLUÍDO'), [saveInternal]);

    // ─────────────────────────────────────────────────────────────────
    // RETURN
    // ─────────────────────────────────────────────────────────────────
    return {
        // State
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

        // Actions
        setNomeIdentificador,
        updateSection,
        goToStep,
        nextStep,
        prevStep,
        clearError,

        // Persistence
        saveDraft,
        submitFinal
    };
}

export default usePmoFormLogic;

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
    cleanFormDataForSubmission
} from '../../domain/pmo/pmoTransformers';

// Service Layer
import {
    fetchPmoById,
    salvarAlteracoes,
    updatePmo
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
    motivoLegivel,
    novoIdLocal,
    tirarVersaoAntigaDaFila
} from '../../utils/filaOffline';
import { initialFormData } from '../../utils/formData';
import { abrirPlano, iguais, MSG_CONFLITO, secoesAlteradas, type Secoes } from '../../utils/planoPorSecao';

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
    /** Seções mudadas aqui e também no servidor. A pessoa escolhe qual vale. */
    conflito: ConflitoDoPlano | null;
    resolverConflito: (escolhas: Record<string, 'daqui' | 'servidor'>) => Promise<SaveResult>;
    adiarConflito: () => void;
}

export interface ConflitoDoPlano {
    status: PmoStatus;
    secoes: { chave: string; daqui: unknown; doServidor: unknown }[];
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
    /**
     * O plano como veio do servidor. É com ele que se sabe o que mudou aqui.
     * null: veio da fila de uma versão antiga do app, que não o guardava.
     */
    const base = useRef<Secoes | null>({});
    /** O último conteúdo posto na fila: se ele já subiu, não é mudança de outra pessoa. */
    const postoNaFila = useRef<Secoes>({});
    const [conflito, setConflito] = useState<ConflitoDoPlano | null>(null);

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
            base.current = {};
            postoNaFila.current = {};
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
                    base.current = offlineData.base ?? null;
                    postoNaFila.current = offlineData.form_data ?? {};
                    setFormData(abrirPlano(offlineData.form_data));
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
                        base.current = (result.data.form_data ?? {}) as unknown as Secoes;
                        postoNaFila.current = {};
                        setFormData(abrirPlano(result.data.form_data));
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

    const saveInternal = useCallback(async (status: PmoStatus, conteudo: PMOFormData = formData): Promise<SaveResult> => {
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
            form_data: cleanFormDataForSubmission(conteudo),
            status
        };
        // Um plano novo recebe o id local UMA vez: é a chave com que o servidor
        // reconhece um reenvio, então tem de ser a mesma em toda tentativa.
        const pmoIdToSave = editablePmoId || idCriadoAqui.current || novoIdLocal();
        const ehNovo = ehIdLocal(pmoIdToSave);
        if (ehNovo && !editablePmoId) idCriadoAqui.current = pmoIdToSave;

        const guardarNoAparelho = async () => {
            await enfileirar('PMODATA_SAVE', { ...dados, id: pmoIdToSave, ...(!ehNovo && base.current && { base: base.current }) }, userId);
            postoNaFila.current = dados.form_data as unknown as Secoes;
            if (!editablePmoId) setEditablePmoId(pmoIdToSave);
        };

        const atualizar = async (id: string): Promise<SaveResult> => {
            if (!base.current) return updatePmo(id, dados);
            let result = await salvarAlteracoes(id, dados, base.current);
            const deles = Object.entries(result.conflito ?? {});
            if (deles.length && deles.every(([chave, valor]) => iguais(valor, postoNaFila.current[chave]))) {
                // A versão anterior, daqui mesmo, subiu pela fila com o plano aberto.
                base.current = { ...base.current, ...result.conflito };
                result = await salvarAlteracoes(id, dados, base.current);
            }
            return result;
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
                let mudouLa: Secoes | undefined;
                const pmoIdSalvo = await comTrava(pmoIdToSave, async () => {
                    let id = pmoIdToSave;
                    if (ehNovo) {
                        id = await criarPlanoUmaVez(pmoIdToSave, dados);
                    } else {
                        const result = await atualizar(pmoIdToSave);
                        mudouLa = result.conflito;
                        if (mudouLa) return id;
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

                if (mudouLa) {
                    // Fica no aparelho até a pessoa escolher, mesmo se ela sair.
                    await guardarNoAparelho();
                    setSaveStatus('');
                    setConflito({
                        status,
                        secoes: Object.entries(mudouLa).map(([chave, doServidor]) => ({
                            chave, doServidor, daqui: (dados.form_data as unknown as Secoes)[chave]
                        }))
                    });
                    return { success: false, error: MSG_CONFLITO, conflito: mudouLa };
                }
                // As seções que não mudaram aqui continuam como foram lidas: se
                // mudaram lá, um salvamento futuro precisa perceber.
                if (base.current) {
                    base.current = { ...base.current, ...secoesAlteradas(dados.form_data, base.current) };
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
                const motivo = motivoLegivel(errorMessage);
                setError(classificarErro(err) === 'rede'
                    ? 'A internet falhou. O plano ficou guardado neste aparelho e será enviado sozinho.'
                    : `O plano ainda não foi para a nuvem${motivo ? `: ${motivo}` : ', por um erro nosso'}. Nada se perdeu: ele está guardado neste aparelho.`);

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

    const resolverConflito = useCallback(async (escolhas: Record<string, 'daqui' | 'servidor'>) => {
        if (!conflito) return { success: false, error: MSG_CONFLITO };
        const doServidor = Object.fromEntries(conflito.secoes.map(s => [s.chave, s.doServidor]));
        const aberto = abrirPlano(doServidor) as unknown as Secoes;
        const novo = { ...formData } as unknown as Secoes;
        for (const { chave } of conflito.secoes) {
            if (escolhas[chave] === 'servidor') novo[chave] = aberto[chave];
        }
        // A pessoa viu a versão do servidor: é dela que se parte agora.
        base.current = { ...base.current, ...doServidor };
        setFormData(novo as unknown as PMOFormData);
        setConflito(null);
        return saveInternal(conflito.status, novo as unknown as PMOFormData);
    }, [conflito, formData, saveInternal]);

    const adiarConflito = useCallback(() => {
        setConflito(null);
        setError('O plano ainda não foi para a nuvem: falta escolher qual versão vale. Nada se perdeu, ele está guardado neste aparelho. Toque em salvar para escolher.');
    }, []);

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
        submitFinal,
        conflito,
        resolverConflito,
        adiarConflito
    };
}

export default usePmoFormLogic;

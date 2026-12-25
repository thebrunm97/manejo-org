import { supabase } from '../supabaseClient';
import { CotaStatus, OfertaDemanda } from '../domain/coletivo/coletivoTypes';

/** Data sem hora ("2026-05-20") em dd/mm/aaaa. `new Date()` a lê em UTC e, no Brasil, mostra o dia anterior. */
export const formatarPrazo = (data?: string | null): string => {
    const [ano, mes, dia] = (data ?? '').slice(0, 10).split('-');
    return ano && mes && dia ? `${dia}/${mes}/${ano}` : 'A combinar';
};

export const rotuloOferta: Record<CotaStatus, string> = {
    pendente: 'Aguardando resposta',
    confirmada: 'Aceita',
    recusada: 'Não aceita',
    entregue_parcial: 'Entregue em parte',
    entregue_total: 'Entregue',
    cancelada: 'Cancelada',
};

/** As mensagens do banco trazem um código antes dos dois-pontos ("OFERTA_ACEITA: A cooperativa…"). */
const lancar = (error: { message: string }): never => {
    throw new Error(error.message.replace(/^[A-Z_]+: /, ''));
};

/** Oferta a produção, ou corrige a quantidade enquanto a cooperativa não aceitou. */
export const ofertarDemanda = async (demandaId: string, propriedadeId: number, quantidade: number) => {
    const { error } = await supabase.rpc('ofertar_demanda', {
        p_demanda_id: demandaId,
        p_propriedade_id: propriedadeId,
        p_quantidade: quantidade,
    });
    if (error) lancar(error);
};

/** A oferta que a propriedade já fez em cada demanda, pelo id da demanda. */
export const buscarMinhasOfertas = async (propriedadeId: number) => {
    const { data, error } = await supabase
        .from('cotas_produtores')
        .select('demanda_id, quantidade_assumida, status')
        .eq('propriedade_id', propriedadeId);
    if (error) lancar(error);
    const porDemanda: Record<string, { quantidade: number; status: CotaStatus }> = {};
    for (const o of data ?? []) {
        porDemanda[o.demanda_id] = { quantidade: o.quantidade_assumida, status: o.status as CotaStatus };
    }
    return porDemanda;
};

export const listarOfertas = async (demandaId: string): Promise<OfertaDemanda[]> => {
    const { data, error } = await supabase.rpc('listar_ofertas_demanda', { p_demanda_id: demandaId });
    if (error) lancar(error);
    return (data ?? []) as OfertaDemanda[];
};

/** Aceita ou recusa. O banco recalcula o total da demanda e avisa o produtor no WhatsApp. */
export const responderOferta = async (ofertaId: string, aceitar: boolean) => {
    const { error } = await supabase.rpc('responder_oferta', { p_cota_id: ofertaId, p_aceitar: aceitar });
    if (error) lancar(error);
};

/** Para de receber ofertas. As sem resposta são recusadas; devolve quantos produtores serão avisados. */
export const encerrarDemanda = async (demandaId: string): Promise<number> => {
    const { data, error } = await supabase.rpc('encerrar_demanda', { p_demanda_id: demandaId });
    if (error) lancar(error);
    return data ?? 0;
};

/** O produtor desiste da oferta que a cooperativa ainda não respondeu. */
export const retirarOferta = async (demandaId: string, propriedadeId: number) => {
    const { error } = await supabase.rpc('retirar_oferta', { p_demanda_id: demandaId, p_propriedade_id: propriedadeId });
    if (error) lancar(error);
};

import tabela from '../data/referenciaSolo.json';
import { lerNumero } from './lerNumero';

/**
 * Faixas de referência da análise de solo por cultura.
 * Os números ficam em data/referenciaSolo.json, igual ao do assistente
 * (pmo-bot-go/internal/solo/referencia_solo.json); um teste cobra que sejam iguais.
 *
 * MG       = Recomendações para o uso de corretivos e fertilizantes em Minas Gerais, 5ª Aproximação (CFSEMG, 1999)
 * pH       = sempre em ÁGUA. Laudo em CaCl2 é comparado descontando DIFERENCA_CACL2.
 * Fósforo  = Mehlich-1 pela tabela de MG, conforme a argila; resina pelo Boletim 100
 *            (IAC), que não depende da argila. Um método não se converte no outro.
 * Estados  = "regioes" troca o V% e o pH das culturas que o manual do estado cita.
 *            O que ele não cita continua com a tabela de MG, e a tela avisa.
 */
export type MetodoPh = 'agua' | 'cacl2';
export type MetodoFosforo = 'mehlich' | 'resina';

interface Referencia {
    nome: string;
    termo: RegExp;
    /** Saturação por bases mínima recomendada (MG). */
    v: number;
    /** Só quando a fonte mostra perda de produção acima do valor. */
    vMax?: number;
    /** Sem o segundo número, não há teto. */
    ph: number[];
    fontePh: string;
    fonteV: string;
    /** true quando o V% veio do manual do estado da propriedade. */
    doEstado: boolean;
    hortalica: boolean;
}

export interface Situacao {
    texto: string;
    tom: 'bom' | 'alerta' | 'neutro';
    ideal?: string;
}

/** Em média, o pH em CaCl2 dá 0,6 a menos que em água (Ciência Rural, 1996; Embrapa, morango). */
const DIFERENCA_CACL2 = tabela.diferencaCacl2;

const CULTURAS: Referencia[] = tabela.culturas.map(c => ({
    ...c, termo: new RegExp(c.termo), fonteV: 'manual de Minas Gerais (5ª Aproximação)', doEstado: false,
}));

interface Regiao {
    ufs: string[];
    fonteV: string;
    fontePh?: string;
    culturas: Record<string, { v: number; vMax?: number; ph?: number[]; fonteV?: string } | undefined>;
}
const REGIOES = tabela.regioes as Regiao[];

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const SEM_CULTURA = new Set(['', 'nao informada', 'nao informado', 'sem cultura']);

/** Em consórcio ("Café+Banana"), vale a cultura escrita primeiro. */
export const referenciaDaCultura = (cultura?: string | null, uf?: string | null): Referencia | null => {
    const texto = semAcento(cultura ?? '');
    let melhor: { ref: Referencia; posicao: number } | null = null;
    for (const ref of CULTURAS) {
        const posicao = texto.search(ref.termo);
        if (posicao >= 0 && (!melhor || posicao < melhor.posicao)) melhor = { ref, posicao };
    }
    if (!melhor) return null;
    const base = melhor.ref;
    const regiao = uf ? REGIOES.find(r => r.ufs.includes(uf)) : undefined;
    const local = regiao?.culturas[base.nome];
    if (!regiao || !local) return uf === 'MG' ? { ...base, doEstado: true } : base;
    return {
        ...base, v: local.v, vMax: local.vMax, ph: local.ph ?? base.ph, doEstado: true,
        fonteV: local.fonteV ?? regiao.fonteV, fontePh: local.ph && regiao.fontePh ? regiao.fontePh : base.fontePh,
    };
};

const br = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const br1 = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const semDado: Situacao = { texto: 'Sem dado', tom: 'neutro' };
const semReferencia = (cultura?: string | null): Situacao => ({
    texto: SEM_CULTURA.has(semAcento(cultura ?? '')) ? 'Sem cultura' : 'Sem referência', tom: 'neutro',
});

const comparar = (valor: string, min: number, max: number | undefined, ideal: string): Situacao => {
    const n = lerNumero(valor);
    if (n === 0) return { ...semDado, ideal };
    if (n < min) return { texto: 'Baixo', tom: 'alerta', ideal };
    if (max !== undefined && n > max) return { texto: 'Alto', tom: 'alerta', ideal };
    return { texto: 'Ideal', tom: 'bom', ideal };
};

/** Estimativa: a diferença varia de solo para solo. Serve para comparar, nunca para trocar o número do laudo. */
export const converterPh = (valor: string, de: MetodoPh): string | null => {
    const n = lerNumero(valor);
    if (n < 3 || n > 10) return null;
    return br1(Math.round((de === 'agua' ? n - DIFERENCA_CACL2 : n + DIFERENCA_CACL2) * 10) / 10);
};

export const avaliarPh = (valor: string, metodo: MetodoPh | null, cultura?: string | null, uf?: string | null): Situacao => {
    const ref = referenciaDaCultura(cultura, uf);
    if (!ref) return lerNumero(valor) ? semReferencia(cultura) : semDado;
    if (!metodo) return lerNumero(valor) ? { texto: 'Falta o método', tom: 'neutro' } : semDado;
    const desconto = metodo === 'cacl2' ? DIFERENCA_CACL2 : 0;
    const [min, max] = ref.ph.map(p => Math.round((p - desconto) * 10) / 10);
    return comparar(valor, min, max, max === undefined ? `${br1(min)} ou mais` : `${br1(min)} a ${br1(max)}`);
};

export const avaliarV = (valor: string, cultura?: string | null, uf?: string | null): Situacao => {
    const ref = referenciaDaCultura(cultura, uf);
    if (!ref) return lerNumero(valor) ? semReferencia(cultura) : semDado;
    return comparar(valor, ref.v, ref.vMax, ref.vMax ? `${ref.v} a ${ref.vMax}` : `${ref.v} ou mais`);
};

/** Classes gerais de MG: não há valor por cultura. Baixo até 2,00; médio até 4,00; bom acima. */
export const avaliarMateriaOrganica = (valor: string): Situacao => {
    const n = lerNumero(valor);
    const ideal = 'acima de 4';
    if (n === 0) return { ...semDado, ideal };
    if (n <= 2) return { texto: 'Baixo', tom: 'alerta', ideal };
    if (n <= 4) return { texto: 'Médio', tom: 'alerta', ideal };
    return { texto: 'Ideal', tom: 'bom', ideal };
};

/** Nível crítico (teto da classe "médio") conforme a argila. */
const fosforoCritico = (argila: number, daHortalica: boolean): number => {
    const geral = argila > 60 ? 8 : argila >= 35 ? 12 : argila >= 15 ? 20 : 30;
    return daHortalica ? geral * 4 : geral;
};

export const avaliarFosforo = (valor: string, metodo: MetodoFosforo | null, argila: string, cultura?: string | null): Situacao => {
    const n = lerNumero(valor);
    const ref = referenciaDaCultura(cultura);
    if (!ref) return n ? semReferencia(cultura) : semDado;
    if (!metodo) return n ? { texto: 'Falta o método', tom: 'neutro' } : semDado;
    const teor = lerNumero(argila);
    if (metodo === 'mehlich' && teor === 0) return n ? { texto: 'Falta argila', tom: 'neutro' } : semDado;
    const critico = metodo === 'resina'
        ? tabela.fosforoResina[ref.hortalica ? 'hortalica' : 'lavoura']
        : fosforoCritico(teor, ref.hortalica);
    const ideal = `acima de ${br(critico)}`;
    if (n === 0) return { ...semDado, ideal };
    return n > critico ? { texto: 'Ideal', tom: 'bom', ideal } : { texto: 'Baixo', tom: 'alerta', ideal };
};

/** Estado para escolher a tabela. Em Moçambique o campo guarda a província, que não tem tabela. */
export const ufDoSolo = (uf?: string | null, pais?: string | null): string | null =>
    pais === 'MZ' ? null : uf?.trim().toUpperCase() || null;

/** Diz de onde vem a comparação quando ela não é toda do estado da propriedade. */
export const avisoDeRegiao = (cultura?: string | null, uf?: string | null, pais?: string | null): string | null => {
    if (pais === 'MZ') return 'Estas faixas são do Brasil. Em Moçambique, confirme com um técnico da região.';
    const sigla = ufDoSolo(uf, pais);
    if (!sigla) return 'Para usar a tabela da sua região, informe o estado em Dados da Propriedade, aba Localização. Por enquanto, vale a de Minas Gerais.';
    if (sigla === 'MG') return null;
    return referenciaDaCultura(cultura, sigla)?.doEstado
        ? 'O fósforo por Mehlich e a matéria orgânica ainda usam as classes de Minas Gerais.'
        : `Ainda não temos a tabela de ${sigla} para esta cultura. A comparação usa a de Minas Gerais: confirme com um técnico da região.`;
};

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
    ph: [number, number];
    fontePh: string;
    hortalica: boolean;
}

export interface Situacao {
    texto: string;
    tom: 'bom' | 'alerta' | 'neutro';
    ideal?: string;
}

/** Em média, o pH em CaCl2 dá 0,6 a menos que em água (Ciência Rural, 1996; Embrapa, morango). */
const DIFERENCA_CACL2 = tabela.diferencaCacl2;

const CULTURAS: Referencia[] = tabela.culturas.map(c => ({ ...c, ph: c.ph as [number, number], termo: new RegExp(c.termo) }));

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const SEM_CULTURA = new Set(['', 'nao informada', 'nao informado', 'sem cultura']);

/** Em consórcio ("Café+Banana"), vale a cultura escrita primeiro. */
export const referenciaDaCultura = (cultura?: string | null): Referencia | null => {
    const texto = semAcento(cultura ?? '');
    let melhor: { ref: Referencia; posicao: number } | null = null;
    for (const ref of CULTURAS) {
        const posicao = texto.search(ref.termo);
        if (posicao >= 0 && (!melhor || posicao < melhor.posicao)) melhor = { ref, posicao };
    }
    return melhor?.ref ?? null;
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

export const avaliarPh = (valor: string, metodo: MetodoPh | null, cultura?: string | null): Situacao => {
    const ref = referenciaDaCultura(cultura);
    if (!ref) return lerNumero(valor) ? semReferencia(cultura) : semDado;
    if (!metodo) return lerNumero(valor) ? { texto: 'Falta o método', tom: 'neutro' } : semDado;
    const desconto = metodo === 'cacl2' ? DIFERENCA_CACL2 : 0;
    const [min, max] = ref.ph.map(p => Math.round((p - desconto) * 10) / 10);
    return comparar(valor, min, max, `${br1(min)} a ${br1(max)}`);
};

export const avaliarV = (valor: string, cultura?: string | null): Situacao => {
    const ref = referenciaDaCultura(cultura);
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

/** As faixas vêm de Minas; fora de lá servem de ponto de partida, e a pessoa precisa saber disso. */
export const avisoDeRegiao = (uf?: string | null, pais?: string | null): string | null => {
    if (pais === 'MZ') return 'Estas faixas são do Brasil. Em Moçambique, confirme com um técnico da região.';
    const sigla = uf?.trim().toUpperCase();
    return sigla && sigla !== 'MG' ? `Estas faixas são de Minas Gerais e a sua propriedade fica em ${sigla}. Confirme com um técnico da região.` : null;
};

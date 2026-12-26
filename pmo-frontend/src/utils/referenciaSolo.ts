import { lerNumero } from './lerNumero';

/**
 * Faixas de referência da análise de solo por cultura.
 *
 * MG       = Recomendações para o uso de corretivos e fertilizantes em Minas Gerais, 5ª Aproximação (CFSEMG, 1999)
 * pH       = sempre em ÁGUA. Laudo em CaCl2 é comparado descontando DIFERENCA_CACL2.
 * Fósforo  = extrator Mehlich-1, o usado em Minas.
 */
export type MetodoPh = 'agua' | 'cacl2';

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
const DIFERENCA_CACL2 = 0.6;

const MG = 'manual de Minas Gerais';
const phHortalica = { ph: [6, 6.5] as [number, number], fontePh: 'Embrapa Hortaliças, faixa geral de hortaliças' };
const phGeral = { ph: [5.5, 6] as [number, number], fontePh: `${MG}, faixa geral` };

const hortalica = (nome: string, termo: RegExp, v = 70): Referencia => ({ nome, termo, v, ...phHortalica, hortalica: true });
const raiz = (nome: string, termo: RegExp): Referencia => ({ nome, termo, v: 60, ...phGeral, hortalica: true });
const lavoura = (nome: string, termo: RegExp, v: number, vMax?: number): Referencia => ({ nome, termo, v, vMax, ...phGeral, hortalica: false });

const CULTURAS: Referencia[] = [
    { ...hortalica('Tomate', /\btomate/), fontePh: MG },
    hortalica('Alface', /\balface/),
    hortalica('Cenoura', /\bcenoura/, 60),
    hortalica('Couve', /\bcouve/),
    { ...hortalica('Repolho', /\brepolho/), fontePh: 'Embrapa Roraima' },
    { ...hortalica('Brócolis', /\bbrocol/), ph: [6.5, 7], fontePh: 'Embrapa Hortaliças' },
    hortalica('Quiabo', /\bquiabo/),
    { ...hortalica('Berinjela', /\bberinjela/), ph: [5.5, 6.5], fontePh: 'Embrapa Hortaliças' },
    { ...hortalica('Abóbora e abobrinha', /\b(abobora|abobrinha|moranga)/), ph: [5.5, 6.8], fontePh: 'Embrapa Hortaliças' },
    { ...hortalica('Morango', /\bmorangos?\b|\bmorangueiro/), ph: [5, 6], fontePh: 'Embrapa, sistema de produção do morango' },
    hortalica('Almeirão e chicória', /\b(almeirao|chicoria|escarola)/),
    hortalica('Folhas e temperos', /\b(cebolinha|coentro|rucula|agriao|salsa|salsinha)\b/),
    hortalica('Pimentão e pimenta', /\bpiment(a|ao|oes)/),
    hortalica('Jiló', /\bjilo/),
    hortalica('Cebola e alho', /\b(cebolas?|alhos?)\b/),
    hortalica('Beterraba', /\bbeterraba/, 65),
    hortalica('Pepino', /\bpepino/, 75),
    hortalica('Melancia', /\bmelancia/, 65),
    hortalica('Chuchu e melão', /\b(chuchu|melao|meloes)/, 80),
    hortalica('Vagem e ervilha', /\b(vagem|vagens|ervilha)/),
    raiz('Batata, inhame e cará', /\b(batata|inhame|cara|mandioquinha)\b/),
    { ...lavoura('Milho-verde', /\bmilho[ -]verde/, 60), hortalica: true },
    lavoura('Milho', /\bmilho(?![ -]verde)\b/, 50, 60),
    lavoura('Feijão', /\bfeij(ao|oes)\b(?![ -]vagem)/, 50, 60),
    { ...lavoura('Soja', /\bsoja/, 50, 60), fontePh: 'Embrapa Soja' },
    lavoura('Arroz e sorgo', /\b(arroz|sorgo)\b/, 50),
    lavoura('Mandioca', /\b(mandioca|aipim|macaxeira)\b/, 40),
    lavoura('Café', /\bcafe/, 60),
    lavoura('Cana', /\bcana\b/, 60),
    lavoura('Banana', /\bbanan/, 70),
    lavoura('Citros', /\b(citros|laranja|limao|tangerina|mexerica)/, 70),
    lavoura('Maracujá e goiaba', /\b(maracuja|goiaba)/, 70),
    lavoura('Abacate e manga', /\b(abacate|mangas?\b|mangueira)/, 60),
    lavoura('Mamão e uva', /\b(mamao|mamoeiro|uvas?\b|videira)/, 80),
    lavoura('Abacaxi', /\babacaxi/, 50),
];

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

export const avaliarFosforo = (valor: string, argila: string, cultura?: string | null): Situacao => {
    const n = lerNumero(valor);
    const ref = referenciaDaCultura(cultura);
    if (!ref) return n ? semReferencia(cultura) : semDado;
    const teor = lerNumero(argila);
    if (teor === 0) return n ? { texto: 'Falta argila', tom: 'neutro' } : semDado;
    const critico = fosforoCritico(teor, ref.hortalica);
    const ideal = `acima de ${br(critico)}`;
    if (n === 0) return { ...semDado, ideal };
    return n > critico ? { texto: 'Ideal', tom: 'bom', ideal } : { texto: 'Baixo', tom: 'alerta', ideal };
};

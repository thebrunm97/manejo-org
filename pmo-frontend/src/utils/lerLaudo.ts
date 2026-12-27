import type { MetodoPh, MetodoFosforo } from './referenciaSolo';

/** Pedaço de texto do PDF com a posição na página. */
export interface PedacoPdf { texto: string; x: number; y: number }

export interface AmostraLaudo {
    codigo: string;
    nome: string;
    profundidade?: string;
    ph?: number; metodoPh?: MetodoPh;
    v_percent?: number;
    materia_organica?: number;
    fosforo?: number; metodoFosforo?: MetodoFosforo;
    potassio?: number;
    teor_argila?: number; silte?: number; areia?: number;
}

const CODIGO = /^\d{4,8}$/;
const NUMERO = /^-?\d+(\.\d{3})*(,\d+)?$/;
const VALOR = /^(ns|nd|nr|-)$|^-?\d+(\.\d{3})*(,\d+)?$/i;

const num = (t: string | undefined): number | undefined =>
    t && NUMERO.test(t) ? Number(t.replace(/\.(?=\d{3})/g, '').replace(',', '.')) : undefined;
const umaCasa = (n: number | undefined) => n === undefined ? undefined : Math.round(n * 100) / 100;

/** Junta os pedaços em linhas de cima para baixo, cada uma da esquerda para a direita. */
export const montarLinhas = (pedacos: PedacoPdf[]): string[][] => {
    const linhas: { y: number; itens: PedacoPdf[] }[] = [];
    for (const p of [...pedacos].sort((a, b) => b.y - a.y)) {
        if (!p.texto.trim()) continue;
        const linha = linhas[linhas.length - 1];
        if (linha && Math.abs(linha.y - p.y) <= 2.5) linha.itens.push(p);
        else linhas.push({ y: p.y, itens: [p] });
    }
    return linhas.map(l => l.itens.sort((a, b) => a.x - b.x).flatMap(i => i.texto.trim().split(/\s+/)));
};

const descricao = (palavras: string[]) => {
    const profundidade = palavras.find(p => /^\d{1,3}-\d{1,3}$/.test(p));
    const nome = palavras.filter(p => p !== profundidade && p !== '/').join(' ');
    return { nome, profundidade };
};

/** Os últimos `n` valores da linha, ou null se a linha não tem essa quantidade. */
const ultimos = (linha: string[], n: number) => {
    const valores = linha.slice(-n);
    return linha.length > n && valores.length === n && valores.every(v => VALOR.test(v)) ? valores : null;
};

/** Laudo com as amostras em linhas: pH, P(res), P(melh)… em colunas. */
const lerTabela = (linhas: string[][]): AmostraLaudo[] => {
    const amostras = new Map<string, AmostraLaudo>();
    let secao = '';
    for (const linha of linhas) {
        const texto = linha.join(' ');
        if (/An[áa]lise Qu[íi]mica/i.test(texto)) secao = 'quimica';
        else if (/Resultados Complementares/i.test(texto)) secao = 'complementar';
        else if (/An[áa]lise F[íi]sica/i.test(texto)) secao = 'fisica';
        const codigo = linha[0];
        if (!CODIGO.test(codigo)) continue;

        if (secao === 'quimica') {
            // CaCl2 Água P(res) P(melh) P(rem) PTotal Na K S K Ca Mg Al H+Al M.O. C.O.
            const v = ultimos(linha, 16);
            if (!v) continue;
            const [cacl2, agua, resina, mehlich] = v.map(num);
            const mo = num(v[14]);
            const co = num(v[15]);
            // M.O. é 1,724 × C.O.: se a conta não fecha, as colunas não são as que esperamos.
            if (mo && co && Math.abs(mo / co - 1.724) > 0.15) continue;
            const amostra: AmostraLaudo = { codigo, ...descricao(linha.slice(1, -16)), potassio: num(v[7]), materia_organica: mo };
            if (agua) Object.assign(amostra, { ph: agua, metodoPh: 'agua' });
            else if (cacl2) Object.assign(amostra, { ph: cacl2, metodoPh: 'cacl2' });
            if (mehlich !== undefined) Object.assign(amostra, { fosforo: mehlich, metodoFosforo: 'mehlich' });
            else if (resina !== undefined) Object.assign(amostra, { fosforo: resina, metodoFosforo: 'resina' });
            amostras.set(codigo, amostra);
        } else if (secao === 'complementar') {
            // SB t T V m Ca/T Mg/T K/T H+Al/T Ca+Mg/T Ca/Mg Ca/K Mg/K Ca+Mg/K
            const v = ultimos(linha, 14)?.map(num);
            const amostra = amostras.get(codigo);
            if (!amostra || !v?.[0] || !v[2] || v[3] === undefined) continue;
            if (Math.abs(100 * v[0] / v[2] - v[3]) < 2) amostra.v_percent = v[3];
        } else if (secao === 'fisica') {
            // … Areia Grossa, Areia Fina, Areia Total, Argila, Silte (g/kg), Classificação
            let fim = linha.length;
            while (fim > 0 && !VALOR.test(linha[fim - 1])) fim--;
            const amostra = amostras.get(codigo);
            const [areia, argila, silte] = linha.slice(fim - 3, fim).map(num);
            if (!amostra || areia === undefined || argila === undefined || silte === undefined) continue;
            if (Math.abs(areia + argila + silte - 1000) > 15) continue;
            Object.assign(amostra, { areia: umaCasa(areia / 10), teor_argila: umaCasa(argila / 10), silte: umaCasa(silte / 10) });
        }
    }
    return [...amostras.values()];
};

/** Relatório de ensaio: uma determinação por linha, uma amostra por coluna. */
const lerRelatorio = (linhas: string[][]): AmostraLaudo[] => {
    const inicio = linhas.findIndex(l => l.length > 0 && l.slice(-1).every(p => CODIGO.test(p)) && l.filter(p => CODIGO.test(p)).length === l.filter(p => /\d/.test(p)).length);
    if (inicio < 0) return [];
    const codigos = linhas[inicio].filter(p => CODIGO.test(p));
    const n = codigos.length;
    const amostras = codigos.map((codigo): AmostraLaudo => {
        const id = linhas.slice(0, inicio).find(l => l[0] === codigo) ?? [];
        return { codigo, ...descricao(id.slice(1).filter(p => !/:$/.test(p))) };
    });
    for (const linha of linhas.slice(inicio + 1)) {
        const valores = ultimos(linha, n)?.map(num);
        if (!valores) continue;
        const rotulo = linha.slice(0, -n).join(' ');
        const por = (f: (a: AmostraLaudo, v: number) => void) => valores.forEach((v, i) => { if (v !== undefined) f(amostras[i], v); });
        if (/^M\.?O\.? /.test(rotulo)) {
            // Sem unidade reconhecida, melhor deixar vazio do que errar por dez.
            const divisor = /dag|%/.test(rotulo) ? 1 : /g\/(dm|kg)/.test(rotulo) ? 10 : 0;
            if (divisor) por((a, v) => { a.materia_organica = umaCasa(v / divisor); });
        } else if (/^pH .*CaCl/.test(rotulo)) por((a, v) => { if (a.metodoPh !== 'agua') { a.ph = v; a.metodoPh = 'cacl2'; } });
        else if (/^pH .*([ÁáAa]gua|H2O)/.test(rotulo)) por((a, v) => { a.ph = v; a.metodoPh = 'agua'; });
        else if (/^P Resina/i.test(rotulo)) por((a, v) => { if (!a.metodoFosforo) { a.fosforo = v; a.metodoFosforo = 'resina'; } });
        else if (/^P Mehlich/i.test(rotulo)) por((a, v) => { a.fosforo = v; a.metodoFosforo = 'mehlich'; });
        else if (/^K .*mg\/dm/.test(rotulo)) por((a, v) => { a.potassio = v; });
        else if (/^V ?% /.test(rotulo)) por((a, v) => { a.v_percent = v; });
    }
    return amostras;
};

const plausivel = (a: AmostraLaudo) =>
    a.ph !== undefined && a.ph >= 3 && a.ph <= 10 && (a.v_percent ?? 0) <= 100 && (a.materia_organica ?? 0) <= 30;

/** Lê as amostras do laudo. Modelo que não conhecemos devolve lista vazia: nunca chuta. */
export const lerLaudo = (paginas: PedacoPdf[][]): AmostraLaudo[] => {
    const amostras = new Map<string, AmostraLaudo>();
    for (const pagina of paginas) {
        const linhas = montarLinhas(pagina);
        const texto = linhas.map(l => l.join(' ')).join('\n');
        const lidas = /P\(res\)/.test(texto) && /P\(melh\)/.test(texto) ? lerTabela(linhas)
            : /RELAT[ÓO]RIO DE ENSAIO/i.test(texto) ? lerRelatorio(linhas) : [];
        for (const a of lidas) if (plausivel(a)) amostras.set(a.codigo, a);
    }
    return [...amostras.values()];
};

/** Abre o PDF no próprio aparelho: o laudo não é enviado a lugar nenhum. */
export const lerLaudoPdf = async (arquivo: File): Promise<AmostraLaudo[]> => {
    const [pdfjs, worker] = await Promise.all([
        import('pdfjs-dist/legacy/build/pdf.mjs'),
        import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const tarefa = pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) });
    try {
        const pdf = await tarefa.promise;
        const paginas: PedacoPdf[][] = [];
        for (let i = 1; i <= Math.min(pdf.numPages, 60); i++) {
            const conteudo = await (await pdf.getPage(i)).getTextContent();
            paginas.push(conteudo.items.flatMap(it => 'str' in it ? [{ texto: it.str, x: it.transform[4], y: it.transform[5] }] : []));
        }
        return lerLaudo(paginas);
    } finally {
        await tarefa.destroy();
    }
};

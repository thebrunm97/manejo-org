/** Tipo de produção a partir do nome do produto ("Alface crespa" -> Hortaliças). */

const LISTAS: [string, string][] = [
    ['Avicultura', 'ovo galinha frango pinto ave codorna pato peru'],
    ['Piscicultura', 'peixe tilapia tambaqui pacu carpa pintado camarao alevino'],
    ['Animais e leite', 'leite queijo porco suino leitao cabra cabrito bode ovelha cordeiro boi vaca bezerro novilho carne coelho'],
    ['Mel', 'mel propolis colmeia'],
    // Antes de frutos e grãos: "feijão vagem", "couve-flor", "tomate cereja", "abóbora moranga".
    ['Hortaliças', 'alface couve rucula agriao almeirao chicoria espinafre acelga repolho brocoli brocolo tomate pepino abobrinha abobora moranga '
        + 'cenoura beterraba rabanete nabo quiabo berinjela beringela jilo pimentao pimenta piripiri vagem ervilha cebola cebolinha alho coentro salsa salsinha '
        + 'hortela manjericao alecrim oregano maxixe chuchu mostarda hortalica verdura tempero'],
    ['Frutos', 'banana manga mamao papaia laranja limao tangerina mexerica bergamota abacate abacaxi ananas goiaba maracuja morango uva melancia melao '
        + 'caju cajuzinho coco acerola jabuticaba pitanga pitaya graviola pinha atemoia lichia figo caqui maca pera pessego ameixa amora framboesa '
        + 'cupuacu acai cacau jaca seriguela umbu cagaita fruta fruto'],
    ['Grãos, raízes e café', 'milho feijao arroz soja sorgo mapira mexoeira trigo aveia amendoim gergelim girassol grao mandioca macaxeira aipim '
        + 'batata inhame cara taro cafe cana'],
    ['Madeira', 'madeira lenha eucalipto mogno teca pinus pinheiro cedro ipe jatoba tora estaca mourao carvao'],
    ['Mudas e flores', 'muda flor rosa orquidea semente'],
];

export const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const singular = (p: string) => p.replace(/oes$/, 'ao').replace(/ns$/, 'm').replace(/s$/, '');

const TIPO_DA_PALAVRA = new Map<string, string>();
for (const [tipo, palavras] of LISTAS) {
    for (const p of palavras.split(' ')) if (!TIPO_DA_PALAVRA.has(singular(p))) TIPO_DA_PALAVRA.set(singular(p), tipo);
}
const ORDEM = LISTAS.map(([tipo]) => tipo);

export const OUTROS_TIPOS = 'Outros';

export function tipoDeProducao(produto: string, atividade?: string | null): string {
    if (semAcento(atividade ?? '') === 'avicultura') return 'Avicultura';
    const achados = semAcento(produto).split(/[^a-z0-9]+/).map(p => TIPO_DA_PALAVRA.get(singular(p))).filter((t): t is string => !!t);
    return achados.sort((a, b) => ORDEM.indexOf(a) - ORDEM.indexOf(b))[0] ?? OUTROS_TIPOS;
}

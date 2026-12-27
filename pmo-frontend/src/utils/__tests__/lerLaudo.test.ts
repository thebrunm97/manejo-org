import { describe, it, expect } from 'vitest';
import { lerLaudo, type PedacoPdf } from '../lerLaudo';

// Mesma disposição dos laudos reais, com dados inventados.
const pagina = (linhas: string[]): PedacoPdf[] =>
    linhas.flatMap((l, i) => l.split('|').map((texto, j) => ({ texto, x: 20 + j * 40, y: 800 - i * 14 }))).reverse();

const tabela = (quimica: string, complementar: string, fisica: string) => pagina([
    'Resultado de Análise Química', 'Cod.|Amostra|pH|P(res)|P(melh)|P(rem)|M.O.|C.O.', quimica,
    'Resultados Complementares', 'Cod.|SB|t|T|V|m', complementar,
    'Resultados de Micronutrientes|Resultados de Análise Física', 'Cod.|B|Cu|Areia|Argila|Silte', fisica,
]);
const COMPLEMENTAR = '10001|COUVE|0-20|3,00|3,00|5,00|60,00|0,00|40,00|10,00|2,00|30,00|50,00|3,00|10,00|4,00|15,00';
const FISICA = '10001|COUVE|0-20|U08+U09|0,25|1,10|22,00|8,0|2,5|3,2|ns|ns|600|300|100|Média';

describe('laudo em tabela', () => {
    it('lê pH em CaCl2 e fósforo por resina, e passa g/kg para %', () => {
        expect(lerLaudo([tabela('10001|COUVE LOTE 7|0-20|5,30|ns|1.018,20|ns|ns|ns|ns|71,00|3,00|0,18|2,30 0,93 0,00|1,20|3,45|2,00', COMPLEMENTAR, FISICA)])).toEqual([{
            codigo: '10001', nome: 'COUVE LOTE 7', profundidade: '0-20', ph: 5.3, metodoPh: 'cacl2', fosforo: 1018.2, metodoFosforo: 'resina',
            potassio: 71, materia_organica: 3.45, v_percent: 60, areia: 60, teor_argila: 30, silte: 10,
        }]);
    });
    it('com os dois métodos no laudo, usa água e Mehlich, os do manual de Minas', () => {
        const [a] = lerLaudo([tabela('10001|COUVE|0-20|5,30|5,90|18,20|9,00|ns|ns|ns|71,00|3,00|0,18|2,30|0,93|0,00|1,20|3,45|2,00', COMPLEMENTAR, FISICA)]);
        expect(a).toMatchObject({ ph: 5.9, metodoPh: 'agua', fosforo: 9, metodoFosforo: 'mehlich' });
    });
    it('coluna a mais ou a menos: não lê, em vez de trocar os números', () => {
        expect(lerLaudo([tabela('10001|COUVE|0-20|5,30|18,20|ns|ns|ns|ns|71,00|3,00|0,18|2,30|0,93|0,00|1,20|3,45|2,00', COMPLEMENTAR, FISICA)])).toEqual([]);
    });
    it('V% que não bate com SB/T e textura que não soma 100% ficam vazios', () => {
        const [a] = lerLaudo([tabela('10001|COUVE|0-20|5,30|ns|18,20|ns|ns|ns|ns|71,00|3,00|0,18|2,30|0,93|0,00|1,20|3,45|2,00', COMPLEMENTAR.replace('60,00', '90,00'), FISICA.replace('|300|', '|500|'))]);
        expect(a.v_percent).toBeUndefined();
        expect(a.teor_argila).toBeUndefined();
    });
});

it('relatório de ensaio: uma amostra por coluna, matéria orgânica em g/dm³', () => {
    expect(lerLaudo([pagina([
        'RELATÓRIO DE ENSAIO', 'Emissão: 31/08/2022', '20001|COUVE / 0-20', '20002|COUVE / 20-40', 'Extração|20001 20002',
        'M.O.|Oxidação|g/dm|IAC|39,0|23,0', 'pH|CaCl|2|pHmetro|-|IAC|4,7|4,6', 'pH|SMP|pHmetro|-|IAC|6,6|6,5',
        'K|Mehlich|Fotometria|mg/dm|Embrapa|97,0|67,0', 'P|Resina|UV|mg/dm|IAC|50,9|6,9', 'V%|Cálculo|%|IAC|67,9|47,5',
    ])])).toEqual([
        { codigo: '20001', nome: 'COUVE', profundidade: '0-20', materia_organica: 3.9, ph: 4.7, metodoPh: 'cacl2', potassio: 97, fosforo: 50.9, metodoFosforo: 'resina', v_percent: 67.9 },
        { codigo: '20002', nome: 'COUVE', profundidade: '20-40', materia_organica: 2.3, ph: 4.6, metodoPh: 'cacl2', potassio: 67, fosforo: 6.9, metodoFosforo: 'resina', v_percent: 47.5 },
    ]);
});

it('modelo desconhecido devolve lista vazia', () => expect(lerLaudo([pagina(['Laudo', '30001|5,0|20|60'])])).toEqual([]));

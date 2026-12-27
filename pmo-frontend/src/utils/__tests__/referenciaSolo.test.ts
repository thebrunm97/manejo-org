import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { avaliarFosforo, avaliarMateriaOrganica, avaliarPh, avaliarV, avisoDeRegiao, converterPh, referenciaDaCultura, ufDoSolo } from '../referenciaSolo';

describe('referenciaDaCultura', () => {
    it.each([
        ['Tomate Cereja', 'Tomate'], ['alface crespa', 'Alface'], ['Couve-flor', 'Couve'], ['Brócolis', 'Brócolis'],
        ['Cebolinha', 'Folhas e temperos'], ['Cebola', 'Cebola e alho'], ['Morango', 'Morango'], ['Moranga', 'Abóbora e abobrinha'],
        ['Milho verde', 'Milho-verde'], ['MILHO', 'Milho'], ['Feijão', 'Feijão'], ['feijão-vagem', 'Vagem e ervilha'],
        ['Mandioca', 'Mandioca'], ['Mandioquinha-salsa', 'Mandioquinha'], ['Batata-doce', 'Batata'], ['Inhame', 'Inhame e cará'],
        ['Café+Banana+Pupunha', 'Café'], ['Banana + café', 'Banana'], ['Manga', 'Abacate e manga'],
    ])('%s → %s', (cultura, nome) => expect(referenciaDaCultura(cultura)?.nome).toBe(nome));

    it.each(['', 'Não informada', 'Pupunha', undefined, null])('%s não tem referência', c =>
        expect(referenciaDaCultura(c)).toBeNull());
});

describe('avaliarPh', () => {
    it('o mesmo número muda de situação conforme o método do laudo', () => {
        expect(avaliarPh('5,6', 'agua', 'Alface')).toMatchObject({ texto: 'Baixo', ideal: '6,0 a 6,5' });
        expect(avaliarPh('5,6', 'cacl2', 'Alface')).toMatchObject({ texto: 'Ideal', ideal: '5,4 a 5,9' });
    });
    it('no morango bate com a tabela da Embrapa nos dois métodos', () => {
        expect(avaliarPh('', 'agua', 'Morango').ideal).toBe('5,0 a 6,0');
        expect(avaliarPh('', 'cacl2', 'Morango').ideal).toBe('4,4 a 5,4');
    });
    it('avisa quando passa do ideal', () => expect(avaliarPh('7', 'agua', 'Morango').texto).toBe('Alto'));
    it('sem método, não julga', () => expect(avaliarPh('6', null, 'Alface')).toEqual({ texto: 'Falta o método', tom: 'neutro' }));
    it('sem cultura, não julga', () => {
        expect(avaliarPh('5', 'cacl2', 'Não informada').texto).toBe('Sem cultura');
        expect(avaliarPh('5', 'cacl2', 'Pupunha').texto).toBe('Sem referência');
        expect(avaliarPh('', null, '').texto).toBe('Sem dado');
    });
});

describe('avaliarV', () => {
    it('60% serve para feijão e é pouco para alface', () => {
        expect(avaliarV('60', 'Feijão').texto).toBe('Ideal');
        expect(avaliarV('60', 'Alface').texto).toBe('Baixo');
    });
    it('acima de 60% já é demais para grãos', () => expect(avaliarV('70', 'Soja').texto).toBe('Alto'));
});

describe('avaliarFosforo', () => {
    it.each([['65', 32], ['60', 48], ['35', 48], ['34,9', 80], ['15', 80], ['14', 120]])('argila %s: hortaliça acima de %i', (argila, critico) => {
        expect(avaliarFosforo(String(critico), 'mehlich', argila, 'Tomate').texto).toBe('Baixo');
        expect(avaliarFosforo(String(critico + 1), 'mehlich', argila, 'Tomate').texto).toBe('Ideal');
    });
    it('lavoura exige um quarto', () => expect(avaliarFosforo('13', 'mehlich', '40', 'Milho')).toMatchObject({ texto: 'Ideal', ideal: 'acima de 12' }));
    it('resina usa a régua do IAC e não precisa da argila', () => {
        expect(avaliarFosforo('60', 'resina', '', 'Tomate')).toMatchObject({ texto: 'Baixo', ideal: 'acima de 60' });
        expect(avaliarFosforo('50,9', 'resina', '', 'Milho')).toMatchObject({ texto: 'Ideal', ideal: 'acima de 40' });
    });
    it('sem método, não julga', () => expect(avaliarFosforo('50', null, '40', 'Tomate').texto).toBe('Falta o método'));
    it('sem argila, pede a argila', () => expect(avaliarFosforo('50', 'mehlich', '', 'Alface').texto).toBe('Falta argila'));
});

it('matéria orgânica segue as classes gerais de Minas', () =>
    expect(['', '2', '4', '4,1'].map(v => avaliarMateriaOrganica(v).texto)).toEqual(['Sem dado', 'Baixo', 'Médio', 'Ideal']));

it('app e assistente do WhatsApp usam a mesma tabela', () =>
    expect(readFileSync('src/data/referenciaSolo.json', 'utf8')).toBe(readFileSync('../pmo-bot-go/internal/solo/referencia_solo.json', 'utf8')));

it('converte o pH nos dois sentidos, e recusa número que não é pH', () => {
    expect(converterPh('5,2', 'cacl2')).toBe('5,8');
    expect(converterPh('5,8', 'agua')).toBe('5,2');
    expect(['', '0,5', '52'].map(v => converterPh(v, 'agua'))).toEqual([null, null, null]);
});

describe('tabela do estado', () => {
    it.each([
        ['MG', '70 ou mais', '6,0 a 6,5'], ['SP', '80 ou mais', '6,0 a 6,5'], ['RS', '80 ou mais', '6,0 ou mais'], ['BA', '70 ou mais', '6,0 a 6,5'],
    ])('alface em %s', (uf, v, ph) => {
        expect(avaliarV('', 'Alface', uf).ideal).toBe(v);
        expect(avaliarPh('', 'agua', 'Alface', uf).ideal).toBe(ph);
    });
    it('sem teto de pH, nunca fica alto', () => expect(avaliarPh('7,2', 'agua', 'Milho', 'SC').texto).toBe('Ideal'));
    it('o aviso diz de onde vem a comparação', () => {
        expect(avisoDeRegiao('Alface', 'MG', 'BR')).toBeNull();
        expect(avisoDeRegiao('Alface', null, 'BR')).toContain('informe o estado');
        expect(avisoDeRegiao('Alface', 'sp', 'BR')).toContain('Mehlich');
        expect(avisoDeRegiao('Alface', 'BA', 'BR')).toContain('tabela de BA');
        expect(avisoDeRegiao('Alface', 'L', 'MZ')).toContain('Moçambique');
    });
    it('província de Moçambique não é confundida com estado', () => expect(ufDoSolo('S', 'MZ')).toBeNull());
});

import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TextoWhatsApp } from './TextoWhatsApp';

const html = (texto: string) => render(<TextoWhatsApp texto={texto} />).container.innerHTML;

describe('TextoWhatsApp', () => {
    it('troca as marcas do WhatsApp por formatação', () => {
        expect(html('*Consulta Técnica:* use _esterco curtido_ e ~ureia~'))
            .toBe('<strong>Consulta Técnica:</strong> use <em>esterco curtido</em> e <s>ureia</s>');
        expect(html('**Dicas de ouro**')).toBe('<strong>Dicas de ouro</strong>');
        expect(html('*negrito com _itálico_ dentro*'))
            .toBe('<strong>negrito com <em>itálico</em> dentro</strong>');
    });

    it('não mexe em asterisco e sublinhado que não são marca', () => {
        for (const texto of ['2 * 3 * 4', 'nome_do_arquivo_novo', '* item da lista', 'a*b*c']) {
            expect(html(texto)).toBe(texto);
        }
    });

    it('não interpreta HTML vindo da mensagem', () => {
        expect(html('*<img src=x>*')).toBe('<strong>&lt;img src=x&gt;</strong>');
    });
});

import { Fragment, type ReactNode } from 'react';

// Marcas do WhatsApp: *negrito*, _itálico_, ~riscado~ e ```código```. A IA às
// vezes manda também **negrito**. Só vale quando a marca encosta no texto e
// não está no meio de uma palavra ("nome_do_arquivo" e "2 * 3 * 4" ficam iguais).
// Sem lookbehind de propósito: no Safari anterior ao 16.4 é erro de sintaxe.
const MARCAS = /```([\s\S]+?)```|(^|[^\w*])(\*\*|[*_~])(?=\S)([^\n]*?\S)\3(?![\w*])/g;

const ELEMENTO = { '**': 'strong', '*': 'strong', _: 'em', '~': 's' } as const;

function formatar(texto: string): ReactNode[] {
    const partes: ReactNode[] = [];
    let fim = 0;
    for (const m of texto.matchAll(MARCAS)) {
        const [inteiro, codigo, antes = '', marca, conteudo] = m;
        partes.push(texto.slice(fim, m.index) + antes);
        if (codigo) {
            partes.push(<code>{codigo}</code>);
        } else {
            const Elemento = ELEMENTO[marca as keyof typeof ELEMENTO];
            partes.push(<Elemento><TextoWhatsApp texto={conteudo} /></Elemento>);
        }
        fim = m.index + inteiro.length;
    }
    partes.push(texto.slice(fim));
    return partes;
}

/** Mostra uma mensagem como ela aparece no WhatsApp, sem os asteriscos. */
export function TextoWhatsApp({ texto }: { texto: string }) {
    return <>{formatar(texto).map((parte, i) => <Fragment key={i}>{parte}</Fragment>)}</>;
}

import { useState } from 'react';
import type { ConflitoDoPlano } from '../../hooks/pmo/usePmoFormLogic';
import { pmoParaPapel, SECOES, type Resposta } from '../../utils/pmoParaPapel';
import { iguais } from '../../utils/planoPorSecao';
import { ResponsiveModal } from '../Common/ResponsiveModal';

type Escolha = 'daqui' | 'servidor';

interface Props {
    conflito: ConflitoDoPlano;
    onEscolher: (escolhas: Record<string, Escolha>) => unknown;
    onDepois: () => void;
}

const emTexto = (r?: Resposta) =>
    [r?.texto, ...(r?.tabela?.linhas ?? []).map(l => l.filter(Boolean).join(' · '))].filter(Boolean).join('\n') || 'Sem resposta';

/** Só as respostas diferentes, como sairiam no papel. */
function diferencas(chave: string, daqui: unknown, doServidor: unknown) {
    const numero = SECOES.find(s => s.chave === chave)?.numero;
    const respostas = (v: unknown) => pmoParaPapel({ [chave]: v }).find(s => s.numero === numero)?.respostas ?? [];
    const [a, b] = [respostas(daqui), respostas(doServidor)];
    return [...new Set([...a, ...b].map(r => r.titulo))]
        .map(titulo => ({ titulo, daqui: a.find(r => r.titulo === titulo), servidor: b.find(r => r.titulo === titulo) }))
        .filter(d => !iguais(d.daqui, d.servidor))
        .map(d => ({ titulo: d.titulo, daqui: emTexto(d.daqui), servidor: emTexto(d.servidor) }));
}

const OPCOES: { valor: Escolha; nome: string }[] = [
    { valor: 'daqui', nome: 'A que está nesta tela' },
    { valor: 'servidor', nome: 'A do WhatsApp ou de outro aparelho' },
];

export default function EscolherVersaoDoPlano({ conflito, onEscolher, onDepois }: Props) {
    const [escolhas, setEscolhas] = useState<Record<string, Escolha>>({});
    const falta = conflito.secoes.some(s => !escolhas[s.chave]);

    return (
        <ResponsiveModal
            isOpen
            onOpenChange={aberto => { if (!aberto) onDepois(); }}
            title="Qual versão você quer manter?"
            description="Esta parte do plano também foi mudada pelo WhatsApp ou em outro aparelho, depois que você abriu esta tela."
            desktopClassName="sm:max-w-xl"
        >
            {conflito.secoes.map(({ chave, daqui, doServidor }) => {
                const secao = SECOES.find(s => s.chave === chave);
                const itens = diferencas(chave, daqui, doServidor);
                return (
                    <fieldset key={chave} className="mb-5">
                        <legend className="mb-2 text-base font-bold text-slate-900">
                            {secao ? `${secao.numero}. ${secao.titulo}` : 'Outros dados do plano'}
                        </legend>
                        <div className="grid gap-3 sm:grid-cols-2">
                            {OPCOES.map(({ valor, nome }) => (
                                <label
                                    key={valor}
                                    className={`block cursor-pointer rounded-xl border-2 p-3 ${escolhas[chave] === valor ? 'border-emerald-700 bg-emerald-50' : 'border-slate-300 bg-white'}`}
                                >
                                    <span className="flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-900">
                                        <input
                                            type="radio"
                                            name={chave}
                                            checked={escolhas[chave] === valor}
                                            onChange={() => setEscolhas(e => ({ ...e, [chave]: valor }))}
                                            className="h-5 w-5 shrink-0 accent-emerald-700"
                                        />
                                        {nome}
                                    </span>
                                    {itens.map(d => (
                                        <span key={d.titulo} className="mt-2 block text-sm text-slate-700">
                                            <span className="block text-xs font-semibold text-slate-500">{d.titulo}</span>
                                            <span className="whitespace-pre-line break-words">{d[valor]}</span>
                                        </span>
                                    ))}
                                </label>
                            ))}
                        </div>
                    </fieldset>
                );
            })}
            <div className="mb-4 grid gap-2">
                <button
                    type="button"
                    disabled={falta}
                    onClick={() => onEscolher(escolhas)}
                    className="min-h-12 w-full rounded-xl bg-emerald-700 px-3 text-base font-semibold text-white disabled:opacity-50"
                >
                    Salvar com esta escolha
                </button>
                <button type="button" onClick={onDepois} className="min-h-11 w-full rounded-xl px-3 text-sm font-semibold text-slate-700">
                    Escolher depois
                </button>
            </div>
        </ResponsiveModal>
    );
}

import React, { useEffect, useRef, useState } from 'react';
import { AlarmClock, ArrowLeft, Camera, CheckCheck, CloudSun, type LucideIcon, Mic, MoreVertical, Paperclip, Phone, Play, RotateCcw, ShoppingBasket, Smile, Sprout, Video, Wallet } from 'lucide-react';
import Simbolo from './Simbolo';

// As falas seguem as do bot de verdade (pmo-bot-go/internal/state). Mudou lá,
// muda aqui: a home não pode prometer uma conversa que não acontece.

type Fala = { de: 'produtor' | 'bot'; hora: string; conteudo: React.ReactNode };

const ONDA = [5, 9, 14, 8, 17, 12, 20, 10, 15, 7, 18, 13, 9, 16, 6, 11, 19, 8, 12, 5];

const Campo: React.FC<{ nome: string; children: React.ReactNode }> = ({ nome, children }) => (
    <span className="block">• <strong>{nome}:</strong> {children}</span>
);

const Audio: React.FC<{ children: string }> = ({ children }) => (
    <>
        <span className="flex items-center gap-2 w-52">
            <Play size={20} className="shrink-0 fill-slate-500 text-slate-500" />
            <span className="flex-1 flex items-center justify-between h-6">
                {ONDA.map((altura, i) => <span key={i} className="w-[3px] rounded-full bg-slate-400" style={{ height: altura }} />)}
            </span>
            <Mic size={16} className="shrink-0 text-sky-500" />
        </span>
        <span className="block mt-1 italic text-slate-600">“{children}”</span>
    </>
);
const Titulo: React.FC<{ children: string }> = ({ children }) => <strong className="block mb-1">{children}</strong>;

const dia = (soma: number, opcoes: Intl.DateTimeFormatOptions) => {
    const d = new Date();
    d.setDate(d.getDate() + soma);
    return d.toLocaleDateString('pt-BR', opcoes);
};
const hoje = dia(0, { day: '2-digit', month: '2-digit', year: 'numeric' });
const lote = `COL-${hoje.split('/').reverse().join('')}-TOM-482`;

const produtor = (hora: string, conteudo: React.ReactNode): Fala => ({ de: 'produtor', hora, conteudo });
const bot = (hora: string, conteudo: React.ReactNode): Fala => ({ de: 'bot', hora, conteudo });

// `tempos`: quando cada fala aparece, em ms. O bot "digita" no intervalo antes da dele.
type Exemplo = { nome: string; Icone: LucideIcon; resumo: string; tempos: number[]; falas: Fala[] };

const EXEMPLOS: Exemplo[] = [
    {
        nome: 'Plantio', Icone: Sprout,
        resumo: 'o produtor manda um áudio dizendo “Semeei tomate hoje”. O bot pergunta a quantidade, ele responde 200 gramas, confere o registro, diz “sim”, e fica tudo anotado no caderno.',
        tempos: [500, 2600, 4300, 6400, 8600, 10200],
        falas: [
            produtor('10:42', <Audio>Semeei tomate hoje</Audio>),
            bot('10:42', 'Quanto foi de tomate? Pode dizer em gramas, bandejas ou número de mudas.'),
            produtor('10:43', '200 gramas'),
            bot('10:43', (
                <>
                    <Titulo>📝 Confirma o registro de mudas ou sementes?</Titulo>
                    <Campo nome="Cultura">Tomate</Campo>
                    <Campo nome="Quantidade">200 g</Campo>
                    <Campo nome="Data">hoje</Campo>
                    <span className="block mt-1">Responda <strong>SIM</strong> para salvar.</span>
                </>
            )),
            produtor('10:43', 'Sim'),
            bot('10:43', '✅ Anotado no seu caderno.'),
        ],
    },
    {
        nome: 'Colheita', Icone: ShoppingBasket,
        resumo: 'o produtor manda um áudio dizendo “Colhi 30 quilos de tomate no canteiro 3”, confere o registro, diz “sim”, e a colheita ganha um número de lote.',
        tempos: [500, 2800, 5400, 7000],
        falas: [
            produtor('10:43', <Audio>Colhi 30 quilos de tomate no canteiro 3</Audio>),
            bot('10:43', (
                <>
                    <Titulo>📝 Confirma o registro de colheita?</Titulo>
                    <Campo nome="Cultura">tomate</Campo>
                    <Campo nome="Quantidade">30 kg</Campo>
                    <Campo nome="Data">{hoje}</Campo>
                    <Campo nome="Local">canteiro 3</Campo>
                    <span className="block mt-1">Responda <strong>SIM</strong> para salvar, ou me diga o que corrigir. Ainda não salvei nada.</span>
                </>
            )),
            produtor('10:43', 'Sim'),
            bot('10:43', `✅ Colheita de 30 kg de tomate registrada com sucesso (Lote: ${lote}).`),
        ],
    },
    {
        nome: 'Tempo', Icone: CloudSun,
        resumo: 'o produtor pergunta “Vai chover amanhã?” e o bot responde com a previsão da cidade dele.',
        tempos: [500, 2600],
        falas: [
            produtor('10:43', 'Vai chover amanhã?'),
            bot('10:43', (
                <>
                    <Titulo>🌦️ Previsão do tempo — Uberlândia/MG</Titulo>
                    <strong className="block">Amanhã, {dia(1, { weekday: 'long' }).replace('-feira', '')}, {dia(1, { day: '2-digit', month: '2-digit' })}</strong>
                    <span className="block">🌦️ Pode chover (chance de chuva: 55%)</span>
                    <span className="block">🌡️ 19 a 29 °C · pancadas de chuva</span>
                </>
            )),
        ],
    },
    {
        nome: 'Saldo', Icone: Wallet,
        resumo: 'o produtor pergunta qual é o saldo do mês e o bot mostra receitas, despesas e quanto sobrou.',
        tempos: [500, 2600],
        falas: [
            produtor('10:43', <Audio>Qual o meu saldo deste mês?</Audio>),
            bot('10:43', (
                <>
                    <Titulo>{`💰 Balanço — ${dia(0, { month: 'long' })}/${dia(0, { year: 'numeric' })}`}</Titulo>
                    <span className="block">• Receitas: R$ 8.420,00</span>
                    <span className="block">• Despesas: R$ 2.210,00</span>
                    <span className="block my-1"><strong>Saldo:</strong> R$ 6.210,00</span>
                    <span className="block">Maiores despesas:</span>
                    <span className="block">• Insumos: R$ 1.450,00</span>
                    <span className="block">• Energia/Água: R$ 760,00</span>
                </>
            )),
        ],
    },
    {
        nome: 'Lembrete', Icone: AlarmClock,
        resumo: 'o produtor pede “Me lembra de regar a horta amanhã às 7h” e o bot agenda. Na hora marcada, chega o aviso no WhatsApp.',
        tempos: [500, 2600, 5400],
        falas: [
            produtor('10:43', 'Me lembra de regar a horta amanhã às 7h'),
            bot('10:43', `✅ Lembrete agendado: regar a horta, amanhã, ${dia(1, { day: '2-digit', month: '2-digit' })} às 07:00.`),
            bot('07:00', (
                <>
                    <span className="block mb-1">⏰ <strong>Lembrete</strong>: regar a horta</span>
                    Quando fizer, me conte que eu registro no caderno.
                </>
            )),
        ],
    },
];
// Tempo para ler a última fala antes de passar para o próximo exemplo.
const PAUSA = 4500;

// O celular nunca abre vazio: em cima fica uma conversa de mais cedo, como no WhatsApp.
const maisCedo = (i: number) => (i ? EXEMPLOS[i - 1].falas : [...EXEMPLOS[2].falas, ...EXEMPLOS[3].falas]).map(f => ({ ...f, hora: '09:15' }));

const semMovimento = () =>
    typeof IntersectionObserver === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

const Balao: React.FC<{ fala: Fala; parado?: boolean }> = ({ fala: { de, hora, conteudo }, parado }) => {
    const meu = de === 'produtor';
    return (
        <div className={`relative shrink-0 max-w-[86%] px-2.5 pt-1.5 pb-1 rounded-lg shadow-sm ${parado ? '' : 'animate-fade-in-up motion-reduce:animate-none'} ${meu ? 'self-end bg-[#d9fdd3] rounded-tr-none' : 'self-start bg-white rounded-tl-none'}`}>
            <span className={`absolute top-0 w-0 h-0 border-t-[9px] border-t-current border-x-[8px] border-x-transparent ${meu ? '-right-2 text-[#d9fdd3]' : '-left-2 text-white'}`} />
            <div>{conteudo}</div>
            <div className="flex items-center justify-end gap-1 text-[11px] leading-4 text-slate-500">
                {hora}{meu && <CheckCheck size={15} className="text-sky-500" />}
            </div>
        </div>
    );
};

const Digitando: React.FC = () => (
    <div className="shrink-0 self-start bg-white rounded-lg rounded-tl-none shadow-sm px-3 py-3 flex gap-1" data-testid="digitando">
        {[0, 150, 300].map(atraso => (
            <span key={atraso} className="w-2 h-2 rounded-full bg-slate-400 animate-bounce" style={{ animationDelay: `${atraso}ms` }} />
        ))}
    </div>
);

const ConversaDeExemplo: React.FC = () => {
    const [atual, setAtual] = useState(0);
    const { falas, tempos, resumo } = EXEMPLOS[atual];
    const [vistas, setVistas] = useState(0);
    const [rodada, setRodada] = useState(0);
    // Passa sozinho uma vez por todos os exemplos. Escolheu um, para de passar.
    const [sozinho, setSozinho] = useState(true);
    const celular = useRef<HTMLDivElement>(null);

    const abrir = (i: number) => { setAtual(i); setVistas(0); setRodada(r => r + 1); };
    const escolher = (i: number) => { setSozinho(false); abrir(i); };

    useEffect(() => {
        if (semMovimento() || !celular.current) return;
        const relogios: ReturnType<typeof setTimeout>[] = [];
        const observador = new IntersectionObserver(([entrada]) => {
            if (!entrada.isIntersecting) return;
            observador.disconnect();
            tempos.forEach((ms, i) => relogios.push(setTimeout(() => setVistas(i + 1), ms)));
            if (sozinho && atual < EXEMPLOS.length - 1) relogios.push(setTimeout(() => abrir(atual + 1), tempos[tempos.length - 1] + PAUSA));
        }, { threshold: 0.3 });
        observador.observe(celular.current);
        return () => {
            observador.disconnect();
            relogios.forEach(clearTimeout);
        };
    }, [rodada, atual, sozinho, tempos]);

    const visiveis = semMovimento() ? falas.length : vistas;
    const acabou = visiveis === falas.length;
    const botDigita = visiveis > 0 && !acabou && falas[visiveis].de === 'bot';

    return (
        <figure className="w-full max-w-[340px] mx-auto">
            <div role="group" aria-label="Exemplos de conversa" className="flex gap-0.5 sm:gap-1 p-1 sm:p-1.5 sm:-mx-4 mb-5 rounded-2xl bg-white border border-agro-floresta/15">
                {EXEMPLOS.map(({ nome, Icone }, i) => (
                    <button key={nome} type="button" aria-pressed={i === atual} onClick={() => escolher(i)}
                        className={`flex-auto min-h-[60px] px-1.5 sm:px-2.5 flex flex-col items-center justify-center gap-1.5 rounded-xl text-xs sm:text-[13px] leading-none font-semibold transition-colors ${i === atual ? 'bg-emerald-700 text-white' : 'hover:bg-emerald-50'}`}>
                        <Icone size={20} aria-hidden /> {nome}
                    </button>
                ))}
            </div>
            <p className="sr-only">Exemplo: {resumo}</p>
            <div ref={celular} aria-hidden className="rounded-[2.5rem] border-[9px] border-slate-900 bg-slate-900 shadow-2xl overflow-hidden text-[14px] leading-snug text-slate-900">
                <div className="bg-[#008069] text-white">
                    <div className="relative flex justify-between items-center px-5 pt-2 text-[11px] font-semibold">
                        <span>10:43</span>
                        <span className="absolute left-1/2 top-2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-slate-900" />
                        <span>4G</span>
                    </div>
                    <div className="flex items-center gap-2 px-2.5 py-2">
                        <ArrowLeft size={20} />
                        <Simbolo className="w-9 h-9" />
                        <span className="flex-1 min-w-0">
                            <span className="block font-semibold text-base leading-tight">ManejoORG</span>
                            <span className="block text-xs text-white/85">{botDigita ? 'digitando…' : 'online'}</span>
                        </span>
                        <Video size={20} /><Phone size={18} className="mx-2" /><MoreVertical size={20} />
                    </div>
                </div>

                {/* Altura fixa: a página não pula, e as falas sobem como no WhatsApp. */}
                <div className="h-[470px] overflow-hidden bg-[#efeae2] px-3.5 py-3 flex flex-col justify-end gap-2">
                    {maisCedo(atual).map((fala, i) => <Balao key={`antes-${atual}-${i}`} fala={fala} parado />)}
                    <div className="contents" data-testid="conversa">
                        {falas.slice(0, visiveis).map((fala, i) => <Balao key={`${rodada}-${i}`} fala={fala} />)}
                        {botDigita && <Digitando />}
                    </div>
                </div>

                <div className="bg-[#efeae2] px-2 pb-3 pt-1 flex items-center gap-1.5">
                    <span className="flex-1 flex items-center gap-2 bg-white rounded-full px-3 py-2.5 text-slate-500">
                        <Smile size={20} /><span className="flex-1">Mensagem</span><Paperclip size={18} /><Camera size={18} />
                    </span>
                    <span className="w-11 h-11 rounded-full bg-[#008069] text-white flex items-center justify-center"><Mic size={20} /></span>
                </div>
            </div>
            <figcaption className="flex items-center justify-center gap-2 mt-3 min-h-[44px] text-sm text-agro-floresta/70">
                Exemplo de conversa
                {acabou && !semMovimento() && (
                    <button type="button" onClick={() => escolher(atual)}
                        className="inline-flex items-center gap-1.5 min-h-[44px] px-2 font-semibold text-emerald-800 hover:underline">
                        <RotateCcw size={15} aria-hidden /> Ver de novo
                    </button>
                )}
            </figcaption>
        </figure>
    );
};

export default ConversaDeExemplo;

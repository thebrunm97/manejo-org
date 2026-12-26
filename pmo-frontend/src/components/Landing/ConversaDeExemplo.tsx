import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Camera, CheckCheck, Mic, MoreVertical, Paperclip, Phone, Play, RotateCcw, Smile, Tractor, Video } from 'lucide-react';

// As falas seguem as do bot de verdade (pmo-bot-go/internal/state). Mudou lá,
// muda aqui: a home não pode prometer uma conversa que não acontece.

type Fala = { de: 'produtor' | 'bot'; hora: string; conteudo: React.ReactNode };

const ONDA = [5, 9, 14, 8, 17, 12, 20, 10, 15, 7, 18, 13, 9, 16, 6, 11, 19, 8, 12, 5];

const Campo: React.FC<{ nome: string; children: React.ReactNode }> = ({ nome, children }) => (
    <span className="block">• <strong>{nome}:</strong> {children}</span>
);

const FALAS: Fala[] = [
    {
        de: 'produtor', hora: '10:42', conteudo: (
            <>
                <span className="flex items-center gap-2 w-52">
                    <Play size={20} className="shrink-0 fill-slate-500 text-slate-500" />
                    <span className="flex items-center gap-[3px] h-6">
                        {ONDA.map((altura, i) => <span key={i} className="w-[3px] rounded-full bg-slate-400" style={{ height: altura }} />)}
                    </span>
                    <Mic size={16} className="shrink-0 text-sky-500" />
                </span>
                <span className="block mt-1 italic text-slate-600">“Semeei tomate hoje”</span>
            </>
        ),
    },
    { de: 'bot', hora: '10:42', conteudo: 'Quanto foi de tomate? Pode dizer em gramas, bandejas ou número de mudas.' },
    { de: 'produtor', hora: '10:43', conteudo: '200 gramas' },
    {
        de: 'bot', hora: '10:43', conteudo: (
            <>
                <strong className="block mb-1">📝 Confirma o registro de mudas ou sementes?</strong>
                <Campo nome="Cultura">Tomate</Campo>
                <Campo nome="Quantidade">200 g</Campo>
                <Campo nome="Data">hoje</Campo>
                <span className="block mt-1">Responda <strong>SIM</strong> para salvar.</span>
            </>
        ),
    },
    { de: 'produtor', hora: '10:43', conteudo: 'Sim' },
    { de: 'bot', hora: '10:43', conteudo: '✅ Anotado no seu caderno.' },
];

// Quando cada fala aparece, em ms. O bot "digita" no intervalo antes da dele.
const TEMPOS = [500, 2600, 4300, 6400, 8600, 10200];

const semMovimento = () =>
    typeof IntersectionObserver === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

const Balao: React.FC<{ fala: Fala }> = ({ fala: { de, hora, conteudo } }) => {
    const meu = de === 'produtor';
    return (
        <div className={`relative max-w-[86%] px-2.5 pt-1.5 pb-1 rounded-lg shadow-sm animate-fade-in-up motion-reduce:animate-none ${meu ? 'self-end bg-[#d9fdd3] rounded-tr-none' : 'self-start bg-white rounded-tl-none'}`}>
            <span className={`absolute top-0 w-0 h-0 border-t-[9px] border-t-current border-x-[8px] border-x-transparent ${meu ? '-right-2 text-[#d9fdd3]' : '-left-2 text-white'}`} />
            <div>{conteudo}</div>
            <div className="flex items-center justify-end gap-1 text-[11px] leading-4 text-slate-500">
                {hora}{meu && <CheckCheck size={15} className="text-sky-500" />}
            </div>
        </div>
    );
};

const Digitando: React.FC = () => (
    <div className="self-start bg-white rounded-lg rounded-tl-none shadow-sm px-3 py-3 flex gap-1" data-testid="digitando">
        {[0, 150, 300].map(atraso => (
            <span key={atraso} className="w-2 h-2 rounded-full bg-slate-400 animate-bounce" style={{ animationDelay: `${atraso}ms` }} />
        ))}
    </div>
);

const ConversaDeExemplo: React.FC = () => {
    const [visiveis, setVisiveis] = useState(() => (semMovimento() ? FALAS.length : 0));
    const [rodada, setRodada] = useState(0);
    const celular = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (semMovimento() || !celular.current) return;
        const relogios: ReturnType<typeof setTimeout>[] = [];
        const observador = new IntersectionObserver(([entrada]) => {
            if (!entrada.isIntersecting) return;
            observador.disconnect();
            TEMPOS.forEach((ms, i) => relogios.push(setTimeout(() => setVisiveis(i + 1), ms)));
        }, { threshold: 0.3 });
        observador.observe(celular.current);
        return () => {
            observador.disconnect();
            relogios.forEach(clearTimeout);
        };
    }, [rodada]);

    const acabou = visiveis === FALAS.length;
    const botDigita = visiveis > 0 && !acabou && FALAS[visiveis].de === 'bot';

    return (
        <figure className="w-full max-w-[340px] mx-auto">
            <p className="sr-only">
                Exemplo: o produtor manda um áudio dizendo “Semeei tomate hoje”. O bot pergunta a quantidade, ele responde
                200 gramas, confere o registro, diz “sim”, e fica tudo anotado no caderno.
            </p>
            <div ref={celular} aria-hidden className="rounded-[2.5rem] border-[9px] border-slate-900 bg-slate-900 shadow-2xl overflow-hidden text-[14px] leading-snug text-slate-900">
                <div className="bg-[#008069] text-white">
                    <div className="relative flex justify-between items-center px-5 pt-2 text-[11px] font-semibold">
                        <span>10:43</span>
                        <span className="absolute left-1/2 top-2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-slate-900" />
                        <span>4G</span>
                    </div>
                    <div className="flex items-center gap-2 px-2.5 py-2">
                        <ArrowLeft size={20} />
                        <span className="w-9 h-9 rounded-full bg-white text-emerald-700 flex items-center justify-center"><Tractor size={20} /></span>
                        <span className="flex-1 min-w-0">
                            <span className="block font-semibold text-base leading-tight">ManejoORG</span>
                            <span className="block text-xs text-white/85">{botDigita ? 'digitando…' : 'online'}</span>
                        </span>
                        <Video size={20} /><Phone size={18} className="mx-2" /><MoreVertical size={20} />
                    </div>
                </div>

                {/* Altura fixa: a página não pula, e as falas sobem como no WhatsApp. */}
                <div className="h-[500px] overflow-hidden bg-[#efeae2] px-3.5 py-3 flex flex-col justify-end gap-2" data-testid="conversa">
                    {FALAS.slice(0, visiveis).map((fala, i) => <Balao key={`${rodada}-${i}`} fala={fala} />)}
                    {botDigita && <Digitando />}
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
                    <button type="button" onClick={() => { setVisiveis(0); setRodada(r => r + 1); }}
                        className="inline-flex items-center gap-1.5 min-h-[44px] px-2 font-semibold text-emerald-800 hover:underline">
                        <RotateCcw size={15} aria-hidden /> Ver de novo
                    </button>
                )}
            </figcaption>
        </figure>
    );
};

export default ConversaDeExemplo;

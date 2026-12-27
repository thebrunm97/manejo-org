import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    ArrowLeft,
    ChevronDown,
    ChevronsDown,
    ExternalLink,
    Rocket,
    Search,
    Sparkles,
    Tag,
    Wrench,
    CheckCircle2,
    X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { changelogData, formatDate, type ChangelogEntry } from '../data/changelog';
import { cn } from '../utils/cn';

const VERSOES_RECENTES = 5;

type SectionType = ChangelogEntry['sections'][number]['type'];
type FilterCategory = 'all' | SectionType;

const CATEGORY_META: Record<
    SectionType,
    { label: string; icon: React.ComponentType<{ size?: number; className?: string }>; iconClass: string }
> = {
    New: { label: 'Novidades', icon: Sparkles, iconClass: 'text-emerald-700' },
    Improvements: { label: 'Melhorias', icon: Rocket, iconClass: 'text-emerald-700' },
    Fixes: { label: 'Correções', icon: CheckCircle2, iconClass: 'text-stone-600' },
    Patches: { label: 'Ajustes', icon: Wrench, iconClass: 'text-stone-600' },
};

const FILTER_OPTIONS: { value: FilterCategory; label: string }[] = [
    { value: 'all', label: 'Todas' },
    { value: 'New', label: 'Novidades' },
    { value: 'Improvements', label: 'Melhorias' },
    { value: 'Fixes', label: 'Correções' },
    { value: 'Patches', label: 'Ajustes' },
];

const sectionKey = (version: string, type: SectionType, idx: number) => `${version}::${type}::${idx}`;

const normalizeText = (value: string) =>
    value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();

const ChangelogPage: React.FC = () => {
    const [mostrarTodas, setMostrarTodas] = useState(false);
    const [busca, setBusca] = useState('');
    const [categoria, setCategoria] = useState<FilterCategory>('all');
    const [secoesAbertas, setSecoesAbertas] = useState<Record<string, boolean>>(() => {
        const primeira = changelogData[0];
        if (!primeira) return {};
        return Object.fromEntries(
            primeira.sections.map((sec, idx) => [sectionKey(primeira.version, sec.type, idx), true])
        );
    });

    const searchInputRef = useRef<HTMLInputElement>(null);
    const navigate = useNavigate();
    const { user } = useAuth();

    const handleBack = () => {
        navigate(user ? '/dashboard' : '/');
    };

    // Atalho "/" para focar a busca, como na página de novidades da Google.
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
            const target = e.target as HTMLElement | null;
            if (
                target &&
                (target.tagName === 'INPUT' ||
                    target.tagName === 'TEXTAREA' ||
                    target.tagName === 'SELECT' ||
                    target.isContentEditable)
            ) {
                return;
            }
            e.preventDefault();
            searchInputRef.current?.focus();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    const latestVersion = changelogData[0]?.version || '1.0.0';
    const termoNormalizado = normalizeText(busca.trim());
    const filtroAtivo = termoNormalizado.length > 0 || categoria !== 'all';

    const entradasFiltradas = useMemo(() => {
        const base = filtroAtivo || mostrarTodas ? changelogData : changelogData.slice(0, VERSOES_RECENTES);

        return base
            .map((entry) => {
                const sectionsByCategory =
                    categoria === 'all'
                        ? entry.sections
                        : entry.sections.filter((sec) => sec.type === categoria);

                if (sectionsByCategory.length === 0) return null;

                if (!termoNormalizado) {
                    return { ...entry, sections: sectionsByCategory };
                }

                const headerMatch =
                    normalizeText(entry.version).includes(termoNormalizado) ||
                    normalizeText(entry.title).includes(termoNormalizado) ||
                    normalizeText(entry.description).includes(termoNormalizado) ||
                    normalizeText(formatDate(entry.date)).includes(termoNormalizado);

                const matchingSections = sectionsByCategory
                    .map((sec) => {
                        const filteredItems = sec.items.filter((item) =>
                            normalizeText(item).includes(termoNormalizado)
                        );
                        if (filteredItems.length > 0) {
                            return { ...sec, items: filteredItems };
                        }
                        return headerMatch ? sec : null;
                    })
                    .filter((sec): sec is ChangelogEntry['sections'][number] => sec !== null);

                if (matchingSections.length === 0) return null;

                return { ...entry, sections: matchingSections };
            })
            .filter((entry): entry is ChangelogEntry => entry !== null);
    }, [categoria, filtroAtivo, mostrarTodas, termoNormalizado]);

    const todasChavesVisiveis = useMemo(
        () =>
            entradasFiltradas.flatMap((entry) =>
                entry.sections.map((sec, idx) => sectionKey(entry.version, sec.type, idx))
            ),
        [entradasFiltradas]
    );

    const todasExpandidas =
        todasChavesVisiveis.length > 0 &&
        todasChavesVisiveis.every((key) => filtroAtivo || Boolean(secoesAbertas[key]));

    const handleToggleAll = () => {
        if (todasChavesVisiveis.length === 0) return;
        const proximoEstado = !todasExpandidas;
        setSecoesAbertas((prev) => {
            const next = { ...prev };
            for (const key of todasChavesVisiveis) {
                next[key] = proximoEstado;
            }
            return next;
        });
    };

    const handleToggleSection = (key: string) => {
        setSecoesAbertas((prev) => ({ ...prev, [key]: !prev[key] }));
    };

    const limparFiltros = () => {
        setBusca('');
        setCategoria('all');
    };

    return (
        <div className="min-h-screen bg-slate-50 font-sans text-stone-900">
            {/* Barra superior limpa */}
            <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur-md">
                <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 md:px-6">
                    <button
                        type="button"
                        onClick={handleBack}
                        aria-label="Voltar para a página anterior"
                        className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-stone-700 transition-colors hover:bg-stone-100 hover:text-stone-900 outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                    >
                        <ArrowLeft size={18} />
                        <span>Voltar</span>
                    </button>

                    <div className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-semibold text-stone-700">
                        <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
                        <span className="font-mono">v{latestVersion}</span>
                    </div>
                </div>
            </header>

            <main className="mx-auto max-w-4xl px-4 py-8 md:px-6 md:py-12">
                {/* Cabeçalho */}
                <section className="mb-6 md:mb-8">
                    <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                        Novidades da Plataforma
                    </p>
                    <h1 className="mt-1.5 font-outfit text-3xl font-bold tracking-tight text-stone-900 md:text-4xl">
                        Novidades do ManejoORG
                    </h1>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600 md:text-base">
                        Acompanhe cada melhoria, nova ferramenta e ajuste que criamos para simplificar sua vida no campo.
                    </p>
                </section>

                {/* Barra de busca, filtros e expandir/recolher */}
                <section
                    aria-label="Filtros de versões"
                    className="mb-6 rounded-2xl border border-stone-200 bg-white p-3 md:mb-8 md:p-4"
                >
                    <div className="flex items-center gap-2">
                        <div className="relative flex min-h-11 flex-1 items-center rounded-full border border-stone-300 bg-white transition-colors focus-within:border-emerald-700 focus-within:ring-2 focus-within:ring-emerald-700/15">
                            <Search
                                size={16}
                                aria-hidden="true"
                                className="pointer-events-none absolute left-3.5 text-stone-400"
                            />
                            <input
                                ref={searchInputRef}
                                type="search"
                                value={busca}
                                onChange={(e) => setBusca(e.target.value)}
                                placeholder="Buscar versões, novidades ou correções..."
                                aria-label="Buscar versões, novidades ou correções"
                                className="w-full min-w-0 rounded-full border-none bg-transparent py-2 pl-10 pr-10 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-0"
                            />
                            <div className="absolute right-2.5 flex items-center gap-1">
                                {busca ? (
                                    <button
                                        type="button"
                                        onClick={() => setBusca('')}
                                        aria-label="Limpar busca"
                                        className="flex h-7 w-7 items-center justify-center rounded-full bg-stone-100 text-stone-600 transition-colors hover:bg-stone-200 hover:text-stone-900"
                                    >
                                        <X size={14} />
                                    </button>
                                ) : (
                                    <kbd
                                        aria-hidden="true"
                                        title="Pressione / para buscar"
                                        className="hidden h-6 min-w-6 items-center justify-center rounded-md border border-stone-200 bg-stone-50 px-1.5 font-mono text-[11px] font-medium text-stone-500 sm:inline-flex"
                                    >
                                        /
                                    </kbd>
                                )}
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={handleToggleAll}
                            disabled={todasChavesVisiveis.length === 0 || filtroAtivo}
                            aria-expanded={todasExpandidas}
                            aria-label={todasExpandidas ? 'Recolher tudo' : 'Expandir tudo'}
                            className="flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-stone-300 bg-white px-3.5 text-xs font-semibold text-stone-800 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4 sm:text-sm"
                        >
                            <ChevronsDown
                                size={15}
                                aria-hidden="true"
                                className={cn('transition-transform duration-200', todasExpandidas && 'rotate-180')}
                            />
                            <span className="hidden sm:inline">
                                {todasExpandidas ? 'Recolher tudo' : 'Expandir tudo'}
                            </span>
                        </button>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <div
                            role="group"
                            aria-label="Filtrar por tipo de atualização"
                            className="flex flex-wrap items-center gap-1.5"
                        >
                            {FILTER_OPTIONS.map((opt) => {
                                const ativo = categoria === opt.value;
                                return (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => setCategoria(opt.value)}
                                        aria-pressed={ativo}
                                        className={cn(
                                            'rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors',
                                            ativo
                                                ? 'border-emerald-700 bg-emerald-700 text-white'
                                                : 'border-stone-200 bg-white text-stone-700 hover:border-stone-400 hover:bg-stone-50'
                                        )}
                                    >
                                        {opt.label}
                                    </button>
                                );
                            })}
                        </div>

                        {filtroAtivo && (
                            <div className="flex items-center gap-2 text-xs text-stone-600">
                                <span>
                                    Mostrando {entradasFiltradas.length} de {changelogData.length} versões
                                </span>
                                <button
                                    type="button"
                                    onClick={limparFiltros}
                                    className="font-semibold text-emerald-700 hover:underline"
                                >
                                    Limpar
                                </button>
                            </div>
                        )}
                    </div>
                </section>

                {/* Lista de versões (2 colunas no desktop, card limpo à direita) */}
                {entradasFiltradas.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-stone-300 bg-white px-6 py-10 text-center">
                        <Tag size={24} className="mb-2 text-stone-400" aria-hidden="true" />
                        <p className="font-outfit text-base font-bold text-stone-900">
                            Nenhuma atualização encontrada
                        </p>
                        <p className="mt-1 text-sm text-stone-600">
                            Tente outro termo de busca ou volte para todas as categorias.
                        </p>
                        <button
                            type="button"
                            onClick={limparFiltros}
                            className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-800 transition-colors hover:bg-stone-100"
                        >
                            Limpar filtros
                        </button>
                    </div>
                ) : (
                    <div className="space-y-4 md:space-y-5">
                        {entradasFiltradas.map((entry) => {
                            const isLatest = entry.version === latestVersion;
                            return (
                                <article
                                    key={entry.version}
                                    className="grid grid-cols-1 items-start gap-2 md:grid-cols-[148px_1fr] md:gap-6"
                                >
                                    {/* Coluna de versão e data */}
                                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 md:block md:pt-4">
                                        <div className="flex items-center gap-2">
                                            <span className="font-mono text-[15px] font-bold text-stone-900">
                                                v{entry.version}
                                            </span>
                                            {isLatest && (
                                                <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                                                    Atual
                                                </span>
                                            )}
                                        </div>
                                        <time className="text-xs font-medium text-stone-500 md:mt-1 md:block">
                                            {formatDate(entry.date)}
                                        </time>
                                    </div>

                                    {/* Card da versão */}
                                    <div className="rounded-2xl border border-stone-200 bg-white p-4 transition-colors hover:border-stone-400 md:p-5">
                                        <h2 className="font-outfit text-lg font-bold leading-snug text-stone-900 break-words md:text-xl">
                                            {entry.title}
                                        </h2>
                                        <p className="mt-1.5 text-sm leading-relaxed text-stone-600">
                                            {entry.description}
                                        </p>

                                        {/* Seções recolhíveis */}
                                        <div className="mt-4 divide-y divide-stone-200 border-t border-stone-200">
                                            {entry.sections.map((section, sIndex) => {
                                                const key = sectionKey(entry.version, section.type, sIndex);
                                                const aberta = filtroAtivo || Boolean(secoesAbertas[key]);
                                                const meta = CATEGORY_META[section.type];
                                                const Icon = meta.icon;

                                                return (
                                                    <div key={key}>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleToggleSection(key)}
                                                            aria-expanded={aberta}
                                                            className="flex w-full items-center justify-between gap-3 py-3 text-left text-sm font-semibold text-stone-900 transition-colors hover:text-emerald-800"
                                                        >
                                                            <span className="inline-flex items-center gap-2">
                                                                <Icon size={15} className={meta.iconClass} />
                                                                <span>{meta.label}</span>
                                                                <span className="text-xs font-normal text-stone-500">
                                                                    ({section.items.length})
                                                                </span>
                                                            </span>
                                                            <ChevronDown
                                                                size={16}
                                                                aria-hidden="true"
                                                                className={cn(
                                                                    'shrink-0 text-stone-400 transition-transform duration-200',
                                                                    aberta && 'rotate-180'
                                                                )}
                                                            />
                                                        </button>

                                                        {aberta && (
                                                            <ul className="list-disc space-y-2 pb-3.5 pl-5 text-sm leading-relaxed text-stone-700 marker:text-stone-400">
                                                                {section.items.map((item, iIndex) => (
                                                                    <li key={iIndex}>{item}</li>
                                                                ))}
                                                            </ul>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                )}

                {!mostrarTodas && !filtroAtivo && changelogData.length > VERSOES_RECENTES && (
                    <div className="mt-6 flex justify-center md:mt-8 md:pl-[172px]">
                        <button
                            type="button"
                            onClick={() => setMostrarTodas(true)}
                            className="flex min-h-11 w-full items-center justify-center rounded-lg border border-stone-300 bg-white px-5 text-sm font-semibold text-stone-800 transition-colors hover:bg-stone-100 sm:w-auto"
                        >
                            Ver versões anteriores
                        </button>
                    </div>
                )}

                {/* Rodapé discreto */}
                <section className="mt-10 flex flex-col gap-4 rounded-2xl border border-stone-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between md:mt-14 md:p-6">
                    <div>
                        <h3 className="font-outfit text-lg font-bold text-stone-900">
                            Dúvidas sobre as atualizações?
                        </h3>
                        <p className="mt-1 text-sm text-stone-600">
                            Acompanhe demonstrações técnicas e novidades no nosso canal oficial.
                        </p>
                    </div>
                    <a
                        href="https://instagram.com/manejo_org"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800"
                    >
                        <span>@manejo_org</span>
                        <ExternalLink size={15} aria-hidden="true" />
                    </a>
                </section>
            </main>
        </div>
    );
};

export default ChangelogPage;

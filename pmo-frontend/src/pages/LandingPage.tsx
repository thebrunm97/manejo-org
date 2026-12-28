import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CloudSun, Map as MapIcon, NotebookPen, Printer, Wallet } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ConversaDeExemplo from '../components/Landing/ConversaDeExemplo';
import Simbolo from '../components/Landing/Simbolo';
import VideoDemonstracao from '../components/Landing/VideoDemonstracao';

// Tudo o que esta página promete precisa existir no app ou no bot.

const PASSOS = [
    { titulo: 'Mande a mensagem', texto: 'Escreva ou fale, do seu jeito.' },
    { titulo: 'Confira', texto: 'O bot mostra o que entendeu e só salva depois do seu “sim”.' },
    { titulo: 'Encontre depois', texto: 'Fica tudo no caderno, com a data e o local que você informar.' },
];

const RECURSOS = [
    { Icone: NotebookPen, titulo: 'Caderno de campo', texto: 'Plantio, manejo, colheita e compostagem.' },
    { Icone: Printer, titulo: 'Plano de manejo', texto: 'Preencha por partes e imprima.' },
    { Icone: MapIcon, titulo: 'Mapa', texto: 'Desenhe seus talhões e veja o que foi feito em cada um.' },
    { Icone: CloudSun, titulo: 'Dúvidas e tempo', texto: 'Pergunte sobre manejo orgânico ou se vai chover.' },
    { Icone: Wallet, titulo: 'Dinheiro', texto: 'Anote compras e vendas.' },
];

const botao = 'inline-flex items-center justify-center gap-2 min-h-[48px] bg-emerald-700 text-white px-7 py-3 rounded-lg font-semibold text-lg hover:bg-emerald-800 transition-colors';
const titulo = 'text-3xl lg:text-4xl font-serif font-bold tracking-tight';

const LandingPage: React.FC = () => {
    const { user } = useAuth();
    const chamada = (
        <Link to={user ? '/caderno' : '/cadastro'} className={botao}>
            {user ? 'Abrir meu caderno' : 'Criar meu caderno'} <ArrowRight size={20} aria-hidden />
        </Link>
    );

    return (
        <div className="min-h-screen bg-agro-creme text-agro-floresta font-sans">
            <header className="border-b border-agro-floresta/10">
                <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
                    <Link to="/home" className="flex items-center gap-2 min-h-[44px] text-xl font-serif font-bold">
                        <Simbolo className="w-9 h-9" /> ManejoORG
                    </Link>
                    <Link to={user ? '/dashboard' : '/login'} className="inline-flex items-center min-h-[44px] px-3 font-semibold hover:underline">
                        {user ? 'Painel' : 'Entrar'}
                    </Link>
                </div>
            </header>

            <main>
                <section className="max-w-6xl mx-auto px-6 py-12 lg:py-16 grid md:grid-cols-[minmax(0,1fr)_340px] lg:grid-cols-2 gap-10 lg:gap-16 items-center">
                    <div>
                        <p className="font-semibold text-emerald-800 mb-4">Caderno de campo pelo WhatsApp</p>
                        <h1 className="text-4xl sm:text-5xl md:text-[2.75rem] lg:text-6xl font-serif font-bold leading-[1.08] tracking-tight mb-6">
                            Mandou no WhatsApp, está anotado.
                        </h1>
                        <p className="text-lg lg:text-xl leading-relaxed max-w-xl mb-8">
                            Diga o que plantou, aplicou ou colheu, por texto ou áudio. O ManejoORG organiza tudo no caderno de campo da sua produção orgânica.
                        </p>
                        <div className="flex justify-center">{chamada}</div>
                    </div>
                    <ConversaDeExemplo />
                </section>

                <section className="bg-white border-y border-agro-floresta/10">
                    <div className="max-w-6xl mx-auto px-6 py-14 lg:py-20">
                        <h2 className={`${titulo} mb-10`}>Como funciona</h2>
                        <div className="grid lg:grid-cols-[1.8fr_1fr] gap-10 lg:gap-12 items-center">
                            <VideoDemonstracao />
                            <div>
                                <ol className="grid md:grid-cols-3 lg:grid-cols-1 gap-8 md:gap-10 lg:gap-8">
                                    {PASSOS.map((p, i) => (
                                        <li key={p.titulo} className="border-t-2 border-emerald-700 pt-4">
                                            <h3 className="text-xl font-bold mb-2">{i + 1}. {p.titulo}</h3>
                                            <p className="text-lg leading-relaxed">{p.texto}</p>
                                        </li>
                                    ))}
                                </ol>
                                <div className="mt-10 lg:mt-8">{chamada}</div>
                            </div>
                        </div>
                    </div>
                </section>

                <section className="max-w-6xl mx-auto px-6 py-14 lg:py-20 grid lg:grid-cols-3 gap-10">
                    <h2 className={titulo}>O que dá para fazer</h2>
                    <ul className="lg:col-span-2 divide-y divide-agro-floresta/15 border-y border-agro-floresta/15">
                        {RECURSOS.map(({ Icone, titulo: nome, texto }) => (
                            <li key={nome} className="flex gap-4 py-5">
                                <Icone size={26} className="shrink-0 mt-0.5 text-emerald-700" aria-hidden />
                                <div className="sm:flex sm:gap-6">
                                    <h3 className="text-lg font-bold sm:w-44 shrink-0">{nome}</h3>
                                    <p className="text-lg leading-relaxed">{texto}</p>
                                </div>
                            </li>
                        ))}
                    </ul>
                </section>

                <section className="bg-agro-floresta text-agro-creme">
                    <div className="max-w-6xl mx-auto px-6 py-14 lg:py-20 grid lg:grid-cols-2 gap-6 lg:gap-16">
                        <h2 className={titulo}>Chegue à visita com o caderno em dia</h2>
                        <p className="text-lg lg:text-xl leading-relaxed">
                            Seus registros ajudam a mostrar como você produz. Quem avalia e certifica continua sendo a certificadora ou o seu grupo.
                        </p>
                    </div>
                </section>

                <section className="max-w-6xl mx-auto px-6 py-14 lg:py-20 flex flex-col items-start md:flex-row md:items-center md:justify-between gap-6">
                    <h2 className={titulo}>Comece pelo que você fez hoje.</h2>
                    {chamada}
                </section>
            </main>

            <footer className="border-t border-agro-floresta/10">
                <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-sm">
                    <p>© {new Date().getFullYear()} ManejoORG</p>
                    <nav aria-label="Rodapé" className="flex flex-wrap gap-x-6">
                        {[['/changelog', 'Novidades'], ['/termos', 'Termos de Uso'], ['/privacidade', 'Política de Privacidade']].map(([para, nome]) => (
                            <Link key={para} to={para} className="inline-flex items-center min-h-[44px] hover:underline">{nome}</Link>
                        ))}
                        <a href="mailto:contato@manejo.org" className="inline-flex items-center min-h-[44px] hover:underline">contato@manejo.org</a>
                    </nav>
                </div>
            </footer>
        </div>
    );
};

export default LandingPage;

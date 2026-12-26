// src/components/PmoForm/Secao13.tsx — Zero MUI
import React, { ChangeEvent, useState } from 'react';
import { ChevronDown, PlusCircle, Trash2 } from 'lucide-react';
import { useIsMobile } from '../../hooks/useIsMobile';
import CheckboxGroup from './CheckboxGroup';
import TabelaDinamica, { TableColumn } from './TabelaDinamica';

interface NutricaoItem { animal?: string; identificacao_ingrediente?: string; origem_transgenica?: boolean | null; descricao?: string; procedencia?: string; frequencia?: string; quantidade?: string; }
interface AlimentoItem { alimento: string; Jan: boolean; Fev: boolean; Mar: boolean; Abr: boolean; Mai: boolean; Jun: boolean; Jul: boolean; Ago: boolean; Set: boolean; Out: boolean; Nov: boolean; Dez: boolean;[key: string]: any; }
import { PMOFormData } from '../../domain/pmo/pmoTypes';

type Secao13Key = 'secao_13_producao_animal';
type Secao13Data = PMOFormData[Secao13Key];

interface Secao13Props { data: Secao13Data | null | undefined; onSectionChange: (d: Secao13Data) => void; }

const inputCls = "w-full border-b border-gray-300 bg-transparent py-1 text-sm focus:border-green-500 focus:outline-none";
const labelCls = "text-xs font-medium text-gray-600 mb-1 block";
const textareaCls = "w-full border border-gray-300 rounded-md p-3 text-sm focus:ring-1 focus:ring-green-500 focus:border-green-500 resize-y";

const AP: React.FC<{ title: string; defaultOpen?: boolean; children: React.ReactNode }> = ({ title, defaultOpen = false, children }) => {
    const [o, setO] = useState(defaultOpen);
    return (<div className="border border-gray-200 rounded-lg overflow-hidden"><button type="button" onClick={() => setO(!o)} className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 hover:bg-gray-100 transition-colors text-left"><span className="font-bold text-sm text-gray-800">{title}</span><ChevronDown size={18} className={`text-gray-500 transition-transform ${o ? 'rotate-180' : ''}`} /></button>{o && <div className="p-3 sm:p-4">{children}</div>}</div>);
};

const campoCls = "min-h-11 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 focus:border-green-500 focus:outline-none focus:ring-1 focus:ring-green-500 md:min-h-0 md:px-2 md:py-1.5 md:text-sm";
const adicionarCls = "mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-green-700 hover:bg-green-50";
const CAMPOS_NUTRICAO: { campo: keyof NutricaoItem; rotulo: string }[] = [
    { campo: 'animal', rotulo: 'Animal' },
    { campo: 'identificacao_ingrediente', rotulo: 'Ingrediente' },
    { campo: 'origem_transgenica', rotulo: 'Transgênica?' },
    { campo: 'descricao', rotulo: 'Descrição' },
    { campo: 'procedencia', rotulo: 'Procedência' },
    { campo: 'frequencia', rotulo: 'Frequência' },
    { campo: 'quantidade', rotulo: 'Quantidade' }
];

// Sub: Tabela Nutrição Animal
const TabelaNutricao: React.FC<{ data: NutricaoItem[] | undefined; onDataChange: (d: NutricaoItem[]) => void }> = ({ data, onDataChange }) => {
    const sd = Array.isArray(data) ? data : [];
    const ch = (i: number, f: string, v: any) => { const n = [...sd]; n[i] = { ...n[i], [f]: v }; onDataChange(n); };
    const add = () => onDataChange([...sd, { animal: '', identificacao_ingrediente: '', origem_transgenica: null, descricao: '', procedencia: '', frequencia: '', quantidade: '' }]);
    const rem = (i: number) => onDataChange(sd.filter((_, x) => x !== i));
    return (
        <div>
            <p className="text-sm text-gray-500 mb-2">*Em caso de alimentação externa, informe se provém de sistema orgânico.</p>
            {sd.length === 0 ? (
                <p className="rounded-lg border border-dashed border-gray-300 p-4 text-center text-sm text-gray-500">Nenhum alimento informado ainda.</p>
            ) : (
                <div className="border border-gray-200 rounded-lg bg-white md:overflow-x-auto">
                    <table className="tabela-empilhada tabela-de-campos w-full text-sm">
                        <thead><tr className="bg-gray-50 border-b border-gray-200">
                            {[...CAMPOS_NUTRICAO.map(c => c.rotulo), 'Ação'].map(h => <th key={h} className="px-2 py-2 text-left font-bold text-gray-700">{h}</th>)}
                        </tr></thead>
                        <tbody>{sd.map((it, i) => (
                            <tr key={i} className="border-b border-gray-200 last:border-b-0">
                                {CAMPOS_NUTRICAO.map(({ campo, rotulo }) => (
                                    <td key={campo} data-rotulo={rotulo} className="md:px-2 md:py-1">
                                        {campo === 'origem_transgenica' ? (
                                            <div className="flex gap-6 md:gap-3">
                                                {[true, false].map(v => (
                                                    <label key={String(v)} className="flex min-h-11 items-center gap-2 whitespace-nowrap text-gray-700 md:min-h-0">
                                                        <input type="radio" checked={it.origem_transgenica === v} onChange={() => ch(i, campo, v)} className="h-5 w-5 accent-green-600 md:h-4 md:w-4" />{v ? 'Sim' : 'Não'}
                                                    </label>
                                                ))}
                                            </div>
                                        ) : (
                                            <input aria-label={rotulo} className={campoCls} value={it[campo] || ''} onChange={e => ch(i, campo, e.target.value)} />
                                        )}
                                    </td>
                                ))}
                                <td className="md:px-2 md:py-1">
                                    <button type="button" aria-label={`Remover ${it.identificacao_ingrediente || it.animal || 'alimento'}`} onClick={() => rem(i)} className="flex min-h-11 items-center gap-2 rounded text-sm font-medium text-red-600 hover:bg-red-50 md:p-1"><Trash2 size={18} /><span className="md:hidden">Remover</span></button>
                                </td>
                            </tr>
                        ))}</tbody>
                    </table>
                </div>
            )}
            <button type="button" onClick={add} className={adicionarCls}><PlusCircle size={16} />Adicionar Nutrição</button>
        </div>
    );
};

// Sub: Plano Anual Alimentação
const PlanoAnual: React.FC<{ data: AlimentoItem[] | undefined; onDataChange: (d: AlimentoItem[]) => void }> = ({ data, onDataChange }) => {
    const isMobile = useIsMobile(640);
    const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const sd = Array.isArray(data) ? data : [];
    const ch = (i: number, f: string, v: any) => { const n = [...sd]; n[i] = { ...n[i], [f]: v }; onDataChange(n); };
    const add = () => onDataChange([...sd, { alimento: '', Jan: false, Fev: false, Mar: false, Abr: false, Mai: false, Jun: false, Jul: false, Ago: false, Set: false, Out: false, Nov: false, Dez: false }]);
    const rem = (i: number) => onDataChange(sd.filter((_, x) => x !== i));

    if (isMobile) return (
        <div>{sd.map((it, i) => (
            <div key={i} className="mb-3 rounded-lg border border-gray-200 bg-white p-3">
                <label className="block text-sm font-medium text-gray-700">Alimento
                    <input className={`${campoCls} mt-1`} value={it.alimento || ''} onChange={e => ch(i, 'alimento', e.target.value)} />
                </label>
                <p className="mb-1 mt-3 text-sm font-medium text-gray-700">Meses em que é oferecido</p>
                <div className="grid grid-cols-3 gap-2">{meses.map(m => <label key={m} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm text-gray-800 ${it[m] ? 'border-green-600 bg-green-50 font-semibold' : 'border-gray-200'}`}><input type="checkbox" checked={it[m] || false} onChange={e => ch(i, m, e.target.checked)} className="h-5 w-5 accent-green-600" />{m}</label>)}</div>
                <button type="button" aria-label={`Remover ${it.alimento || 'alimento'}`} onClick={() => rem(i)} className="mt-2 flex min-h-11 items-center gap-2 text-sm font-medium text-red-600"><Trash2 size={18} />Remover</button>
            </div>
        ))}<button type="button" onClick={add} className={adicionarCls}><PlusCircle size={16} />Adicionar Alimento</button></div>
    );

    return (
        <div>
            <div className="border border-gray-200 rounded-lg overflow-auto">
                <table className="w-full text-sm" style={{ tableLayout: 'fixed' }}>
                    <thead><tr className="bg-gray-50 border-b border-gray-200"><th className="px-2 py-2 text-left font-bold text-gray-700" style={{ width: '25%' }}>Alimento</th>{meses.map(m => <th key={m} className="px-1 py-2 text-center font-bold text-gray-700">{m}</th>)}<th className="px-2 py-2 text-center font-bold text-gray-700">Ação</th></tr></thead>
                    <tbody>{sd.map((it, i) => (
                        <tr key={i} className="border-b border-gray-100 hover:bg-gray-50">
                            <td className="px-2 py-1"><input className={inputCls} value={it.alimento || ''} onChange={e => ch(i, 'alimento', e.target.value)} /></td>
                            {meses.map(m => <td key={m} className="text-center"><input type="checkbox" checked={it[m] || false} onChange={e => ch(i, m, e.target.checked)} className="w-4 h-4 accent-green-600" /></td>)}
                            <td className="text-center"><button type="button" onClick={() => rem(i)} className="p-1 text-red-500 hover:bg-red-50 rounded"><Trash2 size={16} /></button></td>
                        </tr>
                    ))}</tbody>
                </table>
            </div>
            <button type="button" onClick={add} className={adicionarCls}><PlusCircle size={16} />Adicionar Alimento</button>
        </div>
    );
};

const Secao13: React.FC<Secao13Props> = ({ data, onSectionChange }) => {
    const sd = data || {} as Secao13Data;
    const hc = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onSectionChange({ ...sd!, [e.target.name]: e.target.value });
    const hcb = (fn: string, nv: string) => onSectionChange({ ...sd!, [fn]: nv });
    const hnc = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onSectionChange({ ...sd!, [e.target.name]: { [e.target.name]: e.target.value } } as Secao13Data);
    const hms = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onSectionChange({ ...sd!, manejo_sanitario_animal: { ...(sd.manejo_sanitario_animal as any), [e.target.name]: { [e.target.name]: e.target.value } } } as Secao13Data);

    const colEvo: TableColumn[] = [{ id: 'tipo_animal', label: 'Tipo de animal', type: 'text' }, { id: 'numero_atual', label: 'Nº atual', type: 'number' }, { id: 'em_1_ano', label: 'Em 1 ano', type: 'number' }, { id: 'em_3_anos', label: 'Em 3 anos', type: 'number' }, { id: 'em_5_anos', label: 'Em 5 anos', type: 'number' }];
    const colTrat: TableColumn[] = [{ id: 'animal_lote', label: 'Animal/Lote', type: 'text' }, { id: 'diagnostico', label: 'Diagnóstico', type: 'text' }, { id: 'tratamento', label: 'Tratamento', type: 'text' }, { id: 'periodo_carencia', label: 'Período de Carência', type: 'text' }];

    return (
        <div className="flex flex-col gap-3">
            <h2 className="text-2xl font-bold text-gray-800 mb-1">Seção 13: Produção Animal</h2>
            <AP title="13.1. Técnicas para melhoria de pastos" defaultOpen><CheckboxGroup title="" options={['Pastejo rotacionado', 'Consorciação de pastagens', 'Rotação de culturas', 'Adubação orgânica', 'Uso de quebra-vento', 'Plantio de árvores nativas', 'Integração lavoura/pecuária', 'Outros - citar:']} selectedString={sd.tecnicas_melhoria_pastos} onSelectionChange={v => hcb('tecnicas_melhoria_pastos', v)} otherOption="Outros - citar:" otherValue={sd.tecnicas_melhoria_pastos_outros} onOtherChange={hc} otherName="tecnicas_melhoria_pastos_outros" /></AP>
            <AP title="13.2. Como realiza a reprodução?"><CheckboxGroup title="" options={['Compra animais de fora', 'Monta natural', 'Métodos artificiais', 'Outros - citar:']} selectedString={sd.reproducao_animais} onSelectionChange={v => hcb('reproducao_animais', v)} otherOption="Outros - citar:" otherValue={sd.reproducao_animais_outros} onOtherChange={hc} otherName="reproducao_animais_outros" /></AP>
            <AP title="13.4. Evolução do plantel"><TabelaDinamica columns={colEvo} data={sd.evolucao_plantel} onDataChange={nd => onSectionChange({ ...sd, evolucao_plantel: nd })} itemName="Tipo de Animal" /></AP>
            <AP title="13.5. Nutrição animal"><TabelaNutricao data={sd.nutricao_animal} onDataChange={nd => onSectionChange({ ...sd, nutricao_animal: nd })} /></AP>
            <AP title="13.6. Plano anual de alimentação"><PlanoAnual data={sd.plano_anual_alimentacao_animal} onDataChange={nd => onSectionChange({ ...sd, plano_anual_alimentacao_animal: nd })} /></AP>
            <AP title="13.7. Alimentação de mamíferos jovens"><textarea name="alimentacao_mamiferos_jovens" className={textareaCls} rows={3} value={sd.alimentacao_mamiferos_jovens?.alimentacao_mamiferos_jovens || ''} onChange={hnc} /></AP>
            <AP title="13.8. Bem-estar dos animais"><CheckboxGroup title="" options={['Manejo adequado', 'Água de boa qualidade', 'Alimento farto', 'Instalações adequadas', 'Lotação adequada', 'Sombreamento']} selectedString={sd.bem_estar_animais} onSelectionChange={v => hcb('bem_estar_animais', v)} /></AP>
            <AP title="13.9. Manejo sanitário animal"><div className="flex flex-col gap-4"><div><label className={labelCls}>13.9.1. Promoção da saúde animal</label><textarea name="promocao_saude_animal" className={textareaCls} rows={3} value={sd.manejo_sanitario_animal?.promocao_saude_animal?.promocao_saude_animal || ''} onChange={hms} /></div><div><label className={labelCls}>13.9.2. Controle de vermes e parasitas</label><textarea name="controle_vermes_parasitas" className={textareaCls} rows={3} value={sd.manejo_sanitario_animal?.controle_vermes_parasitas?.controle_vermes_parasitas || ''} onChange={hms} /></div><TabelaDinamica label="13.9.3. Tratamentos realizados" columns={colTrat} data={sd.manejo_sanitario_animal?.tratamento_animais_doentes} onDataChange={nd => onSectionChange({ ...sd, manejo_sanitario_animal: { ...sd.manejo_sanitario_animal, tratamento_animais_doentes: nd } })} itemName="Tratamento" itemNoun="o" /></div></AP>
        </div>
    );
};

export default Secao13;

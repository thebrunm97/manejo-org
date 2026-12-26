import React from 'react';
import { Cloud, CloudDrizzle, CloudFog, CloudHail, CloudLightning, CloudRain, CloudSun, Snowflake, Sun, type LucideIcon } from 'lucide-react';

// Os desenhos vinham de outro site, que a política de segurança do app bloqueia.
// Estes fazem parte do app e aparecem também sem internet. A ordem importa:
// "Pancadas de chuva com trovoada" é tempestade.
const DESENHOS: [RegExp, LucideIcon, string][] = [
    [/granizo/i, CloudHail, 'text-sky-700'],
    [/tempestade|trov/i, CloudLightning, 'text-indigo-600'],
    [/neve/i, Snowflake, 'text-sky-500'],
    [/chuvisco|garoa/i, CloudDrizzle, 'text-sky-600'],
    [/chuva|pancada|aguaceiro/i, CloudRain, 'text-sky-700'],
    [/nevoeiro|neblina|névoa/i, CloudFog, 'text-slate-500'],
    [/parcial/i, CloudSun, 'text-amber-500'],
    [/nublado|encoberto/i, Cloud, 'text-slate-500'],
    [/limpo|sol/i, Sun, 'text-amber-500'],
];

const IconeClima: React.FC<{ condicao?: string | null; className?: string }> = ({ condicao, className = '' }) => {
    const [, Desenho, cor] = DESENHOS.find(([termo]) => termo.test(condicao || '')) ?? [null, CloudSun, 'text-slate-400'];
    return <Desenho role="img" aria-label={condicao || 'Condição não informada'} strokeWidth={1.75} className={`${cor} ${className}`} />;
};

export default IconeClima;

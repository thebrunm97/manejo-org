import React from 'react';
import { cn } from '../../utils/cn';
import { desenhoDoTalhao } from '../../utils/desenhoDoTalhao';

/** O próprio desenho do talhão, na cor do mapa. O contorno escuro mantém visíveis cores claras, até o branco. */
export const FormaDoTalhao: React.FC<{ geometry?: unknown; cor: string; className?: string }> = ({ geometry, cor, className }) => {
    const d = desenhoDoTalhao(geometry, 48, 7);
    return (
        <svg viewBox="0 0 48 48" aria-hidden="true" className={cn('shrink-0 rounded-lg bg-stone-100', className)}>
            {d
                ? <path d={d} fill={cor} stroke="#292524" strokeWidth={1.75} strokeLinejoin="round" />
                : <rect x="10" y="10" width="28" height="28" fill="none" stroke="#78716c" strokeWidth={1.75} strokeDasharray="4 3.5" />}
        </svg>
    );
};

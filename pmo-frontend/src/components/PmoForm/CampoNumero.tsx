import React, { useState } from 'react';
import { lerNumero } from '../../utils/lerNumero';

const escrever = (valor?: number | null) =>
    valor ? Number(valor).toLocaleString('pt-BR', { maximumFractionDigits: 4 }) : '';

interface Props {
    valor?: number | null;
    onChange: (valor: number) => void;
    disabled?: boolean;
    className?: string;
    id?: string;
}

/**
 * Número com vírgula e com o zero como campo vazio: antes era preciso apagar o
 * "0" para digitar. Ao sair, mostra o que foi entendido.
 */
const CampoNumero: React.FC<Props> = ({ valor, onChange, ...resto }) => {
    const [texto, setTexto] = useState<string | null>(null);
    return (
        <input
            {...resto}
            type="text"
            inputMode="decimal"
            placeholder="0"
            value={texto ?? escrever(valor)}
            onFocus={() => setTexto(escrever(valor))}
            onChange={e => {
                const novo = e.target.value.replace(/[^\d.,]/g, '');
                setTexto(novo);
                onChange(lerNumero(novo));
            }}
            onBlur={() => setTexto(null)}
        />
    );
};

export default CampoNumero;

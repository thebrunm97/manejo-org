import React from 'react';
import { ESTADOS, PROVINCIAS } from '../../utils/estados';

const opcoes = (lista: Record<string, string>) =>
    Object.entries(lista).map(([sigla, nome]) => <option key={sigla} value={sigla}>{nome}</option>);

/** Vai dentro de um <select>. */
export const OpcoesDeEstado: React.FC = () => (
    <>
        <option value="">Escolha o estado</option>
        <optgroup label="Brasil">{opcoes(ESTADOS)}</optgroup>
        <optgroup label="Moçambique">{opcoes(PROVINCIAS)}</optgroup>
    </>
);

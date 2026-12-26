import { useCallback, useEffect, useRef, useState } from 'react';
import { getLancamentosDoAno } from '../../services/financeiroService';
import { LinhaFinanceira } from '../../domain/financeiro/lucro';

/** Lançamentos pagos do ano, já divididos por talhão, canteiro e cultura. */
export function useLancamentosDoAno(propriedadeId: number | undefined, ano: number) {
    const [linhas, setLinhas] = useState<LinhaFinanceira[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const pedido = useRef(0);
    const carregado = useRef('');

    const refetch = useCallback(async () => {
        const chave = `${propriedadeId}:${ano}`;
        // Números de outra propriedade ou de outro ano não podem ficar na tela.
        if (carregado.current !== chave) setLinhas([]);
        // Sem conexão, os já calculados ficam.
        if (!propriedadeId || !navigator.onLine) return;
        const vez = ++pedido.current;
        if (carregado.current !== chave) setLoading(true);
        const r = await getLancamentosDoAno(propriedadeId, ano);
        // Trocou de ano ou de propriedade no meio: a resposta antiga não vale.
        if (vez !== pedido.current) return;
        if (r.success) {
            setLinhas(r.data);
            setError(null);
            carregado.current = chave;
        } else {
            setError(r.error);
        }
        setLoading(false);
    }, [propriedadeId, ano]);

    useEffect(() => { refetch(); }, [refetch]);

    return { linhas, loading, error, refetch };
}

type Ponto = [number, number];

const primeiroAnel = (g: unknown): Ponto[] => {
    if (typeof g === 'string') return primeiroAnel(JSON.parse(g));
    if (!g || typeof g !== 'object') return [];
    const o = g as { type?: string; geometry?: unknown; coordinates?: unknown[] };
    if (o.type === 'Feature') return primeiroAnel(o.geometry);
    if (o.type === 'Polygon') return (o.coordinates?.[0] ?? []) as Ponto[];
    if (o.type === 'MultiPolygon') return ((o.coordinates?.[0] as unknown[])?.[0] ?? []) as Ponto[];
    return [];
};

/** Contorno do talhão como `d` de um <path>, centralizado num quadrado de `lado`. Sem desenho válido, null. */
export const desenhoDoTalhao = (geometry: unknown, lado: number, margem = 0): string | null => {
    try {
        const anel = primeiroAnel(geometry).filter(p => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1]));
        if (anel.length < 3) return null;
        // Um grau de longitude encolhe longe do Equador; sem isto a forma sai achatada.
        const escalaX = Math.cos((anel[0][1] * Math.PI) / 180);
        const pts = anel.map(([lng, lat]) => [lng * escalaX, -lat]);
        const xs = pts.map(p => p[0]);
        const ys = pts.map(p => p[1]);
        const minX = Math.min(...xs), minY = Math.min(...ys);
        const largura = Math.max(...xs) - minX, altura = Math.max(...ys) - minY;
        const maior = Math.max(largura, altura);
        if (!maior) return null;
        const k = (lado - margem * 2) / maior;
        const dx = (lado - largura * k) / 2, dy = (lado - altura * k) / 2;
        return `M${pts.map(([x, y]) => `${((x - minX) * k + dx).toFixed(1)} ${((y - minY) * k + dy).toFixed(1)}`).join('L')}Z`;
    } catch {
        return null;
    }
};

/** "Café+Banana" vira "Café + Banana", que quebra linha em vez de cortar. */
export const culturaDoTalhao = (cultura?: string | null): string => {
    const partes = (cultura ?? '').split('+').map(c => c.trim()).filter(Boolean);
    const texto = partes.join(' + ');
    return !texto || texto === 'Não informada' ? 'Sem cultura definida' : texto;
};

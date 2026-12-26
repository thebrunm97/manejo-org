import area from '@turf/area';

interface ComArea {
    area_total_m2?: number | string | null;
    area_m2?: number | string | null;
    area_ha?: number | string | null;
    geometry?: unknown;
}

/** Área em m². Cada talhão guarda a área em um campo diferente conforme foi criado; sem nenhum, mede o desenho. */
export const areaDoTalhao = (t: ComArea): number => {
    const gravada = Number(t.area_total_m2) || Number(t.area_m2) || Number(t.area_ha) * 10000;
    if (gravada > 0) return gravada;
    if (!t.geometry) return 0;
    try {
        const medida = area(typeof t.geometry === 'string' ? JSON.parse(t.geometry) : t.geometry as Parameters<typeof area>[0]);
        return Number.isFinite(medida) ? medida : 0;
    } catch {
        return 0;
    }
};

const br = (n: number, casas: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });

export const formatArea = (m2: number): string => {
    if (!m2) return '— m²';
    return m2 >= 10000 ? `${br(m2 / 10000, 2)} ha` : `${br(m2, 0)} m²`;
};

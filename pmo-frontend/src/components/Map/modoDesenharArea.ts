import MapboxDraw from '@mapbox/mapbox-gl-draw';

/** Uma área precisa de pelo menos três cantos. */
export const MINIMO_DE_PONTOS = 3;

interface EstadoDoDesenho {
    polygon: { coordinates: number[][][]; changed: () => void };
    /** Quantos cantos já foram marcados; nessa posição do anel fica o cursor. */
    currentVertexPosition: number;
}

/**
 * O modo de desenho da biblioteca com dois consertos:
 *  - "desfazer" apagava o desenho inteiro e saía do modo, e Finalizar não respondia mais;
 *  - tocar de novo num canto com menos de três pontos encerrava o desenho do mesmo jeito.
 */
// Os tipos da biblioteca não descrevem os modos internos.
const original = (MapboxDraw as any).modes.draw_polygon;

export const modoDesenharArea = {
    ...original,

    onTrash(state: EstadoDoDesenho) {
        const marcados = state.polygon.coordinates[0]?.slice(0, state.currentVertexPosition) ?? [];
        marcados.pop();
        state.currentVertexPosition = marcados.length;
        // O último item do anel é o cursor: fica junto do ponto que sobrou.
        state.polygon.coordinates = [marcados.length ? [...marcados, marcados[marcados.length - 1]] : []];
        state.polygon.changed();
    },

    clickAnywhere(state: EstadoDoDesenho, e: { lngLat: { lng: number; lat: number } }) {
        const ultimo = state.polygon.coordinates[0]?.[state.currentVertexPosition - 1];
        const repetido = !!ultimo && ultimo[0] === e.lngLat.lng && ultimo[1] === e.lngLat.lat;
        if (repetido && state.currentVertexPosition < MINIMO_DE_PONTOS) return;
        return original.clickAnywhere.call(this, state, e);
    },

    clickOnVertex(state: EstadoDoDesenho) {
        if (state.currentVertexPosition < MINIMO_DE_PONTOS) return;
        return original.clickOnVertex.call(this, state);
    },
};

/** Cantos marcados no desenho em andamento. O anel traz também o cursor e o fechamento. */
export const pontosMarcados = (draw: MapboxDraw): number => {
    const geometria = draw.getAll().features[0]?.geometry;
    if (geometria?.type !== 'Polygon') return 0;
    return Math.max(0, (geometria.coordinates[0]?.length ?? 0) - 2);
};

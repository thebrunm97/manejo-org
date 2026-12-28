import type { GeoJSONGeometry } from '../../domain/geo/geoTypes';

export interface DraftTalhaoPreview {
    geometry: string | GeoJSONGeometry;
    fillColor?: string;
    borderColor?: string;
}

export interface DraftFeatureCollection {
    type: 'FeatureCollection';
    features: Array<{
        type: 'Feature';
        properties: {
            fillColor: string;
            borderColor: string;
        };
        geometry: GeoJSON.Geometry;
    }>;
}

const DEFAULT_FILL = '#3bb444';
const DEFAULT_BORDER = '#228b22';

/** Converte o talhão recém-desenhado (antes de salvar) em FeatureCollection para o mapa. */
export function buildDraftTalhaoGeoJSON(draft?: DraftTalhaoPreview | null): DraftFeatureCollection {
    if (!draft?.geometry) {
        return { type: 'FeatureCollection', features: [] };
    }

    try {
        const geometry: GeoJSONGeometry =
            typeof draft.geometry === 'string' ? JSON.parse(draft.geometry) : draft.geometry;
        if (!geometry || !Array.isArray(geometry.coordinates) || geometry.coordinates.length === 0) {
            return { type: 'FeatureCollection', features: [] };
        }
        return {
            type: 'FeatureCollection',
            features: [
                {
                    type: 'Feature',
                    properties: {
                        fillColor: draft.fillColor || DEFAULT_FILL,
                        borderColor: draft.borderColor || DEFAULT_BORDER,
                    },
                    geometry: geometry as unknown as GeoJSON.Geometry,
                },
            ],
        };
    } catch {
        return { type: 'FeatureCollection', features: [] };
    }
}

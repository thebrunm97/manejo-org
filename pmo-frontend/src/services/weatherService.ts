import { supabase } from '../supabaseClient';

export interface WeatherData {
    current: {
        temperature: number;
        humidity: number;
        windKph: number;
        conditionText: string;
    };
    forecast: any[]; // JSONB content from WeatherAPI mapped closely
    /** Quando o serviço gravou esta leitura. */
    atualizadoEm: string;
}

/**
 * Busca dados climáticos da base do AgTech Pro (preenchidos via cron no Go).
 * @param pmoId ID do PMO logado
 * @returns null quando não há leitura para o plano; falha de busca lança erro.
 */
export async function getCurrentWeather(pmoId: string): Promise<WeatherData | null> {
    try {
        const { data, error } = await supabase
            .from('pmo_clima')
            .select('*')
            .eq('pmo_id', pmoId)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

        if (error) {
            throw error;
        }

        if (!data) return null;

        return {
            current: {
                temperature: Number(data.temperatura_c) || 0,
                humidity: Number(data.umidade) || 0,
                windKph: Number(data.vento_kph) || 0,
                conditionText: data.condicao_texto || "Desconhecido",
            },
            forecast: data.previsao_dias || [],
            atualizadoEm: data.created_at
        };
    } catch (error) {
        console.error("Erro ao carregar clima do banco AgTech:", error);
        throw error;
    }
}

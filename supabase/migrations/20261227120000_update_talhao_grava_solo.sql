-- O painel do talhão envia a análise de solo e as cores para update_talhao, mas
-- a função só gravava nome, geometria, área, cor, cultura, tipo e propriedade.
-- O app dizia "Dados de solo atualizados!" e o valor sumia ao reabrir.
--
-- Nos campos de solo a chave presente com null APAGA o valor (corrigir um número
-- digitado por engano, ou trocar o pH de CaCl2 para água). Chave ausente mantém.
-- ph_agua = pH em água; ph_solo = pH em CaCl2.
CREATE OR REPLACE FUNCTION public.update_talhao(p_id bigint, p_payload jsonb)
RETURNS public.talhoes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id uuid;
    v_result public.talhoes;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Não autorizado';
    END IF;

    -- Update com validação implícita de propriedade: o talhão deve pertencer ao usuário
    UPDATE public.talhoes
    SET
        nome = COALESCE(p_payload->>'nome', nome),
        geometry = COALESCE(p_payload->'geometry', geometry),
        area_ha = COALESCE((p_payload->>'area_ha')::numeric, area_ha),
        area_total_m2 = COALESCE((p_payload->>'area_total_m2')::numeric, area_total_m2),
        cor = COALESCE(p_payload->>'cor', cor),
        fill_color = COALESCE(p_payload->>'fill_color', fill_color),
        border_color = COALESCE(p_payload->>'border_color', border_color),
        cultura = COALESCE(p_payload->>'cultura', cultura),
        tipo = COALESCE(p_payload->>'tipo', tipo),
        propriedade_id = COALESCE((p_payload->>'propriedade_id')::bigint, propriedade_id),
        ph_agua = CASE WHEN p_payload ? 'ph_agua' THEN (p_payload->>'ph_agua')::numeric ELSE ph_agua END,
        ph_solo = CASE WHEN p_payload ? 'ph_solo' THEN (p_payload->>'ph_solo')::numeric ELSE ph_solo END,
        v_percent = CASE WHEN p_payload ? 'v_percent' THEN (p_payload->>'v_percent')::numeric ELSE v_percent END,
        materia_organica = CASE WHEN p_payload ? 'materia_organica' THEN (p_payload->>'materia_organica')::numeric ELSE materia_organica END,
        fosforo = CASE WHEN p_payload ? 'fosforo' THEN (p_payload->>'fosforo')::numeric ELSE fosforo END,
        potassio = CASE WHEN p_payload ? 'potassio' THEN (p_payload->>'potassio')::numeric ELSE potassio END,
        teor_argila = CASE WHEN p_payload ? 'teor_argila' THEN (p_payload->>'teor_argila')::numeric ELSE teor_argila END,
        silte = CASE WHEN p_payload ? 'silte' THEN (p_payload->>'silte')::numeric ELSE silte END,
        areia = CASE WHEN p_payload ? 'areia' THEN (p_payload->>'areia')::numeric ELSE areia END
    WHERE id = p_id AND user_id = v_user_id
    RETURNING * INTO v_result;

    IF v_result IS NULL THEN
        RAISE EXCEPTION 'Talhão não encontrado ou não pertence ao usuário';
    END IF;

    RETURN v_result;
END;
$$;

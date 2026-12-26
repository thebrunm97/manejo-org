-- Salvar um plano já existente falhava sempre em produção:
--   record "v_record" has no field "cultura"
-- update_pmo grava em pmos.cultura e pmos.produtividade_kg_ha, colunas que
-- produção nunca teve (só existiam no baseline; ver o item 4 de
-- 20261007120000). O plano ficava guardado só no aparelho.
--
-- upsert_analise_solo tem o mesmo defeito ao ALTERAR uma análise:
-- analises_solo não tem updated_at. Criar uma análise nova funcionava.
--
-- Só saem as colunas inexistentes. CREATE OR REPLACE mantém as permissões.

CREATE OR REPLACE FUNCTION public.update_pmo(p_id bigint, p_payload jsonb)
RETURNS public.pmos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_user_id uuid;
    v_existing public.pmos;
    v_record public.pmos;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Não autorizado';
    END IF;

    SELECT * INTO v_existing FROM public.pmos WHERE id = p_id AND user_id = v_user_id;
    IF v_existing IS NULL THEN
        RAISE EXCEPTION 'PMO não encontrado ou não pertence ao usuário';
    END IF;

    v_record := jsonb_populate_record(v_existing, p_payload);
    v_record.id := v_existing.id;
    v_record.user_id := v_existing.user_id;
    v_record.created_at := v_existing.created_at;

    IF v_record.propriedade_id IS NOT NULL AND v_record.propriedade_id != COALESCE(v_existing.propriedade_id, -1) THEN
        IF NOT EXISTS (SELECT 1 FROM public.propriedades p WHERE p.id = v_record.propriedade_id AND p.user_id = v_user_id) THEN
            RAISE EXCEPTION 'Propriedade inválida';
        END IF;
    END IF;

    UPDATE public.pmos SET
        (form_data, nome_identificador, status, version, propriedade_id) =
        (v_record.form_data, v_record.nome_identificador, v_record.status, v_record.version, v_record.propriedade_id)
    WHERE id = p_id
    RETURNING * INTO v_record;

    RETURN v_record;
END;
$function$;

CREATE OR REPLACE FUNCTION public.upsert_analise_solo(p_payload jsonb)
RETURNS public.analises_solo
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_user_id uuid;
    v_record public.analises_solo;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN RAISE EXCEPTION 'Não autorizado'; END IF;

    v_record := jsonb_populate_record(null::public.analises_solo, p_payload);

    IF NOT EXISTS (
        SELECT 1 FROM public.talhoes t
        JOIN public.propriedades p ON t.propriedade_id = p.id
        WHERE t.id = v_record.talhao_id AND p.user_id = v_user_id
    ) THEN
        RAISE EXCEPTION 'Talhão inválido ou não pertence ao usuário';
    END IF;

    IF v_record.id IS NULL THEN
        v_record.id := gen_random_uuid();
        v_record.created_at := now();
        INSERT INTO public.analises_solo SELECT v_record.* RETURNING * INTO v_record;
    ELSE
        -- Validação de update: garantir que existe e pertence
        IF NOT EXISTS (SELECT 1 FROM public.analises_solo WHERE id = v_record.id AND talhao_id = v_record.talhao_id) THEN
            RAISE EXCEPTION 'Análise não encontrada';
        END IF;

        UPDATE public.analises_solo SET
            (data_analise, ph_agua, fosforo, potassio, calcio, magnesio, saturacao_bases, materia_organica, argila, areia, silte) =
            (v_record.data_analise, v_record.ph_agua, v_record.fosforo, v_record.potassio, v_record.calcio, v_record.magnesio, v_record.saturacao_bases, v_record.materia_organica, v_record.argila, v_record.areia, v_record.silte)
        WHERE id = v_record.id RETURNING * INTO v_record;
    END IF;

    RETURN v_record;
END;
$function$;

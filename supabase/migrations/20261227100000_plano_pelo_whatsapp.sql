-- Plano de manejo preenchido pela conversa do WhatsApp, uma seção por vez.
--
-- update_pmo não serve ao bot: exige auth.uid() e regrava o form_data inteiro,
-- o que apagaria o que a pessoa mudou no aplicativo durante a conversa. Aqui só
-- entram os campos respondidos, e só se ninguém os mudou no meio.
--
-- As três funções são só do bot (service_role) e só para a pessoa dona do
-- plano: quem ajuda no sítio não vê nem muda o plano (ADR-012).

-- A conversa vive na memória do bot e expira em 45 minutos. O rascunho guarda
-- as respostas da seção em andamento, para continuar outro dia.
CREATE TABLE IF NOT EXISTS public.plano_rascunhos (
    pmo_id bigint PRIMARY KEY REFERENCES public.pmos(id) ON DELETE CASCADE,
    conteudo jsonb NOT NULL,
    atualizado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.plano_rascunhos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.plano_rascunhos FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.plano_rascunhos TO service_role;
COMMENT ON TABLE public.plano_rascunhos IS
    'Respostas da seção do plano em andamento no WhatsApp. Só o bot lê e grava; some quando a seção é salva.';

-- O que a conversa precisa para começar: as seções, o rascunho e o que o
-- caderno já conta (para sugerir respostas em vez de perguntar do zero).
CREATE OR REPLACE FUNCTION public.plano_para_conversa(p_pmo_id bigint, p_pessoa uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_pmo record;
    v_form jsonb;
    v_caderno jsonb;
BEGIN
    SELECT id, nome_identificador, form_data, propriedade_id INTO v_pmo
      FROM public.pmos WHERE id = p_pmo_id AND user_id = p_pessoa;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'PMO % não pertence ao usuário', p_pmo_id USING ERRCODE = '42501';
    END IF;
    v_form := CASE WHEN jsonb_typeof(v_pmo.form_data) = 'object' THEN v_pmo.form_data ELSE '{}'::jsonb END;

    WITH r AS (
        SELECT CASE WHEN lower(tipo_atividade) = 'venda' AND lower(COALESCE(NULLIF(detalhes_tecnicos->>'destinacao', ''), 'venda')) <> 'venda'
                    THEN 'outra saída' ELSE lower(tipo_atividade) END AS tipo, NULLIF(btrim(lote), '') AS lote,
               NULLIF(btrim(COALESCE(NULLIF(fornecedor, ''), detalhes_tecnicos->>'fornecedor')), '') AS comprador
          FROM public.caderno_campo
         WHERE (pmo_id = p_pmo_id OR (propriedade_id = v_pmo.propriedade_id AND user_id = p_pessoa))
           AND data_registro >= now() - interval '1 year'
           AND COALESCE(upper(status), '') <> 'CANCELADO'
    )
    SELECT jsonb_build_object(
        'plantios', count(*) FILTER (WHERE tipo = 'plantio'),
        'manejos', count(*) FILTER (WHERE tipo IN ('manejo', 'insumo')),
        'compras', count(*) FILTER (WHERE tipo LIKE 'compra%'),
        'colheitas', count(*) FILTER (WHERE tipo = 'colheita'),
        'colheitas_com_lote', count(*) FILTER (WHERE tipo = 'colheita' AND lote IS NOT NULL),
        'vendas', count(*) FILTER (WHERE tipo = 'venda'),
        'compradores', COALESCE((SELECT jsonb_agg(c.comprador ORDER BY c.vezes DESC, c.comprador)
            FROM (SELECT min(comprador) AS comprador, count(*) AS vezes FROM r
                   WHERE tipo = 'venda' AND comprador IS NOT NULL
                   GROUP BY lower(comprador) ORDER BY 2 DESC, 1 LIMIT 5) c), '[]'::jsonb)
    ) INTO v_caderno FROM r;

    RETURN jsonb_build_object(
        'nome', v_pmo.nome_identificador,
        'secoes', jsonb_build_object(
            'secao_11_colheita', v_form->'secao_11_colheita',
            'secao_12_pos_colheita', v_form->'secao_12_pos_colheita',
            'secao_14_comercializacao', v_form->'secao_14_comercializacao',
            'secao_15_rastreabilidade', v_form->'secao_15_rastreabilidade',
            'secao_16_sac', v_form->'secao_16_sac'),
        'rascunho', (SELECT conteudo FROM public.plano_rascunhos WHERE pmo_id = p_pmo_id),
        'caderno', v_caderno);
END;
$function$;

CREATE OR REPLACE FUNCTION public.guardar_rascunho_do_plano(p_pmo_id bigint, p_pessoa uuid, p_conteudo jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.pmos WHERE id = p_pmo_id AND user_id = p_pessoa) THEN
        RAISE EXCEPTION 'PMO % não pertence ao usuário', p_pmo_id USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(p_conteudo) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Rascunho inválido' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.plano_rascunhos (pmo_id, conteudo) VALUES (p_pmo_id, p_conteudo)
    ON CONFLICT (pmo_id) DO UPDATE SET conteudo = EXCLUDED.conteudo, atualizado_em = now();
END;
$function$;

-- p_visto é a seção como estava quando a conversa começou. Se um campo a gravar
-- mudou desde então, nada é gravado: o bot mostra o plano novo e pergunta de novo.
CREATE OR REPLACE FUNCTION public.salvar_secao_do_plano(
    p_pmo_id bigint, p_pessoa uuid, p_secao text, p_campos jsonb, p_visto jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_form jsonb;
    v_secao jsonb;
    v_visto jsonb := CASE WHEN jsonb_typeof(p_visto) = 'object' THEN p_visto ELSE '{}'::jsonb END;
    v_campo text;
    v_valor jsonb;
BEGIN
    IF p_secao IS NULL OR p_secao NOT IN ('secao_11_colheita', 'secao_12_pos_colheita', 'secao_14_comercializacao',
                       'secao_15_rastreabilidade', 'secao_16_sac') THEN
        RAISE EXCEPTION 'Seção % não é preenchida pela conversa', p_secao USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(p_campos) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Campos inválidos' USING ERRCODE = '22023';
    END IF;

    SELECT form_data INTO v_form FROM public.pmos
     WHERE id = p_pmo_id AND user_id = p_pessoa FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'PMO % não pertence ao usuário', p_pmo_id USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(v_form) IS DISTINCT FROM 'object' THEN v_form := '{}'::jsonb; END IF;
    v_secao := v_form->p_secao;
    IF jsonb_typeof(v_secao) IS DISTINCT FROM 'object' THEN v_secao := '{}'::jsonb; END IF;

    FOR v_campo, v_valor IN SELECT key, value FROM jsonb_each(p_campos) LOOP
        IF v_secao->v_campo IS DISTINCT FROM v_visto->v_campo THEN
            RETURN jsonb_build_object('status', 'mudou');
        END IF;
        -- Campo composto (embalados e a granel): só muda o que foi respondido.
        IF jsonb_typeof(v_valor) = 'object' AND jsonb_typeof(v_secao->v_campo) = 'object' THEN
            v_valor := (v_secao->v_campo) || v_valor;
        END IF;
        v_secao := v_secao || jsonb_build_object(v_campo, v_valor);
    END LOOP;

    UPDATE public.pmos SET form_data = v_form || jsonb_build_object(p_secao, v_secao) WHERE id = p_pmo_id;
    DELETE FROM public.plano_rascunhos WHERE pmo_id = p_pmo_id;
    RETURN jsonb_build_object('status', 'salvo');
END;
$function$;

REVOKE ALL ON FUNCTION public.plano_para_conversa(bigint, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guardar_rascunho_do_plano(bigint, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.salvar_secao_do_plano(bigint, uuid, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plano_para_conversa(bigint, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.guardar_rascunho_do_plano(bigint, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.salvar_secao_do_plano(bigint, uuid, text, jsonb, jsonb) TO service_role;

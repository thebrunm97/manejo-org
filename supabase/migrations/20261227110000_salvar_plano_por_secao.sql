-- O aplicativo salva só as seções do plano que mudaram (DT-178).
--
-- update_pmo regrava o form_data inteiro: com o plano aberto no aplicativo, ou
-- parado na fila sem internet, salvar devolvia ao que era antes a seção que o
-- WhatsApp (ou outro aparelho) tinha acabado de gravar. update_pmo continua
-- existindo para as versões antigas do aplicativo.
--
-- p_secoes: as seções alteradas, inteiras. p_base: as mesmas seções como este
-- aparelho as leu. Se alguma mudou no servidor desde então, NADA é gravado e a
-- resposta traz a versão do servidor, para a pessoa escolher.
CREATE OR REPLACE FUNCTION public.salvar_plano(p_id bigint, p_dados jsonb, p_secoes jsonb, p_base jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_form jsonb;
    v_base jsonb := CASE WHEN jsonb_typeof(p_base) = 'object' THEN p_base ELSE '{}'::jsonb END;
    v_conflito jsonb := '{}'::jsonb;
    v_chave text;
    v_nova jsonb;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Não autorizado';
    END IF;
    IF jsonb_typeof(p_secoes) IS DISTINCT FROM 'object' OR jsonb_typeof(p_dados) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Dados do plano inválidos' USING ERRCODE = '22023';
    END IF;

    SELECT form_data INTO v_form FROM public.pmos WHERE id = p_id AND user_id = v_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'PMO não encontrado ou não pertence ao usuário';
    END IF;
    IF jsonb_typeof(v_form) IS DISTINCT FROM 'object' THEN v_form := '{}'::jsonb; END IF;

    FOR v_chave, v_nova IN SELECT key, value FROM jsonb_each(p_secoes) LOOP
        -- Igual à nova: é um reenvio cuja primeira resposta se perdeu.
        IF v_form->v_chave IS DISTINCT FROM v_base->v_chave AND v_form->v_chave IS DISTINCT FROM v_nova THEN
            v_conflito := v_conflito || jsonb_build_object(v_chave, v_form->v_chave);
        END IF;
    END LOOP;
    IF v_conflito <> '{}'::jsonb THEN
        RETURN jsonb_build_object('status', 'conflito', 'secoes', v_conflito);
    END IF;

    UPDATE public.pmos SET
        form_data = v_form || p_secoes,
        nome_identificador = COALESCE(p_dados->>'nome_identificador', nome_identificador),
        status = COALESCE(p_dados->>'status', status)
    WHERE id = p_id;
    RETURN jsonb_build_object('status', 'salvo');
END;
$function$;

REVOKE ALL ON FUNCTION public.salvar_plano(bigint, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_plano(bigint, jsonb, jsonb, jsonb) TO authenticated, service_role;

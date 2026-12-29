-- Caminho: supabase/tests/integration/salvar_plano_por_secao_test.sql
-- Descrição: o aplicativo não apaga o que o WhatsApp gravou no plano.
-- Rodar dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_dona uuid := gen_random_uuid(); v_outra uuid := gen_random_uuid();
    v_prop bigint; v_pmo bigint; v jsonb; v_form jsonb; v_recusou boolean := false;
BEGIN
    INSERT INTO auth.users (id, aud, role, email) VALUES
        (v_dona, 'authenticated', 'authenticated', 'dona@secao.teste'), (v_outra, 'authenticated', 'authenticated', 'outra@secao.teste');
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio S', v_dona, 1) RETURNING id INTO v_prop;
    INSERT INTO public.pmos (nome_identificador, status, user_id, propriedade_id, form_data)
        VALUES ('Plano S', 'RASCUNHO', v_dona, v_prop, '{"secao_8":{"a":"1"},"secao_16_sac":{"x":"velho"}}') RETURNING id INTO v_pmo;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dona, 'role', 'authenticated')::text, true);

    -- O WhatsApp grava a 16 com o plano aberto; o aplicativo salva só a 8.
    PERFORM public.salvar_secao_do_plano(v_pmo, v_dona, 'secao_16_sac', '{"x":"do zap"}', '{"x":"velho"}');
    v := public.salvar_plano(v_pmo, '{"nome_identificador":"Plano S2","status":"RASCUNHO"}', '{"secao_8":{"a":"2"}}', '{"secao_8":{"a":"1"}}');
    ASSERT v->>'status' = 'salvo', v::text;
    SELECT form_data INTO v_form FROM public.pmos WHERE id = v_pmo AND nome_identificador = 'Plano S2';
    ASSERT v_form = '{"secao_8":{"a":"2"},"secao_16_sac":{"x":"do zap"}}'::jsonb, v_form::text;

    -- Os dois mudaram a 16: nada é gravado, nem a outra seção, e volta a do servidor.
    v := public.salvar_plano(v_pmo, '{"nome_identificador":"Não"}', '{"secao_16_sac":{"x":"do app"},"secao_8":{"a":"3"}}', '{"secao_16_sac":{"x":"velho"},"secao_8":{"a":"2"}}');
    ASSERT v = '{"status":"conflito","secoes":{"secao_16_sac":{"x":"do zap"}}}'::jsonb, v::text;
    ASSERT (SELECT form_data = v_form AND nome_identificador = 'Plano S2' FROM public.pmos WHERE id = v_pmo), 'gravou no conflito';

    -- Depois de escolher, a base é a do servidor. Reenviar o mesmo não é conflito.
    FOR i IN 1..2 LOOP
        v := public.salvar_plano(v_pmo, '{}', '{"secao_16_sac":{"x":"do app"}}', '{"secao_16_sac":{"x":"do zap"}}');
        ASSERT v->>'status' = 'salvo', v::text;
    END LOOP;

    -- Seção que não existia, e que outro criou no meio.
    v := public.salvar_plano(v_pmo, '{}', '{"secao_9":{"b":"1"}}', '{}');
    ASSERT v->>'status' = 'salvo', v::text;
    v := public.salvar_plano(v_pmo, '{}', '{"secao_9":{"b":"2"}}', '{}');
    ASSERT v->>'status' = 'conflito', v::text;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_outra, 'role', 'authenticated')::text, true);
    BEGIN PERFORM public.salvar_plano(v_pmo, '{}', '{"secao_8":{}}', '{}'); EXCEPTION WHEN raise_exception THEN v_recusou := true; END;
    ASSERT v_recusou, 'outra pessoa salvou';
    ASSERT NOT has_function_privilege('anon', 'public.salvar_plano(bigint,jsonb,jsonb,jsonb)', 'EXECUTE'), 'aberta sem login';
END $$;

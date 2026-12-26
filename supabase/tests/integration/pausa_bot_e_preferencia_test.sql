-- Caminho: supabase/tests/integration/pausa_bot_e_preferencia_test.sql
-- Descrição: só a administração pausa o bot; preferência de resposta no perfil (DT-29);
-- item de propagação repetido não duplica (DT-78).
-- Rodar dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_dona uuid := gen_random_uuid(); v_outro uuid := gen_random_uuid(); v_adm uuid := gen_random_uuid();
    v_prop bigint; v_pmo bigint; v_pmo_outro bigint; v_item uuid := gen_random_uuid(); v_n int; v_txt text; v_erro boolean;
BEGIN
    INSERT INTO auth.users (id, aud, role, email)
    SELECT u, 'authenticated', 'authenticated', u || '@app.teste' FROM unnest(ARRAY[v_dona, v_outro, v_adm]) u;
    INSERT INTO public.profiles (id, nome, telefone, role) VALUES
        (v_dona, 'Dona', '550091120001', 'user'), (v_outro, 'Outro', '550091120002', 'user'), (v_adm, 'Adm', '550091120003', 'admin')
    ON CONFLICT (id) DO UPDATE SET nome = EXCLUDED.nome, telefone = EXCLUDED.telefone, role = EXCLUDED.role;
    -- O gatilho contra autopromoção pode recusar o papel no caminho do UPDATE.
    IF (SELECT role FROM public.profiles WHERE id = v_adm) IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'PREPARO: sem admin'; END IF;
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio Pausa', v_dona, 1) RETURNING id INTO v_prop;
    INSERT INTO public.pmos (nome_identificador, user_id, propriedade_id, form_data) VALUES ('A', v_dona, v_prop, '{}') RETURNING id INTO v_pmo;
    INSERT INTO public.pmos (nome_identificador, user_id, propriedade_id, form_data) VALUES ('B', v_dona, v_prop, '{}') RETURNING id INTO v_pmo_outro;

    -- A: sem login, nem executa
    IF has_function_privilege('anon', 'public.toggle_bot_pause(text, boolean)', 'execute')
       OR has_function_privilege('anon', 'public.get_bot_pause_status(text)', 'execute') THEN RAISE EXCEPTION 'FALHA A: anon executa'; END IF;

    -- B: produtor não pausa nem consulta; administração faz as duas coisas
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_outro, 'role', 'authenticated')::text, true);
    v_erro := false;
    BEGIN PERFORM public.toggle_bot_pause('550091120001', true); EXCEPTION WHEN insufficient_privilege THEN v_erro := true; END;
    IF NOT v_erro THEN RAISE EXCEPTION 'FALHA B: produtor pausou o bot'; END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
    PERFORM public.toggle_bot_pause('550091120001', true);
    IF public.get_bot_pause_status('550091120001') IS NOT TRUE THEN RAISE EXCEPTION 'FALHA B: administração não pausou'; END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_outro, 'role', 'authenticated')::text, true);
    IF public.get_bot_pause_status('550091120001') IS NOT NULL THEN RAISE EXCEPTION 'FALHA B: produtor consultou'; END IF;

    -- C: o bot (chave de serviço, sem usuário) continua sabendo da pausa
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    IF public.get_bot_pause_status('550091120001') IS NOT TRUE THEN RAISE EXCEPTION 'FALHA C: o bot não viu a pausa'; END IF;

    -- D: preferência gravada; o resto do perfil não muda; valor inválido é recusado
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dona, 'role', 'authenticated')::text, true);
    PERFORM public.update_profile('{"preferencia_resposta":"audio"}');
    SELECT preferencia_resposta || '/' || nome || '/' || telefone INTO v_txt FROM public.profiles WHERE id = v_dona;
    IF v_txt IS DISTINCT FROM 'audio/Dona/550091120001' THEN RAISE EXCEPTION 'FALHA D: %', v_txt; END IF;
    PERFORM public.update_profile('{"nome":"Dona Nova"}');
    IF (SELECT preferencia_resposta FROM public.profiles WHERE id = v_dona) <> 'audio' THEN RAISE EXCEPTION 'FALHA D: preferência apagada'; END IF;
    v_erro := false;
    BEGIN PERFORM public.update_profile('{"preferencia_resposta":"fax"}'); EXCEPTION WHEN check_violation THEN v_erro := true; END;
    IF NOT v_erro THEN RAISE EXCEPTION 'FALHA D: aceitou valor inválido'; END IF;

    -- E: repetir o envio devolve a mesma linha; o id de um plano não serve em outro
    PERFORM public.create_propagacao_item(v_pmo, jsonb_build_object('id', v_item, 'especies', 'Couve', 'sistema_organico', true));
    PERFORM public.create_propagacao_item(v_pmo, jsonb_build_object('id', v_item, 'especies', 'Couve', 'sistema_organico', true));
    PERFORM public.create_propagacao_item(v_pmo, '{"especies":"Alho","sistema_organico":true}');
    SELECT count(*) INTO v_n FROM public.pmo_propagacao WHERE pmo_id = v_pmo;
    IF v_n <> 2 THEN RAISE EXCEPTION 'FALHA E: % linhas', v_n; END IF;
    v_erro := false;
    BEGIN PERFORM public.create_propagacao_item(v_pmo_outro, jsonb_build_object('id', v_item, 'especies', 'X')); EXCEPTION WHEN raise_exception THEN v_erro := true; END;
    IF NOT v_erro THEN RAISE EXCEPTION 'FALHA E: id reaproveitado em outro plano'; END IF;

    RAISE NOTICE 'OK: pausa_bot_e_preferencia';
END $$;

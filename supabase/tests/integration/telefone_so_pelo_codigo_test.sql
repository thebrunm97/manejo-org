-- Caminho: supabase/tests/integration/telefone_so_pelo_codigo_test.sql
-- Descrição: o app não grava número de WhatsApp no perfil, só apaga; a conta nova não
-- copia o número informado no cadastro; o cadastro pelo WhatsApp continua gravando.
-- Rodar dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_web uuid := gen_random_uuid(); v_zap uuid := gen_random_uuid(); v_txt text;
BEGIN
    -- A: cadastro pelo site com telefone nos metadados não entra no perfil
    INSERT INTO auth.users (id, aud, role, email, raw_user_meta_data)
    VALUES (v_web, 'authenticated', 'authenticated', v_web || '@app.teste', '{"nome":"Web","telefone":"550091130001"}');
    SELECT nome || '/' || coalesce(telefone, 'vazio') INTO v_txt FROM public.profiles WHERE id = v_web;
    IF v_txt IS DISTINCT FROM 'Web/vazio' THEN RAISE EXCEPTION 'FALHA A: %', v_txt; END IF;

    -- B: cadastro pelo WhatsApp grava o número da conta
    INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data)
    VALUES (v_zap, 'authenticated', 'authenticated', '550091130002', '{"nome":"Zap"}');
    IF NOT (public.create_basic_profile(v_zap, 'Zap')->>'success')::boolean THEN RAISE EXCEPTION 'FALHA B: perfil não criado'; END IF;
    SELECT telefone INTO v_txt FROM public.profiles WHERE id = v_zap;
    IF v_txt IS DISTINCT FROM '550091130002' THEN RAISE EXCEPTION 'FALHA B: %', v_txt; END IF;

    -- C: pelo app, número enviado é ignorado e o resto é salvo
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_web, 'role', 'authenticated')::text, true);
    PERFORM public.update_profile('{"telefone":"550091130003","nome":"Web Nova"}');
    SELECT nome || '/' || coalesce(telefone, 'vazio') INTO v_txt FROM public.profiles WHERE id = v_web;
    IF v_txt IS DISTINCT FROM 'Web Nova/vazio' THEN RAISE EXCEPTION 'FALHA C: %', v_txt; END IF;

    -- D: quem tem número não troca, não perde ao salvar outra coisa, e consegue desconectar
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_zap, 'role', 'authenticated')::text, true);
    PERFORM public.update_profile('{"telefone":"550091130003"}');
    PERFORM public.update_profile('{"nome":"Zap Nova"}');
    SELECT nome || '/' || telefone INTO v_txt FROM public.profiles WHERE id = v_zap;
    IF v_txt IS DISTINCT FROM 'Zap Nova/550091130002' THEN RAISE EXCEPTION 'FALHA D: %', v_txt; END IF;
    PERFORM public.update_profile('{"telefone":null}');
    IF (SELECT telefone FROM public.profiles WHERE id = v_zap) IS NOT NULL THEN RAISE EXCEPTION 'FALHA D: não desconectou'; END IF;

    RAISE NOTICE 'OK: telefone só pelo código';
END $$;

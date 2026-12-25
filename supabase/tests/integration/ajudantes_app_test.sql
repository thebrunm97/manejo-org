-- Caminho: supabase/tests/integration/ajudantes_app_test.sql
-- Descrição: o dono vê e remove ajudantes pelo app; mais ninguém (ADR-012, etapa 4).
-- Rodar dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_dona uuid := gen_random_uuid(); v_ajud uuid := gen_random_uuid(); v_ex uuid := gen_random_uuid(); v_outro uuid := gen_random_uuid();
    v_prop bigint; v_membro uuid; v_convite uuid; v_n int; v_quem uuid; v_txt text;
BEGIN
    INSERT INTO auth.users (id, aud, role, email)
    SELECT u, 'authenticated', 'authenticated', u || '@app.teste' FROM unnest(ARRAY[v_dona, v_ajud, v_ex, v_outro]) u;
    INSERT INTO public.profiles (id, nome, telefone) VALUES
        (v_dona, 'Maria Dona', '550091110001'), (v_ajud, 'José Ajudante', '550091110002'), (v_ex, 'Rui Antigo', '550091110003'), (v_outro, 'Outro', '550091110004')
    ON CONFLICT (id) DO UPDATE SET nome = EXCLUDED.nome, telefone = EXCLUDED.telefone;
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio App', v_dona, 1) RETURNING id INTO v_prop;
    INSERT INTO public.propriedade_membros (propriedade_id, user_id, adicionado_por) VALUES (v_prop, v_ajud, v_dona) RETURNING id INTO v_membro;
    INSERT INTO public.propriedade_membros (propriedade_id, user_id, adicionado_por, removido_em) VALUES (v_prop, v_ex, v_dona, now());
    INSERT INTO public.propriedade_convites (propriedade_id, convidado_por, telefone, nome_informado) VALUES (v_prop, v_dona, '5500911110005', 'Ana') RETURNING id INTO v_convite;
    INSERT INTO public.propriedade_convites (propriedade_id, convidado_por, telefone, nome_informado, status, respondido_em) VALUES (v_prop, v_dona, '5500911110006', 'Recusou', 'recusado', now());

    -- A: a dona vê quem ajuda, quem saiu e quem foi convidado; do telefone, só o final
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dona, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    SELECT string_agg(nome || '/' || situacao || '/' || telefone_final, ', ' ORDER BY nome) INTO v_txt FROM public.pessoas_da_propriedade(v_prop);
    IF v_txt IS DISTINCT FROM 'Ana/convidado/0005, José Ajudante/ativo/0002, Rui Antigo/saiu/0003' THEN RAISE EXCEPTION 'FALHA A: %', v_txt; END IF;

    -- B: ajudante, estranho e sessão sem usuário não veem a lista
    FOREACH v_quem IN ARRAY ARRAY[v_ajud, v_outro, NULL]::uuid[] LOOP
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_quem, 'role', 'authenticated')::text, true);
        SELECT count(*) INTO v_n FROM public.pessoas_da_propriedade(v_prop);
        IF v_n <> 0 THEN RAISE EXCEPTION 'FALHA B: % viu %', v_quem, v_n; END IF;
        IF public.cancelar_convite_app(v_convite)->>'status' <> 'nao_encontrado' THEN RAISE EXCEPTION 'FALHA B: % cancelou', v_quem; END IF;
        IF v_quem IS DISTINCT FROM v_ajud AND public.remover_ajudante_app(v_membro)->>'status' <> 'nao_encontrado' THEN RAISE EXCEPTION 'FALHA B: % removeu', v_quem; END IF;
    END LOOP;

    -- C: a dona cancela e remove; repetir não faz nada
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dona, 'role', 'authenticated')::text, true);
    IF public.cancelar_convite_app(v_convite)->>'status' <> 'cancelado' THEN RAISE EXCEPTION 'FALHA C: cancelar'; END IF;
    IF public.remover_ajudante_app(v_membro)->>'status' <> 'removido' THEN RAISE EXCEPTION 'FALHA C: remover'; END IF;
    IF public.remover_ajudante_app(v_membro)->>'status' <> 'nao_encontrado' THEN RAISE EXCEPTION 'FALHA C: removeu duas vezes'; END IF;
    RESET ROLE;
    SELECT count(*) INTO v_n FROM public.propriedade_membros WHERE id = v_membro AND removido_por = v_dona;
    IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA C: não marcou quem removeu'; END IF;
    SELECT count(*) INTO v_n FROM public.lembretes WHERE user_id = v_ajud AND texto LIKE '%junto com *Maria*%';
    IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA C: a pessoa removida não foi avisada'; END IF;

    -- D: sem login ninguém executa, e as funções do bot seguem fechadas ao app
    IF has_function_privilege('anon', 'public.pessoas_da_propriedade(bigint)', 'EXECUTE')
       OR has_function_privilege('anon', 'public.remover_ajudante_app(uuid)', 'EXECUTE')
       OR has_function_privilege('anon', 'public.cancelar_convite_app(uuid)', 'EXECUTE')
       OR has_function_privilege('authenticated', 'public.remover_ajudante(uuid,uuid)', 'EXECUTE')
    THEN RAISE EXCEPTION 'FALHA D: permissão aberta'; END IF;
    RAISE NOTICE 'ajudantes_app: OK';
END $$;

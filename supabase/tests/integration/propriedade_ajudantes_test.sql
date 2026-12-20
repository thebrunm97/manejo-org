-- Caminho: supabase/tests/integration/propriedade_ajudantes_test.sql
-- Descrição: dono e ajudantes na mesma propriedade (ADR-012, etapa 1). Rodar
-- dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_dona  uuid := gen_random_uuid();
    v_ajud  uuid := gen_random_uuid();   -- ajuda no sítio da dona
    v_outro uuid := gen_random_uuid();   -- dono de outro sítio
    v_ajud2 uuid := gen_random_uuid();   -- ajuda no sítio do outro
    v_prop bigint; v_prop2 bigint; v_prop_o bigint;
    v_pmo bigint; v_pmo2 bigint; v_pmo_sem bigint; v_pmo_o bigint;
    v_pessoa uuid; v_res jsonb; v_compra uuid; v_n int; v_antes int; v_cc public.caderno_campo;
BEGIN
    INSERT INTO auth.users (id, aud, role, email) VALUES
        (v_dona, 'authenticated', 'authenticated', 'dona@ajud.teste'), (v_ajud, 'authenticated', 'authenticated', 'ajud@ajud.teste'),
        (v_outro, 'authenticated', 'authenticated', 'outro@ajud.teste'), (v_ajud2, 'authenticated', 'authenticated', 'ajud2@ajud.teste');
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio D', v_dona, 1) RETURNING id INTO v_prop;
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio D2', v_dona, 1) RETURNING id INTO v_prop2;
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio O', v_outro, 1) RETURNING id INTO v_prop_o;
    INSERT INTO public.pmos (nome_identificador, status, user_id, propriedade_id) VALUES ('D', 'ativo', v_dona, v_prop) RETURNING id INTO v_pmo;
    INSERT INTO public.pmos (nome_identificador, status, user_id, propriedade_id) VALUES ('D2', 'ativo', v_dona, v_prop2) RETURNING id INTO v_pmo2;
    INSERT INTO public.pmos (nome_identificador, status, user_id) VALUES ('D sem propriedade', 'ativo', v_dona) RETURNING id INTO v_pmo_sem;
    INSERT INTO public.pmos (nome_identificador, status, user_id, propriedade_id) VALUES ('O', 'ativo', v_outro, v_prop_o) RETURNING id INTO v_pmo_o;
    INSERT INTO public.talhoes (nome, user_id, pmo_id, propriedade_id) VALUES ('Horta', v_dona, v_pmo, v_prop);
    INSERT INTO public.propriedade_membros (propriedade_id, user_id, adicionado_por) VALUES (v_prop, v_ajud, v_dona), (v_prop_o, v_ajud2, v_outro);

    PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);

    -- A: dona e ajudante gravam pelas cinco RPCs; o dado é da dona, a autoria é de quem enviou
    FOREACH v_pessoa IN ARRAY ARRAY[v_dona, v_ajud] LOOP
        v_res := public.registrar_atividade_pmo(v_pmo, v_pessoa, 'Plantio', current_date, 'Couve', 10, 'mudas', 'Horta', NULL);
        IF v_res->>'status' <> 'success' THEN RAISE EXCEPTION 'FALHA A1: %', v_res; END IF;
        v_res := public.rpc_registrar_operacao_campo(v_pmo, v_pessoa, 'Venda', jsonb_build_object('produto', 'Couve', 'quantidade_valor', 5, 'quantidade_unidade', 'kg', 'valor_total', 40, 'propriedade_id', v_prop));
        IF v_res->>'status' <> 'success' THEN RAISE EXCEPTION 'FALHA A2: %', v_res; END IF;
        v_res := public.rpc_registrar_compra_insumo(pmo_id_arg => v_pmo, propriedade_id_arg => v_prop, user_id_arg => v_pessoa, produto_arg => 'Adubo', quantidade_valor_arg => 2, quantidade_unidade_arg => 'sacos', valor_total_arg => 100);
        IF v_res->>'status' <> 'success' THEN RAISE EXCEPTION 'FALHA A3: %', v_res; END IF;
        v_compra := (v_res->>'compra_id')::uuid;
        v_res := public.rpc_complementar_compra_insumo(v_compra, v_pessoa, NULL, 50);
        IF v_res->>'status' <> 'success' THEN RAISE EXCEPTION 'FALHA A4: %', v_res; END IF;
        v_res := public.rpc_registrar_transacao_com_rateio(jsonb_build_object('propriedade_id', v_prop, 'pmo_id', v_pmo, 'user_id', v_pessoa, 'tipo', 'DESPESA', 'valor_total', 30));
        IF v_res->>'status' <> 'success' THEN RAISE EXCEPTION 'FALHA A5: %', v_res; END IF;
        -- o fluxo antigo do bot não manda o PMO na transação
        v_res := public.rpc_registrar_transacao_com_rateio(jsonb_build_object('propriedade_id', v_prop, 'user_id', v_pessoa, 'tipo', 'DESPESA', 'valor_total', 31));
        IF v_res->>'status' <> 'success' THEN RAISE EXCEPTION 'FALHA A6: %', v_res; END IF;

        SELECT count(*) INTO v_n FROM public.caderno_campo WHERE pmo_id = v_pmo AND user_id = v_dona AND registrado_por = v_pessoa;
        IF v_n <> 3 THEN RAISE EXCEPTION 'FALHA A: esperava 3 no caderno, achou %', v_n; END IF;
        SELECT count(*) INTO v_n FROM public.transacoes_financeiras WHERE propriedade_id = v_prop AND user_id = v_dona AND registrado_por = v_pessoa;
        IF v_n <> 4 THEN RAISE EXCEPTION 'FALHA A: esperava 4 transações, achou %', v_n; END IF;
    END LOOP;

    -- B: quem não tem vínculo, e ajudante de outro sítio, são recusados nas cinco
    SELECT (SELECT count(*) FROM public.caderno_campo) + (SELECT count(*) FROM public.transacoes_financeiras) INTO v_antes;
    FOREACH v_pessoa IN ARRAY ARRAY[v_outro, v_ajud2, NULL::uuid] LOOP
        IF public.registrar_atividade_pmo(v_pmo, v_pessoa, 'Plantio', current_date, 'X', 1, 'un', 'Horta', NULL)->>'status' <> 'error'
        OR public.rpc_registrar_operacao_campo(v_pmo, v_pessoa, 'Venda', '{"produto":"X"}')->>'status' <> 'error'
        OR public.rpc_registrar_compra_insumo(pmo_id_arg => v_pmo, propriedade_id_arg => v_prop, user_id_arg => v_pessoa, produto_arg => 'X', quantidade_valor_arg => 1, quantidade_unidade_arg => 'un')->>'status' <> 'error'
        OR public.rpc_complementar_compra_insumo(v_compra, v_pessoa, 'X', 1)->>'status' <> 'error'
        OR public.rpc_registrar_transacao_com_rateio(jsonb_build_object('propriedade_id', v_prop, 'pmo_id', v_pmo, 'user_id', v_pessoa, 'tipo', 'DESPESA', 'valor_total', 1))->>'status' <> 'error'
        OR public.rpc_registrar_transacao_com_rateio(jsonb_build_object('propriedade_id', v_prop, 'user_id', v_pessoa, 'tipo', 'DESPESA', 'valor_total', 1))->>'status' <> 'error'
        THEN RAISE EXCEPTION 'FALHA B: % gravou no sítio alheio', v_pessoa; END IF;
    END LOOP;

    -- C: o ajudante só entra no sítio dele, não nos outros da mesma dona; e não mistura PMO com propriedade alheia
    IF public.rpc_registrar_operacao_campo(v_pmo2, v_ajud, 'Venda', '{"produto":"X"}')->>'status' <> 'error'
    OR public.rpc_registrar_operacao_campo(v_pmo_sem, v_ajud, 'Venda', '{"produto":"X"}')->>'status' <> 'error'
    OR public.rpc_registrar_operacao_campo(v_pmo, v_ajud, 'Venda', jsonb_build_object('produto', 'X', 'propriedade_id', v_prop2))->>'status' <> 'error'
    OR public.rpc_registrar_operacao_campo(v_pmo, v_dona, 'Venda', jsonb_build_object('produto', 'X', 'propriedade_id', v_prop_o))->>'status' <> 'error'
    OR public.rpc_registrar_transacao_com_rateio(jsonb_build_object('propriedade_id', v_prop_o, 'pmo_id', v_pmo, 'user_id', v_dona, 'tipo', 'DESPESA', 'valor_total', 1))->>'status' <> 'error'
    -- dono de um sítio citando o PMO de outra pessoa
    OR public.rpc_registrar_operacao_campo(v_pmo, v_outro, 'Venda', jsonb_build_object('produto', 'X', 'propriedade_id', v_prop_o))->>'status' <> 'error'
    THEN RAISE EXCEPTION 'FALHA C: gravou fora do sítio'; END IF;

    -- D: removido, para na hora; o que ele registrou fica
    UPDATE public.propriedade_membros SET removido_em = now(), removido_por = v_dona WHERE user_id = v_ajud;
    IF public.rpc_registrar_operacao_campo(v_pmo, v_ajud, 'Venda', '{"produto":"X"}')->>'status' <> 'error'
    OR public.rpc_complementar_compra_insumo(v_compra, v_ajud, 'X', 1)->>'status' <> 'error'
    THEN RAISE EXCEPTION 'FALHA D: ajudante removido gravou'; END IF;
    SELECT (SELECT count(*) FROM public.caderno_campo) + (SELECT count(*) FROM public.transacoes_financeiras) INTO v_n;
    IF v_n <> v_antes THEN RAISE EXCEPTION 'FALHA B-D: gravações a mais (% -> %)', v_antes, v_n; END IF;
    UPDATE public.propriedade_membros SET removido_em = NULL, removido_por = NULL WHERE user_id = v_ajud;

    -- E: um vínculo ativo por pessoa; um convite pendente por telefone
    BEGIN
        INSERT INTO public.propriedade_membros (propriedade_id, user_id) VALUES (v_prop_o, v_ajud);
        RAISE EXCEPTION 'FALHA E: dois vínculos ativos';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    INSERT INTO public.propriedade_convites (propriedade_id, convidado_por, telefone) VALUES (v_prop, v_dona, '5500900000009');
    BEGIN
        INSERT INTO public.propriedade_convites (propriedade_id, convidado_por, telefone) VALUES (v_prop_o, v_outro, '5500900000009');
        RAISE EXCEPTION 'FALHA E: dois convites pendentes';
    EXCEPTION WHEN unique_violation THEN NULL; END;

    -- F: o bot não escreve direto nas tabelas, nem o app; só RPC
    FOREACH v_pessoa IN ARRAY ARRAY[v_dona, v_ajud] LOOP
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pessoa, 'role', 'authenticated')::text, true);
        SET LOCAL ROLE authenticated;
        BEGIN
            INSERT INTO public.propriedade_membros (propriedade_id, user_id) VALUES (v_prop, v_pessoa);
            RAISE EXCEPTION 'FALHA F: app escreveu vínculo';
        EXCEPTION WHEN insufficient_privilege THEN NULL; END;
        BEGIN
            PERFORM public.dono_para_registro(v_pmo, v_prop, v_pessoa);
            RAISE EXCEPTION 'FALHA F: app executou dono_para_registro';
        EXCEPTION WHEN insufficient_privilege THEN NULL; END;
        RESET ROLE;
    END LOOP;
    SET LOCAL ROLE service_role;
    BEGIN
        INSERT INTO public.propriedade_membros (propriedade_id, user_id) VALUES (v_prop2, v_outro);
        RAISE EXCEPTION 'FALHA F: service_role escreveu direto';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RESET ROLE;

    -- G: no app, o ajudante só vê o próprio vínculo; nada do sítio
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ajud, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    SELECT (SELECT count(*) FROM public.caderno_campo) + (SELECT count(*) FROM public.transacoes_financeiras)
         + (SELECT count(*) FROM public.propriedades) + (SELECT count(*) FROM public.pmos) + (SELECT count(*) FROM public.propriedade_convites) INTO v_n;
    IF v_n <> 0 THEN RAISE EXCEPTION 'FALHA G: ajudante leu % linhas do sítio no app', v_n; END IF;
    SELECT count(*) INTO v_n FROM public.propriedade_membros;
    IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA G: ajudante devia ver 1 vínculo, viu %', v_n; END IF;
    RESET ROLE;
    IF public.rpc_registrar_transacao_com_rateio(jsonb_build_object('propriedade_id', v_prop, 'pmo_id', v_pmo, 'tipo', 'DESPESA', 'valor_total', 1))->>'status' <> 'error'
    THEN RAISE EXCEPTION 'FALHA G: ajudante gravou transação pelo app'; END IF;

    -- H: a dona vê tudo, e só os ajudantes e convites dela
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dona, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO v_n FROM public.caderno_campo;
    IF v_n <> 6 THEN RAISE EXCEPTION 'FALHA H: dona vê % registros, esperava 6', v_n; END IF;
    SELECT (SELECT count(*) FROM public.propriedade_membros) * 10 + (SELECT count(*) FROM public.propriedade_convites) INTO v_n;
    IF v_n <> 11 THEN RAISE EXCEPTION 'FALHA H: vínculos/convites visíveis à dona: %', v_n; END IF;
    RESET ROLE;

    -- I: pelo app, a autoria vem da sessão, nunca do payload
    v_cc := public.create_caderno_registro(jsonb_build_object('tipo_atividade', 'Manejo', 'pmo_id', v_pmo, 'registrado_por', v_outro));
    IF v_cc.registrado_por <> v_dona THEN RAISE EXCEPTION 'FALHA I: autoria forjada'; END IF;

    -- J: ajudante que apaga a conta: o registro fica, sem o nome
    PERFORM set_config('request.jwt.claims', '', true);
    DELETE FROM auth.users WHERE id = v_ajud;
    SELECT count(*) INTO v_n FROM public.caderno_campo WHERE pmo_id = v_pmo AND user_id = v_dona AND registrado_por IS NULL;
    IF v_n <> 3 THEN RAISE EXCEPTION 'FALHA J: esperava 3 sem autoria, achou %', v_n; END IF;

    RAISE NOTICE 'propriedade_ajudantes: OK';
END $$;

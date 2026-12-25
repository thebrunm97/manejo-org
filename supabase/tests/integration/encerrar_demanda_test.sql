-- Caminho: supabase/tests/integration/encerrar_demanda_test.sql
-- Descrição: encerrar a demanda e retirar a oferta. Rodar dentro de
-- BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_coord uuid := gen_random_uuid();
    v_ana   uuid := gen_random_uuid();   -- duas propriedades, ofertas sem resposta
    v_beto  uuid := gen_random_uuid();   -- oferta aceita
    v_org bigint; v_a1 bigint; v_a2 bigint; v_b bigint;
    v_dem uuid; v_n int; v_txt text;
BEGIN
    INSERT INTO auth.users (id, aud, role, email) VALUES
        (v_coord, 'authenticated', 'authenticated', 'coord@encerrar.teste'),
        (v_ana, 'authenticated', 'authenticated', 'ana@encerrar.teste'),
        (v_beto, 'authenticated', 'authenticated', 'beto@encerrar.teste');
    UPDATE public.profiles SET role = 'user', nome = 'Ana', telefone = '5500900000001' WHERE id = v_ana;
    UPDATE public.profiles SET role = 'user', nome = 'Beto', telefone = '258840000001' WHERE id = v_beto;
    INSERT INTO public.organizacoes (nome, tipo, slug) VALUES ('Coop Teste', 'cooperativa', 'coop-teste-encerrar') RETURNING id INTO v_org;
    INSERT INTO public.organizacao_usuarios (organizacao_id, user_id) VALUES (v_org, v_coord);
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio A', v_ana, 1) RETURNING id INTO v_a1;
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio A2', v_ana, 1) RETURNING id INTO v_a2;
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Machamba B', v_beto, 1) RETURNING id INTO v_b;
    INSERT INTO public.organizacao_membros (organizacao_id, propriedade_id) VALUES (v_org, v_a1), (v_org, v_a2), (v_org, v_b);

    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_coord, 'role', 'authenticated')::text, true);
    v_dem := (public.create_demanda_coletiva(jsonb_build_object('titulo', 'PNAE Teste', 'cultura', 'Cenoura', 'unidade', 'kg',
        'quantidade_total', 900, 'data_entrega', current_date + 30, 'cooperativa_id', v_org))).id;

    -- A: a oferta retirada some da lista da coordenação, e dá para ofertar de novo
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.ofertar_demanda(v_dem, v_a1, 100);
    PERFORM public.retirar_oferta(v_dem, v_a1);
    PERFORM public.retirar_oferta(v_dem, v_a1); -- clique repetido
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_coord, 'role', 'authenticated')::text, true);
    SELECT count(*) INTO v_n FROM public.listar_ofertas_demanda(v_dem);
    IF v_n <> 0 THEN RAISE EXCEPTION 'FALHA A: a oferta retirada continua na lista'; END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
    PERFORM public.ofertar_demanda(v_dem, v_a1, 100);
    PERFORM public.ofertar_demanda(v_dem, v_a2, 50.5);

    -- B: ninguém retira a oferta de outro, nem a que já foi aceita
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_beto, 'role', 'authenticated')::text, true);
    PERFORM public.ofertar_demanda(v_dem, v_b, 200);
    BEGIN
        PERFORM public.retirar_oferta(v_dem, v_a1);
        RAISE EXCEPTION 'FALHA B: retirou a oferta de outro';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_coord, 'role', 'authenticated')::text, true);
    PERFORM public.responder_oferta(l.id, true) FROM public.listar_ofertas_demanda(v_dem) l WHERE l.produtor = 'Beto';
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_beto, 'role', 'authenticated')::text, true);
    BEGIN
        PERFORM public.retirar_oferta(v_dem, v_b);
        RAISE EXCEPTION 'FALHA B: retirou oferta aceita';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'OFERTA_ACEITA%' THEN RAISE; END IF;
    END;

    -- C: o produtor não encerra a demanda
    BEGIN
        PERFORM public.encerrar_demanda(v_dem);
        RAISE EXCEPTION 'FALHA C: produtor encerrou a demanda';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- D: encerra mesmo com quem diminuiu a área depois de ofertar; um aviso só
    -- para Ana, com a soma, e a oferta aceita de Beto continua
    RESET ROLE;
    UPDATE public.propriedades SET area_total_ha = 0.0001 WHERE id = v_a1;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_coord, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    v_n := public.encerrar_demanda(v_dem);
    IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA D: % avisados', v_n; END IF;
    v_n := public.encerrar_demanda(v_dem); -- clique repetido
    IF v_n <> 0 THEN RAISE EXCEPTION 'FALHA D: avisou de novo'; END IF;
    RESET ROLE;
    SELECT count(*), max(texto) INTO v_n, v_txt FROM public.lembretes
     WHERE user_id IN (v_ana, v_beto, v_coord) AND texto LIKE '%Demanda encerrada%';
    RAISE NOTICE E'aviso:\n%', v_txt;
    IF v_n <> 1 OR v_txt NOT LIKE '%oferta de 150,5 kg de cenoura.' THEN RAISE EXCEPTION 'FALHA D: % avisos, %', v_n, v_txt; END IF;
    SELECT string_agg(d.status || d.quantidade_assumida, '') INTO v_txt FROM public.demandas_coletivas d WHERE d.id = v_dem;
    IF v_txt <> 'fechada200' THEN RAISE EXCEPTION 'FALHA D: demanda %', v_txt; END IF;

    -- E: encerrada, não recebe ofertas; sem login ninguém executa
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
    BEGIN
        PERFORM public.ofertar_demanda(v_dem, v_a2, 10);
        RAISE EXCEPTION 'FALHA E: ofertou em demanda encerrada';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'DEMANDA_ENCERRADA%' THEN RAISE; END IF;
    END;
    IF has_function_privilege('anon', 'public.encerrar_demanda(uuid)', 'execute')
       OR has_function_privilege('anon', 'public.retirar_oferta(uuid, bigint)', 'execute') THEN
        RAISE EXCEPTION 'FALHA E: anon executa';
    END IF;

    -- F: a capacidade continua valendo quando a quantidade muda
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_coord, 'role', 'authenticated')::text, true);
    v_dem := (public.create_demanda_coletiva(jsonb_build_object('titulo', 'Outra', 'cultura', 'Cenoura', 'unidade', 'kg',
        'quantidade_total', 90000, 'data_entrega', current_date + 30, 'cooperativa_id', v_org))).id;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ana, 'role', 'authenticated')::text, true);
    PERFORM public.ofertar_demanda(v_dem, v_a2, 10);
    BEGIN
        PERFORM public.ofertar_demanda(v_dem, v_a2, 80000);
        RAISE EXCEPTION 'FALHA F: passou da capacidade';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'ERRO_CAPACIDADE%' THEN RAISE; END IF;
    END;

    RAISE NOTICE 'encerrar_demanda: todos os testes passaram';
END;
$$;

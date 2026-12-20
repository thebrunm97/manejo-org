-- Caminho: supabase/tests/integration/ofertas_cooperativa_test.sql
-- Descrição: da demanda publicada ao aceite da oferta (DT-161). Rodar dentro de
-- BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_coord uuid := gen_random_uuid();   -- coordenação sem propriedade
    v_prod  uuid := gen_random_uuid();   -- produtor membro (BR)
    v_mz    uuid := gen_random_uuid();   -- produtor membro (MZ)
    v_fora  uuid := gen_random_uuid();   -- produtor de fora
    v_org bigint; v_p1 bigint; v_p2 bigint; v_p3 bigint; v_pf bigint;
    v_dem public.demandas_coletivas;
    v_res jsonb; v_n int; v_txt text; v_cota uuid;
BEGIN
    INSERT INTO auth.users (id, aud, role, email) VALUES
        (v_coord, 'authenticated', 'authenticated', 'coord@oferta.teste'), (v_prod, 'authenticated', 'authenticated', 'prod@oferta.teste'),
        (v_mz, 'authenticated', 'authenticated', 'mz@oferta.teste'), (v_fora, 'authenticated', 'authenticated', 'fora@oferta.teste');
    UPDATE public.profiles SET role = 'user', nome = 'Ana', telefone = '5500900000001' WHERE id = v_prod;
    UPDATE public.profiles SET role = 'user', nome = 'Beto', telefone = '258840000001' WHERE id = v_mz;
    UPDATE public.profiles SET role = 'user', telefone = '5500900000002' WHERE id = v_fora;
    INSERT INTO public.organizacoes (nome, tipo, slug) VALUES ('Coop Teste', 'cooperativa', 'coop-teste-ofertas') RETURNING id INTO v_org;
    INSERT INTO public.organizacao_usuarios (organizacao_id, user_id) VALUES (v_org, v_coord);
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio A', v_prod, 1) RETURNING id INTO v_p1;
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio A2', v_prod, 1) RETURNING id INTO v_p2;
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Machamba B', v_mz, 1) RETURNING id INTO v_p3;
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('De fora', v_fora, 1) RETURNING id INTO v_pf;
    INSERT INTO public.organizacao_membros (organizacao_id, propriedade_id) VALUES (v_org, v_p1), (v_org, v_p2), (v_org, v_p3);

    -- A: produtor não publica demanda; a coordenação sem propriedade publica
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_prod, 'role', 'authenticated')::text, true);
    BEGIN
        PERFORM public.create_demanda_coletiva(jsonb_build_object('titulo', 'X', 'cultura', 'X', 'unidade', 'kg', 'quantidade_total', 1, 'data_entrega', current_date + 30, 'cooperativa_id', v_org));
        RAISE EXCEPTION 'FALHA A: produtor publicou demanda';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_coord, 'role', 'authenticated')::text, true);
    v_dem := public.create_demanda_coletiva(jsonb_build_object('titulo', 'PNAE Teste', 'cultura', 'Alface Crespa', 'unidade', 'caixas', 'quantidade_total', 20,
        'preco_referencia', 35.5, 'data_entrega', current_date + 30, 'cooperativa_id', v_org, 'quantidade_assumida', 99, 'status', 'fechada'));
    IF v_dem.quantidade_assumida <> 0 OR v_dem.status <> 'aberta' THEN RAISE EXCEPTION 'FALHA A: payload definiu total ou status'; END IF;

    -- B: um aviso por produtor (Ana tem duas propriedades), na moeda de cada um
    SELECT count(*) INTO v_n FROM public.lembretes WHERE user_id IN (v_prod, v_mz, v_fora, v_coord) AND tipo = 'aviso';
    IF v_n <> 2 THEN RAISE EXCEPTION 'FALHA B: % avisos, esperava 2', v_n; END IF;
    SELECT texto INTO v_txt FROM public.lembretes WHERE user_id = v_prod;
    RAISE NOTICE E'aviso BR:\n%', v_txt;
    IF v_txt NOT LIKE '%R$ 35,50 (caixa)%' OR v_txt NOT LIKE '%*oferto 2 caixas de alface crespa*%' THEN RAISE EXCEPTION 'FALHA B: texto %', v_txt; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.lembretes WHERE user_id = v_mz AND texto LIKE '%MT 35,50%'
                     AND extract(hour FROM quando AT TIME ZONE 'Africa/Maputo') BETWEEN 7 AND 19) THEN RAISE EXCEPTION 'FALHA B: aviso MZ'; END IF;

    -- C: quem vê a demanda
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_prod, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO v_n FROM public.demandas_coletivas WHERE id = v_dem.id;
    IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA C: membro não vê a demanda'; END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_fora, 'role', 'authenticated')::text, true);
    SELECT count(*) INTO v_n FROM public.demandas_coletivas WHERE id = v_dem.id;
    IF v_n <> 0 THEN RAISE EXCEPTION 'FALHA C: produtor de fora vê a demanda'; END IF;

    -- D: oferta, correção da quantidade, e quem não pode ofertar
    BEGIN
        PERFORM public.ofertar_demanda(v_dem.id, v_pf, 5);
        RAISE EXCEPTION 'FALHA D: produtor de fora ofertou';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_prod, 'role', 'authenticated')::text, true);
    BEGIN
        PERFORM public.ofertar_demanda(v_dem.id, v_p3, 5);
        RAISE EXCEPTION 'FALHA D: ofertou pela propriedade de outro';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM public.ofertar_demanda(v_dem.id, v_p1, 5);
    v_res := public.ofertar_demanda(v_dem.id, v_p1, 8, 'colho em março');
    v_cota := (v_res->>'cota_id')::uuid;
    SELECT count(*), max(quantidade_assumida) INTO v_n, v_txt FROM public.cotas_produtores WHERE demanda_id = v_dem.id;
    IF v_n <> 1 OR v_txt::numeric <> 8 THEN RAISE EXCEPTION 'FALHA D: % ofertas, quantidade %', v_n, v_txt; END IF;

    -- E: o produtor não aceita a própria oferta, nem pela RPC nem pela tabela
    BEGIN
        PERFORM public.responder_oferta(v_cota, true);
        RAISE EXCEPTION 'FALHA E: produtor aceitou a própria oferta';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    UPDATE public.cotas_produtores SET status = 'confirmada' WHERE id = v_cota;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 0 THEN RAISE EXCEPTION 'FALHA E: produtor mudou o status na tabela'; END IF;
    BEGIN
        PERFORM public.listar_ofertas_demanda(v_dem.id);
        RAISE EXCEPTION 'FALHA E: produtor listou as ofertas dos outros';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;

    -- F: o bot (service_role) oferta pelo produtor
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    PERFORM public.ofertar_demanda(v_dem.id, v_p3, 4, NULL, v_mz);

    -- G: a coordenação lista e aceita; o total e o aviso acompanham
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_coord, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO v_n FROM public.listar_ofertas_demanda(v_dem.id) WHERE produtor IN ('Ana', 'Beto');
    IF v_n <> 2 THEN RAISE EXCEPTION 'FALHA G: lista com %', v_n; END IF;
    PERFORM public.responder_oferta(v_cota, true);
    PERFORM public.responder_oferta(v_cota, true); -- clique repetido: um aviso só
    RESET ROLE;
    SELECT quantidade_assumida INTO v_n FROM public.demandas_coletivas WHERE id = v_dem.id;
    IF v_n <> 8 THEN RAISE EXCEPTION 'FALHA G: total %', v_n; END IF;
    SELECT count(*), max(texto) INTO v_n, v_txt FROM public.lembretes WHERE user_id = v_prod AND texto LIKE '%Oferta aceita%';
    IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA G: % avisos de aceite', v_n; END IF;
    RAISE NOTICE E'aviso de aceite:\n%', v_txt;

    -- H: aceita, a oferta não muda mais pelo produtor; recusada, o total volta
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_prod, 'role', 'authenticated')::text, true);
    BEGIN
        PERFORM public.ofertar_demanda(v_dem.id, v_p1, 20);
        RAISE EXCEPTION 'FALHA H: mudou oferta aceita';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'OFERTA_ACEITA%' THEN RAISE; END IF;
    END;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_coord, 'role', 'authenticated')::text, true);
    PERFORM public.responder_oferta(v_cota, false);
    SELECT quantidade_assumida INTO v_n FROM public.demandas_coletivas WHERE id = v_dem.id;
    IF v_n <> 0 THEN RAISE EXCEPTION 'FALHA H: total % depois da recusa', v_n; END IF;

    -- I: a capacidade só vale em kg
    v_dem := public.create_demanda_coletiva(jsonb_build_object('titulo', 'Cenoura', 'cultura', 'Cenoura', 'unidade', 'kg', 'quantidade_total', 90000, 'data_entrega', current_date + 60, 'cooperativa_id', v_org));
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_prod, 'role', 'authenticated')::text, true);
    BEGIN
        PERFORM public.ofertar_demanda(v_dem.id, v_p1, 80000);
        RAISE EXCEPTION 'FALHA I: passou da capacidade';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'ERRO_CAPACIDADE%' THEN RAISE; END IF;
    END;

    RAISE NOTICE 'ofertas_cooperativa: todos os testes passaram';
END;
$$;

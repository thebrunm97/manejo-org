-- Caminho: supabase/tests/integration/compostagem_caderno_test.sql
-- Descrição: compostagem grava no caderno, com os campos do app (DT-166).
-- Rodar dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_dona uuid := gen_random_uuid(); v_ajud uuid := gen_random_uuid();
    v_prop bigint; v_pmo bigint; v_r jsonb; v_r2 jsonb; v_n int; v_cc public.caderno_campo; v_ruim jsonb;
BEGIN
    INSERT INTO auth.users (id, aud, role, email) VALUES
        (v_dona, 'authenticated', 'authenticated', 'dona@comp.teste'), (v_ajud, 'authenticated', 'authenticated', 'ajud@comp.teste');
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio P', v_dona, 1) RETURNING id INTO v_prop;
    INSERT INTO public.pmos (nome_identificador, status, user_id, propriedade_id) VALUES ('P', 'ativo', v_dona, v_prop) RETURNING id INTO v_pmo;
    INSERT INTO public.propriedade_membros (propriedade_id, user_id, adicionado_por) VALUES (v_prop, v_ajud, v_dona);
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);

    -- A: pilha nova, com a chave repetida gravando uma vez só
    v_r := public.rpc_registrar_operacao_campo(v_pmo, v_dona, 'Compostagem',
        '{"acao":"Nova Pilha","identificador_pilha":" Pilha 01 ","materiais":"esterco e palha","temperatura":null,"observacao":"","data":"2026-12-20","idempotency_key":"comp-a"}');
    IF v_r->>'status' <> 'success' THEN RAISE EXCEPTION 'FALHA A: %', v_r; END IF;
    SELECT * INTO v_cc FROM public.caderno_campo WHERE id = (v_r->>'id')::uuid;
    IF v_cc.tipo_atividade <> 'Compostagem' OR v_cc.produto <> 'Pilha 01 (Nova Pilha)' OR v_cc.data_registro <> '2026-12-20'
       OR v_cc.detalhes_tecnicos->>'n_pilha' <> 'Pilha 01' OR v_cc.detalhes_tecnicos->>'ingredientes' <> 'esterco e palha'
    THEN RAISE EXCEPTION 'FALHA A: gravou %', to_jsonb(v_cc); END IF;
    v_r2 := public.rpc_registrar_operacao_campo(v_pmo, v_dona, 'Compostagem', '{"acao":"Nova Pilha","identificador_pilha":"Pilha 01","idempotency_key":"comp-a"}');
    IF v_r2->>'status' <> 'already_processed' OR v_r2->>'id' <> v_r->>'id' THEN RAISE EXCEPTION 'FALHA A: repetiu %', v_r2; END IF;

    -- B: evento de pilha que o bot nunca viu (montada antes, ou pelo app) também
    -- grava; e quem ajuda registra em nome da dona
    v_r := public.rpc_registrar_operacao_campo(v_pmo, v_ajud, 'Compostagem', '{"acao":"Temperatura","identificador_pilha":"Pilha velha","temperatura":62.5}');
    SELECT * INTO v_cc FROM public.caderno_campo WHERE id = (v_r->>'id')::uuid;
    IF v_cc.user_id IS DISTINCT FROM v_dona OR v_cc.registrado_por <> v_ajud OR (v_cc.detalhes_tecnicos->>'temperatura')::numeric <> 62.5
       OR v_r->>'message' NOT LIKE '%62,5 °C%' THEN RAISE EXCEPTION 'FALHA B: % %', v_r, to_jsonb(v_cc); END IF;
    v_r := public.rpc_registrar_operacao_campo(v_pmo, v_dona, 'Compostagem', '{"acao":"Água","identificador_pilha":"Pilha 01"}');
    SELECT * INTO v_cc FROM public.caderno_campo WHERE id = (v_r->>'id')::uuid;
    IF v_cc.detalhes_tecnicos->>'acao' IS DISTINCT FROM 'Agua' THEN RAISE EXCEPTION 'FALHA B: água %', v_r; END IF;

    -- C: o que falta ou não existe é recusado, sem gravar
    SELECT count(*) INTO v_n FROM public.caderno_campo WHERE pmo_id = v_pmo;
    IF v_n <> 3 THEN RAISE EXCEPTION 'FALHA C: esperava 3, achou %', v_n; END IF;
    FOREACH v_ruim IN ARRAY ARRAY['{"acao":"Revirada"}', '{"acao":"Revirada","identificador_pilha":" "}', '{"identificador_pilha":"P"}',
        '{"acao":"Queimada","identificador_pilha":"P"}', '{"acao":"Temperatura","identificador_pilha":"P"}']::jsonb[] LOOP
        v_r := public.rpc_registrar_operacao_campo(v_pmo, v_dona, 'Compostagem', v_ruim);
        IF v_r->>'status' <> 'error' THEN RAISE EXCEPTION 'FALHA C: aceitou %', v_ruim; END IF;
    END LOOP;
    SELECT count(*) INTO v_n FROM public.caderno_campo WHERE pmo_id = v_pmo;
    IF v_n <> 3 THEN RAISE EXCEPTION 'FALHA C: gravou o recusado'; END IF;

    IF has_function_privilege('authenticated', 'public.rpc_registrar_operacao_campo(bigint,uuid,text,jsonb)', 'EXECUTE')
    THEN RAISE EXCEPTION 'FALHA D: a função ficou aberta ao app'; END IF;
    RAISE NOTICE 'OK compostagem_caderno';
END $$;

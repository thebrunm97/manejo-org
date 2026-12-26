-- Caminho: supabase/tests/integration/varias_compras_por_mensagem_test.sql
-- Descrição: duas compras na mesma mensagem gravam as duas, e repetir a mesma
-- compra não duplica (DT-176). Rodar dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_dono uuid := gen_random_uuid(); v_msg uuid := gen_random_uuid();
    v_prop bigint; v_pmo bigint; v_a jsonb; v_b jsonb; v_c jsonb; v_n int; v_barrou boolean := false;
BEGIN
    INSERT INTO auth.users (id, aud, role, email) VALUES (v_dono, 'authenticated', 'authenticated', 'dono@compras.teste');
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio C', v_dono, 1) RETURNING id INTO v_prop;
    INSERT INTO public.pmos (nome_identificador, status, user_id, propriedade_id) VALUES ('C', 'ativo', v_dono, v_prop) RETURNING id INTO v_pmo;
    INSERT INTO public.raw_payloads (id, message_id, payload_data) VALUES (v_msg, 'teste-' || v_msg, '{}'::jsonb);
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);

    v_a := public.rpc_registrar_compra_insumo(v_pmo, v_prop, v_dono, 'Calcário', 10, 'saco', valor_total_arg => 150,
        raw_payload_id_arg => v_msg, idempotency_key_arg => 'a-' || v_msg);
    v_b := public.rpc_registrar_compra_insumo(v_pmo, v_prop, v_dono, 'Torta de Mamona', 4, 'saco', valor_total_arg => 320,
        raw_payload_id_arg => v_msg, idempotency_key_arg => 'b-' || v_msg);
    IF v_a->>'status' <> 'success' OR v_b->>'status' <> 'success' OR v_b->>'compra_id' IS NULL THEN
        RAISE EXCEPTION 'FALHA: duas compras da mesma mensagem: % / %', v_a, v_b;
    END IF;

    v_c := public.rpc_registrar_compra_insumo(v_pmo, v_prop, v_dono, 'Torta de Mamona', 4, 'saco', valor_total_arg => 320,
        raw_payload_id_arg => v_msg, idempotency_key_arg => 'b-' || v_msg);
    IF v_c->>'status' <> 'already_processed' OR v_c->>'compra_id' <> v_b->>'compra_id' THEN
        RAISE EXCEPTION 'FALHA: a repetição deveria devolver a compra já gravada: %', v_c;
    END IF;

    SELECT count(*) INTO v_n FROM public.transacoes_financeiras WHERE pmo_id = v_pmo;
    IF v_n <> 2 THEN RAISE EXCEPTION 'FALHA: esperava 2 transações, achou %', v_n; END IF;

    -- Sem a chave, continua valendo uma transação por mensagem.
    INSERT INTO public.transacoes_financeiras (pmo_id, propriedade_id, user_id, categoria_id, tipo, valor_total, data_competencia, raw_payload_id)
        SELECT pmo_id, propriedade_id, user_id, categoria_id, tipo, 1, data_competencia, raw_payload_id
        FROM public.transacoes_financeiras WHERE pmo_id = v_pmo LIMIT 1;
    BEGIN
        INSERT INTO public.transacoes_financeiras (pmo_id, propriedade_id, user_id, categoria_id, tipo, valor_total, data_competencia, raw_payload_id)
            SELECT pmo_id, propriedade_id, user_id, categoria_id, tipo, 2, data_competencia, raw_payload_id
            FROM public.transacoes_financeiras WHERE pmo_id = v_pmo LIMIT 1;
    EXCEPTION WHEN unique_violation THEN v_barrou := true;
    END;
    IF NOT v_barrou THEN RAISE EXCEPTION 'FALHA: aceitou duas transações sem chave na mesma mensagem'; END IF;
    RAISE NOTICE 'varias_compras_por_mensagem: OK';
END $$;

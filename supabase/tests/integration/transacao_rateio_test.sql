-- Caminho: supabase/tests/integration/transacao_rateio_test.sql
-- Descrição: despesa e receita avulsas gravam, vindas do bot e do app. Rodar
-- dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_dono uuid := gen_random_uuid();
    v_prop bigint; v_pmo bigint; v_res jsonb; v_n int;
BEGIN
    INSERT INTO auth.users (id, aud, role, email) VALUES (v_dono, 'authenticated', 'authenticated', 'dono@rateio.teste');
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio Rateio', v_dono, 1) RETURNING id INTO v_prop;
    INSERT INTO public.pmos (nome_identificador, status, user_id, propriedade_id) VALUES ('PMO Rateio', 'ativo', v_dono, v_prop) RETURNING id INTO v_pmo;

    -- Bot (service_role)
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
    v_res := public.rpc_registrar_transacao_com_rateio(jsonb_build_object(
        'propriedade_id', v_prop, 'pmo_id', v_pmo, 'user_id', v_dono, 'tipo', 'DESPESA', 'valor_total', 100));
    IF v_res->>'status' <> 'success' THEN RAISE EXCEPTION 'FALHA: despesa do bot: %', v_res; END IF;

    -- App (sessão do dono), com o tipo em minúsculas
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dono, 'role', 'authenticated')::text, true);
    v_res := public.rpc_registrar_transacao_com_rateio(jsonb_build_object(
        'propriedade_id', v_prop, 'pmo_id', v_pmo, 'tipo', 'receita', 'valor_total', 50));
    IF v_res->>'status' <> 'success' THEN RAISE EXCEPTION 'FALHA: receita do app: %', v_res; END IF;

    SELECT count(*) INTO v_n FROM public.transacoes_financeiras WHERE propriedade_id = v_prop AND tipo IN ('DESPESA', 'RECEITA');
    IF v_n <> 2 THEN RAISE EXCEPTION 'FALHA: esperava 2 transações, achou %', v_n; END IF;
    RAISE NOTICE 'transacao_rateio: OK';
END $$;

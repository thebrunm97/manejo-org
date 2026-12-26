-- Caminho: supabase/tests/integration/dt175_semente_organica_test.sql
-- Descrição: muda ou semente só fica como orgânica se o produtor disse (DT-175).
-- Rodar dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_dona uuid := gen_random_uuid(); v_prop bigint; v_pmo bigint; v_r jsonb; v_c record; v_tem boolean; v_n int; v_tipo text;
BEGIN
    INSERT INTO auth.users (id, aud, role, email) VALUES (v_dona, 'authenticated', 'authenticated', 'dona@semente.teste');
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio S', v_dona, 1) RETURNING id INTO v_prop;
    INSERT INTO public.pmos (nome_identificador, status, user_id, propriedade_id) VALUES ('S', 'ativo', v_dona, v_prop) RETURNING id INTO v_pmo;
    INSERT INTO public.talhoes (nome, pmo_id, propriedade_id, user_id, modalidade_producao) VALUES
        ('Talhão org', v_pmo, v_prop, v_dona, 'ORGANICO'), ('Talhão conv', v_pmo, v_prop, v_dona, 'CONVENCIONAL');
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);

    FOREACH v_tipo IN ARRAY ARRAY['Propagacao', 'Plantio'] LOOP
        FOR v_c IN SELECT * FROM (VALUES
            ('{}'::jsonb, NULL::boolean), ('{"sistema_organico":null}', NULL), ('{"sistema_organico":"talvez"}', NULL),
            ('{"sistema_organico":true}', true), ('{"sistema_organico":false}', false),
            ('{"talhao_nome":"Talhão org"}', NULL), ('{"talhao_nome":"Talhão org","sistema_organico":false}', false),
            ('{"talhao_nome":"Talhão conv"}', NULL), ('{"talhao_nome":"Talhão conv","sistema_organico":true}', true)
        ) AS t(extra, espera) LOOP
            DELETE FROM public.pmo_propagacao WHERE pmo_id = v_pmo;
            v_r := public.rpc_registrar_operacao_campo(v_pmo, v_dona, v_tipo, '{"tipo":"Semeadura","especies":"Tomate","quantidade":"200 g"}'::jsonb || v_c.extra);
            IF v_r->>'status' <> 'success' THEN RAISE EXCEPTION 'FALHA % %: %', v_tipo, v_c.extra, v_r; END IF;
            SELECT count(*), bool_or(sistema_organico) INTO v_n, v_tem FROM public.pmo_propagacao WHERE pmo_id = v_pmo;
            IF v_n <> 1 OR v_tem IS DISTINCT FROM v_c.espera THEN
                RAISE EXCEPTION 'FALHA % %: esperava %, achou % (% linhas)', v_tipo, v_c.extra, v_c.espera, v_tem, v_n;
            END IF;
        END LOOP;
    END LOOP;

    INSERT INTO public.pmo_propagacao (pmo_id, tipo, especies) VALUES (v_pmo, 'muda', 'Couve') RETURNING sistema_organico INTO v_tem;
    IF v_tem IS NOT NULL THEN RAISE EXCEPTION 'FALHA: o padrão da coluna ainda diz que é orgânica'; END IF;
    IF has_function_privilege('authenticated', 'public.rpc_registrar_operacao_campo(bigint,uuid,text,jsonb)', 'EXECUTE')
    THEN RAISE EXCEPTION 'FALHA: a função ficou aberta ao app'; END IF;
    RAISE NOTICE 'OK dt175_semente_organica';
END $$;

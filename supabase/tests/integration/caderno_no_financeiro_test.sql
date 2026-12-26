-- Caminho: supabase/tests/integration/caderno_no_financeiro_test.sql
-- Descrição: o que tem valor no caderno entra no financeiro, com talhão e canteiro.
-- Rodar dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_dona uuid := gen_random_uuid(); v_outra uuid := gen_random_uuid();
    v_prop bigint; v_pmo bigint; v_pmo_velho bigint; v_prop2 bigint;
    t1 bigint; t10 bigint; tn bigint; t7 bigint; t_outra bigint;
    c1 uuid; c2 uuid; c3 uuid; h3 uuid; h8 uuid; s3 uuid;
    v record; v_l record; v_r jsonb; r public.caderno_campo; v_id uuid; v_tx record; v_n int; v_soma numeric;
BEGIN
    INSERT INTO auth.users (id, aud, role, email) VALUES
        (v_dona, 'authenticated', 'authenticated', 'dona@venda.teste'), (v_outra, 'authenticated', 'authenticated', 'outra@venda.teste');
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio V', v_dona, 1) RETURNING id INTO v_prop;
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Vizinha', v_outra, 1) RETURNING id INTO v_prop2;
    INSERT INTO public.pmos (nome_identificador, status, user_id, propriedade_id) VALUES ('Velho', 'ativo', v_dona, v_prop) RETURNING id INTO v_pmo_velho;
    INSERT INTO public.pmos (nome_identificador, status, user_id, propriedade_id) VALUES ('Novo', 'ativo', v_dona, v_prop) RETURNING id INTO v_pmo;
    -- O talhão é do plano velho: era o caso que o bot não achava.
    INSERT INTO public.talhoes (nome, pmo_id, propriedade_id, user_id) VALUES ('Talhão 1', v_pmo_velho, v_prop, v_dona) RETURNING id INTO t1;
    INSERT INTO public.talhoes (nome, pmo_id, propriedade_id, user_id) VALUES ('Talhão 10', NULL, v_prop, v_dona) RETURNING id INTO t10;
    INSERT INTO public.talhoes (nome, pmo_id, propriedade_id, user_id, modalidade_producao) VALUES ('Talhão Novo', v_pmo_velho, v_prop, v_dona, 'CONVENCIONAL') RETURNING id INTO tn;
    INSERT INTO public.talhoes (nome, pmo_id, propriedade_id, user_id) VALUES ('Talhão 7', v_pmo, NULL, v_dona) RETURNING id INTO t7;
    INSERT INTO public.talhoes (nome, pmo_id, propriedade_id, user_id) VALUES ('Talhão 99', NULL, v_prop2, v_outra) RETURNING id INTO t_outra;
    INSERT INTO public.canteiros (talhao_id, nome) VALUES (t1, 'Canteiro 1') RETURNING id INTO c1;
    INSERT INTO public.canteiros (talhao_id, nome) VALUES (t1, 'Canteiro 2') RETURNING id INTO c2;
    INSERT INTO public.canteiros (talhao_id, nome) VALUES (t1, 'Canteiro 3') RETURNING id INTO c3;
    INSERT INTO public.canteiros (talhao_id, nome) VALUES (tn, 'Canteiro horta 3') RETURNING id INTO h3;
    INSERT INTO public.canteiros (talhao_id, nome) VALUES (tn, 'Canteiro horta 8') RETURNING id INTO h8;
    INSERT INTO public.canteiros (talhao_id, nome) VALUES (t7, 'Canteiro 03') RETURNING id INTO s3;

    -- Textos como os que já estão no caderno
    FOR v IN SELECT * FROM (VALUES
        ('Talhão 1', ARRAY[t1], '{}'::uuid[]),
        ('talhao 01', ARRAY[t1], '{}'),
        ('Talhão 10', ARRAY[t10], '{}'),
        ('1', ARRAY[t1], '{}'),
        ('1; Canteiro 2', ARRAY[t1], ARRAY[c2]),
        ('Talhão 1, Canteiro 2 e 3', ARRAY[t1], ARRAY[c2, c3]),
        ('Talhão 1, canteiros 1, 2', ARRAY[t1], ARRAY[c1, c2]),
        ('Talhão 1; Canteiro 1; Canteiro 2', ARRAY[t1], ARRAY[c1, c2]),
        ('Talhão 1 > Canteiro 1; Talhão 1 > Canteiro 3', ARRAY[t1], ARRAY[c1, c3]),
        ('Talhão Novo > Canteiro horta 8; Talhão Novo > Canteiro horta 3', ARRAY[tn], ARRAY[h8, h3]),
        ('Talhão Novo, Canteiro 3', ARRAY[tn], ARRAY[h3]),
        ('canteiro 3 do talhão 1', ARRAY[t1], ARRAY[c3]),
        ('Talhão 7 > Canteiro 3', ARRAY[t7], ARRAY[s3]),
        ('Tomateiros no Canteiro 2', ARRAY[t1], ARRAY[c2]),
        ('Canteiro 3', '{}', '{}'),              -- existe em mais de um talhão
        ('canteiro horta 8', ARRAY[tn], ARRAY[h8]),
        ('Talhão 1 - Canteiro 2 [1.2x20m | 4L]', ARRAY[t1], ARRAY[c2]),
        ('Talhão 1; Talhão 10', ARRAY[t10, t1], '{}'),
        ('Talhão 99', '{}', '{}'),               -- é de outra pessoa
        ('NÃO INFORMADO', '{}', '{}'), ('pomar de manga', '{}', '{}'), ('', '{}', '{}'), (NULL, '{}', '{}')
    ) AS x(texto, talhoes, canteiros) LOOP
        SELECT * INTO v_l FROM public.resolver_local_do_caderno(v_prop, v_pmo, v.texto);
        IF v_l.talhao_ids IS DISTINCT FROM v.talhoes::bigint[] OR v_l.canteiro_ids IS DISTINCT FROM v.canteiros THEN
            RAISE EXCEPTION 'FALHA local %: esperava % %, achou % %', v.texto, v.talhoes, v.canteiros, v_l.talhao_ids, v_l.canteiro_ids;
        END IF;
    END LOOP;

    -- Bot: venda com local
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
    v_r := public.rpc_registrar_operacao_campo(v_pmo, v_dona, 'Venda', '{"produto":"Alface","quantidade_valor":10,"quantidade_unidade":"kg","valor_total":50,"fornecedor":"Feira","talhao_nome":"Talhão 1, canteiro 2","destinacao":"venda"}');
    IF v_r->>'status' <> 'success' THEN RAISE EXCEPTION 'FALHA bot: %', v_r; END IF;
    SELECT * INTO r FROM public.caderno_campo WHERE id = (v_r->>'id')::uuid;
    IF (r.propriedade_id, r.talhao_id, r.canteiro_ids, r.valor_total) IS DISTINCT FROM (v_prop, t1, ARRAY[c2], 50::numeric) THEN
        RAISE EXCEPTION 'FALHA bot: caderno %', to_jsonb(r); END IF;
    SELECT t.*, a.talhao_id AS talhao, a.valor_alocado, f.nome AS categoria INTO v_tx FROM public.transacao_alocacoes a
        JOIN public.transacoes_financeiras t ON t.id = a.transacao_id JOIN public.categorias_financeiras f ON f.id = t.categoria_id WHERE a.caderno_campo_id = r.id;
    IF (v_tx.tipo, v_tx.categoria, v_tx.talhao, v_tx.valor_alocado, v_tx.fornecedor_cliente) IS DISTINCT FROM ('RECEITA', 'Venda de Produção', t1, 50::numeric, 'Feira') THEN
        RAISE EXCEPTION 'FALHA bot: financeiro %', to_jsonb(v_tx); END IF;
    -- Local desconhecido: grava o texto e não inventa talhão
    v_r := public.rpc_registrar_operacao_campo(v_pmo, v_dona, 'Colheita', '{"produto":"Manga","quantidade_valor":1,"quantidade_unidade":"kg","talhao_nome":"pomar de manga"}');
    SELECT * INTO r FROM public.caderno_campo WHERE id = (v_r->>'id')::uuid;
    IF r.talhao_id IS NOT NULL OR r.talhao_canteiro <> 'pomar de manga' OR r.propriedade_id <> v_prop THEN RAISE EXCEPTION 'FALHA local livre: %', to_jsonb(r); END IF;
    IF EXISTS (SELECT 1 FROM public.transacao_alocacoes WHERE caderno_campo_id = r.id) THEN RAISE EXCEPTION 'FALHA: colheita sem valor lançou no financeiro'; END IF;
    -- Compra do bot guarda o valor também no caderno
    v_r := public.rpc_registrar_compra_insumo(v_pmo, v_prop, v_dona, 'Adubo', 2, 'kg', valor_total_arg => 90,
        alocacoes_talhoes_arg => '[{"talhao_nome":"Talhão 1","valor_alocado":60},{"talhao_nome":"Talhão 10","valor_alocado":30}]');
    IF v_r->>'status' <> 'success' THEN RAISE EXCEPTION 'FALHA compra: %', v_r; END IF;
    v_id := (v_r->>'compra_id')::uuid;
    IF (SELECT valor_total FROM public.caderno_campo WHERE id = v_id) IS DISTINCT FROM 90 THEN RAISE EXCEPTION 'FALHA: compra sem valor no caderno'; END IF;

    -- App
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dona, 'role', 'authenticated')::text, true);
    -- mudar o valor mantém o rateio 2:1
    PERFORM public.update_caderno_registro(v_id, '{"valor_total":120}');
    SELECT count(*), sum(valor_alocado) FILTER (WHERE talhao_id = t1) INTO v_n, v_soma FROM public.transacao_alocacoes WHERE caderno_campo_id = v_id;
    IF v_n <> 2 OR v_soma <> 80 THEN RAISE EXCEPTION 'FALHA rateio: % %', v_n, v_soma; END IF;

    r := public.create_caderno_registro(jsonb_build_object('pmo_id', v_pmo, 'propriedade_id', v_prop, 'tipo_atividade', 'Venda', 'produto', 'Couve',
        'data_registro', '2026-12-20', 'valor_total', 100, 'fornecedor', 'Maria', 'talhao_canteiro', 'Talhão 1 > Canteiro 1; Talhão 10',
        'detalhes_tecnicos', '{"destinacao":"venda"}'::jsonb));
    v_id := r.id;
    IF r.talhao_id IS NOT NULL OR r.canteiro_ids <> ARRAY[c1] THEN RAISE EXCEPTION 'FALHA app: %', to_jsonb(r); END IF;
    SELECT count(*), sum(valor_alocado) INTO v_n, v_soma FROM public.transacao_alocacoes WHERE caderno_campo_id = v_id;
    IF v_n <> 2 OR v_soma <> 100 THEN RAISE EXCEPTION 'FALHA app: divisão % %', v_n, v_soma; END IF;

    -- Ajuste à mão no financeiro sobrevive a uma correção de observação
    UPDATE public.transacoes_financeiras SET status_pagamento = 'PENDENTE', valor_total = 99 WHERE id = (SELECT transacao_id FROM public.transacao_alocacoes WHERE caderno_campo_id = v_id LIMIT 1);
    PERFORM public.update_caderno_registro(v_id, '{"observacao_original":"oi"}');
    -- Trocar local, valor e data acerta o mesmo lançamento
    SELECT t.id, t.valor_total INTO v_tx FROM public.transacoes_financeiras t JOIN public.transacao_alocacoes a ON a.transacao_id = t.id WHERE a.caderno_campo_id = v_id LIMIT 1;
    IF v_tx.valor_total <> 99 THEN RAISE EXCEPTION 'FALHA: a observação mexeu no financeiro'; END IF;
    r := public.update_caderno_registro(v_id, '{"valor_total":70,"data_registro":"2026-12-21","talhao_canteiro":"Talhão Novo > Canteiro horta 3"}');
    IF r.talhao_id IS DISTINCT FROM tn OR r.canteiro_ids <> ARRAY[h3] THEN RAISE EXCEPTION 'FALHA troca de local: %', to_jsonb(r); END IF;
    SELECT count(*) INTO v_n FROM public.transacoes_financeiras t JOIN public.transacao_alocacoes a ON a.transacao_id = t.id
        WHERE a.caderno_campo_id = v_id AND t.id = v_tx.id AND t.valor_total = 70 AND t.data_transacao = '2026-12-21' AND t.status_pagamento = 'PENDENTE' AND a.talhao_id = tn AND a.valor_alocado = 70;
    IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA: edição não acertou o lançamento'; END IF;

    -- Só o canteiro, com nome repetido entre talhões: fica no talhão que já era
    r := public.update_caderno_registro(v_id, '{"talhao_canteiro":"Talhão 1 > Canteiro 1"}');
    r := public.update_caderno_registro(v_id, '{"talhao_canteiro":"Canteiro 3"}');
    IF r.talhao_id IS DISTINCT FROM t1 OR r.canteiro_ids <> ARRAY[c3] THEN RAISE EXCEPTION 'FALHA canteiro sem talhão: %', to_jsonb(r); END IF;
    r := public.update_caderno_registro(v_id, '{"talhao_canteiro":null}');
    IF r.talhao_id IS NOT NULL OR r.canteiro_ids IS NOT NULL THEN RAISE EXCEPTION 'FALHA: local apagado ficou'; END IF;

    -- Doação, cancelamento e valor vazio tiram; voltar a venda põe de novo
    PERFORM public.update_caderno_registro(v_id, '{"detalhes_tecnicos":{"destinacao":"doacao"}}');
    IF EXISTS (SELECT 1 FROM public.transacoes_financeiras WHERE id = v_tx.id) THEN RAISE EXCEPTION 'FALHA: doação ficou como receita'; END IF;
    PERFORM public.update_caderno_registro(v_id, '{"detalhes_tecnicos":{"destinacao":"venda"}}');
    IF NOT EXISTS (SELECT 1 FROM public.transacao_alocacoes WHERE caderno_campo_id = v_id) THEN RAISE EXCEPTION 'FALHA: venda não voltou'; END IF;
    PERFORM public.update_caderno_registro(v_id, '{"tipo_atividade":"CANCELADO"}');
    IF EXISTS (SELECT 1 FROM public.transacao_alocacoes WHERE caderno_campo_id = v_id) THEN RAISE EXCEPTION 'FALHA: cancelado ainda conta'; END IF;

    -- Apagar o registro apaga o lançamento
    SELECT count(*) INTO v_n FROM public.transacoes_financeiras WHERE propriedade_id = v_prop;
    r := public.create_caderno_registro(jsonb_build_object('pmo_id', v_pmo, 'tipo_atividade', 'Plantio', 'produto', 'Couve', 'valor_total', 10));
    IF r.propriedade_id IS DISTINCT FROM v_prop THEN RAISE EXCEPTION 'FALHA: propriedade não veio do plano'; END IF;
    IF (SELECT count(*) FROM public.transacoes_financeiras WHERE propriedade_id = v_prop) <> v_n + 1 THEN RAISE EXCEPTION 'FALHA: custo do plantio não entrou'; END IF;
    PERFORM public.delete_caderno_registro(r.id);
    IF (SELECT count(*) FROM public.transacoes_financeiras WHERE propriedade_id = v_prop) <> v_n THEN RAISE EXCEPTION 'FALHA: lançamento ficou depois de apagar'; END IF;

    -- Outra pessoa não mexe, nem chama as funções de dentro
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_outra, 'role', 'authenticated')::text, true);
    BEGIN
        PERFORM public.delete_caderno_registro(v_id);
        RAISE EXCEPTION 'FALHA: outra pessoa apagou';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM LIKE 'FALHA%' THEN RAISE; END IF;
    END;
    IF has_function_privilege('authenticated', 'public.lancar_caderno_no_financeiro(uuid,boolean)', 'EXECUTE')
       OR has_function_privilege('authenticated', 'public.resolver_local_do_caderno(bigint,bigint,text)', 'EXECUTE')
       OR has_function_privilege('authenticated', 'public.rpc_registrar_operacao_campo(bigint,uuid,text,jsonb)', 'EXECUTE')
    THEN RAISE EXCEPTION 'FALHA: função interna aberta ao app'; END IF;
    RAISE NOTICE 'OK caderno_no_financeiro';
END $$;

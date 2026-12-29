-- Caminho: supabase/tests/integration/plano_pelo_whatsapp_test.sql
-- Descrição: o bot salva uma seção do plano sem tocar no resto.
-- Rodar dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_dona uuid := gen_random_uuid(); v_outra uuid := gen_random_uuid();
    v_prop bigint; v_pmo bigint; v jsonb; v_form jsonb; v_visto jsonb; v_recusou boolean; f text;
BEGIN
    INSERT INTO auth.users (id, aud, role, email) VALUES
        (v_dona, 'authenticated', 'authenticated', 'dona@plano.teste'), (v_outra, 'authenticated', 'authenticated', 'outra@plano.teste');
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio P', v_dona, 1) RETURNING id INTO v_prop;
    INSERT INTO public.pmos (nome_identificador, status, user_id, propriedade_id, form_data) VALUES ('Plano P', 'RASCUNHO', v_dona, v_prop,
        '{"secao_1_descricao_propriedade":{"dados_cadastrais":{"cpf":"x"}},
          "secao_12_pos_colheita":{"ha_processamento_producao_organica":null,"acondicionamento_produtos":{"granel_produtos":"mandioca","granel_descricao":""}}}')
        RETURNING id INTO v_pmo;
    INSERT INTO public.caderno_campo (pmo_id, user_id, propriedade_id, tipo_atividade, data_registro, lote, fornecedor, status) VALUES
        (v_pmo, v_dona, v_prop, 'Colheita', now(), 'COL-1', NULL, 'REALIZADO'), (v_pmo, v_dona, v_prop, 'COLHEITA', now(), NULL, NULL, 'REALIZADO'),
        (v_pmo, v_dona, v_prop, 'Colheita', now() - interval '3 years', NULL, NULL, 'REALIZADO'),
        (v_pmo, v_dona, v_prop, 'Venda', now(), NULL, 'Feira do Centro', 'REALIZADO'), (v_pmo, v_dona, v_prop, 'Venda', now(), NULL, 'feira do centro', 'REALIZADO'),
        (v_pmo, v_dona, v_prop, 'Venda', now(), NULL, 'Mercado Bom', 'REALIZADO'), (v_pmo, v_dona, v_prop, 'Venda', now(), NULL, 'Sumiu', 'CANCELADO');
    INSERT INTO public.caderno_campo (pmo_id, user_id, propriedade_id, tipo_atividade, data_registro, fornecedor, detalhes_tecnicos)
        VALUES (v_pmo, v_dona, v_prop, 'Venda', now(), 'Creche', '{"destinacao":"doacao"}');

    -- Leitura: seções, caderno do último ano, sem os cancelados e sem o resto do plano.
    v := public.plano_para_conversa(v_pmo, v_dona);
    ASSERT v->>'nome' = 'Plano P' AND v->'rascunho' = 'null'::jsonb, v::text;
    ASSERT (v->'caderno'->>'colheitas')::int = 2 AND (v->'caderno'->>'colheitas_com_lote')::int = 1 AND (v->'caderno'->>'vendas')::int = 3, v::text;
    ASSERT jsonb_array_length(v->'caderno'->'compradores') = 2 AND lower(v->'caderno'->'compradores'->>0) = 'feira do centro', v::text;
    ASSERT v::text NOT LIKE '%cpf%', 'a conversa não precisa dos dados cadastrais';

    -- Rascunho vai e volta, e o segundo substitui o primeiro.
    PERFORM public.guardar_rascunho_do_plano(v_pmo, v_dona, '{"secao":11}');
    PERFORM public.guardar_rascunho_do_plano(v_pmo, v_dona, '{"secao":12}');
    ASSERT public.plano_para_conversa(v_pmo, v_dona)->'rascunho' = '{"secao":12}'::jsonb, 'rascunho';

    -- Salvar mexe só nos campos enviados e apaga o rascunho.
    v_visto := v->'secoes'->'secao_12_pos_colheita';
    v := public.salvar_secao_do_plano(v_pmo, v_dona, 'secao_12_pos_colheita',
        '{"ha_processamento_producao_organica":false,"acondicionamento_produtos":{"embalados_envasados_produtos":"alface"}}', v_visto);
    ASSERT v->>'status' = 'salvo', v::text;
    SELECT form_data INTO v_form FROM public.pmos WHERE id = v_pmo;
    ASSERT v_form #>> '{secao_1_descricao_propriedade,dados_cadastrais,cpf}' = 'x', 'apagou outra seção';
    ASSERT v_form #> '{secao_12_pos_colheita,ha_processamento_producao_organica}' = 'false'::jsonb, v_form::text;
    ASSERT v_form #>> '{secao_12_pos_colheita,acondicionamento_produtos,granel_produtos}' = 'mandioca'
       AND v_form #>> '{secao_12_pos_colheita,acondicionamento_produtos,embalados_envasados_produtos}' = 'alface', v_form::text;
    ASSERT NOT EXISTS (SELECT 1 FROM public.plano_rascunhos WHERE pmo_id = v_pmo), 'rascunho ficou';

    -- O aplicativo mudou o mesmo campo no meio da conversa: não grava por cima.
    v := public.salvar_secao_do_plano(v_pmo, v_dona, 'secao_12_pos_colheita', '{"ha_processamento_producao_organica":true}', v_visto);
    ASSERT v->>'status' = 'mudou', v::text;
    SELECT form_data INTO v_form FROM public.pmos WHERE id = v_pmo;
    ASSERT v_form #> '{secao_12_pos_colheita,ha_processamento_producao_organica}' = 'false'::jsonb, 'gravou por cima';

    -- Seção que ainda não existia, e plano sem form_data.
    v := public.salvar_secao_do_plano(v_pmo, v_dona, 'secao_16_sac', '{"formas_reclamacoes_criticas":{"formas_reclamacoes_criticas":"na feira"}}', NULL);
    ASSERT v->>'status' = 'salvo', v::text;
    UPDATE public.pmos SET form_data = NULL WHERE id = v_pmo;
    v := public.salvar_secao_do_plano(v_pmo, v_dona, 'secao_14_comercializacao', '{"canais_comercializacao":"x"}', NULL);
    SELECT form_data INTO v_form FROM public.pmos WHERE id = v_pmo;
    ASSERT v_form = '{"secao_14_comercializacao":{"canais_comercializacao":"x"}}'::jsonb, v_form::text;

    -- Outra pessoa não lê, não rascunha e não salva; seção fora da lista é recusada.
    FOREACH f IN ARRAY ARRAY[
        format('SELECT public.plano_para_conversa(%s, %L)', v_pmo, v_outra),
        format('SELECT public.guardar_rascunho_do_plano(%s, %L, ''{}'')', v_pmo, v_outra),
        format('SELECT public.salvar_secao_do_plano(%s, %L, ''secao_16_sac'', ''{}'', NULL)', v_pmo, v_outra),
        format('SELECT public.salvar_secao_do_plano(%s, %L, ''secao_1_descricao_propriedade'', ''{}'', NULL)', v_pmo, v_dona)] LOOP
        v_recusou := false;
        BEGIN EXECUTE f; EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value THEN v_recusou := true; END;
        ASSERT v_recusou, 'aceitou: ' || f;
    END LOOP;
    FOREACH f IN ARRAY ARRAY['public.plano_para_conversa(bigint,uuid)', 'public.guardar_rascunho_do_plano(bigint,uuid,jsonb)', 'public.salvar_secao_do_plano(bigint,uuid,text,jsonb,jsonb)'] LOOP
        ASSERT NOT has_function_privilege('authenticated', f, 'EXECUTE') AND NOT has_function_privilege('anon', f, 'EXECUTE')
           AND has_function_privilege('service_role', f, 'EXECUTE'), f;
    END LOOP;
    ASSERT NOT has_table_privilege('authenticated', 'public.plano_rascunhos', 'SELECT'), 'tabela aberta';
END $$;

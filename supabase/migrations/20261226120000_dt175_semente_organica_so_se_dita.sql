-- Caminho: supabase/migrations/20261226120000_dt175_semente_organica_so_se_dita.sql
-- Descrição: muda ou semente só fica como orgânica se o produtor disse (DT-175).
--
-- rpc_registrar_operacao_campo ignorava o sistema_organico recebido e gravava a
-- modalidade do talhão, que é ORGANICO quando nenhum é citado. Agora grava o que
-- veio: true, false, ou vazio quando não foi dito. O resto da função é igual ao
-- da 20261221120000. As linhas já gravadas não mudam.

ALTER TABLE public.pmo_propagacao ALTER COLUMN sistema_organico DROP DEFAULT;

COMMENT ON COLUMN public.pmo_propagacao.sistema_organico IS
    'true = orgânica, false = convencional, vazio = não informado. Antes de 2026-12-26 o bot gravava true sem perguntar.';

CREATE OR REPLACE FUNCTION public.rpc_registrar_operacao_campo(
    pmo_id_arg BIGINT,
    user_id_arg UUID,
    tipo_arg TEXT,
    payload_arg JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $func$
DECLARE
    v_id UUID;
    v_pilha TEXT;
    v_acao TEXT;
    v_talhao_id_res BIGINT;
    v_modalidade_interceptada public.modalidade_producao_enum := 'ORGANICO';
    v_status TEXT := 'success';
    v_message TEXT;
    v_lote TEXT;
    v_data_registro DATE := COALESCE((payload_arg->>'data')::DATE, CURRENT_DATE);
    v_produto TEXT := payload_arg->>'produto';
    v_qtd_valor NUMERIC := (payload_arg->>'quantidade_valor')::NUMERIC;
    v_qtd_unidade TEXT := payload_arg->>'quantidade_unidade';
    v_talhao_nome TEXT := payload_arg->>'talhao_nome';
    v_canteiro_ids JSONB := COALESCE(payload_arg->'canteiro_ids', '[]');
    
    -- Integração Financeira
    v_valor_total NUMERIC := (payload_arg->>'valor_total')::NUMERIC;
    v_transacao_id UUID;
    v_categoria_id UUID;
    v_tipo_financeiro TEXT := 'DESPESA';
    v_nome_categoria TEXT := 'Outros';
    v_propriedade_id BIGINT;
    
    -- Rastreabilidade e Idempotência
    v_raw_payload_id UUID := (payload_arg->>'raw_payload_id')::UUID;
    v_idempotency_key TEXT := payload_arg->>'idempotency_key';
    v_existing_id UUID;
    v_existing_lote TEXT;
    v_registrado_por UUID := user_id_arg;
BEGIN
    -- ADR-012: quem fala pode ser o dono ou um ajudante; o dado é do dono.
    user_id_arg := public.dono_para_registro(pmo_id_arg, (payload_arg->>'propriedade_id')::BIGINT, v_registrado_por);
    -- 0. Checagem de Idempotência Pré-Insert
    IF v_idempotency_key IS NOT NULL AND v_idempotency_key <> '' THEN
        SELECT id, lote INTO v_existing_id, v_existing_lote 
        FROM public.caderno_campo 
        WHERE idempotency_key = v_idempotency_key 
        LIMIT 1;

        IF v_existing_id IS NOT NULL THEN
            RETURN jsonb_build_object(
                'status', 'already_processed',
                'id', v_existing_id,
                'lote', v_existing_lote,
                'message', 'Operação já registrada anteriormente (Deduplicação de Idempotência).'
            );
        END IF;
    END IF;

    -- 1. Resolver Talhão ID se fornecido por nome
    IF v_talhao_nome IS NOT NULL AND v_talhao_nome <> '' THEN
        SELECT id, modalidade_producao INTO v_talhao_id_res, v_modalidade_interceptada
        FROM public.talhoes 
        WHERE nome ILIKE v_talhao_nome
          AND (pmo_id = pmo_id_arg OR pmo_id IS NULL)
        LIMIT 1;
    END IF;

    CASE tipo_arg
        WHEN 'Limpeza' THEN
            INSERT INTO public.pmo_limpeza (
                pmo_id, data_limpeza, item_area, tipo_limpeza, produto_utilizado, dosagem, responsavel, observacao
            )
            VALUES (
                pmo_id_arg, v_data_registro, payload_arg->>'item_area', payload_arg->>'tipo_limpeza',
                payload_arg->>'produto_utilizado', payload_arg->>'dosagem', 
                COALESCE(payload_arg->>'responsavel', 'Produtor'), payload_arg->>'observacao'
            )
            RETURNING id INTO v_id;

            v_message := format('Limpeza de %s registrada com sucesso.', payload_arg->>'item_area');

        WHEN 'Propagacao', 'Plantio' THEN
            INSERT INTO public.pmo_propagacao (
                pmo_id, tipo, especies, origem, quantidade, sistema_organico, data_compra
            )
            VALUES (
                pmo_id_arg, COALESCE(payload_arg->>'tipo', tipo_arg), COALESCE(payload_arg->>'especies', v_produto),
                payload_arg->>'origem', COALESCE(payload_arg->>'quantidade', v_qtd_valor::TEXT || ' ' || v_qtd_unidade),
                -- Só o que foi dito; a modalidade do talhão não diz nada da semente.
                CASE lower(payload_arg->>'sistema_organico') WHEN 'true' THEN true WHEN 'false' THEN false END,
                v_data_registro
            )
            RETURNING id INTO v_id;

            v_message := format('%s de %s registrada com sucesso.', COALESCE(payload_arg->>'tipo', tipo_arg), COALESCE(payload_arg->>'especies', v_produto));

        WHEN 'Manejo' THEN
            INSERT INTO public.pmo_manejo (
                pmo_id, insumo, fonte, quantidade, data_aplicacao, metodo_aplicacao, talhoes_aplicados, modalidade_aplicada
            )
            VALUES (
                pmo_id_arg, payload_arg->>'insumo', payload_arg->>'fonte', payload_arg->>'quantidade',
                v_data_registro, payload_arg->>'metodo_aplicacao', COALESCE(payload_arg->'talhoes_aplicados', '[]'::jsonb),
                v_modalidade_interceptada
            )
            RETURNING id INTO v_id;

            v_message := format('Aplicação de %s registrada com sucesso.', payload_arg->>'insumo');

        WHEN 'Compostagem' THEN
            -- Só o caderno, com os mesmos nomes de campo que o app grava.
            v_pilha := NULLIF(btrim(payload_arg->>'identificador_pilha'), '');
            v_acao := CASE lower(btrim(payload_arg->>'acao'))
                WHEN 'nova pilha' THEN 'Nova Pilha'
                WHEN 'revirada' THEN 'Revirada'
                WHEN 'temperatura' THEN 'Temperatura'
                WHEN 'agua' THEN 'Agua'
                WHEN 'água' THEN 'Agua'
                WHEN 'uso' THEN 'Uso'
            END;
            IF v_pilha IS NULL THEN RAISE EXCEPTION 'Falta dizer qual é a pilha.'; END IF;
            IF v_acao IS NULL THEN RAISE EXCEPTION 'Ação de compostagem inválida: %', COALESCE(payload_arg->>'acao', 'vazia'); END IF;
            IF v_acao = 'Temperatura' AND payload_arg->>'temperatura' IS NULL THEN
                RAISE EXCEPTION 'Falta dizer a temperatura da pilha.';
            END IF;

            v_produto := format('%s (%s)', v_pilha, v_acao);
            payload_arg := jsonb_strip_nulls(payload_arg || jsonb_build_object(
                'acao', v_acao,
                'n_pilha', v_pilha,
                'ingredientes', NULLIF(payload_arg->>'materiais', '')
            ));
            v_message := format('Compostagem registrada: %s, %s.', v_pilha, CASE v_acao
                WHEN 'Nova Pilha' THEN 'pilha montada'
                WHEN 'Revirada' THEN 'revirada'
                WHEN 'Temperatura' THEN format('temperatura de %s °C', replace(payload_arg->>'temperatura', '.', ','))
                WHEN 'Agua' THEN 'água adicionada'
                ELSE 'composto usado'
            END);

        WHEN 'Colheita' THEN
            v_lote := format('COL-%s-%s-%s', to_char(v_data_registro, 'YYYYMMDD'), UPPER(LEFT(v_produto, 3)), floor(random()*900+100)::text);
            v_message := format('Colheita de %s registrada com sucesso (Lote: %s).', v_produto, v_lote);

        WHEN 'Venda' THEN
            v_message := format('Venda/Saída de %s registrada com sucesso.', v_produto);

        WHEN 'Avicultura' THEN
            -- Eventos do lote de aves (entrada, postura, mortalidade, vacina,
            -- pesagem, abate). Só o caderno; o detalhe vai em detalhes_tecnicos.
            v_lote := NULLIF(payload_arg->>'lote', '');
            v_message := format('Avicultura: %s de %s registado.', COALESCE(payload_arg->>'evento', 'evento'), COALESCE(v_lote, 'lote'));

        ELSE
            RAISE EXCEPTION 'Tipo de operação inválido: %', tipo_arg;
    END CASE;

    -- 2. REGISTRO UNIVERSAL NO CADERNO DE CAMPO (Com idempotency_key)
    INSERT INTO public.caderno_campo (
        pmo_id, user_id, tipo_atividade, data_registro, produto, 
        quantidade_valor, quantidade_unidade, talhao_id, talhao_canteiro,
        lote, fornecedor, nota_fiscal, detalhes_tecnicos, secao_origem, observacao_original,
        modalidade_aplicada, raw_payload_id, idempotency_key, registrado_por
    )
    VALUES (
        pmo_id_arg, user_id_arg, tipo_arg, v_data_registro, v_produto,
        v_qtd_valor, v_qtd_unidade, v_talhao_id_res, v_talhao_nome,
        v_lote, payload_arg->>'fornecedor', payload_arg->>'nota_fiscal',
        payload_arg, 'mcp_rpc_v2_unified', 
        COALESCE(payload_arg->>'observacao_original', format('Registro de %s via Bot.', tipo_arg)),
        v_modalidade_interceptada, v_raw_payload_id, v_idempotency_key, v_registrado_por
    )
    RETURNING id INTO v_id;

    -- 3. INTEGRAÇÃO FINANCEIRA
    IF v_valor_total IS NOT NULL AND v_valor_total > 0 THEN
        IF tipo_arg = 'Venda' THEN
            v_tipo_financeiro := 'RECEITA';
            v_nome_categoria := 'Venda de Produção';
        ELSIF tipo_arg IN ('Propagacao', 'Plantio', 'Manejo') THEN
            v_nome_categoria := 'Insumos';
        ELSIF tipo_arg = 'Colheita' THEN
            v_nome_categoria := 'Mão de Obra';
        ELSIF tipo_arg = 'Avicultura' THEN
            -- Abate/saída com valor é venda de aves; o resto (pintos na
            -- entrada, vacina) é compra.
            IF payload_arg->>'evento' IN ('abate', 'saida') THEN
                v_tipo_financeiro := 'RECEITA';
                v_nome_categoria := 'Venda de Produção';
            ELSE
                v_nome_categoria := 'Insumos';
            END IF;
        END IF;

        SELECT id INTO v_categoria_id FROM public.categorias_financeiras WHERE nome = v_nome_categoria LIMIT 1;
        
        IF v_categoria_id IS NULL THEN
            IF v_tipo_financeiro = 'RECEITA' THEN
                SELECT id INTO v_categoria_id FROM public.categorias_financeiras WHERE nome ILIKE '%Outras Receitas%' LIMIT 1;
            ELSE
                SELECT id INTO v_categoria_id FROM public.categorias_financeiras WHERE nome ILIKE '%Outras Despesas%' LIMIT 1;
            END IF;
        END IF;

        IF v_categoria_id IS NOT NULL THEN
            v_propriedade_id := COALESCE((payload_arg->>'propriedade_id')::BIGINT, (SELECT propriedade_id FROM public.pmos WHERE id = pmo_id_arg LIMIT 1));

            INSERT INTO public.transacoes_financeiras (
                pmo_id,
                propriedade_id,
                categoria_id,
                tipo,
                valor_total,
                data_competencia,
                data_transacao,
                fornecedor_cliente,
                user_id,
                raw_payload_id,
                idempotency_key,
                registrado_por
            ) VALUES (
                pmo_id_arg,
                v_propriedade_id,
                v_categoria_id,
                v_tipo_financeiro,
                v_valor_total,
                v_data_registro,
                v_data_registro,
                COALESCE(payload_arg->>'fornecedor', payload_arg->>'cliente'),
                user_id_arg,
                v_raw_payload_id,
                v_idempotency_key,
                v_registrado_por
            ) RETURNING id INTO v_transacao_id;

            INSERT INTO public.transacao_alocacoes (
                transacao_id,
                caderno_campo_id,
                talhao_id,
                valor_alocado,
                percentual_alocado
            ) VALUES (
                v_transacao_id,
                v_id,
                v_talhao_id_res,
                v_valor_total,
                100.00
            );
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'status', v_status,
        'id', v_id,
        'lote', v_lote,
        'message', v_message
    );

EXCEPTION 
    WHEN unique_violation THEN
        SELECT id, lote INTO v_existing_id, v_existing_lote 
        FROM public.caderno_campo 
        WHERE idempotency_key = v_idempotency_key 
        LIMIT 1;

        RETURN jsonb_build_object(
            'status', 'already_processed',
            'id', v_existing_id,
            'lote', v_existing_lote,
            'message', 'Operação já registrada em concorrência (Constraint UNIQUE disparada).'
        );
    WHEN OTHERS THEN
        RETURN jsonb_build_object(
            'status', 'error',
            'message', SQLERRM
        );
END;
$func$;

REVOKE ALL ON FUNCTION public.rpc_registrar_operacao_campo(BIGINT, UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_registrar_operacao_campo(BIGINT, UUID, TEXT, JSONB) TO service_role;

-- Caminho: supabase/migrations/20261226170000_caderno_no_financeiro.sql
-- Descrição: o que tem valor no caderno entra no financeiro, com talhão e canteiro.
--
-- Antes: venda ou custo registrado no app nunca chegava ao financeiro; o bot
-- não achava o talhão quando ele estava em outro plano da mesma propriedade, e
-- gravava sem propriedade_id, campo pelo qual o app filtra o caderno.
-- Bot e app passam a usar as mesmas duas funções abaixo. Sem trigger: quem
-- grava o caderno chama, para ficar claro onde o lançamento nasce.

-- 1. Local em texto livre -> cadastro ----------------------------------------

CREATE OR REPLACE FUNCTION public.normalizar_local(p_texto text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
    SELECT btrim(regexp_replace(
        regexp_replace(
            regexp_replace(
                regexp_replace(
                    regexp_replace(
                        regexp_replace(
                            regexp_replace(
                                translate(lower(COALESCE(p_texto, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'),
                                '\[[^\]]*\]', ' ', 'g'),          -- medidas: [1.2x20m | 4L]
                            '\s+-\s+|[;,>@|/]', ' | ', 'g'),      -- separadores
                        '[^a-z0-9|]+', ' ', 'g'),
                    '\m0+(\d)', '\1', 'g'),                       -- 03 = 3
                '\mcanteiros\M', 'canteiro', 'g'),
            '\mtalhoes\M', 'talhao', 'g'),
        '\s+', ' ', 'g'))
$$;

-- Devolve o que está cadastrado na propriedade. Na dúvida não escolhe: um local
-- errado no caderno é pior do que um local só em texto.
CREATE OR REPLACE FUNCTION public.resolver_local_do_caderno(
    p_propriedade_id bigint,
    p_pmo_id bigint,
    p_texto text,
    OUT talhao_ids bigint[],
    OUT canteiro_ids uuid[]
)
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
    v_texto text := ' ' || public.normalizar_local(p_texto) || ' ';
    v_t record;
    v_padrao text;
    v_cadastrados bigint[] := '{}';
    v_palavra text;
    v_prefixo text[] := '{}';
    v_depois_de_numero boolean := false;
    v_frases text[] := '{}';
    v_frase text;
    v_achados uuid[];
BEGIN
    talhao_ids := '{}';
    canteiro_ids := '{}';
    IF p_propriedade_id IS NULL OR btrim(v_texto, ' |') = '' THEN
        RETURN;
    END IF;

    -- Talhões da propriedade; com nome repetido vale o do plano em uso. Os nomes
    -- maiores primeiro, para "Talhão Novo 2" não virar "Talhão Novo".
    FOR v_t IN
        SELECT * FROM (
            SELECT DISTINCT ON (public.normalizar_local(t.nome)) t.id, public.normalizar_local(t.nome) AS nome
            FROM public.talhoes t
            LEFT JOIN public.pmos p ON p.id = t.pmo_id
            WHERE COALESCE(t.propriedade_id, p.propriedade_id) = p_propriedade_id
              AND COALESCE(t.active, true)
            ORDER BY public.normalizar_local(t.nome), (t.pmo_id IS NOT DISTINCT FROM p_pmo_id) DESC, t.id
        ) x
        ORDER BY length(x.nome) DESC, x.id
    LOOP
        v_cadastrados := v_cadastrados || v_t.id;
        CONTINUE WHEN v_t.nome = '' OR v_t.nome LIKE '%|%' OR v_t.nome !~ '[a-z]';
        -- Só no começo de um trecho: a horta de "canteiro horta 3" não é o talhão Horta.
        v_padrao := '(^ ?|\| | \d+ | no | na | do | da | em | e | talhao )' || v_t.nome || ' ';
        IF v_texto ~ v_padrao THEN
            talhao_ids := talhao_ids || v_t.id;
            v_texto := regexp_replace(v_texto, v_padrao, '\1| ', 'g');
        ELSIF v_t.nome ~ '^talhao \d+$' AND v_texto ~ ('^ ' || substr(v_t.nome, 8) || ' (\||$)') THEN
            -- "1; Canteiro 2": o número solto no começo é o talhão.
            talhao_ids := talhao_ids || v_t.id;
            v_texto := regexp_replace(v_texto, '^ \d+ ', ' | ');
        END IF;
    END LOOP;

    -- O resto vira frases: "canteiro 1 e 2 | 5" -> canteiro 1, canteiro 2, canteiro 5.
    FOREACH v_palavra IN ARRAY regexp_split_to_array(btrim(v_texto), ' ') LOOP
        IF v_palavra ~ '^\d+$' THEN
            v_frases := v_frases || btrim(array_to_string(v_prefixo, ' ') || ' ' || v_palavra);
            v_depois_de_numero := true;
        ELSIF v_palavra = '|' THEN
            IF cardinality(v_prefixo) > 0 AND NOT v_depois_de_numero THEN
                v_frases := v_frases || array_to_string(v_prefixo, ' ');
            END IF;
            v_depois_de_numero := true;
        ELSIF v_palavra = 'e' AND v_depois_de_numero THEN
            NULL;
        ELSE
            IF v_depois_de_numero THEN v_prefixo := '{}'; END IF;
            v_prefixo := v_prefixo || v_palavra;
            v_depois_de_numero := false;
        END IF;
    END LOOP;
    IF cardinality(v_prefixo) > 0 AND NOT v_depois_de_numero THEN
        v_frases := v_frases || array_to_string(v_prefixo, ' ');
    END IF;

    FOREACH v_frase IN ARRAY v_frases LOOP
        CONTINUE WHEN v_frase !~ '[a-z]';
        -- Pelo nome; se não houver, "canteiro 3" acha o único que termina em 3
        -- ("Canteiro horta 3").
        SELECT array_agg(c.id) INTO v_achados
        FROM public.canteiros c
        WHERE c.talhao_id = ANY (CASE WHEN cardinality(talhao_ids) > 0 THEN talhao_ids ELSE v_cadastrados END)
          AND public.normalizar_local(c.nome) <> ''
          AND right(' ' || v_frase, length(public.normalizar_local(c.nome)) + 1) = ' ' || public.normalizar_local(c.nome);
        IF v_achados IS NULL AND v_frase ~ '\mcanteiro( .*)? \d+$' THEN
            SELECT array_agg(c.id) INTO v_achados
            FROM public.canteiros c
            WHERE c.talhao_id = ANY (CASE WHEN cardinality(talhao_ids) > 0 THEN talhao_ids ELSE v_cadastrados END)
              AND substring(public.normalizar_local(c.nome) FROM ' (\d+)$') = substring(v_frase FROM '(\d+)$');
        END IF;
        IF cardinality(v_achados) = 1 AND NOT v_achados[1] = ANY (canteiro_ids) THEN
            canteiro_ids := canteiro_ids || v_achados[1];
        END IF;
    END LOOP;

    -- Só o canteiro foi dito, e só um talhão tem um com esse nome.
    IF cardinality(talhao_ids) = 0 AND cardinality(canteiro_ids) > 0 THEN
        SELECT array_agg(DISTINCT c.talhao_id) INTO talhao_ids
        FROM public.canteiros c WHERE c.id = ANY (canteiro_ids);
    END IF;
END;
$$;

COMMENT ON FUNCTION public.resolver_local_do_caderno(bigint, bigint, text) IS
    'Acha os talhões e canteiros cadastrados citados num texto. Ambíguo ou desconhecido fica de fora.';

-- 2. Caderno -> financeiro ---------------------------------------------------

-- Deixa o financeiro igual ao registro do caderno: cria, acerta ou retira o
-- lançamento ligado a ele. p_local_mudou refaz a divisão por talhão; sem isso, o
-- rateio existente é mantido na mesma proporção.
CREATE OR REPLACE FUNCTION public.lancar_caderno_no_financeiro(p_registro_id uuid, p_local_mudou boolean)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    c public.caderno_campo;
    v_tipo text;
    v_receita boolean := false;
    v_categoria text;
    v_categoria_id uuid;
    v_propriedade_id bigint;
    v_transacoes uuid[];
    v_transacao_id uuid;
    v_antigo numeric;
    v_talhoes bigint[];
    v_partes int;
BEGIN
    SELECT * INTO c FROM public.caderno_campo WHERE id = p_registro_id;
    IF NOT FOUND THEN RETURN; END IF;

    SELECT array_agg(DISTINCT a.transacao_id) INTO v_transacoes
    FROM public.transacao_alocacoes a WHERE a.caderno_campo_id = c.id;
    -- Lançamento dividido com outro registro, ou mais de um: foi montado à mão.
    IF cardinality(v_transacoes) > 1 OR EXISTS (
        SELECT 1 FROM public.transacao_alocacoes a
        WHERE a.transacao_id = ANY (v_transacoes) AND a.caderno_campo_id IS DISTINCT FROM c.id
    ) THEN
        RETURN;
    END IF;
    v_transacao_id := v_transacoes[1];

    v_tipo := lower(btrim(COALESCE(c.tipo_atividade, '')));
    IF v_tipo = 'cancelado' OR COALESCE(c.valor_total, 0) <= 0
       -- Doação, consumo e perda saem da propriedade sem dinheiro.
       OR (v_tipo = 'venda' AND translate(lower(COALESCE(c.detalhes_tecnicos->>'destinacao', '')), 'çãó', 'cao')
           IN ('doacao', 'consumo proprio', 'perda', 'processamento'))
    THEN
        DELETE FROM public.transacoes_financeiras WHERE id = v_transacao_id;
        RETURN;
    END IF;

    v_propriedade_id := COALESCE(c.propriedade_id, (SELECT p.propriedade_id FROM public.pmos p WHERE p.id = c.pmo_id));
    IF v_propriedade_id IS NULL OR c.user_id IS NULL THEN RETURN; END IF;

    IF v_tipo = 'venda' OR (v_tipo = 'avicultura' AND c.detalhes_tecnicos->>'evento' IN ('abate', 'saida')) THEN
        v_receita := true;
        v_categoria := 'Venda de Produção';
    ELSIF v_tipo = 'colheita' THEN
        v_categoria := 'Mão de Obra';
    ELSIF v_tipo IN ('propagacao', 'plantio', 'manejo', 'avicultura', 'insumo', 'compra', 'compra de insumo') THEN
        v_categoria := 'Insumos';
    ELSE
        v_categoria := 'Outros';
    END IF;
    SELECT f.id INTO v_categoria_id FROM public.categorias_financeiras f
    WHERE f.nome = v_categoria AND f.tipo = CASE WHEN v_receita THEN 'RECEITA' ELSE 'DESPESA' END LIMIT 1;

    IF v_transacao_id IS NULL THEN
        INSERT INTO public.transacoes_financeiras (
            pmo_id, propriedade_id, categoria_id, tipo, valor_total, data_competencia, data_transacao,
            fornecedor_cliente, nota_fiscal, user_id, raw_payload_id, idempotency_key, registrado_por
        ) VALUES (
            c.pmo_id, v_propriedade_id, v_categoria_id, CASE WHEN v_receita THEN 'RECEITA' ELSE 'DESPESA' END,
            c.valor_total, COALESCE(c.data_registro, CURRENT_DATE), COALESCE(c.data_registro, CURRENT_DATE),
            NULLIF(COALESCE(c.fornecedor, c.detalhes_tecnicos->>'cliente'), ''), NULLIF(c.nota_fiscal, ''),
            c.user_id, c.raw_payload_id, c.idempotency_key, c.registrado_por
        ) RETURNING id INTO v_transacao_id;
        p_local_mudou := true;
    ELSE
        SELECT t.valor_total INTO v_antigo FROM public.transacoes_financeiras t WHERE t.id = v_transacao_id;
        -- Categoria e situação do pagamento ficam: o produtor pode ter ajustado.
        UPDATE public.transacoes_financeiras t SET
            pmo_id = c.pmo_id,
            propriedade_id = v_propriedade_id,
            valor_total = c.valor_total,
            data_competencia = COALESCE(c.data_registro, t.data_competencia),
            data_transacao = COALESCE(c.data_registro, t.data_transacao),
            fornecedor_cliente = COALESCE(NULLIF(COALESCE(c.fornecedor, c.detalhes_tecnicos->>'cliente'), ''), t.fornecedor_cliente),
            nota_fiscal = COALESCE(NULLIF(c.nota_fiscal, ''), t.nota_fiscal)
        WHERE t.id = v_transacao_id;
    END IF;

    IF NOT p_local_mudou AND v_antigo > 0 THEN
        UPDATE public.transacao_alocacoes a
        SET valor_alocado = round(a.valor_alocado * c.valor_total / v_antigo, 2)
        WHERE a.transacao_id = v_transacao_id;
    ELSE
        DELETE FROM public.transacao_alocacoes a WHERE a.transacao_id = v_transacao_id;
        IF c.talhao_id IS NOT NULL THEN
            v_talhoes := ARRAY[c.talhao_id];
        ELSE
            v_talhoes := (public.resolver_local_do_caderno(v_propriedade_id, c.pmo_id, c.talhao_canteiro)).talhao_ids;
        END IF;
        -- Sem talhão conhecido, uma linha só, como valor geral da propriedade.
        IF COALESCE(cardinality(v_talhoes), 0) = 0 THEN v_talhoes := ARRAY[NULL::bigint]; END IF;
        v_partes := cardinality(v_talhoes);
        INSERT INTO public.transacao_alocacoes (transacao_id, caderno_campo_id, talhao_id, valor_alocado, percentual_alocado)
        SELECT v_transacao_id, c.id, t.id, round(c.valor_total / v_partes, 2), round(100.0 / v_partes, 2)
        FROM unnest(v_talhoes) AS t(id);
    END IF;

    -- Centavos do arredondamento vão para uma das partes.
    UPDATE public.transacao_alocacoes a
    SET valor_alocado = a.valor_alocado + c.valor_total
        - (SELECT sum(s.valor_alocado) FROM public.transacao_alocacoes s WHERE s.transacao_id = v_transacao_id)
    WHERE a.id = (SELECT m.id FROM public.transacao_alocacoes m WHERE m.transacao_id = v_transacao_id ORDER BY m.id LIMIT 1);
END;
$$;

COMMENT ON FUNCTION public.lancar_caderno_no_financeiro(uuid, boolean) IS
    'Cria, acerta ou retira o lançamento financeiro ligado a um registro do caderno.';

REVOKE ALL ON FUNCTION public.normalizar_local(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolver_local_do_caderno(bigint, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lancar_caderno_no_financeiro(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- 3. Bot: operações de campo -------------------------------------------------
-- Igual à da 20261226130000, menos: guarda propriedade, canteiros e valor, acha o
-- local pelo cadastro e lança no financeiro pela função acima.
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
    v_talhao_ids BIGINT[];
    v_canteiro_ids UUID[];

    -- Integração Financeira
    v_valor_total NUMERIC := (payload_arg->>'valor_total')::NUMERIC;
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

    v_propriedade_id := COALESCE(
        NULLIF((payload_arg->>'propriedade_id')::BIGINT, 0),
        (SELECT propriedade_id FROM public.pmos WHERE id = pmo_id_arg));

    -- 1. Local dito pelo produtor -> talhão e canteiros cadastrados
    IF NULLIF(btrim(v_talhao_nome), '') IS NOT NULL THEN
        SELECT l.talhao_ids, l.canteiro_ids INTO v_talhao_ids, v_canteiro_ids
        FROM public.resolver_local_do_caderno(v_propriedade_id, pmo_id_arg, v_talhao_nome) l;
        v_talhao_id_res := CASE WHEN cardinality(v_talhao_ids) = 1 THEN v_talhao_ids[1] END;
        v_modalidade_interceptada := (SELECT modalidade_producao FROM public.talhoes WHERE id = v_talhao_id_res);
    END IF;

    CASE tipo_arg
        WHEN 'Limpeza' THEN
            INSERT INTO public.pmo_limpeza (
                pmo_id, propriedade_id, data_limpeza, item_area, tipo_limpeza, produto_utilizado, dosagem, responsavel, observacao
            )
            VALUES (
                pmo_id_arg, v_propriedade_id, v_data_registro, payload_arg->>'item_area', payload_arg->>'tipo_limpeza',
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
        pmo_id, propriedade_id, user_id, tipo_atividade, data_registro, produto,
        quantidade_valor, quantidade_unidade, valor_total, talhao_id, canteiro_ids, talhao_canteiro,
        lote, fornecedor, nota_fiscal, detalhes_tecnicos, secao_origem, observacao_original,
        modalidade_aplicada, raw_payload_id, idempotency_key, registrado_por
    )
    VALUES (
        pmo_id_arg, v_propriedade_id, user_id_arg, tipo_arg, v_data_registro, v_produto,
        v_qtd_valor, v_qtd_unidade, NULLIF(v_valor_total, 0), v_talhao_id_res, NULLIF(v_canteiro_ids, '{}'), v_talhao_nome,
        v_lote, payload_arg->>'fornecedor', payload_arg->>'nota_fiscal',
        payload_arg, 'mcp_rpc_v2_unified', 
        COALESCE(payload_arg->>'observacao_original', format('Registro de %s via Bot.', tipo_arg)),
        v_modalidade_interceptada, v_raw_payload_id, v_idempotency_key, v_registrado_por
    )
    RETURNING id INTO v_id;

    -- 3. INTEGRAÇÃO FINANCEIRA (a mesma regra dos registros feitos no app)
    PERFORM public.lancar_caderno_no_financeiro(v_id, true);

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

-- 4. Bot: compras ------------------------------------------------------------
-- Igual à da 20261220210000; só passa a guardar o valor também no caderno.
CREATE OR REPLACE FUNCTION public.rpc_registrar_compra_insumo(
    pmo_id_arg bigint, 
    propriedade_id_arg bigint,
    user_id_arg uuid, 
    produto_arg text, 
    quantidade_valor_arg numeric, 
    quantidade_unidade_arg text, 
    fornecedor_arg text DEFAULT NULL::text, 
    data_compra_arg date DEFAULT CURRENT_DATE, 
    nota_fiscal_arg text DEFAULT NULL::text, 
    marca_arg text DEFAULT NULL::text, 
    composicao_arg text DEFAULT NULL::text, 
    procedencia_arg text DEFAULT NULL::text,
    valor_total_arg numeric DEFAULT 0,
    alocacoes_talhoes_arg jsonb DEFAULT NULL,
    categoria_nome_arg text DEFAULT NULL,
    raw_payload_id_arg uuid DEFAULT NULL,
    idempotency_key_arg text DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public
AS $function$
DECLARE
    v_insumo_id UUID;
    v_compra_id UUID;
    v_transacao_id UUID;
    v_detalhes JSONB;
    v_alocacao JSONB;
    v_talhao_id BIGINT;
    v_categoria_id UUID;
    v_modalidade_interceptada public.modalidade_producao_enum := 'ORGANICO';
    
    v_total_alocado_calc NUMERIC := 0;
    v_valor_alocado NUMERIC;
    v_index INT := 0;
    v_array_length INT := 0;
    v_existing_id UUID;
    v_registrado_por UUID := user_id_arg;
BEGIN
    -- ADR-012: quem fala pode ser o dono ou um ajudante; o dado é do dono.
    user_id_arg := public.dono_para_registro(pmo_id_arg, propriedade_id_arg, v_registrado_por);
    -- 0. Checagem de Idempotência Pré-Insert
    IF idempotency_key_arg IS NOT NULL AND idempotency_key_arg <> '' THEN
        SELECT id INTO v_existing_id 
        FROM public.caderno_campo 
        WHERE idempotency_key = idempotency_key_arg 
        LIMIT 1;

        IF v_existing_id IS NOT NULL THEN
            RETURN jsonb_build_object(
                'status', 'already_processed',
                'compra_id', v_existing_id,
                'message', 'Compra já registrada anteriormente (Deduplicação de Idempotência).'
            );
        END IF;
    END IF;

    -- 1. Registrar no catálogo de insumos do PMO (upsert por produto).
    --    Antes gravava insumo/fonte/quantidade/data_aplicacao — colunas de
    --    pmo_manejo, que pmo_insumos não tem: toda compra falhava aqui.
    INSERT INTO public.pmo_insumos (
        pmo_id,
        propriedade_id,
        produto_manejo,
        marca,
        composicao,
        procedencia
    )
    VALUES (
        pmo_id_arg,
        propriedade_id_arg,
        produto_arg,
        NULLIF(marca_arg, ''),
        NULLIF(composicao_arg, ''),
        COALESCE(NULLIF(procedencia_arg, ''), NULLIF(fornecedor_arg, ''))
    )
    ON CONFLICT (pmo_id, produto_manejo)
    DO UPDATE SET
        marca = COALESCE(EXCLUDED.marca, pmo_insumos.marca),
        composicao = COALESCE(EXCLUDED.composicao, pmo_insumos.composicao),
        procedencia = COALESCE(EXCLUDED.procedencia, pmo_insumos.procedencia)
    RETURNING id INTO v_insumo_id;

    -- 2. Montar detalhes técnicos extras
    v_detalhes := jsonb_build_object(
        'insumo_id', v_insumo_id,
        'nota_fiscal', nota_fiscal_arg,
        'marca', marca_arg,
        'composicao', composicao_arg
    );

    -- 3. Registrar a compra no caderno de campo (com idempotency_key)
    INSERT INTO public.caderno_campo (
        pmo_id,
        propriedade_id,
        user_id,
        tipo_atividade,
        data_registro,
        produto,
        quantidade_valor,
        quantidade_unidade,
        valor_total,
        fornecedor,
        nota_fiscal,
        detalhes_tecnicos,
        secao_origem,
        observacao_original,
        raw_payload_id,
        idempotency_key,
        registrado_por
    )
    VALUES (
        pmo_id_arg,
        propriedade_id_arg,
        user_id_arg,
        'Compra de Insumo',
        data_compra_arg,
        produto_arg,
        quantidade_valor_arg,
        quantidade_unidade_arg,
        NULLIF(valor_total_arg, 0),
        fornecedor_arg,
        nota_fiscal_arg,
        v_detalhes,
        'pmo_insumos',
        'Compra registrada automaticamente via bot.',
        raw_payload_id_arg,
        idempotency_key_arg,
        v_registrado_por
    )
    RETURNING id INTO v_compra_id;

    -- 4. Registrar transação financeira se houver valor
    IF valor_total_arg > 0 THEN
        IF categoria_nome_arg IS NOT NULL AND categoria_nome_arg <> '' THEN
            SELECT id INTO v_categoria_id 
            FROM public.categorias_financeiras 
            WHERE nome ILIKE '%' || categoria_nome_arg || '%' 
              AND tipo = 'DESPESA'
            LIMIT 1;
        END IF;

        IF v_categoria_id IS NULL THEN
            SELECT id INTO v_categoria_id 
            FROM public.categorias_financeiras 
            WHERE nome ILIKE '%Insumos%' 
              AND tipo = 'DESPESA'
            LIMIT 1;
        END IF;

        IF v_categoria_id IS NULL THEN
            SELECT id INTO v_categoria_id 
            FROM public.categorias_financeiras 
            WHERE tipo = 'DESPESA' 
            LIMIT 1;
        END IF;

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
        )
        VALUES (
            pmo_id_arg,
            propriedade_id_arg,
            v_categoria_id,
            'DESPESA',
            valor_total_arg,
            data_compra_arg,
            data_compra_arg,
            fornecedor_arg,
            user_id_arg,
            raw_payload_id_arg,
            idempotency_key_arg,
            v_registrado_por
        )
        RETURNING id INTO v_transacao_id;

        -- 5. Rateio de Talhões
        IF alocacoes_talhoes_arg IS NOT NULL AND jsonb_array_length(alocacoes_talhoes_arg) > 0 THEN
            v_array_length := jsonb_array_length(alocacoes_talhoes_arg);
            FOR v_alocacao IN SELECT * FROM jsonb_array_elements(alocacoes_talhoes_arg)
            LOOP
                v_index := v_index + 1;
                v_talhao_id := NULL;

                IF (v_alocacao->>'talhao_id') IS NOT NULL AND (v_alocacao->>'talhao_id') <> '' THEN
                    v_talhao_id := (v_alocacao->>'talhao_id')::BIGINT;
                ELSIF (v_alocacao->>'talhao_nome') IS NOT NULL AND (v_alocacao->>'talhao_nome') <> '' THEN
                    SELECT id INTO v_talhao_id
                    FROM public.talhoes
                    WHERE nome ILIKE (v_alocacao->>'talhao_nome')
                      AND (propriedade_id = propriedade_id_arg OR propriedade_id IS NULL)
                    LIMIT 1;
                END IF;

                v_valor_alocado := (v_alocacao->>'valor_alocado')::NUMERIC;
                IF v_valor_alocado IS NULL OR v_valor_alocado <= 0 THEN
                    v_valor_alocado := ROUND(valor_total_arg / v_array_length, 2);
                END IF;

                v_total_alocado_calc := v_total_alocado_calc + v_valor_alocado;

                IF v_index = v_array_length AND v_total_alocado_calc <> valor_total_arg THEN
                    v_valor_alocado := v_valor_alocado + (valor_total_arg - v_total_alocado_calc);
                END IF;

                INSERT INTO public.transacao_alocacoes (
                    transacao_id,
                    caderno_campo_id,
                    talhao_id,
                    valor_alocado,
                    percentual_alocado
                )
                VALUES (
                    v_transacao_id,
                    v_compra_id,
                    v_talhao_id,
                    v_valor_alocado,
                    ROUND((v_valor_alocado / valor_total_arg) * 100, 2)
                );
            END LOOP;
        ELSE
            INSERT INTO public.transacao_alocacoes (
                transacao_id,
                caderno_campo_id,
                talhao_id,
                valor_alocado,
                percentual_alocado
            )
            VALUES (
                v_transacao_id,
                v_compra_id,
                NULL,
                valor_total_arg,
                100.00
            );
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'status', 'success',
        'compra_id', v_compra_id,
        'transacao_id', v_transacao_id,
        'message', 'Compra de insumo e transação financeira registradas com sucesso.'
    );

EXCEPTION 
    WHEN unique_violation THEN
        SELECT id INTO v_existing_id 
        FROM public.caderno_campo 
        WHERE idempotency_key = idempotency_key_arg 
        LIMIT 1;

        RETURN jsonb_build_object(
            'status', 'already_processed',
            'compra_id', v_existing_id,
            'message', 'Compra já registrada em concorrência (Constraint UNIQUE disparada).'
        );
    WHEN OTHERS THEN
        RETURN jsonb_build_object(
            'status', 'error',
            'message', SQLERRM
        );
END;
$function$;

-- 5. App: criar, editar e apagar ---------------------------------------------

CREATE OR REPLACE FUNCTION public.create_caderno_registro(p_payload jsonb)
RETURNS public.caderno_campo
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_user_id uuid;
    v_record public.caderno_campo;
    v_local record;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Não autorizado';
    END IF;

    -- Converte o payload JSONB em um record da tabela (ignorando chaves inválidas)
    v_record := jsonb_populate_record(null::public.caderno_campo, p_payload);

    -- Força a autoria e campos base
    v_record.user_id := v_user_id;
    v_record.registrado_por := v_user_id; -- nunca do payload (ADR-012)
    -- Permite que o frontend forneça um ID de idempotência ou gera um novo
    IF v_record.id IS NULL THEN
        v_record.id := gen_random_uuid();
    END IF;
    v_record.criado_em := now();

    -- 1. Validação de Propriedade
    IF v_record.propriedade_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.propriedades p
            WHERE p.id = v_record.propriedade_id AND p.user_id = v_user_id
        ) THEN
            RAISE EXCEPTION 'Propriedade inválida ou não pertence ao usuário';
        END IF;
    END IF;

    -- 2. Validação de PMO
    IF v_record.pmo_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.pmos p
            WHERE p.id = v_record.pmo_id AND p.user_id = v_user_id
        ) THEN
            RAISE EXCEPTION 'PMO inválido ou não pertence ao usuário';
        END IF;
    END IF;

    -- 3. Talhão e canteiros, pelo texto escolhido na tela
    IF v_record.propriedade_id IS NULL THEN
        v_record.propriedade_id := (SELECT p.propriedade_id FROM public.pmos p WHERE p.id = v_record.pmo_id);
    END IF;
    v_local := public.resolver_local_do_caderno(v_record.propriedade_id, v_record.pmo_id, v_record.talhao_canteiro);
    IF v_record.talhao_id IS NULL AND cardinality(v_local.talhao_ids) = 1 THEN
        v_record.talhao_id := v_local.talhao_ids[1];
    END IF;
    IF v_record.canteiro_ids IS NULL THEN
        v_record.canteiro_ids := NULLIF(v_local.canteiro_ids, '{}');
    END IF;

    INSERT INTO public.caderno_campo SELECT v_record.*
    RETURNING * INTO v_record;

    PERFORM public.lancar_caderno_no_financeiro(v_record.id, true);

    RETURN v_record;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_caderno_registro(p_id uuid, p_payload jsonb)
RETURNS public.caderno_campo
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_user_id uuid;
    v_existing public.caderno_campo;
    v_record public.caderno_campo;
    v_local record;
    v_no_talhao record;
    v_local_mudou boolean;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Não autorizado';
    END IF;

    -- Busca o registro garantindo propriedade
    SELECT * INTO v_existing FROM public.caderno_campo WHERE id = p_id AND user_id = v_user_id;
    IF v_existing IS NULL THEN
        RAISE EXCEPTION 'Registro não encontrado ou não pertence ao usuário';
    END IF;

    -- Mescla o existente com as novidades
    v_record := jsonb_populate_record(v_existing, p_payload);

    -- Protege campos imutáveis/de segurança
    v_record.id := v_existing.id;
    v_record.user_id := v_existing.user_id;
    v_record.criado_em := v_existing.criado_em;

    -- Validações
    IF v_record.propriedade_id IS NOT NULL AND v_record.propriedade_id != COALESCE(v_existing.propriedade_id, -1) THEN
        IF NOT EXISTS (SELECT 1 FROM public.propriedades p WHERE p.id = v_record.propriedade_id AND p.user_id = v_user_id) THEN
            RAISE EXCEPTION 'Propriedade inválida';
        END IF;
    END IF;

    IF v_record.pmo_id IS NOT NULL AND v_record.pmo_id != COALESCE(v_existing.pmo_id, -1) THEN
        IF NOT EXISTS (SELECT 1 FROM public.pmos p WHERE p.id = v_record.pmo_id AND p.user_id = v_user_id) THEN
            RAISE EXCEPTION 'PMO inválido';
        END IF;
    END IF;

    -- Local trocado: o talhão e os canteiros antigos não valem mais
    IF v_record.talhao_canteiro IS DISTINCT FROM v_existing.talhao_canteiro THEN
        v_local := public.resolver_local_do_caderno(
            COALESCE(v_record.propriedade_id, (SELECT p.propriedade_id FROM public.pmos p WHERE p.id = v_record.pmo_id)),
            v_record.pmo_id, v_record.talhao_canteiro);
        -- A tela pode mandar só os canteiros ("Canteiro 1; Canteiro 2"), que se
        -- repetem entre talhões: tenta dentro do talhão que o registro já tinha.
        IF cardinality(v_local.talhao_ids) = 0 AND NULLIF(btrim(v_record.talhao_canteiro), '') IS NOT NULL AND v_existing.talhao_id IS NOT NULL THEN
            SELECT l.* INTO v_no_talhao FROM public.talhoes t, public.resolver_local_do_caderno(
                COALESCE(v_record.propriedade_id, (SELECT p.propriedade_id FROM public.pmos p WHERE p.id = v_record.pmo_id)),
                v_record.pmo_id, t.nome || '; ' || v_record.talhao_canteiro) l
            WHERE t.id = v_existing.talhao_id;
            IF cardinality(v_no_talhao.canteiro_ids) > 0 THEN v_local := v_no_talhao; END IF;
        END IF;
        IF NOT p_payload ? 'talhao_id' THEN
            v_record.talhao_id := CASE WHEN cardinality(v_local.talhao_ids) = 1 THEN v_local.talhao_ids[1] END;
        END IF;
        IF NOT p_payload ? 'canteiro_ids' THEN
            v_record.canteiro_ids := NULLIF(v_local.canteiro_ids, '{}');
        END IF;
    END IF;

    UPDATE public.caderno_campo SET
        (pmo_id, data_registro, tipo_atividade, secao_origem, produto, talhao_canteiro, quantidade_valor, quantidade_unidade, detalhes_tecnicos, observacao_original, talhao_id, atividades, sistema, status, audio_url, propriedade_id, houve_descartes, qtd_descartes, unidade_descartes, canteiro_ids, tipo_operacao, responsavel, equipamentos, lote, destino, classificacao, valor_total, origem, nota_fiscal, fornecedor, modalidade_aplicada, data) =
        (v_record.pmo_id, v_record.data_registro, v_record.tipo_atividade, v_record.secao_origem, v_record.produto, v_record.talhao_canteiro, v_record.quantidade_valor, v_record.quantidade_unidade, v_record.detalhes_tecnicos, v_record.observacao_original, v_record.talhao_id, v_record.atividades, v_record.sistema, v_record.status, v_record.audio_url, v_record.propriedade_id, v_record.houve_descartes, v_record.qtd_descartes, v_record.unidade_descartes, v_record.canteiro_ids, v_record.tipo_operacao, v_record.responsavel, v_record.equipamentos, v_record.lote, v_record.destino, v_record.classificacao, v_record.valor_total, v_record.origem, v_record.nota_fiscal, v_record.fornecedor, v_record.modalidade_aplicada, v_record.data)
    WHERE id = p_id
    RETURNING * INTO v_record;

    -- Só quando muda algo que o financeiro usa: corrigir uma observação não pode
    -- desfazer um ajuste feito à mão no lançamento.
    v_local_mudou := (v_record.talhao_id, v_record.talhao_canteiro) IS DISTINCT FROM (v_existing.talhao_id, v_existing.talhao_canteiro);
    IF v_local_mudou
       OR (v_record.valor_total, v_record.tipo_atividade, v_record.data_registro, v_record.fornecedor, v_record.nota_fiscal,
           v_record.propriedade_id, v_record.pmo_id, v_record.detalhes_tecnicos->>'destinacao')
          IS DISTINCT FROM
          (v_existing.valor_total, v_existing.tipo_atividade, v_existing.data_registro, v_existing.fornecedor, v_existing.nota_fiscal,
           v_existing.propriedade_id, v_existing.pmo_id, v_existing.detalhes_tecnicos->>'destinacao')
    THEN
        PERFORM public.lancar_caderno_no_financeiro(p_id, v_local_mudou);
    END IF;

    RETURN v_record;
END;
$function$;

CREATE OR REPLACE FUNCTION public.delete_caderno_registro(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_user_id uuid;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Não autorizado';
    END IF;

    -- Zera o valor antes, para o lançamento sair junto com o registro.
    UPDATE public.caderno_campo SET valor_total = NULL WHERE id = p_id AND user_id = v_user_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Registro não encontrado ou não pertence ao usuário';
    END IF;
    PERFORM public.lancar_caderno_no_financeiro(p_id, false);

    DELETE FROM public.caderno_campo WHERE id = p_id AND user_id = v_user_id;
END;
$function$;

-- 6. O que já está gravado ----------------------------------------------------

-- Registros do bot sem propriedade não apareciam no app; o plano diz qual é.
UPDATE public.caderno_campo c SET propriedade_id = p.propriedade_id
FROM public.pmos p
WHERE p.id = c.pmo_id AND c.propriedade_id IS NULL AND p.propriedade_id IS NOT NULL;

UPDATE public.pmo_limpeza l SET propriedade_id = p.propriedade_id
FROM public.pmos p
WHERE p.id = l.pmo_id AND l.propriedade_id IS NULL AND p.propriedade_id IS NOT NULL;

-- O valor das compras antigas estava só no financeiro. Sem ele no caderno, a
-- primeira edição pelo app apagaria o lançamento.
UPDATE public.caderno_campo c SET valor_total = t.valor_total
FROM (
    SELECT a.caderno_campo_id AS id, sum(a.valor_alocado) AS valor_total
    FROM public.transacao_alocacoes a
    WHERE a.caderno_campo_id IS NOT NULL
    GROUP BY a.caderno_campo_id
) t
WHERE t.id = c.id AND c.valor_total IS NULL AND t.valor_total > 0;

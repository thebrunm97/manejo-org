-- ADR-012, etapa 1: dois números de WhatsApp na mesma propriedade.
--
-- A propriedade continua com um dono. Outras pessoas entram como ajudantes, com
-- conta própria. O dado gravado é sempre do dono (user_id), e registrado_por
-- guarda quem enviou. Nada muda para quem não tem ajudante: ninguém consegue
-- criar um vínculo até a etapa 3, que traz as RPCs de convite.

-- ── 1. Convites e vínculos ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.propriedade_convites (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    propriedade_id bigint NOT NULL REFERENCES public.propriedades(id) ON DELETE CASCADE,
    convidado_por  uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    -- Só dígitos, com DDI. Fica nulo quando o convite não aceito é limpo: é
    -- telefone de alguém que não quis participar.
    telefone       text CHECK (telefone ~ '^\d{10,15}$'),
    nome_informado text CHECK (length(nome_informado) <= 80),
    status         text NOT NULL DEFAULT 'pendente'
                   CHECK (status IN ('pendente', 'aceito', 'recusado', 'expirado', 'cancelado')),
    criado_em      timestamptz NOT NULL DEFAULT now(),
    expira_em      timestamptz NOT NULL DEFAULT now() + interval '7 days',
    respondido_em  timestamptz,
    CHECK (status <> 'pendente' OR telefone IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS propriedade_convites_pendente_idx
    ON public.propriedade_convites (telefone) WHERE status = 'pendente';
CREATE INDEX IF NOT EXISTS propriedade_convites_propriedade_idx
    ON public.propriedade_convites (propriedade_id);

CREATE TABLE IF NOT EXISTS public.propriedade_membros (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    propriedade_id bigint NOT NULL REFERENCES public.propriedades(id) ON DELETE CASCADE,
    user_id        uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    papel          text NOT NULL DEFAULT 'ajudante' CHECK (papel IN ('ajudante')),
    adicionado_por uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    convite_id     uuid REFERENCES public.propriedade_convites(id) ON DELETE SET NULL,
    criado_em      timestamptz NOT NULL DEFAULT now(),
    removido_em    timestamptz,
    removido_por   uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

-- Uma pessoa ajuda numa propriedade de cada vez.
CREATE UNIQUE INDEX IF NOT EXISTS propriedade_membros_ativo_idx
    ON public.propriedade_membros (user_id) WHERE removido_em IS NULL;
CREATE INDEX IF NOT EXISTS propriedade_membros_propriedade_idx
    ON public.propriedade_membros (propriedade_id);

COMMENT ON TABLE public.propriedade_convites IS
    'Convites para ajudar numa propriedade (ADR-012). Escrita só por RPC.';
COMMENT ON TABLE public.propriedade_membros IS
    'Ajudantes de uma propriedade (ADR-012). removido_em nulo = vínculo ativo; a linha não se apaga ao remover. Escrita só por RPC.';

ALTER TABLE public.propriedade_convites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.propriedade_membros ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.propriedade_convites, public.propriedade_membros FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.propriedade_convites, public.propriedade_membros TO authenticated, service_role;

DROP POLICY IF EXISTS propriedade_convites_select ON public.propriedade_convites;
CREATE POLICY propriedade_convites_select ON public.propriedade_convites
    FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.propriedades p
                    WHERE p.id = propriedade_convites.propriedade_id AND p.user_id = auth.uid()));

DROP POLICY IF EXISTS propriedade_membros_select ON public.propriedade_membros;
CREATE POLICY propriedade_membros_select ON public.propriedade_membros
    FOR SELECT TO authenticated
    USING (user_id = auth.uid()
           OR EXISTS (SELECT 1 FROM public.propriedades p
                       WHERE p.id = propriedade_membros.propriedade_id AND p.user_id = auth.uid()));

-- ── 2. Autoria ───────────────────────────────────────────────────────────────
-- Registros antigos ficam nulos: user_id não prova quem enviou.

ALTER TABLE public.caderno_campo
    ADD COLUMN IF NOT EXISTS registrado_por uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.transacoes_financeiras
    ADD COLUMN IF NOT EXISTS registrado_por uuid REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.caderno_campo.registrado_por IS
    'Quem enviou o registro: o dono ou um ajudante (ADR-012). Nulo nos anteriores a 2026-12-20. user_id é o dono do dado; responsavel é quem executou o trabalho.';
COMMENT ON COLUMN public.transacoes_financeiras.registrado_por IS
    'Quem enviou o lançamento: o dono ou um ajudante (ADR-012). user_id é o dono do dado.';

-- ── 3. Quem pode gravar ──────────────────────────────────────────────────────
-- Devolve o dono do dado, se a pessoa puder gravar; senão, recusa. Roda a cada
-- gravação, então remover um ajudante vale também para mensagem que já estava
-- na fila e para rascunho à espera do "sim".
CREATE OR REPLACE FUNCTION public.dono_para_registro(p_pmo_id bigint, p_propriedade_id bigint, p_pessoa uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
    v_propriedade_id bigint := NULLIF(p_propriedade_id, 0);
    v_pmo_dono uuid;
    v_pmo_propriedade bigint;
    v_dono uuid;
BEGIN
    IF p_pmo_id IS NULL AND v_propriedade_id IS NULL THEN
        RAISE EXCEPTION 'Informe o PMO ou a propriedade' USING ERRCODE = '42501';
    END IF;

    IF p_pmo_id IS NOT NULL THEN
        SELECT user_id, propriedade_id INTO v_pmo_dono, v_pmo_propriedade FROM public.pmos WHERE id = p_pmo_id;
        IF v_pmo_dono IS NULL THEN
            RAISE EXCEPTION 'PMO % não pertence ao usuário', p_pmo_id USING ERRCODE = '42501';
        END IF;
    END IF;
    v_dono := v_pmo_dono;

    IF v_propriedade_id IS NOT NULL THEN
        SELECT user_id INTO v_dono FROM public.propriedades WHERE id = v_propriedade_id;
        IF v_dono IS NULL OR v_dono <> COALESCE(v_pmo_dono, v_dono) THEN
            RAISE EXCEPTION 'Propriedade % não pertence ao usuário', v_propriedade_id USING ERRCODE = '42501';
        END IF;
    END IF;

    IF p_pessoa = v_dono THEN
        RETURN v_dono;
    END IF;

    -- Ajudante: só na propriedade dele, e só com um PMO dessa mesma propriedade.
    IF EXISTS (
        SELECT 1 FROM public.propriedade_membros m
          JOIN public.propriedades p ON p.id = m.propriedade_id
         WHERE m.user_id = p_pessoa AND m.removido_em IS NULL
           AND p.user_id = v_dono
           AND (p_pmo_id IS NULL OR m.propriedade_id = v_pmo_propriedade)
           AND (v_propriedade_id IS NULL OR m.propriedade_id = v_propriedade_id)
    ) THEN
        RETURN v_dono;
    END IF;

    RAISE EXCEPTION 'PMO % não pertence ao usuário', p_pmo_id USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.dono_para_registro(bigint, bigint, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dono_para_registro(bigint, bigint, uuid) TO service_role;

-- ── 4. RPCs de registro ──────────────────────────────────────────────────────
-- Corpos iguais aos atuais, mudando só a checagem de posse e a autoria. A
-- assinatura e os GRANTs não mudam: o bot segue enviando o id de quem falou.
-- rpc_registrar_transacao_com_rateio já traz o tipo em maiúsculas (DT-165), e o
-- bot deixa de ser aceito nela sem checagem de posse.

CREATE OR REPLACE FUNCTION public.registrar_atividade_pmo(pmo_id_arg bigint, user_id_arg uuid, atividade_arg text, data_arg date, produto_arg text, quantidade_valor_arg numeric, quantidade_unidade_arg text, talhao_nome_arg text, canteiros_arg text[], insumo_aplicado_arg text DEFAULT NULL::text, fornecedor_arg text DEFAULT NULL::text, nota_fiscal_arg text DEFAULT NULL::text, detalhes_arg jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
    v_talhao_id BIGINT;
    v_caderno_id UUID;
    v_lote TEXT := NULL;
    v_detalhes JSONB;
    v_canteiro_id UUID;
    v_nome_canteiro TEXT;
    v_atividade_upper TEXT;
    v_registrado_por UUID := user_id_arg;
BEGIN
    -- ADR-012: quem fala pode ser o dono ou um ajudante; o dado é do dono.
    user_id_arg := public.dono_para_registro(pmo_id_arg, NULL, v_registrado_por);
    -- 1. Resolve Talhão ID
    SELECT id INTO v_talhao_id
    FROM talhoes
    WHERE pmo_id = pmo_id_arg AND nome ILIKE '%' || talhao_nome_arg || '%'
    LIMIT 1;

    IF v_talhao_id IS NULL THEN
        RAISE EXCEPTION 'Talhão "%" não encontrado para o PMO %', talhao_nome_arg, pmo_id_arg;
    END IF;

    -- 2. Auto-generate Lote for Colheita
    v_atividade_upper := UPPER(atividade_arg);
    IF v_atividade_upper = 'COLHEITA' THEN
        v_lote := 'LOTE-' || to_char(data_arg, 'YYYYMMDD') || '-' || LPAD(floor(random() * 10000)::text, 4, '0');
    END IF;

    -- 3. Prepare detalhes_tecnicos (Parity with Go/React logic)
    v_detalhes := detalhes_arg;
    IF v_detalhes IS NULL THEN v_detalhes := '{}'::jsonb; END IF;

    CASE v_atividade_upper
        WHEN 'PLANTIO' THEN
            v_detalhes := v_detalhes || jsonb_build_object(
                'qtd_utilizada', quantidade_valor_arg,
                'unidade_medida', quantidade_unidade_arg
            );
        WHEN 'COLHEITA' THEN
            v_detalhes := v_detalhes || jsonb_build_object(
                'qtd', quantidade_valor_arg,
                'unidade', quantidade_unidade_arg,
                'unidade_medida', quantidade_unidade_arg,
                'lote', COALESCE(v_detalhes->>'lote', v_lote)
            );
        WHEN 'VENDA' THEN
            v_detalhes := v_detalhes || jsonb_build_object(
                'qtd', quantidade_valor_arg,
                'unidade', quantidade_unidade_arg
            );
        WHEN 'MANEJO' THEN
            v_detalhes := v_detalhes || jsonb_build_object(
                'dosagem', quantidade_valor_arg,
                'unidade_dosagem', quantidade_unidade_arg,
                'unidade_medida', quantidade_unidade_arg
            );
            IF insumo_aplicado_arg IS NOT NULL AND insumo_aplicado_arg <> '' THEN
                v_detalhes := v_detalhes || jsonb_build_object('insumo_aplicado', insumo_aplicado_arg);
            END IF;
        ELSE
            -- No specific mapping for other types, keep as is
    END CASE;

    -- Add canteiro names to details for fallback/reference
    IF array_length(canteiros_arg, 1) > 0 THEN
        v_detalhes := v_detalhes || jsonb_build_object('canteiros', canteiros_arg);
    END IF;

    -- 4. Insert into caderno_campo
    INSERT INTO caderno_campo (
        pmo_id,
        user_id,
        tipo_atividade,
        data_registro,
        produto,
        quantidade_valor,
        quantidade_unidade,
        talhao_id,
        talhao_canteiro,
        lote,
        fornecedor,
        nota_fiscal,
        detalhes_tecnicos,
        registrado_por
    ) VALUES (
        pmo_id_arg,
        user_id_arg,
        atividade_arg,
        data_arg,
        produto_arg,
        quantidade_valor_arg,
        quantidade_unidade_arg,
        v_talhao_id,
        talhao_nome_arg,
        COALESCE(v_detalhes->>'lote', v_lote),
        fornecedor_arg,
        nota_fiscal_arg,
        v_detalhes,
        v_registrado_por
    ) RETURNING id INTO v_caderno_id;

    -- 5. Resolve and Link Canteiros
    IF array_length(canteiros_arg, 1) > 0 THEN
        FOREACH v_nome_canteiro IN ARRAY canteiros_arg
        LOOP
            -- Resolve canteiro ID (Simple ILIKE match within the talhão)
            SELECT id INTO v_canteiro_id
            FROM canteiros
            WHERE talhao_id = v_talhao_id AND nome ILIKE '%' || v_nome_canteiro || '%'
            LIMIT 1;

            IF v_canteiro_id IS NOT NULL THEN
                INSERT INTO caderno_campo_canteiros (caderno_campo_id, canteiro_id)
                VALUES (v_caderno_id, v_canteiro_id)
                ON CONFLICT DO NOTHING;
            END IF;
        END LOOP;
    END IF;

    -- 6. Return response
    RETURN jsonb_build_object(
        'status', 'success',
        'id', v_caderno_id,
        'lote', COALESCE(v_detalhes->>'lote', v_lote),
        'talhao_id', v_talhao_id
    );
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object(
        'status', 'error',
        'message', SQLERRM
    );
END;
$function$;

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
    v_pilha_id UUID;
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
                (v_modalidade_interceptada = 'ORGANICO'), v_data_registro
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
            IF payload_arg->>'acao' = 'Nova Pilha' THEN
                INSERT INTO public.pmo_compostagem (pmo_id, user_id, n_pilha, ingredientes, data_montagem, status)
                VALUES (pmo_id_arg, user_id_arg, payload_arg->>'identificador_pilha', payload_arg->>'materiais', v_data_registro, 'ativo')
                RETURNING id INTO v_id;
                v_message := format('Nova pilha %s criada.', payload_arg->>'identificador_pilha');
            ELSE
                SELECT id INTO v_pilha_id FROM public.pmo_compostagem WHERE pmo_id = pmo_id_arg AND n_pilha ILIKE payload_arg->>'identificador_pilha' LIMIT 1;
                IF v_pilha_id IS NULL THEN RAISE EXCEPTION 'Pilha % não encontrada.', payload_arg->>'identificador_pilha'; END IF;
                INSERT INTO public.pmo_compostagem_eventos (pilha_id, tipo_evento, valor_temperatura, data_evento, observacao)
                VALUES (v_pilha_id, LOWER(payload_arg->>'acao'), COALESCE((payload_arg->>'temperatura')::NUMERIC, 0), v_data_registro, payload_arg->>'observacao')
                RETURNING id INTO v_id;
                v_message := format('Evento %s registrado na pilha %s.', payload_arg->>'acao', payload_arg->>'identificador_pilha');
            END IF;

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

CREATE OR REPLACE FUNCTION public.rpc_complementar_compra_insumo(
    compra_id_arg uuid,
    user_id_arg uuid,
    composicao_arg text DEFAULT NULL,
    peso_unidade_kg_arg numeric DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public
AS $function$
DECLARE
    v_pmo_id bigint;
    v_dono uuid;
    v_detalhes jsonb;
    v_composicao text := NULLIF(btrim(composicao_arg), '');
BEGIN
    SELECT pmo_id, user_id, COALESCE(detalhes_tecnicos, '{}'::jsonb)
      INTO v_pmo_id, v_dono, v_detalhes
      FROM public.caderno_campo
     WHERE id = compra_id_arg
       AND tipo_atividade = 'Compra de Insumo';

    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'error', 'message', 'Compra não encontrada.');
    END IF;
    -- ADR-012: a compra é do dono, e quem completa pode ser um ajudante.
    IF v_dono IS DISTINCT FROM public.dono_para_registro(v_pmo_id, NULL, user_id_arg) THEN
        RETURN jsonb_build_object('status', 'error', 'message', 'Compra de outro usuário.');
    END IF;

    IF peso_unidade_kg_arg IS NOT NULL AND peso_unidade_kg_arg <= 0 THEN
        peso_unidade_kg_arg := NULL;
    END IF;

    UPDATE public.caderno_campo
       SET detalhes_tecnicos = v_detalhes || jsonb_strip_nulls(jsonb_build_object(
               'composicao', v_composicao,
               'peso_unidade_kg', peso_unidade_kg_arg))
     WHERE id = compra_id_arg;

    IF v_composicao IS NOT NULL AND (v_detalhes->>'insumo_id') IS NOT NULL THEN
        UPDATE public.pmo_insumos
           SET composicao = v_composicao
         WHERE id = (v_detalhes->>'insumo_id')::uuid
           AND pmo_id = v_pmo_id;
    END IF;

    RETURN jsonb_build_object('status', 'success');
EXCEPTION
    WHEN OTHERS THEN
        RETURN jsonb_build_object('status', 'error', 'message', SQLERRM);
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_registrar_transacao_com_rateio(
    p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_transacao_id UUID;
    v_propriedade_id BIGINT;
    v_categoria_id UUID;
    v_tipo TEXT;
    v_valor_total NUMERIC;
    v_fornecedor_cliente TEXT;
    v_user_id UUID;
    v_pmo_id BIGINT;
    v_alocacao JSONB;
    v_data_competencia DATE;
    v_idempotency_key TEXT;
    v_existing_id UUID;
    v_caller_role TEXT := auth.jwt() ->> 'role';
    v_caller_uid UUID := auth.uid();
    v_registrado_por UUID;
BEGIN
    IF p_payload IS NULL THEN
        RAISE EXCEPTION 'Payload JSONB não fornecido.';
    END IF;

    v_idempotency_key := COALESCE(p_payload->>'idempotency_key', p_payload->>'idempotency_key_arg');

    -- 0. Checagem de Idempotência Pré-Insert
    IF v_idempotency_key IS NOT NULL AND v_idempotency_key <> '' THEN
        SELECT id INTO v_existing_id
        FROM public.transacoes_financeiras
        WHERE idempotency_key = v_idempotency_key
        LIMIT 1;

        IF v_existing_id IS NOT NULL THEN
            RETURN jsonb_build_object(
                'status', 'already_processed',
                'transacao_id', v_existing_id,
                'message', 'Transação financeira já registrada anteriormente (Deduplicação de Idempotência).'
            );
        END IF;
    END IF;

    -- Extração de campos básicos
    v_propriedade_id := (p_payload->>'propriedade_id')::BIGINT;
    v_categoria_id := (p_payload->>'categoria_id')::UUID;
    v_tipo := UPPER(p_payload->>'tipo');
    v_valor_total := (p_payload->>'valor_total')::NUMERIC;
    v_fornecedor_cliente := p_payload->>'fornecedor_cliente';
    v_pmo_id := (p_payload->>'pmo_id')::BIGINT;
    v_data_competencia := COALESCE((p_payload->>'data_competencia')::DATE, CURRENT_DATE);

    IF v_propriedade_id IS NULL OR v_valor_total IS NULL OR v_tipo IS NULL THEN
        RAISE EXCEPTION 'Os campos propriedade_id, tipo e valor_total são obrigatórios.';
    END IF;

    -- DT-65: quem pode escrever "em nome de quem". service_role (o bot) e o
    -- unico chamador confiado a passar user_id/pmo_id crus no payload — e
    -- so ele tem EXECUTE fora de 'authenticated' apos esta migration. Uma
    -- sessao de usuario real (frontend) tem seu proprio user_id sempre
    -- vencendo o payload, e a propriedade referenciada precisa ser dela.
    IF v_caller_role = 'service_role' THEN
        -- ADR-012: o bot informa quem falou, dono ou ajudante; o dado é do dono.
        v_registrado_por := (p_payload->>'user_id')::UUID;
        v_user_id := public.dono_para_registro(v_pmo_id, v_propriedade_id, v_registrado_por);
    ELSIF v_caller_uid IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.propriedades
            WHERE id = v_propriedade_id AND user_id = v_caller_uid
        ) THEN
            RAISE EXCEPTION 'Propriedade inválida ou não pertence ao usuário';
        END IF;
        v_user_id := v_caller_uid;
        v_registrado_por := v_caller_uid;
    ELSE
        RAISE EXCEPTION 'Não autorizado';
    END IF;

    -- 2. Inserção atômica na tabela de transações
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
        idempotency_key,
        registrado_por
    ) VALUES (
        v_pmo_id,
        v_propriedade_id,
        v_categoria_id,
        v_tipo,
        v_valor_total,
        v_data_competencia,
        CURRENT_DATE,
        v_fornecedor_cliente,
        v_user_id,
        v_idempotency_key,
        v_registrado_por
    )
    RETURNING id INTO v_transacao_id;

    -- 3. Inserção de Rateios (Alocações)
    IF p_payload ? 'alocacoes' AND jsonb_typeof(p_payload->'alocacoes') = 'array' THEN
        FOR v_alocacao IN SELECT * FROM jsonb_array_elements(p_payload->'alocacoes')
        LOOP
            INSERT INTO public.transacao_alocacoes (
                transacao_id,
                talhao_id,
                valor_alocado
            ) VALUES (
                v_transacao_id,
                (v_alocacao->>'talhao_id')::BIGINT,
                (v_alocacao->>'valor_alocado')::NUMERIC
            );
        END LOOP;
    ELSE
        INSERT INTO public.transacao_alocacoes (
            transacao_id,
            valor_alocado,
            percentual_alocado
        ) VALUES (
            v_transacao_id,
            v_valor_total,
            100.00
        );
    END IF;

    RETURN jsonb_build_object(
        'status', 'success',
        'transacao_id', v_transacao_id,
        'message', format('Transação financeira registrada com sucesso. ID: %s', v_transacao_id)
    );

EXCEPTION
    WHEN unique_violation THEN
        SELECT id INTO v_existing_id
        FROM public.transacoes_financeiras
        WHERE idempotency_key = v_idempotency_key
        LIMIT 1;

        RETURN jsonb_build_object(
            'status', 'already_processed',
            'transacao_id', v_existing_id,
            'message', 'Transação financeira já registrada em concorrência (Constraint UNIQUE disparada).'
        );
    WHEN OTHERS THEN
        RETURN jsonb_build_object(
            'status', 'error',
            'message', SQLERRM,
            'code', SQLSTATE
        );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_caderno_registro(p_payload jsonb)
RETURNS public.caderno_campo
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id uuid;
    v_record public.caderno_campo;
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

    INSERT INTO public.caderno_campo SELECT v_record.*
    RETURNING * INTO v_record;

    RETURN v_record;
END;
$$;

-- Sem uso: dono_para_registro a substitui nas quatro RPCs que a chamavam.
DROP FUNCTION IF EXISTS public.assert_dono_pmo(bigint, uuid, bigint);

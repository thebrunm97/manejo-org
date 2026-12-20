-- Despesa avulsa não gravava: rpc_registrar_transacao_com_rateio passava o tipo
-- para minúsculas, e transacoes_financeiras só aceita 'RECEITA'/'DESPESA'
-- (CHECK transacoes_financeiras_tipo_check). Toda chamada, do bot e do app,
-- voltava com {"status": "error"}. As outras RPCs tinham sido corrigidas em
-- 20261014120000_fix_tipo_transacao_maiusculo; esta ficou de fora.
--
-- Corpo igual ao de 20260824140000_revoke_dt65_gen1_rpc_grants, mudando só
-- LOWER para UPPER. CREATE OR REPLACE mantém os GRANTs.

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
        v_user_id := (p_payload->>'user_id')::UUID;
    ELSIF v_caller_uid IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.propriedades
            WHERE id = v_propriedade_id AND user_id = v_caller_uid
        ) THEN
            RAISE EXCEPTION 'Propriedade inválida ou não pertence ao usuário';
        END IF;
        v_user_id := v_caller_uid;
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
        idempotency_key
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
        v_idempotency_key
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

-- 1) Pausar o bot só pela administração.
--
-- `toggle_bot_pause` e `get_bot_pause_status` são SECURITY DEFINER, não
-- conferiam quem chamava e nasceram com EXECUTE para todos: qualquer pessoa com
-- a chave pública do app podia calar o bot para um telefone, ou consultar se
-- estava pausado. O RLS de `chat_pauses` não protegia, porque a função passa
-- por cima dele.

CREATE OR REPLACE FUNCTION public.toggle_bot_pause(p_phone text, p_paused boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT coalesce(public.is_admin(), false) THEN
        RAISE EXCEPTION 'Só a administração pode pausar o bot' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.chat_pauses (phone, is_paused, paused_by, paused_at)
    VALUES (p_phone, p_paused, auth.uid(), now())
    ON CONFLICT (phone) DO UPDATE
    SET is_paused = EXCLUDED.is_paused,
        paused_by = EXCLUDED.paused_by,
        paused_at = EXCLUDED.paused_at;
END;
$$;

-- O bot consulta com a chave de serviço, sem usuário na sessão; pelo app, só a
-- administração recebe a resposta (os demais recebem NULL).
CREATE OR REPLACE FUNCTION public.get_bot_pause_status(p_phone text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT is_paused
    FROM public.chat_pauses
    WHERE phone = p_phone
      AND (auth.uid() IS NULL OR public.is_admin());
$$;

REVOKE EXECUTE ON FUNCTION public.toggle_bot_pause(text, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_bot_pause_status(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_bot_pause(text, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_bot_pause_status(text) TO authenticated, service_role;

-- 2) DT-29: a pessoa escolhe no app se o bot responde em texto ou em áudio.
-- Igual à versão anterior, mais `preferencia_resposta` (o CHECK da coluna
-- limita os valores).

CREATE OR REPLACE FUNCTION public.update_profile(p_updates jsonb)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id uuid;
    v_result public.profiles;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Não autorizado';
    END IF;

    UPDATE public.profiles
    SET
        pmo_ativo_id = CASE WHEN p_updates ? 'pmo_ativo_id' THEN (p_updates->>'pmo_ativo_id')::bigint ELSE pmo_ativo_id END,
        propriedade_ativa_id = CASE WHEN p_updates ? 'propriedade_ativa_id' THEN (p_updates->>'propriedade_ativa_id')::bigint ELSE propriedade_ativa_id END,
        nome = CASE WHEN p_updates ? 'nome' THEN p_updates->>'nome' ELSE nome END,
        telefone = CASE WHEN p_updates ? 'telefone' THEN p_updates->>'telefone' ELSE telefone END,
        avatar_url = CASE WHEN p_updates ? 'avatar_url' THEN p_updates->>'avatar_url' ELSE avatar_url END,
        preferencia_resposta = CASE WHEN p_updates ? 'preferencia_resposta' THEN p_updates->>'preferencia_resposta' ELSE preferencia_resposta END,
        consentimento_replay_sessao = CASE WHEN p_updates ? 'consentimento_replay_sessao' THEN (p_updates->>'consentimento_replay_sessao')::boolean ELSE consentimento_replay_sessao END,
        consentimento_replay_sessao_em = CASE WHEN p_updates ? 'consentimento_replay_sessao' THEN now() ELSE consentimento_replay_sessao_em END,
        updated_at = now()
    WHERE id = v_user_id
    RETURNING * INTO v_result;

    RETURN v_result;
END;
$$;

-- 3) DT-78: o app manda o `id` do item de propagação. Se a resposta se perder e
-- o envio for repetido, volta a mesma linha em vez de nascer outra.

CREATE OR REPLACE FUNCTION public.create_propagacao_item(p_pmo_id bigint, p_payload jsonb)
RETURNS public.pmo_propagacao
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_is_admin boolean;
  v_propriedade_id bigint;
  v_id uuid := coalesce(nullif(p_payload->>'id', '')::uuid, gen_random_uuid());
  v_row public.pmo_propagacao;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Não autorizado';
  END IF;

  SELECT (role = 'admin') INTO v_is_admin FROM public.profiles WHERE id = v_user_id;

  SELECT propriedade_id INTO v_propriedade_id
  FROM public.pmos
  WHERE id = p_pmo_id AND (user_id = v_user_id OR COALESCE(v_is_admin, false));

  IF v_propriedade_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: PMO não pertence ao usuário.';
  END IF;

  INSERT INTO public.pmo_propagacao (
    id, pmo_id, tipo, especies, origem, quantidade, sistema_organico, data_compra, propriedade_id
  ) VALUES (
    v_id,
    p_pmo_id,
    p_payload->>'tipo',
    p_payload->>'especies',
    p_payload->>'origem',
    p_payload->>'quantidade',
    (p_payload->>'sistema_organico')::boolean,
    (p_payload->>'data_compra')::date,
    v_propriedade_id
  )
  ON CONFLICT (id) DO NOTHING
  RETURNING * INTO v_row;

  IF v_row.id IS NULL THEN
    -- Só devolve a linha se for deste plano: o id vem de quem chama.
    SELECT * INTO v_row FROM public.pmo_propagacao WHERE id = v_id AND pmo_id = p_pmo_id;
    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'Identificador já usado em outro plano';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_profile(jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_propagacao_item(bigint, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_profile(jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_propagacao_item(bigint, jsonb) TO authenticated, service_role;

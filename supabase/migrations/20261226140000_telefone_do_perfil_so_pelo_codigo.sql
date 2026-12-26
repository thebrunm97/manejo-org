-- O número do WhatsApp é como o bot reconhece a pessoa. Ele passa a entrar no
-- perfil só por quem provou que o número é seu: mandando ao bot o código
-- CONECTAR (gravado com a chave de serviço) ou se cadastrando pelo próprio
-- WhatsApp (create_basic_profile, que lê auth.users.phone).

-- 1) Pelo app, update_profile só apaga o número. Versão antiga do app que ainda
-- mande um número continua salvando o resto.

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
        -- Só desconecta. Um número enviado é ignorado: entra pelo código.
        telefone = CASE WHEN p_updates ? 'telefone' AND coalesce(p_updates->>'telefone', '') = '' THEN NULL ELSE telefone END,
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

-- 2) A conta nova nasce sem telefone. No cadastro pelo WhatsApp o número vem
-- logo em seguida, por create_basic_profile.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.profiles (id, nome)
    VALUES (NEW.id, coalesce(NEW.raw_user_meta_data->>'nome', NEW.email))
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_profile(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_profile(jsonb) TO authenticated, service_role;

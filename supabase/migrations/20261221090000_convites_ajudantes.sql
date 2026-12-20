-- ADR-012, etapa 3: convidar, aceitar, recusar e remover ajudantes pelo WhatsApp.
--
-- Só o bot (service_role) executa. Ele já sabe quem está falando pelo número, e
-- passa o id dessa pessoa; a conferência de posse é feita aqui.

-- ── 1. Envio do convite ──────────────────────────────────────────────────────

ALTER TABLE public.propriedade_convites
    ADD COLUMN IF NOT EXISTS enviar_em  timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS enviado_em timestamptz,
    ADD COLUMN IF NOT EXISTS tentativas smallint NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.propriedade_convites.enviado_em IS
    'Quando o bot pegou o convite para enviar. É marcado antes do envio: se o bot cair no meio, o convite não sai duas vezes.';
COMMENT ON COLUMN public.propriedade_convites.telefone IS
    'Só dígitos, com DDI. Apagado no aceite e, nos demais casos, em até 30 dias: é dado de quem não quis participar.';

-- Agora, se for entre 7h e 20h de quem recebe; senão, às 7h seguintes.
CREATE OR REPLACE FUNCTION public.horario_de_aviso(p_telefone text)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path = public
AS $$
    SELECT CASE
             WHEN extract(hour FROM l.agora) < 7   THEN (date_trunc('day', l.agora) + interval '7 hours') AT TIME ZONE l.fuso
             WHEN extract(hour FROM l.agora) >= 20 THEN (date_trunc('day', l.agora) + interval '31 hours') AT TIME ZONE l.fuso
             ELSE now()
           END
      FROM (SELECT f.fuso, now() AT TIME ZONE f.fuso AS agora
              FROM (SELECT CASE WHEN p_telefone LIKE '258%' THEN 'Africa/Maputo' ELSE 'America/Sao_Paulo' END AS fuso) f) l;
$$;
REVOKE ALL ON FUNCTION public.horario_de_aviso(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.horario_de_aviso(text) TO service_role;

CREATE OR REPLACE FUNCTION public.primeiro_nome(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public
AS $$
    SELECT COALESCE((SELECT NULLIF(split_part(trim(translate(nome, '*_~`', '')), ' ', 1), '')
                       FROM public.profiles WHERE id = p_user_id), 'A pessoa');
$$;
REVOKE ALL ON FUNCTION public.primeiro_nome(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.primeiro_nome(uuid) TO service_role;

-- ── 2. Convidar ──────────────────────────────────────────────────────────────
-- status: criado | sem_propriedade | telefone_invalido | proprio_numero |
--         ja_ajuda | ja_convidado | indisponivel | limite_pessoas |
--         limite_diario | limite_numero
CREATE OR REPLACE FUNCTION public.convidar_ajudante(p_dono uuid, p_propriedade_id bigint, p_telefone text, p_nome text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_fone    text := regexp_replace(COALESCE(p_telefone, ''), '\D', '', 'g');
    v_fones   text[];
    v_conta   uuid;
    v_enviar  timestamptz;
BEGIN
    -- FOR UPDATE: dois pedidos ao mesmo tempo não passam juntos dos limites.
    PERFORM 1 FROM public.propriedades WHERE id = p_propriedade_id AND user_id = p_dono FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.pmos WHERE propriedade_id = p_propriedade_id AND user_id = p_dono) THEN
        RETURN jsonb_build_object('status', 'sem_propriedade');
    END IF;
    IF v_fone !~ '^(55\d{2}9\d{8}|2588\d{8})$' THEN
        RETURN jsonb_build_object('status', 'telefone_invalido');
    END IF;

    -- Contas antigas do Brasil podem estar sem o nono dígito.
    v_fones := ARRAY[v_fone, CASE WHEN v_fone LIKE '55%' THEN left(v_fone, 4) || substr(v_fone, 6) END];
    SELECT id INTO v_conta FROM public.profiles
     WHERE regexp_replace(COALESCE(telefone, ''), '\D', '', 'g') = ANY (v_fones) LIMIT 1;

    IF v_conta = p_dono THEN
        RETURN jsonb_build_object('status', 'proprio_numero');
    END IF;
    IF EXISTS (SELECT 1 FROM public.propriedade_membros WHERE user_id = v_conta AND propriedade_id = p_propriedade_id AND removido_em IS NULL) THEN
        RETURN jsonb_build_object('status', 'ja_ajuda');
    END IF;
    IF EXISTS (SELECT 1 FROM public.propriedade_convites WHERE telefone = v_fone AND propriedade_id = p_propriedade_id AND status = 'pendente' AND expira_em > now()) THEN
        RETURN jsonb_build_object('status', 'ja_convidado');
    END IF;
    -- Um motivo só para os três casos: não revela qual é a outra conta.
    IF EXISTS (SELECT 1 FROM public.propriedades WHERE user_id = v_conta)
       OR EXISTS (SELECT 1 FROM public.pmos WHERE user_id = v_conta)
       OR EXISTS (SELECT 1 FROM public.propriedade_membros WHERE user_id = v_conta AND removido_em IS NULL)
       OR EXISTS (SELECT 1 FROM public.propriedade_convites WHERE telefone = v_fone AND status = 'pendente' AND expira_em > now()) THEN
        RETURN jsonb_build_object('status', 'indisponivel');
    END IF;

    IF (SELECT count(*) FROM public.propriedade_membros WHERE propriedade_id = p_propriedade_id AND removido_em IS NULL)
       + (SELECT count(*) FROM public.propriedade_convites WHERE propriedade_id = p_propriedade_id AND status = 'pendente' AND expira_em > now()) >= 3 THEN
        RETURN jsonb_build_object('status', 'limite_pessoas');
    END IF;
    IF (SELECT count(*) FROM public.propriedade_convites WHERE convidado_por = p_dono AND criado_em > now() - interval '24 hours') >= 5 THEN
        RETURN jsonb_build_object('status', 'limite_diario');
    END IF;
    -- Quem já recebeu dois convites deste sítio no mês não recebe o terceiro.
    IF (SELECT count(*) FROM public.propriedade_convites WHERE telefone = v_fone AND propriedade_id = p_propriedade_id AND enviado_em IS NOT NULL) >= 2 THEN
        RETURN jsonb_build_object('status', 'limite_numero');
    END IF;

    UPDATE public.propriedade_convites SET status = 'expirado', respondido_em = now()
     WHERE telefone = v_fone AND status = 'pendente' AND expira_em <= now();

    v_enviar := public.horario_de_aviso(v_fone);
    INSERT INTO public.propriedade_convites (propriedade_id, convidado_por, telefone, nome_informado, enviar_em)
    VALUES (p_propriedade_id, p_dono, v_fone, NULLIF(left(trim(translate(p_nome, '*_~`', '')), 80), ''), v_enviar);
    RETURN jsonb_build_object('status', 'criado', 'enviar_em', v_enviar);
EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('status', 'indisponivel');
END;
$$;
REVOKE ALL ON FUNCTION public.convidar_ajudante(uuid, bigint, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.convidar_ajudante(uuid, bigint, text, text) TO service_role;

-- ── 3. Enviar ────────────────────────────────────────────────────────────────
-- Chamada a cada minuto pelo bot. Encerra os vencidos, apaga o telefone de quem
-- não aceitou e devolve os convites a enviar, já marcados. Com p_convite, marca
-- só aquele: a pessoa escreveu antes, e a resposta já é o convite.
CREATE OR REPLACE FUNCTION public.reservar_convites(p_convite uuid DEFAULT NULL)
RETURNS TABLE (id uuid, telefone text, convidado_por_nome text, expira_em timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v record;
BEGIN
    IF p_convite IS NULL THEN
        FOR v IN
            UPDATE public.propriedade_convites c SET status = 'expirado', respondido_em = now()
             WHERE c.status = 'pendente' AND c.expira_em <= now()
            RETURNING c.convidado_por, c.nome_informado
        LOOP
            PERFORM public.agendar_aviso(v.convidado_por, format(
                'O convite para %s venceu sem resposta. Se ainda quiser, mande *adicionar ajudante*.',
                COALESCE('*' || v.nome_informado || '*', 'a pessoa que você convidou')));
        END LOOP;
        UPDATE public.propriedade_convites c SET telefone = NULL, nome_informado = NULL
         WHERE c.status IN ('recusado', 'expirado', 'cancelado') AND c.telefone IS NOT NULL
           AND COALESCE(c.respondido_em, c.expira_em) < now() - interval '29 days';
    END IF;

    RETURN QUERY
    UPDATE public.propriedade_convites c
       SET enviado_em = now(), tentativas = c.tentativas + 1
     WHERE c.id IN (
            SELECT p.id FROM public.propriedade_convites p
             WHERE p.status = 'pendente' AND p.enviado_em IS NULL AND p.expira_em > now()
               AND (p.id = p_convite OR (p_convite IS NULL AND p.enviar_em <= now()))
             ORDER BY p.enviar_em LIMIT 10
               FOR UPDATE SKIP LOCKED)
    RETURNING c.id, c.telefone, public.primeiro_nome(c.convidado_por), c.expira_em;
END;
$$;
REVOKE ALL ON FUNCTION public.reservar_convites(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reservar_convites(uuid) TO service_role;

-- O envio falhou: tenta de novo em 10 minutos, até três vezes; depois cancela e
-- avisa quem convidou (o mais comum é o número não ter WhatsApp).
CREATE OR REPLACE FUNCTION public.convite_nao_enviado(p_convite uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v public.propriedade_convites;
BEGIN
    UPDATE public.propriedade_convites
       SET enviado_em = NULL,
           enviar_em = now() + interval '10 minutes',
           status = CASE WHEN tentativas >= 3 THEN 'cancelado' ELSE status END,
           respondido_em = CASE WHEN tentativas >= 3 THEN now() END
     WHERE id = p_convite AND status = 'pendente'
    RETURNING * INTO v;
    IF v.status = 'cancelado' THEN
        PERFORM public.agendar_aviso(v.convidado_por, format(
            'Não consegui entregar o convite para %s. Confira se o número está certo e tem WhatsApp, e mande *adicionar ajudante* para tentar de novo.',
            COALESCE('*' || v.nome_informado || '*', 'a pessoa que você convidou')));
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.convite_nao_enviado(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.convite_nao_enviado(uuid) TO service_role;

-- ── 4. Responder ─────────────────────────────────────────────────────────────
-- status: aceito | recusado | invalido (vencido, cancelado, já respondido ou de
--         outro número) | indisponivel (a pessoa tem sítio ou já ajuda em outro)
CREATE OR REPLACE FUNCTION public.responder_convite(p_convite uuid, p_telefone text, p_pessoa uuid, p_aceita boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v public.propriedade_convites;
BEGIN
    SELECT * INTO v FROM public.propriedade_convites WHERE id = p_convite FOR UPDATE;
    IF v.id IS NULL OR v.status <> 'pendente' OR v.expira_em <= now()
       OR v.telefone IS DISTINCT FROM regexp_replace(COALESCE(p_telefone, ''), '\D', '', 'g') THEN
        RETURN jsonb_build_object('status', 'invalido');
    END IF;

    IF p_aceita IS NOT TRUE THEN
        UPDATE public.propriedade_convites SET status = 'recusado', respondido_em = now() WHERE id = v.id;
        PERFORM public.agendar_aviso(v.convidado_por, format('%s respondeu que não quer participar agora.',
            COALESCE('*' || v.nome_informado || '*', 'A pessoa que você convidou')));
        RETURN jsonb_build_object('status', 'recusado');
    END IF;

    -- A conta tem de ser a do número convidado.
    IF NOT EXISTS (SELECT 1 FROM public.profiles
                    WHERE id = p_pessoa AND regexp_replace(COALESCE(telefone, ''), '\D', '', 'g')
                          IN (v.telefone, CASE WHEN v.telefone LIKE '55%' THEN left(v.telefone, 4) || substr(v.telefone, 6) END)) THEN
        RETURN jsonb_build_object('status', 'invalido');
    END IF;
    IF p_pessoa = v.convidado_por
       OR EXISTS (SELECT 1 FROM public.propriedades WHERE user_id = p_pessoa)
       OR EXISTS (SELECT 1 FROM public.pmos WHERE user_id = p_pessoa)
       -- o sítio mudou de dono depois do convite
       OR NOT EXISTS (SELECT 1 FROM public.propriedades WHERE id = v.propriedade_id AND user_id = v.convidado_por) THEN
        RETURN jsonb_build_object('status', 'indisponivel');
    END IF;

    INSERT INTO public.propriedade_membros (propriedade_id, user_id, adicionado_por, convite_id)
    VALUES (v.propriedade_id, p_pessoa, v.convidado_por, v.id);
    UPDATE public.propriedade_convites
       SET status = 'aceito', respondido_em = now(), telefone = NULL, nome_informado = NULL WHERE id = v.id;
    PERFORM public.agendar_aviso(v.convidado_por, format(
        '🤝 %s aceitou o convite e já pode anotar o trabalho com você. Se não for a pessoa certa, mande *remover ajudante*.',
        COALESCE('*' || v.nome_informado || '*', 'A pessoa que você convidou')));
    RETURN jsonb_build_object('status', 'aceito');
EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('status', 'indisponivel');
END;
$$;
REVOKE ALL ON FUNCTION public.responder_convite(uuid, text, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.responder_convite(uuid, text, uuid, boolean) TO service_role;

-- ── 5. Remover, sair e cancelar ──────────────────────────────────────────────
-- p_por é o dono do sítio ou o próprio ajudante. A outra parte é avisada.
CREATE OR REPLACE FUNCTION public.remover_ajudante(p_membro uuid, p_por uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_pessoa uuid;
    v_dono   uuid;
BEGIN
    UPDATE public.propriedade_membros m SET removido_em = now(), removido_por = p_por
      FROM public.propriedades p
     WHERE m.id = p_membro AND m.removido_em IS NULL AND p.id = m.propriedade_id AND p_por IN (p.user_id, m.user_id)
    RETURNING m.user_id, p.user_id INTO v_pessoa, v_dono;
    IF v_pessoa IS NULL THEN
        RETURN jsonb_build_object('status', 'nao_encontrado');
    END IF;
    IF p_por = v_dono THEN
        PERFORM public.agendar_aviso(v_pessoa, format(
            'Você não anota mais o trabalho junto com *%s*. O que você já anotou continua guardado lá.', public.primeiro_nome(v_dono)));
    ELSE
        PERFORM public.agendar_aviso(v_dono, format(
            '*%s* saiu e não anota mais o trabalho com você. O que já foi anotado continua no caderno.', public.primeiro_nome(v_pessoa)));
    END IF;
    RETURN jsonb_build_object('status', 'removido');
END;
$$;
REVOKE ALL ON FUNCTION public.remover_ajudante(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remover_ajudante(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.cancelar_convite(p_convite uuid, p_dono uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE public.propriedade_convites SET status = 'cancelado', respondido_em = now()
     WHERE id = p_convite AND convidado_por = p_dono AND status = 'pendente';
    RETURN jsonb_build_object('status', CASE WHEN FOUND THEN 'cancelado' ELSE 'nao_encontrado' END);
END;
$$;
REVOKE ALL ON FUNCTION public.cancelar_convite(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancelar_convite(uuid, uuid) TO service_role;

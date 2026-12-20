-- Demandas da cooperativa, da publicação ao aceite.
--
-- Antes: a demanda era gravada só com cooperativa_id, e as políticas liam
-- organizacao_id (nulo), então nenhum produtor a via. O app gravava a oferta em
-- demandas_intencoes e o bot em cotas_produtores; ninguém podia aceitá-la, o
-- total assumido nunca mudava e o produtor não era avisado de nada.
--
-- Agora: cooperativa_id é a referência única, a oferta fica em cotas_produtores
-- (uma por propriedade em cada demanda) e só muda por RPC.

-- 1. Quem vê e quem gerencia a demanda ---------------------------------------

DROP POLICY IF EXISTS "Gestores podem gerenciar demandas da organizacao" ON public.demandas_coletivas;
DROP POLICY IF EXISTS "Membros podem ler demandas da organizacao" ON public.demandas_coletivas;

CREATE POLICY demandas_gestor ON public.demandas_coletivas
    FOR ALL TO authenticated
    USING (public.is_gestor_organizacao(cooperativa_id))
    WITH CHECK (public.is_gestor_organizacao(cooperativa_id));

CREATE POLICY demandas_membro_select ON public.demandas_coletivas
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.organizacao_membros om
          JOIN public.propriedades p ON p.id = om.propriedade_id
         WHERE om.organizacao_id = demandas_coletivas.cooperativa_id AND p.user_id = auth.uid()));

CREATE OR REPLACE FUNCTION public.create_demanda_coletiva(p_payload jsonb)
RETURNS public.demandas_coletivas
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_record public.demandas_coletivas;
BEGIN
    v_record := jsonb_populate_record(null::public.demandas_coletivas, p_payload);
    -- Cobre também a coordenação sem propriedade (organizacao_usuarios).
    IF NOT coalesce(public.is_gestor_organizacao(v_record.cooperativa_id), false) THEN
        RAISE EXCEPTION 'Só a coordenação da cooperativa pode publicar demandas' USING ERRCODE = '42501';
    END IF;
    IF v_record.data_entrega < current_date THEN
        RAISE EXCEPTION 'O prazo de entrega já passou';
    END IF;

    INSERT INTO public.demandas_coletivas
        (titulo, descricao, cultura, unidade, quantidade_total, preco_referencia, data_entrega,
         modalidade_exigida, cooperativa_id, criado_por)
    VALUES
        (trim(v_record.titulo), v_record.descricao, trim(v_record.cultura), v_record.unidade,
         v_record.quantidade_total, v_record.preco_referencia, v_record.data_entrega,
         coalesce(v_record.modalidade_exigida, 'ORGANICO'), v_record.cooperativa_id, auth.uid())
    RETURNING * INTO v_record;
    RETURN v_record;
END;
$$;

REVOKE ALL ON FUNCTION public.create_demanda_coletiva(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_demanda_coletiva(jsonb) TO authenticated, service_role;

-- 2. Uma oferta por propriedade, numa tabela só --------------------------------

ALTER TABLE public.cotas_produtores DROP CONSTRAINT IF EXISTS cotas_produtores_status_check;
ALTER TABLE public.cotas_produtores ADD CONSTRAINT cotas_produtores_status_check
    CHECK (status IN ('pendente', 'confirmada', 'recusada', 'entregue_parcial', 'entregue_total', 'cancelada'));

-- A referência agronômica é em kg/ha: comparada com "caixas" ou "maços", não
-- quer dizer nada.
CREATE OR REPLACE FUNCTION public.check_capacidade_cota()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_maximo numeric;
BEGIN
    IF NEW.quantidade_assumida <= 0 THEN
        RAISE EXCEPTION 'A quantidade assumida deve ser maior que zero.';
    END IF;

    SELECT p.area_total_ha * coalesce(r.produtividade_kg_ha, 50000) INTO v_maximo
      FROM public.demandas_coletivas d
      JOIN public.propriedades p ON p.id = NEW.propriedade_id
      LEFT JOIN public.referencia_agronomica r ON lower(r.cultura) = lower(d.cultura)
     WHERE d.id = NEW.demanda_id AND lower(d.unidade) = 'kg'
     LIMIT 1;

    IF v_maximo > 0 AND NEW.quantidade_assumida > v_maximo THEN
        RAISE EXCEPTION 'ERRO_CAPACIDADE: Limite da propriedade é % kg.', round(v_maximo);
    END IF;
    RETURN NEW;
END;
$$;

-- O total captado é a soma do que a cooperativa aceitou.
CREATE OR REPLACE FUNCTION public.atualizar_total_demanda()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE public.demandas_coletivas d
       SET quantidade_assumida = coalesce((
               SELECT sum(c.quantidade_assumida) FROM public.cotas_produtores c
                WHERE c.demanda_id = d.id
                  AND c.status IN ('confirmada', 'entregue_parcial', 'entregue_total')), 0)
     WHERE d.id = coalesce(NEW.demanda_id, OLD.demanda_id);
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.atualizar_total_demanda() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS cotas_total_demanda ON public.cotas_produtores;
CREATE TRIGGER cotas_total_demanda
    AFTER INSERT OR UPDATE OR DELETE ON public.cotas_produtores
    FOR EACH ROW EXECUTE FUNCTION public.atualizar_total_demanda();

-- O produtor gravava direto na tabela e podia aceitar a própria oferta. Ele só
-- lê e apaga (delete_propriedade_cascade roda como ele); o resto é por RPC.
DROP POLICY IF EXISTS "Users can manage their own cotas or as admin" ON public.cotas_produtores;
DROP POLICY IF EXISTS "Users can see their own cotas or as admin" ON public.cotas_produtores;

CREATE POLICY cotas_select ON public.cotas_produtores
    FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR EXISTS (
        SELECT 1 FROM public.demandas_coletivas d
         WHERE d.id = cotas_produtores.demanda_id AND public.is_gestor_organizacao(d.cooperativa_id)));

CREATE POLICY cotas_delete ON public.cotas_produtores
    FOR DELETE TO authenticated
    USING (user_id = auth.uid() OR EXISTS (
        SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));

-- As ofertas feitas pelo app passam para a tabela única. demandas_intencoes fica
-- só como histórico.
INSERT INTO public.cotas_produtores (demanda_id, propriedade_id, user_id, quantidade_assumida, status, created_at)
SELECT DISTINCT ON (i.demanda_id, i.propriedade_id)
       i.demanda_id, i.propriedade_id, i.user_id, i.volume_ofertado,
       CASE i.status_intencao WHEN 'aceita' THEN 'confirmada' WHEN 'rejeitada' THEN 'recusada' ELSE 'pendente' END,
       i.created_at
  FROM public.demandas_intencoes i
  JOIN public.profiles pf ON pf.id = i.user_id
 ORDER BY i.demanda_id, i.propriedade_id, i.created_at DESC
ON CONFLICT (demanda_id, propriedade_id) DO NOTHING;

DROP FUNCTION IF EXISTS public.create_demanda_intencao(jsonb);
DROP POLICY IF EXISTS "Admins e Membros podem criar intencoes" ON public.demandas_intencoes;

-- 3. Avisos no WhatsApp --------------------------------------------------------
-- Usam a fila dos lembretes, que já reserva sem repetir e tenta de novo se falhar.

ALTER TABLE public.lembretes ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'lembrete'
    CHECK (tipo IN ('lembrete', 'aviso'));
ALTER TABLE public.lembretes DROP CONSTRAINT IF EXISTS lembretes_texto_check;
ALTER TABLE public.lembretes ADD CONSTRAINT lembretes_texto_check
    CHECK (length(trim(texto)) BETWEEN 1 AND CASE tipo WHEN 'aviso' THEN 1500 ELSE 300 END);
COMMENT ON TABLE public.lembretes IS
    'Mensagens agendadas para o WhatsApp: lembretes pedidos pelo produtor e avisos da cooperativa (tipo). Gravação só pelo bot e por funções do banco.';

DROP FUNCTION IF EXISTS public.reservar_lembretes(integer);
CREATE FUNCTION public.reservar_lembretes(p_limite integer DEFAULT 50)
RETURNS TABLE (id uuid, telefone text, texto text, quando timestamptz, tipo text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
    UPDATE public.lembretes l
       SET status = 'expirado'
     WHERE l.status IN ('pendente', 'enviando')
       AND l.quando < now() - interval '24 hours';

    RETURN QUERY
    UPDATE public.lembretes l
       SET status = 'enviando', reservado_em = now()
     WHERE l.id IN (
            SELECT c.id FROM public.lembretes c
             WHERE (c.status = 'pendente' AND c.tentar_em <= now())
                OR (c.status = 'enviando' AND c.reservado_em < now() - interval '10 minutes')
             ORDER BY c.tentar_em
             LIMIT p_limite
               FOR UPDATE SKIP LOCKED)
    RETURNING l.id, l.telefone, l.texto, l.quando, l.tipo;
END;
$$;
REVOKE ALL ON FUNCTION public.reservar_lembretes(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reservar_lembretes(integer) TO service_role;

-- Põe um aviso na fila, das 7h às 20h de quem recebe. {moeda} vira R$ ou MT.
CREATE OR REPLACE FUNCTION public.agendar_aviso(p_user_id uuid, p_texto text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_telefone text;
    v_mz       boolean;
    v_fuso     text;
    v_local    timestamp;
    v_quando   timestamptz := now();
BEGIN
    SELECT telefone INTO v_telefone FROM public.profiles WHERE id = p_user_id;
    IF coalesce(v_telefone, '') = '' THEN
        RETURN;
    END IF;
    v_mz := regexp_replace(v_telefone, '\D', '', 'g') LIKE '258%';
    v_fuso := CASE WHEN v_mz THEN 'Africa/Maputo' ELSE 'America/Sao_Paulo' END;
    v_local := now() AT TIME ZONE v_fuso;
    IF extract(hour FROM v_local) < 7 THEN
        v_quando := (date_trunc('day', v_local) + interval '7 hours') AT TIME ZONE v_fuso;
    ELSIF extract(hour FROM v_local) >= 20 THEN
        v_quando := (date_trunc('day', v_local) + interval '31 hours') AT TIME ZONE v_fuso;
    END IF;

    INSERT INTO public.lembretes (user_id, telefone, texto, quando, tentar_em, tipo)
    VALUES (p_user_id, v_telefone, replace(p_texto, '{moeda}', CASE WHEN v_mz THEN 'MT' ELSE 'R$' END),
            v_quando, v_quando, 'aviso')
    ON CONFLICT DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.agendar_aviso(uuid, text) FROM PUBLIC, anon, authenticated;

-- "20 caixas", "12,5 kg"
CREATE OR REPLACE FUNCTION public.quantidade_texto(p_quantidade numeric, p_unidade text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
    SELECT replace(trim_scale(p_quantidade)::text, '.', ',') || ' ' ||
           CASE p_unidade WHEN 'maco' THEN 'maços' WHEN 'unid' THEN 'unidades' WHEN 'ton' THEN 'toneladas' ELSE p_unidade END;
$$;

CREATE OR REPLACE FUNCTION public.avisar_nova_demanda()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_texto text;
BEGIN
    SELECT '📢 *Nova demanda: ' || o.nome || E'*\n\n• *Demanda:* ' || NEW.titulo
           || E'\n• *Produto:* ' || NEW.cultura
           || E'\n• *Quantidade:* ' || public.quantidade_texto(NEW.quantidade_total, NEW.unidade)
           || CASE WHEN NEW.preco_referencia > 0
                   THEN E'\n• *Preço de referência:* {moeda} ' || replace(to_char(NEW.preco_referencia, 'FM9999999990.00'), '.', ',')
                        || ' (' || CASE NEW.unidade WHEN 'maco' THEN 'maço' WHEN 'unid' THEN 'unidade' WHEN 'ton' THEN 'tonelada'
                                     WHEN 'caixas' THEN 'caixa' WHEN 'sacas' THEN 'saca' ELSE NEW.unidade END || ')'
                   ELSE '' END
           || E'\n• *Entrega até:* ' || to_char(NEW.data_entrega, 'DD/MM/YYYY')
           || E'\n\nQuer fornecer? Responda dizendo quanto, por exemplo: *oferto '
           || public.quantidade_texto(greatest(1, ceil(NEW.quantidade_total / 10)), NEW.unidade) || ' de ' || lower(NEW.cultura) || '*.'
      INTO v_texto
      FROM public.organizacoes o WHERE o.id = NEW.cooperativa_id;

    PERFORM public.agendar_aviso(u.user_id, v_texto)
       FROM (SELECT DISTINCT p.user_id
               FROM public.organizacao_membros om
               JOIN public.propriedades p ON p.id = om.propriedade_id
              WHERE om.organizacao_id = NEW.cooperativa_id AND p.user_id IS NOT NULL) u;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.avisar_nova_demanda() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS demandas_avisar_produtores ON public.demandas_coletivas;
CREATE TRIGGER demandas_avisar_produtores
    AFTER INSERT ON public.demandas_coletivas
    FOR EACH ROW WHEN (NEW.status = 'aberta')
    EXECUTE FUNCTION public.avisar_nova_demanda();

-- 4. Ofertar, listar e responder -----------------------------------------------

-- O produtor oferta (app) ou o bot oferta por ele (p_user_id, só service_role).
-- Ofertar de novo corrige a quantidade, enquanto a cooperativa não aceitou.
CREATE OR REPLACE FUNCTION public.ofertar_demanda(
    p_demanda_id uuid, p_propriedade_id bigint, p_quantidade numeric,
    p_observacao text DEFAULT NULL, p_user_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user uuid := CASE WHEN auth.role() = 'service_role' THEN p_user_id ELSE auth.uid() END;
    v_demanda public.demandas_coletivas;
    v_cota public.cotas_produtores;
BEGIN
    IF v_user IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.propriedades WHERE id = p_propriedade_id AND user_id = v_user) THEN
        RAISE EXCEPTION 'Propriedade inválida' USING ERRCODE = '42501';
    END IF;

    SELECT d.* INTO v_demanda
      FROM public.demandas_coletivas d
      JOIN public.organizacao_membros om ON om.organizacao_id = d.cooperativa_id AND om.propriedade_id = p_propriedade_id
     WHERE d.id = p_demanda_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Demanda não encontrada' USING ERRCODE = '42501';
    END IF;
    IF v_demanda.status NOT IN ('aberta', 'em_captacao') OR v_demanda.data_entrega < current_date THEN
        RAISE EXCEPTION 'DEMANDA_ENCERRADA: Esta demanda não recebe mais ofertas.';
    END IF;

    INSERT INTO public.cotas_produtores AS c (demanda_id, propriedade_id, user_id, quantidade_assumida, observacao)
    VALUES (p_demanda_id, p_propriedade_id, v_user, p_quantidade, nullif(trim(p_observacao), ''))
    ON CONFLICT (demanda_id, propriedade_id) DO UPDATE
       SET quantidade_assumida = excluded.quantidade_assumida, observacao = excluded.observacao,
           user_id = excluded.user_id, status = 'pendente'
     WHERE c.status IN ('pendente', 'recusada', 'cancelada')
    RETURNING * INTO v_cota;
    IF v_cota.id IS NULL THEN
        RAISE EXCEPTION 'OFERTA_ACEITA: A cooperativa já aceitou a sua oferta. Para mudar a quantidade, fale com ela.';
    END IF;
    RETURN jsonb_build_object('cota_id', v_cota.id, 'status', v_cota.status, 'quantidade', v_cota.quantidade_assumida);
END;
$$;
REVOKE ALL ON FUNCTION public.ofertar_demanda(uuid, bigint, numeric, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ofertar_demanda(uuid, bigint, numeric, text, uuid) TO authenticated, service_role;

-- As ofertas de uma demanda, com o nome do produtor, que o RLS não deixa a
-- coordenação ler nas tabelas.
CREATE OR REPLACE FUNCTION public.listar_ofertas_demanda(p_demanda_id uuid)
RETURNS TABLE (id uuid, produtor text, propriedade text, quantidade numeric, status text, observacao text, created_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT coalesce(public.is_gestor_organizacao(
            (SELECT d.cooperativa_id FROM public.demandas_coletivas d WHERE d.id = p_demanda_id)), false) THEN
        RAISE EXCEPTION 'Só a coordenação da cooperativa pode ver as ofertas' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT c.id, pf.nome, p.nome, c.quantidade_assumida, c.status, c.observacao, c.created_at
      FROM public.cotas_produtores c
      JOIN public.propriedades p ON p.id = c.propriedade_id
      LEFT JOIN public.profiles pf ON pf.id = c.user_id
     WHERE c.demanda_id = p_demanda_id AND c.status <> 'cancelada'
     ORDER BY c.created_at;
END;
$$;
REVOKE ALL ON FUNCTION public.listar_ofertas_demanda(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listar_ofertas_demanda(uuid) TO authenticated;

-- A coordenação aceita ou recusa, e o produtor é avisado. Pode voltar atrás
-- enquanto nada foi entregue.
CREATE OR REPLACE FUNCTION public.responder_oferta(p_cota_id uuid, p_aceitar boolean)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cota    public.cotas_produtores;
    v_demanda public.demandas_coletivas;
    v_org     text;
    v_status  text := CASE WHEN p_aceitar THEN 'confirmada' ELSE 'recusada' END;
BEGIN
    SELECT * INTO v_cota FROM public.cotas_produtores WHERE id = p_cota_id FOR UPDATE;
    SELECT * INTO v_demanda FROM public.demandas_coletivas WHERE id = v_cota.demanda_id;
    IF p_aceitar IS NULL OR NOT coalesce(public.is_gestor_organizacao(v_demanda.cooperativa_id), false) THEN
        RAISE EXCEPTION 'Só a coordenação da cooperativa pode responder ofertas' USING ERRCODE = '42501';
    END IF;
    IF v_cota.status = v_status THEN
        RETURN v_status;
    END IF;
    IF v_cota.status NOT IN ('pendente', 'confirmada', 'recusada') THEN
        RAISE EXCEPTION 'Esta oferta não pode mais ser respondida';
    END IF;

    UPDATE public.cotas_produtores SET status = v_status WHERE id = p_cota_id;
    SELECT nome INTO v_org FROM public.organizacoes WHERE id = v_demanda.cooperativa_id;

    PERFORM public.agendar_aviso(v_cota.user_id,
        CASE WHEN p_aceitar THEN '🤝 *Oferta aceita*' ELSE 'ℹ️ *Oferta não aceita*' END
        || E'\n\n' || v_org || CASE WHEN p_aceitar THEN ' aceitou' ELSE ' não vai ficar com' END || ' a sua oferta de '
        || public.quantidade_texto(v_cota.quantidade_assumida, v_demanda.unidade) || ' de ' || lower(v_demanda.cultura)
        || ' para *' || v_demanda.titulo || '*.'
        || CASE WHEN p_aceitar THEN E'\n\nEntrega até ' || to_char(v_demanda.data_entrega, 'DD/MM/YYYY') || '.' ELSE '' END);
    RETURN v_status;
END;
$$;
REVOKE ALL ON FUNCTION public.responder_oferta(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.responder_oferta(uuid, boolean) TO authenticated;

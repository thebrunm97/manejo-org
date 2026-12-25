-- Encerrar a demanda (coordenação) e retirar a oferta (produtor).
--
-- Antes, a demanda só saía do mural quando o prazo passava, e a oferta enviada
-- só podia ser corrigida: quem desistia ficava com ela pendente.

-- A capacidade só interessa quando a quantidade muda. Conferida em toda mudança
-- de status, ela impedia recusar ou retirar a oferta de quem diminuiu a área.
DROP TRIGGER IF EXISTS trigger_check_capacidade_cota ON public.cotas_produtores;
CREATE TRIGGER trigger_check_capacidade_cota
    BEFORE INSERT OR UPDATE OF quantidade_assumida ON public.cotas_produtores
    FOR EACH ROW EXECUTE FUNCTION public.check_capacidade_cota();

-- Para de receber ofertas. As aceitas continuam valendo; as sem resposta são
-- recusadas, com um aviso por produtor. Devolve quantos produtores foram avisados.
CREATE FUNCTION public.encerrar_demanda(p_demanda_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_demanda  public.demandas_coletivas;
    v_org      text;
    v_oferta   record;
    v_avisados integer := 0;
BEGIN
    SELECT * INTO v_demanda FROM public.demandas_coletivas WHERE id = p_demanda_id;
    IF NOT coalesce(public.is_gestor_organizacao(v_demanda.cooperativa_id), false) THEN
        RAISE EXCEPTION 'Só a coordenação da cooperativa pode encerrar demandas' USING ERRCODE = '42501';
    END IF;
    SELECT nome INTO v_org FROM public.organizacoes WHERE id = v_demanda.cooperativa_id;

    -- As ofertas antes da demanda, na mesma ordem de responder_oferta.
    FOR v_oferta IN
        WITH recusadas AS (
            UPDATE public.cotas_produtores SET status = 'recusada'
             WHERE demanda_id = p_demanda_id AND status = 'pendente'
            RETURNING user_id, quantidade_assumida)
        SELECT user_id, sum(quantidade_assumida) AS quantidade FROM recusadas GROUP BY user_id
    LOOP
        PERFORM public.agendar_aviso(v_oferta.user_id,
            E'ℹ️ *Demanda encerrada*\n\n' || v_org || ' encerrou *' || v_demanda.titulo || '* e não vai ficar com a sua oferta de '
            || public.quantidade_texto(v_oferta.quantidade, v_demanda.unidade) || ' de ' || lower(v_demanda.cultura) || '.');
        v_avisados := v_avisados + 1;
    END LOOP;

    UPDATE public.demandas_coletivas SET status = 'fechada'
     WHERE id = p_demanda_id AND status IN ('aberta', 'em_captacao');
    RETURN v_avisados;
END;
$$;
REVOKE ALL ON FUNCTION public.encerrar_demanda(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.encerrar_demanda(uuid) TO authenticated;

-- O produtor desiste enquanto a cooperativa não respondeu. Pode ofertar de novo.
CREATE FUNCTION public.retirar_oferta(p_demanda_id uuid, p_propriedade_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cota public.cotas_produtores;
BEGIN
    SELECT c.* INTO v_cota
      FROM public.cotas_produtores c
      JOIN public.propriedades p ON p.id = c.propriedade_id
     WHERE c.demanda_id = p_demanda_id AND c.propriedade_id = p_propriedade_id AND p.user_id = auth.uid()
       FOR UPDATE OF c;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Oferta não encontrada' USING ERRCODE = '42501';
    END IF;
    IF v_cota.status IN ('confirmada', 'entregue_parcial', 'entregue_total') THEN
        RAISE EXCEPTION 'OFERTA_ACEITA: A cooperativa já aceitou a sua oferta. Para desistir, fale com ela.';
    END IF;

    UPDATE public.cotas_produtores SET status = 'cancelada' WHERE id = v_cota.id AND status = 'pendente';
END;
$$;
REVOKE ALL ON FUNCTION public.retirar_oferta(uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retirar_oferta(uuid, bigint) TO authenticated;

-- Lembretes pedidos pelo produtor no WhatsApp ("me lembra sexta de aplicar a
-- calda"). Substitui a rotina diária que lia uma tabela "cronograma" que nunca
-- existiu e falhava todo dia com 404.
--
-- O bot (service_role) grava, lista e cancela; o produtor só lê os próprios,
-- pelo app. O envio sai de reservar_lembretes, chamada a cada minuto.

CREATE TABLE IF NOT EXISTS public.lembretes (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    telefone     text NOT NULL,
    texto        text NOT NULL CHECK (length(trim(texto)) BETWEEN 1 AND 300),
    quando       timestamptz NOT NULL,
    status       text NOT NULL DEFAULT 'pendente'
                 CHECK (status IN ('pendente', 'enviando', 'enviado', 'cancelado', 'expirado')),
    -- Próxima tentativa: começa igual a "quando" e avança se o envio falhar.
    tentar_em    timestamptz NOT NULL,
    reservado_em timestamptz,
    enviado_em   timestamptz,
    criado_em    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lembretes_a_enviar_idx ON public.lembretes (tentar_em)
    WHERE status IN ('pendente', 'enviando');
CREATE INDEX IF NOT EXISTS lembretes_user_id_idx ON public.lembretes (user_id, quando);
-- Pedir duas vezes a mesma coisa (reenvio, ou a IA chamando a ferramenta de
-- novo) não gera dois avisos.
CREATE UNIQUE INDEX IF NOT EXISTS lembretes_sem_repeticao_idx
    ON public.lembretes (user_id, quando, lower(texto)) WHERE status = 'pendente';

COMMENT ON TABLE public.lembretes IS
    'Lembretes pedidos pelo produtor no WhatsApp. Gravação só pelo bot (service_role).';

ALTER TABLE public.lembretes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lembretes FROM anon, authenticated;
GRANT SELECT ON public.lembretes TO authenticated;
GRANT ALL ON public.lembretes TO service_role;

DROP POLICY IF EXISTS lembretes_select ON public.lembretes;
CREATE POLICY lembretes_select ON public.lembretes
    FOR SELECT TO authenticated
    USING (user_id = auth.uid());

-- Reserva e devolve os lembretes que já venceram. A reserva é atômica: duas
-- instâncias do bot (durante um deploy) não enviam o mesmo lembrete.
--   * Reservado há mais de 10 min e não confirmado: o bot caiu no meio do
--     envio; volta a ser tentado.
--   * Vencido há mais de 24 h: expira. Um "hoje tem que irrigar" de anteontem
--     atrapalha mais do que ajuda.
CREATE OR REPLACE FUNCTION public.reservar_lembretes(p_limite integer DEFAULT 50)
RETURNS TABLE (id uuid, telefone text, texto text, quando timestamptz)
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
    RETURNING l.id, l.telefone, l.texto, l.quando;
END;
$$;

REVOKE ALL ON FUNCTION public.reservar_lembretes(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reservar_lembretes(integer) TO service_role;

-- Resumo da semana no WhatsApp: todo sábado às 8h de quem recebe, só para quem pediu.
-- Usa a fila dos lembretes, que já reserva sem repetir e tenta de novo se falhar.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS resumo_semanal boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.profiles.resumo_semanal IS 'A pessoa pediu o resumo do caderno todo sábado no WhatsApp. Gravação pelo bot.';

ALTER TABLE public.lembretes DROP CONSTRAINT IF EXISTS lembretes_tipo_check;
ALTER TABLE public.lembretes ADD CONSTRAINT lembretes_tipo_check CHECK (tipo IN ('lembrete', 'aviso', 'resumo'));
ALTER TABLE public.lembretes DROP CONSTRAINT IF EXISTS lembretes_texto_check;
ALTER TABLE public.lembretes ADD CONSTRAINT lembretes_texto_check
    CHECK (length(trim(texto)) BETWEEN 1 AND CASE tipo WHEN 'lembrete' THEN 300 ELSE 1500 END);

-- Um por pessoa e por sábado, qualquer que seja o status.
CREATE UNIQUE INDEX IF NOT EXISTS lembretes_um_resumo_por_semana_idx
    ON public.lembretes (user_id, quando) WHERE tipo = 'resumo';

-- Quem deve receber agora. Passou das 20h de sábado sem sair (bot parado), só na
-- outra semana. p_agora existe para o teste.
CREATE OR REPLACE FUNCTION public.resumos_a_preparar(p_agora timestamptz DEFAULT now())
RETURNS TABLE (user_id uuid, telefone text, quando timestamptz)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    SELECT p.id, p.telefone, q.quando
    FROM public.profiles p
    CROSS JOIN LATERAL (SELECT CASE WHEN regexp_replace(p.telefone, '\D', '', 'g') LIKE '258%'
                                    THEN 'Africa/Maputo' ELSE 'America/Sao_Paulo' END AS nome) fuso
    CROSS JOIN LATERAL (SELECT p_agora AT TIME ZONE fuso.nome AS hora) aqui
    CROSS JOIN LATERAL (SELECT (date_trunc('day', aqui.hora) + interval '8 hours') AT TIME ZONE fuso.nome AS quando) q
    WHERE p.resumo_semanal
      AND coalesce(p.telefone, '') <> ''
      AND extract(isodow FROM aqui.hora) = 6
      AND extract(hour FROM aqui.hora) BETWEEN 8 AND 19
      AND NOT EXISTS (SELECT 1 FROM public.lembretes l
                      WHERE l.user_id = p.id AND l.tipo = 'resumo' AND l.quando = q.quando);
$$;
REVOKE ALL ON FUNCTION public.resumos_a_preparar(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resumos_a_preparar(timestamptz) TO service_role;

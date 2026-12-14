-- Fecha o vazamento das views da fila (auditoria de 2026-12-10, item B1).
--
-- message_queue_dead_letter e message_queue_monitor eram views comuns, ou seja,
-- rodavam com os privilégios do DONO (postgres) e ignoravam o RLS de
-- message_queue. Com SELECT concedido a anon, qualquer pessoa com a anon key —
-- que é pública, vai no bundle do frontend — lia from_phone e o trecho da
-- mensagem (message_preview) de cada job com falha.
--
-- Correção:
--   1. security_invoker = true: as views passam a respeitar o RLS de quem
--      consulta, como uma consulta direta a message_queue.
--   2. Revoga anon das duas views (nenhum uso anônimo legítimo).
--   3. message_queue tinha RLS sem nenhuma policy, então só o service_role
--      (bot) a lia. O painel admin (QueueDashboardTab) depende da view monitor
--      e de SELECT direto na tabela — que já voltava vazio. Adiciona leitura
--      apenas para admins, via is_admin(), o mesmo critério usado no caderno.
--
-- As duas views foram criadas fora de supabase/migrations
-- (pmo-bot-go/migrations/004_message_queue.sql). Sem o CREATE abaixo, o banco
-- montado só com as migrations (shadow do `db diff` no deploy) não as tem e o
-- ALTER falha. A definição é a de produção; em produção o CREATE OR REPLACE
-- não muda nada.

CREATE OR REPLACE VIEW public.message_queue_dead_letter AS
SELECT id,
    msg_id,
    from_phone,
    status,
    attempt_count,
    max_attempts,
    error_msg,
    created_at,
    processed_at,
    EXTRACT(epoch FROM processed_at - created_at)::integer AS processing_seconds,
    raw_payload ->> 'Body'::text AS message_preview
FROM public.message_queue
WHERE status = 'failed'::text
ORDER BY created_at DESC;

CREATE OR REPLACE VIEW public.message_queue_monitor AS
SELECT status,
    count(*) AS total,
    avg(attempt_count)::numeric(4,1) AS avg_attempts,
    min(created_at) AS oldest_job,
    max(created_at) AS newest_job
FROM public.message_queue
WHERE created_at > (now() - '24:00:00'::interval)
GROUP BY status
ORDER BY status;

ALTER VIEW public.message_queue_dead_letter SET (security_invoker = true);
ALTER VIEW public.message_queue_monitor SET (security_invoker = true);

REVOKE ALL ON public.message_queue_dead_letter FROM anon;
REVOKE ALL ON public.message_queue_monitor FROM anon;

-- authenticated mantém só SELECT (o RLS decide as linhas); os demais
-- privilégios de view não têm uso.
REVOKE ALL ON public.message_queue_dead_letter FROM authenticated;
REVOKE ALL ON public.message_queue_monitor FROM authenticated;
GRANT SELECT ON public.message_queue_dead_letter TO authenticated;
GRANT SELECT ON public.message_queue_monitor TO authenticated;

DROP POLICY IF EXISTS "Admins leem a fila" ON public.message_queue;
CREATE POLICY "Admins leem a fila"
  ON public.message_queue
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

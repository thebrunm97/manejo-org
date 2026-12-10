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

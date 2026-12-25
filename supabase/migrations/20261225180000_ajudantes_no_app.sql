-- ADR-012, etapa 4: o dono vê e remove ajudantes pelo app.
--
-- As regras continuam nas funções do bot (20261221090000), que seguem fechadas
-- ao app: elas recebem o id de quem pede. Aqui, quem pede é sempre auth.uid().

-- Pessoas de uma propriedade, só para o dono dela. Traz também quem já saiu: o
-- caderno precisa do nome de quem registrou. O telefone sai só com o final.
-- situacao: ativo | saiu | convidado
CREATE OR REPLACE FUNCTION public.pessoas_da_propriedade(p_propriedade_id bigint)
RETURNS TABLE (id uuid, user_id uuid, nome text, telefone_final text, situacao text, desde timestamptz, ate timestamptz)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
    WITH minha AS (
        SELECT p.id FROM public.propriedades p WHERE p.id = p_propriedade_id AND p.user_id = auth.uid()
    )
    SELECT m.id, m.user_id, NULLIF(trim(pr.nome), ''), right(regexp_replace(pr.telefone, '\D', '', 'g'), 4),
           CASE WHEN m.removido_em IS NULL THEN 'ativo' ELSE 'saiu' END, m.criado_em, m.removido_em
      FROM public.propriedade_membros m
      JOIN minha ON minha.id = m.propriedade_id
      LEFT JOIN public.profiles pr ON pr.id = m.user_id
    UNION ALL
    SELECT c.id, NULL, c.nome_informado, right(c.telefone, 4), 'convidado', c.criado_em, c.expira_em
      FROM public.propriedade_convites c
      JOIN minha ON minha.id = c.propriedade_id
     WHERE c.status = 'pendente' AND c.expira_em > now()
     ORDER BY 6;
$$;

-- status: removido | nao_encontrado. A pessoa removida é avisada no WhatsApp.
CREATE OR REPLACE FUNCTION public.remover_ajudante_app(p_membro uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$ SELECT public.remover_ajudante(p_membro, auth.uid()); $$;

-- status: cancelado | nao_encontrado
CREATE OR REPLACE FUNCTION public.cancelar_convite_app(p_convite uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$ SELECT public.cancelar_convite(p_convite, auth.uid()); $$;

REVOKE ALL ON FUNCTION public.pessoas_da_propriedade(bigint), public.remover_ajudante_app(uuid), public.cancelar_convite_app(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.pessoas_da_propriedade(bigint), public.remover_ajudante_app(uuid), public.cancelar_convite_app(uuid) TO authenticated;

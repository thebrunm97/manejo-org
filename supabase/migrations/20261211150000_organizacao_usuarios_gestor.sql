-- Auditoria do piloto pago, B4: coordenação da organização sem precisar de
-- propriedade, e rotina de admin para montar a organização do piloto.
--
-- Primeira fatia da peça 1 do ADR-010 ("membresia é da pessoa, não da
-- propriedade"). Até aqui, só era gestor quem tinha uma propriedade própria
-- marcada 'gestor' em organizacao_membros: a coordenação de uma OPAC/OCS, que
-- não tem sítio, não tinha como entrar no painel nem exportar os dados.
--
-- 1. organizacao_usuarios (organizacao_id, user_id, papel): vínculo da pessoa.
--    Só 'gestor' por ora. Escrita só pela rotina de admin abaixo.
-- 2. is_gestor_organizacao(org): admin, gestor por usuário ou o gestor legado
--    por propriedade. Usado no painel, na exportação, no RLS e no frontend.
-- 3. get_coop_dashboard_stats e rpc_exportar_organizacao passam a usar o
--    helper. O corpo do dashboard é cópia exata do que está em produção
--    (2026-12-11; o do repositório estava desatualizado, sem area_por_cultura),
--    trocando só a checagem de acesso e fixando search_path.
-- 4. RLS: o gestor vê a organização e os vínculos dela.
-- 5. rpc_admin_configurar_organizacao: monta a organização do piloto a partir
--    de telefones dos produtores e e-mails da coordenação. Idempotente, com
--    modo de simulação (p_aplicar = false, o padrão). Só service_role/SQL.

-- ── 1) Vínculo pessoa ↔ organização ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.organizacao_usuarios (
    organizacao_id bigint NOT NULL REFERENCES public.organizacoes(id) ON DELETE CASCADE,
    user_id        uuid   NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    papel          text   NOT NULL DEFAULT 'gestor' CHECK (papel IN ('gestor')),
    criado_por     uuid   REFERENCES auth.users(id),
    criado_em      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organizacao_id, user_id)
);

CREATE INDEX IF NOT EXISTS organizacao_usuarios_user_id_idx ON public.organizacao_usuarios (user_id);

COMMENT ON TABLE public.organizacao_usuarios IS
    'ADR-010 peça 1: vínculo da PESSOA com a organização (coordenação de OPAC/OCS/cooperativa), sem exigir propriedade. Escrita só via rpc_admin_configurar_organizacao.';

ALTER TABLE public.organizacao_usuarios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.organizacao_usuarios FROM anon, authenticated;
GRANT SELECT ON public.organizacao_usuarios TO authenticated;

DROP POLICY IF EXISTS organizacao_usuarios_select ON public.organizacao_usuarios;
CREATE POLICY organizacao_usuarios_select ON public.organizacao_usuarios
    FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.is_admin());

-- ── 2) Quem é gestor da organização ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.is_gestor_organizacao(p_organizacao_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT auth.uid() IS NOT NULL AND (
        EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
        OR EXISTS (
            SELECT 1 FROM public.organizacao_usuarios
            WHERE organizacao_id = p_organizacao_id AND user_id = auth.uid() AND papel = 'gestor'
        )
        OR EXISTS (
            SELECT 1
            FROM public.organizacao_membros om
            JOIN public.propriedades p ON p.id = om.propriedade_id
            WHERE om.organizacao_id = p_organizacao_id AND om.role = 'gestor' AND p.user_id = auth.uid()
        )
    );
$$;

REVOKE ALL ON FUNCTION public.is_gestor_organizacao(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_gestor_organizacao(bigint) TO authenticated, service_role;

-- ── 3a) Dashboard: corpo de produção, ACL pelo helper ───────────────────────
CREATE OR REPLACE FUNCTION public.get_coop_dashboard_stats(p_organizacao_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_total_membros BIGINT;
  v_area_total NUMERIC;
  v_producao_recente JSONB;
  v_area_por_cultura JSONB;
BEGIN
  -- 1. ACL Check
  IF NOT public.is_gestor_organizacao(p_organizacao_id) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  -- 2. Stats Calculation

  -- Total Members
  SELECT COUNT(DISTINCT propriedade_id)
  FROM organizacao_membros
  WHERE organizacao_id = p_organizacao_id
  INTO v_total_membros;

  -- Total Area (Hectares)
  SELECT COALESCE(SUM(p.area_total_ha), 0)
  FROM organizacao_membros om
  JOIN propriedades p ON om.propriedade_id = p.id
  WHERE om.organizacao_id = p_organizacao_id
  INTO v_area_total;

  -- Area per Crop (Robust Hybrid Logic)
  SELECT COALESCE(jsonb_agg(sub), '[]'::jsonb)
  FROM (
    WITH raw_pmo_data AS (
      SELECT
        UPPER(pc.produto) as cultura,
        CASE
          -- Caso 1: Link formal com canteiro (UUID)
          WHEN c.id IS NOT NULL THEN c.area_total_m2
          -- Caso 2: Tentar parsear a string de area_plantada
          WHEN pc.area_plantada ~* '^[0-9]+([,\.][0-9]+)?\s*(ha|hectare)' THEN
            (replace(regexp_replace(pc.area_plantada, '[^0-9\.,]', '', 'g'), ',', '.'))::numeric * 10000.0
          WHEN pc.area_plantada ~* '^[0-9]+([,\.][0-9]+)?\s*(m|mt|m2|m²)' THEN
            (replace(regexp_replace(pc.area_plantada, '[^0-9\.,]', '', 'g'), ',', '.'))::numeric
          -- Caso 3: Fallback para área proporcional se nada mais existir?
          -- Vamos deixar como 0 se não conseguirmos determinar para ser conservador
          ELSE 0
        END as area_m2
      FROM pmo_culturas pc
      JOIN pmos pm ON pc.pmo_id = pm.id
      JOIN organizacao_membros om ON pm.propriedade_id = om.propriedade_id
      LEFT JOIN canteiros c ON (NULLIF(pc.localizacao->'descricao'->>'canteiro_id', ''))::uuid = c.id
      WHERE om.organizacao_id = p_organizacao_id
        AND pc.produto IS NOT NULL
        AND pc.produto != ''
    )
    SELECT
      cultura,
      COALESCE(SUM(area_m2), 0) / 10000.0 as area
    FROM raw_pmo_data
    GROUP BY cultura
    HAVING SUM(area_m2) > 0
    ORDER BY area DESC
  ) sub
  INTO v_area_por_cultura;

  -- Recent Harvests
  SELECT COALESCE(jsonb_agg(sub), '[]'::jsonb)
  FROM (
    SELECT
      cc.id,
      cc.data_registro,
      cc.produto,
      cc.quantidade_valor,
      cc.quantidade_unidade,
      p.nome as propriedade_nome
    FROM caderno_campo cc
    JOIN organizacao_membros om ON cc.propriedade_id = om.propriedade_id
    JOIN propriedades p ON cc.propriedade_id = p.id
    WHERE om.organizacao_id = p_organizacao_id
      AND (cc.tipo_atividade ILIKE 'COLHEITA%')
    ORDER BY cc.data_registro DESC
    LIMIT 10
  ) sub
  INTO v_producao_recente;

  RETURN jsonb_build_object(
    'total_membros', v_total_membros,
    'area_total_vinculada', v_area_total,
    'area_por_cultura', v_area_por_cultura,
    'producao_recente', v_producao_recente,
    'last_updated', now()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_coop_dashboard_stats(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_coop_dashboard_stats(bigint) TO authenticated, service_role;

-- ── 3b) Exportação: mesma ACL ───────────────────────────────────────────────
-- Só a checagem de acesso muda em relação a 20261211120000; o resto é igual.
DO $do$
DECLARE
    v_def text := pg_get_functiondef('public.rpc_exportar_organizacao(bigint)'::regprocedure);
    v_novo text;
BEGIN
    v_novo := regexp_replace(
        v_def,
        'IF NOT EXISTS \(\s*SELECT 1\s*FROM public\.organizacao_membros om.*?USING ERRCODE = ''42501'';\s*END IF;',
        E'IF NOT public.is_gestor_organizacao(p_organizacao_id) THEN\n        RAISE EXCEPTION ''Acesso negado: apenas gestores da organização podem exportar os dados.''\n            USING ERRCODE = ''42501'';\n    END IF;',
        's'
    );
    IF v_novo = v_def THEN
        RAISE EXCEPTION 'rpc_exportar_organizacao: bloco de ACL não encontrado; ajuste esta migration';
    END IF;
    EXECUTE v_novo;
END
$do$;

-- ── 4) RLS: o gestor enxerga a organização e os vínculos dela ───────────────
DROP POLICY IF EXISTS "Membros podem ver sua organizacao" ON public.organizacoes;
CREATE POLICY "Membros podem ver sua organizacao" ON public.organizacoes
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.organizacao_membros
            WHERE organizacao_id = organizacoes.id
              AND propriedade_id IN (SELECT id FROM public.propriedades WHERE user_id = auth.uid())
        )
        OR EXISTS (
            SELECT 1 FROM public.organizacao_usuarios
            WHERE organizacao_id = organizacoes.id AND user_id = auth.uid()
        )
        OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
    );

DROP POLICY IF EXISTS organizacao_membros_select_policy ON public.organizacao_membros;
CREATE POLICY organizacao_membros_select_policy ON public.organizacao_membros
    FOR SELECT TO authenticated
    USING (
        propriedade_id IN (SELECT id FROM public.propriedades WHERE user_id = auth.uid())
        OR public.is_gestor_organizacao(organizacao_id)
    );

-- ── 5) Rotina de admin: montar a organização do piloto ──────────────────────
-- Uso (SQL editor ou MCP, como service_role/postgres):
--   select public.rpc_admin_configurar_organizacao(
--       p_nome => 'OPAC Exemplo', p_tipo => 'spg', p_slug => 'opac-exemplo',
--       p_telefones_produtores => array['5531999990000', ...],
--       p_emails_gestores => array['coordenacao@exemplo.org']);      -- simula
--   ... mesma chamada com p_aplicar => true                          -- grava
--
-- Pode rodar de novo quantas vezes quiser: quem já está vinculado fica como
-- está, e produtores que se cadastrarem depois entram na próxima execução.
-- Nunca desvincula nem rebaixa plano.
CREATE OR REPLACE FUNCTION public.rpc_admin_configurar_organizacao(
    p_nome text,
    p_tipo text,
    p_slug text,
    p_cnpj text DEFAULT NULL,
    p_telefones_produtores text[] DEFAULT '{}',
    p_emails_gestores text[] DEFAULT '{}',
    p_marcar_pro boolean DEFAULT true,
    p_aplicar boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_org public.organizacoes%ROWTYPE;
    v_org_criada boolean := false;
    v_tel text;
    v_email text;
    v_norm text;
    v_perfis uuid[];
    v_perfil public.profiles%ROWTYPE;
    v_prop_id bigint;
    v_qtd_props int;
    v_status text;
    v_produtores jsonb := '[]'::jsonb;
    v_gestores jsonb := '[]'::jsonb;
    v_user_id uuid;
    v_vistos text[] := '{}';
BEGIN
    IF p_slug IS NULL OR p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' THEN
        RAISE EXCEPTION 'Slug inválido: use letras minúsculas, números e hífens (ex.: opac-serra-verde).';
    END IF;

    -- Organização: reaproveita pelo slug; cria se não existir.
    SELECT * INTO v_org FROM public.organizacoes WHERE slug = p_slug;
    IF NOT FOUND THEN
        IF p_aplicar THEN
            INSERT INTO public.organizacoes (nome, tipo, cnpj, slug)
            VALUES (p_nome, p_tipo, NULLIF(p_cnpj, ''), p_slug)
            RETURNING * INTO v_org;
        ELSE
            -- Valida o tipo também na simulação.
            IF p_tipo IS NULL OR p_tipo NOT IN ('cooperativa', 'associacao', 'spg', 'grupo_informal') THEN
                RAISE EXCEPTION 'Tipo inválido: %. Use cooperativa, associacao, spg ou grupo_informal.', p_tipo;
            END IF;
        END IF;
        v_org_criada := true;
    END IF;

    -- Produtores: telefone → perfil → propriedade.
    FOREACH v_tel IN ARRAY COALESCE(p_telefones_produtores, '{}') LOOP
        v_norm := public.normalize_phone(v_tel);
        v_perfil := NULL;
        v_prop_id := NULL;

        IF v_norm IS NULL OR length(v_norm) < 8 THEN
            v_status := 'telefone_invalido';
        ELSIF v_norm = ANY (v_vistos) THEN
            v_status := 'repetido_na_lista';
        ELSE
            v_vistos := v_vistos || v_norm;
            SELECT array_agg(id) INTO v_perfis FROM public.profiles WHERE public.normalize_phone(telefone) = v_norm;

            IF v_perfis IS NULL THEN
                v_status := 'sem_cadastro';
            ELSIF array_length(v_perfis, 1) > 1 THEN
                v_status := 'telefone_em_varios_perfis';
            ELSE
                SELECT * INTO v_perfil FROM public.profiles WHERE id = v_perfis[1];
                SELECT count(*) INTO v_qtd_props FROM public.propriedades WHERE user_id = v_perfil.id;

                IF v_perfil.propriedade_ativa_id IS NOT NULL AND EXISTS (
                    SELECT 1 FROM public.propriedades WHERE id = v_perfil.propriedade_ativa_id AND user_id = v_perfil.id
                ) THEN
                    v_prop_id := v_perfil.propriedade_ativa_id;
                ELSIF v_qtd_props = 1 THEN
                    SELECT id INTO v_prop_id FROM public.propriedades WHERE user_id = v_perfil.id;
                END IF;

                IF v_qtd_props = 0 THEN
                    v_status := 'sem_propriedade';
                ELSIF v_prop_id IS NULL THEN
                    v_status := 'propriedade_ambigua';
                ELSIF EXISTS (
                    SELECT 1 FROM public.organizacao_membros
                    WHERE organizacao_id = v_org.id AND propriedade_id = v_prop_id
                ) THEN
                    v_status := 'ja_vinculado';
                ELSIF p_aplicar THEN
                    INSERT INTO public.organizacao_membros (organizacao_id, propriedade_id, role, data_filiacao)
                    VALUES (v_org.id, v_prop_id, 'membro', CURRENT_DATE);
                    v_status := 'vinculado';
                ELSE
                    v_status := 'seria_vinculado';
                END IF;

                IF p_marcar_pro AND p_aplicar AND v_prop_id IS NOT NULL
                   AND COALESCE(v_perfil.plan_tier, 'free') NOT IN ('pro', 'premium') THEN
                    UPDATE public.profiles SET plan_tier = 'pro' WHERE id = v_perfil.id;
                END IF;
            END IF;
        END IF;

        v_produtores := v_produtores || jsonb_build_object(
            'telefone', '…' || right(regexp_replace(COALESCE(v_tel, ''), '\D', '', 'g'), 4),
            'status', v_status,
            'nome', v_perfil.nome,
            'propriedade_id', v_prop_id,
            'plano', CASE
                WHEN v_prop_id IS NULL THEN v_perfil.plan_tier
                WHEN p_marcar_pro AND COALESCE(v_perfil.plan_tier, 'free') NOT IN ('pro', 'premium') THEN 'pro'
                ELSE v_perfil.plan_tier
            END
        );
    END LOOP;

    -- Coordenação: e-mail da conta web → organizacao_usuarios.
    FOREACH v_email IN ARRAY COALESCE(p_emails_gestores, '{}') LOOP
        SELECT id INTO v_user_id FROM auth.users WHERE lower(email) = lower(trim(v_email)) LIMIT 1;
        IF v_user_id IS NULL THEN
            v_status := 'conta_nao_encontrada';
        ELSIF EXISTS (SELECT 1 FROM public.organizacao_usuarios WHERE organizacao_id = v_org.id AND user_id = v_user_id) THEN
            v_status := 'ja_gestor';
        ELSIF p_aplicar THEN
            INSERT INTO public.organizacao_usuarios (organizacao_id, user_id, papel, criado_por)
            VALUES (v_org.id, v_user_id, 'gestor', auth.uid());
            v_status := 'gestor_adicionado';
        ELSE
            v_status := 'seria_gestor';
        END IF;
        v_gestores := v_gestores || jsonb_build_object('email', v_email, 'status', v_status);
    END LOOP;

    RETURN jsonb_build_object(
        'aplicado', p_aplicar,
        'organizacao', jsonb_build_object(
            'id', v_org.id, 'nome', COALESCE(v_org.nome, p_nome), 'slug', p_slug,
            'criada_agora', v_org_criada
        ),
        'resumo', (
            SELECT jsonb_object_agg(s, n) FROM (
                SELECT e->>'status' s, count(*) n FROM jsonb_array_elements(v_produtores) e GROUP BY 1
            ) x
        ),
        'produtores', v_produtores,
        'gestores', v_gestores
    );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_configurar_organizacao(text, text, text, text, text[], text[], boolean, boolean)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_configurar_organizacao(text, text, text, text, text[], text[], boolean, boolean)
    TO service_role;

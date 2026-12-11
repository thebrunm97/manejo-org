-- Auditoria do piloto pago, B3: exportação consolidada por organização.
--
-- Devolve num único JSONB os dados de todas as propriedades vinculadas a uma
-- organização (OPAC/OCS/cooperativa): propriedades, PMOs (com o form_data
-- completo), talhões, insumos declarados no PMO, manejos do PMO e o caderno
-- de campo inteiro. O frontend transforma isso em dados.json + CSVs.
--
-- Acesso: o mesmo do get_coop_dashboard_stats. Só quem tem uma propriedade
-- vinculada como 'gestor' na organização, ou admin da plataforma.
--
-- O que pertence à organização:
--   * propriedades: as de organizacao_membros;
--   * PMOs: os com propriedade_id de uma delas. Também os PMOs legados com
--     propriedade_id NULL (a maioria em produção, até 2026-08) cujo dono tem
--     exatamente UMA propriedade. Se ele tiver mais de uma, não há como saber
--     de qual é o PMO, e o PMO fica de fora para não vazar dados de uma
--     propriedade que não está na organização;
--   * caderno_campo: registros desses PMOs ou dessas propriedades;
--   * talhões, pmo_insumos, pmo_manejo: pelos PMOs/propriedades acima.
--
-- O caderno vai inteiro, inclusive registros marcados CANCELADO: é documento
-- de conformidade, e quem audita precisa ver o que foi cancelado. Ficam de
-- fora só campos internos (audio_url, raw_payload_id, idempotency_key) e o
-- telefone do produtor (LGPD: a coordenação não precisa dele para auditar).

CREATE OR REPLACE FUNCTION public.rpc_exportar_organizacao(p_organizacao_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid uuid := auth.uid();
    v_org public.organizacoes%ROWTYPE;
    v_resultado jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Acesso negado: login obrigatório.' USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.organizacao_membros om
        JOIN public.propriedades p ON p.id = om.propriedade_id
        WHERE om.organizacao_id = p_organizacao_id
          AND om.role = 'gestor'
          AND p.user_id = v_uid
    ) AND NOT EXISTS (
        SELECT 1 FROM public.profiles WHERE id = v_uid AND role = 'admin'
    ) THEN
        RAISE EXCEPTION 'Acesso negado: apenas gestores da organização podem exportar os dados.'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_org FROM public.organizacoes WHERE id = p_organizacao_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Organização % não encontrada.', p_organizacao_id USING ERRCODE = 'P0002';
    END IF;

    WITH props AS (
        SELECT p.*, om.role AS papel_na_organizacao, om.data_filiacao
        FROM public.organizacao_membros om
        JOIN public.propriedades p ON p.id = om.propriedade_id
        WHERE om.organizacao_id = p_organizacao_id
    ),
    -- Donos com uma única propriedade: só para eles o PMO sem propriedade_id
    -- pode ser atribuído sem ambiguidade.
    dono_unico AS (
        SELECT pr.user_id, min(pr.id) AS propriedade_id
        FROM public.propriedades pr
        WHERE pr.user_id IN (SELECT user_id FROM props)
        GROUP BY pr.user_id
        HAVING count(*) = 1
    ),
    pmos_org AS (
        SELECT pm.*, COALESCE(pm.propriedade_id, du.propriedade_id) AS propriedade_atribuida
        FROM public.pmos pm
        LEFT JOIN dono_unico du ON du.user_id = pm.user_id AND pm.propriedade_id IS NULL
        WHERE pm.propriedade_id IN (SELECT id FROM props)
           OR (pm.propriedade_id IS NULL AND du.propriedade_id IN (SELECT id FROM props))
    ),
    cc_org AS (
        SELECT cc.*,
               COALESCE(cc.propriedade_id, po.propriedade_atribuida) AS propriedade_atribuida
        FROM public.caderno_campo cc
        LEFT JOIN pmos_org po ON po.id = cc.pmo_id
        WHERE cc.pmo_id IN (SELECT id FROM pmos_org)
           OR cc.propriedade_id IN (SELECT id FROM props)
    ),
    talhoes_org AS (
        SELECT t.*,
               COALESCE(t.propriedade_id, po.propriedade_atribuida) AS propriedade_atribuida
        FROM public.talhoes t
        LEFT JOIN pmos_org po ON po.id = t.pmo_id
        WHERE t.pmo_id IN (SELECT id FROM pmos_org)
           OR t.propriedade_id IN (SELECT id FROM props)
    )
    SELECT jsonb_build_object(
        'formato', 'manejo-org/exportacao-organizacao',
        'versao', 1,
        'gerado_em', now(),
        'organizacao', jsonb_build_object(
            'id', v_org.id,
            'nome', v_org.nome,
            'cnpj', v_org.cnpj,
            'tipo', v_org.tipo,
            'slug', v_org.slug
        ),
        'propriedades', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', p.id,
                'nome', p.nome,
                'produtor', pf.nome,
                'papel_na_organizacao', p.papel_na_organizacao,
                'data_filiacao', p.data_filiacao,
                'area_total_ha', p.area_total_ha,
                'cidade', p.cidade,
                'uf', p.uf,
                'pais', p.pais,
                'modalidade_predominante', p.modalidade_predominante,
                'tem_producao_paralela', p.tem_producao_paralela,
                'car', p.car,
                'inscricao_estadual', p.inscricao_estadual,
                'matricula', p.matricula,
                'endereco_cadastral', p.endereco_cadastral,
                'latitude', p.latitude,
                'longitude', p.longitude,
                'criado_em', p.created_at
            ) ORDER BY p.nome, p.id)
            FROM props p
            LEFT JOIN public.profiles pf ON pf.id = p.user_id
        ), '[]'::jsonb),
        'pmos', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', po.id,
                'propriedade_id', po.propriedade_atribuida,
                'nome_identificador', po.nome_identificador,
                'status', po.status,
                'versao', po.version,
                'criado_em', po.created_at,
                'form_data', po.form_data
            ) ORDER BY po.propriedade_atribuida, po.id)
            FROM pmos_org po
        ), '[]'::jsonb),
        'talhoes', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', t.id,
                'propriedade_id', t.propriedade_atribuida,
                'pmo_id', t.pmo_id,
                'nome', t.nome,
                'tipo', t.tipo,
                'cultura', t.cultura,
                'area_ha', t.area_ha,
                'area_total_m2', t.area_total_m2,
                'modalidade_producao', t.modalidade_producao,
                'status_certificacao', t.status_certificacao,
                'ativo', t.active,
                'ph_agua', t.ph_agua,
                'ph_solo', t.ph_solo,
                'materia_organica', t.materia_organica,
                'fosforo', t.fosforo,
                'potassio', t.potassio,
                'v_percent', t.v_percent,
                'teor_argila', t.teor_argila,
                'silte', t.silte,
                'areia', t.areia,
                'geometry', t.geometry,
                'criado_em', t.created_at
            ) ORDER BY t.propriedade_atribuida, t.nome, t.id)
            FROM talhoes_org t
        ), '[]'::jsonb),
        'pmo_insumos', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', i.id,
                'propriedade_id', COALESCE(i.propriedade_id, po.propriedade_atribuida),
                'pmo_id', i.pmo_id,
                'produto_manejo', i.produto_manejo,
                'cultura_destino', i.cultura_destino,
                'epoca_frequencia', i.epoca_frequencia,
                'procedencia', i.procedencia,
                'composicao', i.composicao,
                'marca', i.marca,
                'dosagem', i.dosagem,
                'criado_em', i.created_at
            ) ORDER BY po.propriedade_atribuida, i.created_at, i.id)
            FROM public.pmo_insumos i
            JOIN pmos_org po ON po.id = i.pmo_id
        ), '[]'::jsonb),
        'pmo_manejo', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', m.id,
                'propriedade_id', po.propriedade_atribuida,
                'pmo_id', m.pmo_id,
                'insumo', m.insumo,
                'fonte', m.fonte,
                'quantidade', m.quantidade,
                'data_aplicacao', m.data_aplicacao,
                'metodo_aplicacao', m.metodo_aplicacao,
                'talhoes_aplicados', m.talhoes_aplicados,
                'modalidade_aplicada', m.modalidade_aplicada,
                'criado_em', m.created_at
            ) ORDER BY po.propriedade_atribuida, m.data_aplicacao, m.id)
            FROM public.pmo_manejo m
            JOIN pmos_org po ON po.id = m.pmo_id
        ), '[]'::jsonb),
        'caderno_campo', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', cc.id,
                'propriedade_id', cc.propriedade_atribuida,
                'pmo_id', cc.pmo_id,
                'data_registro', cc.data_registro,
                'tipo_atividade', cc.tipo_atividade,
                'tipo_operacao', cc.tipo_operacao,
                'produto', cc.produto,
                'talhao_id', cc.talhao_id,
                'talhao_canteiro', cc.talhao_canteiro,
                'quantidade_valor', cc.quantidade_valor,
                'quantidade_unidade', cc.quantidade_unidade,
                'lote', cc.lote,
                'destino', cc.destino,
                'classificacao', cc.classificacao,
                'fornecedor', cc.fornecedor,
                'nota_fiscal', cc.nota_fiscal,
                'origem', cc.origem,
                'valor_total', cc.valor_total,
                'houve_descartes', cc.houve_descartes,
                'qtd_descartes', cc.qtd_descartes,
                'unidade_descartes', cc.unidade_descartes,
                'responsavel', cc.responsavel,
                'equipamentos', cc.equipamentos,
                'modalidade_aplicada', cc.modalidade_aplicada,
                'sistema', cc.sistema,
                'status', cc.status,
                'observacao_original', cc.observacao_original,
                'detalhes_tecnicos', cc.detalhes_tecnicos,
                'atividades', cc.atividades,
                'criado_em', cc.criado_em
            ) ORDER BY cc.propriedade_atribuida, cc.data_registro, cc.criado_em, cc.id)
            FROM cc_org cc
        ), '[]'::jsonb)
    ) INTO v_resultado;

    RETURN v_resultado;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_exportar_organizacao(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_exportar_organizacao(bigint) TO authenticated, service_role;

COMMENT ON FUNCTION public.rpc_exportar_organizacao(bigint) IS
    'Auditoria B3: exportação consolidada (propriedades, PMOs, talhões, insumos, manejos e caderno de campo) de todas as propriedades de uma organização. Só gestor da organização ou admin.';

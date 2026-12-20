-- As páginas do QR abrem para qualquer pessoa, sem login. Deixam de devolver o
-- que identifica o produtor sem o consentimento específico dele:
--   get_rastreabilidade_publica: nome do produtor e da propriedade. Também só
--     responde por colheita, o único registro que gera QR; antes qualquer id do
--     caderno servia, inclusive de venda ou compra.
--   get_traceability_data: nome da propriedade e quantidade colhida (que a
--     página nem mostrava). O código do lote tem só 3 caracteres livres por dia
--     e dá para adivinhar.
-- Ficam produto, datas, município/UF, modalidade, manejo e a cooperativa.
-- CREATE OR REPLACE mantém as permissões atuais (anon continua executando).

CREATE OR REPLACE FUNCTION public.get_rastreabilidade_publica(p_registro_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_result JSONB;
BEGIN
    SELECT jsonb_build_object(
        'produto', cc.produto,
        'data_operacao', cc.data_registro,
        'municipio', p.cidade,
        'estado', p.uf,
        'cooperativa_nome', o.nome,
        'tipo_atividade', cc.tipo_atividade
    ) INTO v_result
    FROM public.caderno_campo cc
    JOIN public.propriedades p ON cc.propriedade_id = p.id
    LEFT JOIN public.organizacao_membros om ON om.propriedade_id = p.id
    LEFT JOIN public.organizacoes o ON o.id = om.organizacao_id
    WHERE cc.id = p_registro_id
      AND lower(cc.tipo_atividade) = 'colheita'
    LIMIT 1;

    RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_traceability_data(p_codigo_lote text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_result JSONB;
BEGIN
    SELECT
        jsonb_build_object(
            'lote', jsonb_build_object(
                'id', l.id,
                'codigo_lote', l.codigo_lote,
                'cultura', l.cultura,
                'data_colheita', l.data_colheita,
                'created_at', l.created_at
            ),
            'propriedade', jsonb_build_object(
                'modalidade_predominante', p.modalidade_predominante,
                'cidade', p.cidade,
                'uf', p.uf
            ),
            'historico_manejo', (
                SELECT jsonb_agg(manejo)
                FROM (
                    SELECT
                        data_registro::DATE as data,
                        tipo_atividade as atividade,
                        COALESCE(produto, 'Operação de Manejo') as produto
                    FROM public.caderno_campo
                    WHERE propriedade_id = l.propriedade_id
                      AND tipo_atividade IN ('plantio', 'manejo', 'aplicacao_insumo', 'colheita')
                      AND (
                          (SELECT talhao_id FROM public.caderno_campo WHERE id = l.caderno_campo_id) IS NULL
                          OR talhao_id = (SELECT talhao_id FROM public.caderno_campo WHERE id = l.caderno_campo_id)
                      )
                      AND data_registro::DATE <= l.data_colheita
                      AND data_registro::DATE >= (l.data_colheita - INTERVAL '1 year')
                    ORDER BY data_registro ASC
                ) manejo
            )
        ) INTO v_result
    FROM public.lotes_rastreabilidade l
    JOIN public.propriedades p ON l.propriedade_id = p.id
    WHERE l.codigo_lote = p_codigo_lote;

    RETURN v_result;
END;
$function$;

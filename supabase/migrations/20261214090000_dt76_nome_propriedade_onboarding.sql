-- DT-76: complete_onboarding gravava toda propriedade como 'Sítio / Fazenda'.
--
-- O cadastro pelo site não perguntava o nome da propriedade, e a RPC usava um
-- literal. Na exportação por organização (B3) e no painel da coordenação, as
-- fazendas ficavam indistinguíveis.
--
-- Mudanças:
--   1. Novo parâmetro opcional p_nome_propriedade (o site passa a perguntar).
--      Sem ele, o nome vira 'Propriedade de <primeiro nome do produtor>'; só
--      cai em 'Sítio / Fazenda' se o perfil também não tiver nome.
--   2. A proteção contra duas chamadas simultâneas (DT-74) dependia do nome
--      fixo: um índice único parcial WHERE nome = 'Sítio / Fazenda'. Com nome
--      livre, isso não protege mais. Agora a função pega um advisory lock por
--      usuário no início da transação; a segunda chamada espera a primeira
--      terminar e cai na checagem de propriedade_ativa_id (idempotência). Os
--      índices antigos ficam: não atrapalham e seguem valendo para as linhas
--      com o nome antigo.
--   3. Permissões: só authenticated e service_role executam. A função exige
--      auth.uid(), então anon e PUBLIC nunca tiveram uso legítimo.
--
-- A assinatura muda (6 parâmetros), então é DROP + CREATE: um CREATE OR
-- REPLACE criaria uma segunda versão e o PostgREST não saberia qual chamar.
-- O site atual (5 parâmetros) continua funcionando: o sexto tem DEFAULT NULL.

DROP FUNCTION IF EXISTS public.complete_onboarding(TEXT, TEXT[], NUMERIC, NUMERIC, TEXT);

CREATE FUNCTION public.complete_onboarding(
  p_tipo_perfil TEXT,
  p_culturas_interesse TEXT[],
  p_latitude NUMERIC,
  p_longitude NUMERIC,
  p_modalidade_producao TEXT,
  p_nome_propriedade TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_propriedade_id BIGINT;
  v_talhao_id BIGINT;
  v_modalidade public.modalidade_producao_enum;
  v_nome_produtor TEXT;
  v_nome_propriedade TEXT;
BEGIN
  v_user_id := auth.uid();

  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Usuário não autenticado');
  END IF;

  -- DT-74/DT-76: serializa chamadas do mesmo usuário (vale até o fim da
  -- transação da requisição). A segunda chamada só passa daqui depois que a
  -- primeira gravou propriedade_ativa_id, e então devolve o que já existe.
  PERFORM pg_advisory_xact_lock(hashtextextended('complete_onboarding:' || v_user_id::text, 0));

  -- DT-74: idempotência — onboarding já concluído, devolve o que já existe.
  SELECT propriedade_ativa_id, nome INTO v_propriedade_id, v_nome_produtor
  FROM public.profiles
  WHERE id = v_user_id;

  IF v_propriedade_id IS NOT NULL THEN
    SELECT id INTO v_talhao_id
    FROM public.talhoes
    WHERE propriedade_id = v_propriedade_id AND user_id = v_user_id
    ORDER BY id ASC
    LIMIT 1;

    RETURN jsonb_build_object(
      'success', true,
      'propriedade_id', v_propriedade_id,
      'talhao_id', v_talhao_id,
      'already_onboarded', true
    );
  END IF;

  -- DT-75: modalidade desconhecida é erro, não default silencioso.
  IF UPPER(p_modalidade_producao) IN ('ORGANICO', 'CONVENCIONAL', 'TRANSICAO') THEN
    v_modalidade := UPPER(p_modalidade_producao)::public.modalidade_producao_enum;
  ELSIF UPPER(p_modalidade_producao) IN ('EM_CONVERSAO', 'CONVERSAO') THEN
    v_modalidade := 'TRANSICAO'::public.modalidade_producao_enum;
  ELSE
    RETURN jsonb_build_object(
      'success', false,
      'error', 'modalidade_producao inválida: ' || COALESCE(p_modalidade_producao, '(vazio)')
    );
  END IF;

  -- DT-76: nome informado > 'Propriedade de <primeiro nome>' > nome antigo.
  v_nome_propriedade := left(NULLIF(btrim(p_nome_propriedade), ''), 120);
  IF v_nome_propriedade IS NULL AND NULLIF(btrim(v_nome_produtor), '') IS NOT NULL THEN
    v_nome_propriedade := 'Propriedade de ' || split_part(btrim(v_nome_produtor), ' ', 1);
  END IF;
  v_nome_propriedade := COALESCE(v_nome_propriedade, 'Sítio / Fazenda');

  -- 1. Atualizar Profile
  UPDATE public.profiles
  SET
    tipo_perfil = p_tipo_perfil,
    culturas_interesse = p_culturas_interesse
  WHERE id = v_user_id;

  -- 2. Inserir Propriedade
  INSERT INTO public.propriedades (nome, latitude, longitude, user_id, area_total_ha)
  VALUES (v_nome_propriedade, p_latitude, p_longitude, v_user_id, 0)
  RETURNING id INTO v_propriedade_id;

  -- 3. Atualizar Propriedade Ativa no Profile
  UPDATE public.profiles
  SET propriedade_ativa_id = v_propriedade_id
  WHERE id = v_user_id;

  -- 4. Inserir Talhão Default
  INSERT INTO public.talhoes (nome, propriedade_id, user_id, modalidade_producao, area_ha)
  VALUES ('Sede', v_propriedade_id, v_user_id, v_modalidade, 0)
  RETURNING id INTO v_talhao_id;

  RETURN jsonb_build_object(
    'success', true,
    'propriedade_id', v_propriedade_id,
    'talhao_id', v_talhao_id
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

REVOKE ALL ON FUNCTION public.complete_onboarding(TEXT, TEXT[], NUMERIC, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_onboarding(TEXT, TEXT[], NUMERIC, NUMERIC, TEXT, TEXT) TO authenticated, service_role;

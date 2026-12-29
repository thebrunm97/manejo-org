-- Caminho: supabase/tests/integration/salvar_plano_e_analise_test.sql
-- Descrição: salvar um plano existente e alterar uma análise de solo funcionam, só para
-- o dono; e nenhuma função do banco grava em coluna que a tabela não tem (parte D, que
-- só lê e pode rodar sozinha em produção).
-- Rodar dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_dono uuid := gen_random_uuid(); v_outro uuid := gen_random_uuid();
    v_prop bigint; v_pmo bigint; v_talhao public.talhoes.id%TYPE; v_analise uuid; v_txt text;
BEGIN
    INSERT INTO auth.users (id, aud, role, email) VALUES
        (v_dono, 'authenticated', 'authenticated', v_dono || '@app.teste'),
        (v_outro, 'authenticated', 'authenticated', v_outro || '@app.teste');
    INSERT INTO public.propriedades (nome, user_id) VALUES ('Sítio Teste', v_dono) RETURNING id INTO v_prop;
    INSERT INTO public.pmos (nome_identificador, status, form_data, user_id, propriedade_id)
    VALUES ('Plano 1', 'RASCUNHO', '{"a":1}', v_dono, v_prop) RETURNING id INTO v_pmo;
    INSERT INTO public.talhoes (nome, user_id, propriedade_id) VALUES ('Talhão 1', v_dono, v_prop) RETURNING id INTO v_talhao;

    -- A: o dono salva o plano, e o que não foi enviado fica como estava
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dono, 'role', 'authenticated')::text, true);
    PERFORM public.update_pmo(v_pmo, '{"nome_identificador":"Plano 2","form_data":{"a":2},"status":"RASCUNHO"}');
    SELECT concat_ws('/', nome_identificador, form_data->>'a', propriedade_id = v_prop) INTO v_txt FROM public.pmos WHERE id = v_pmo;
    IF v_txt IS DISTINCT FROM 'Plano 2/2/t' THEN RAISE EXCEPTION 'FALHA A: %', v_txt; END IF;

    -- B: análise de solo criada e depois alterada
    SELECT id INTO v_analise FROM public.upsert_analise_solo(jsonb_build_object('talhao_id', v_talhao, 'ph_agua', 5.5));
    PERFORM public.upsert_analise_solo(jsonb_build_object('id', v_analise, 'talhao_id', v_talhao, 'ph_agua', 6.1));
    SELECT ph_agua::numeric::text INTO v_txt FROM public.analises_solo WHERE id = v_analise;
    IF v_txt::numeric IS DISTINCT FROM 6.1 THEN RAISE EXCEPTION 'FALHA B: %', v_txt; END IF;

    -- C: outra pessoa não altera nenhum dos dois
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_outro, 'role', 'authenticated')::text, true);
    BEGIN
        PERFORM public.update_pmo(v_pmo, '{"nome_identificador":"Invadido"}');
        RAISE EXCEPTION 'FALHA C: plano alterado por outra pessoa';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'PMO não encontrado%' THEN RAISE; END IF;
    END;
    BEGIN
        PERFORM public.upsert_analise_solo(jsonb_build_object('id', v_analise, 'talhao_id', v_talhao, 'ph_agua', 1));
        RAISE EXCEPTION 'FALHA C: análise alterada por outra pessoa';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'Talhão inválido%' THEN RAISE; END IF;
    END;
END $$;

-- D: colunas citadas em INSERT/UPDATE com lista, ou por variável do tipo da tabela
DO $$
DECLARE v_txt text;
BEGIN
    WITH f AS (
        SELECT p.oid, p.proname, pg_get_functiondef(p.oid) AS d
          FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
         WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND l.lanname = 'plpgsql'
    ), citadas AS (
        SELECT f.proname, m[1] AS tabela, trim(col) AS coluna
          FROM f, regexp_matches(f.d, 'UPDATE\s+public\.(\w+)\s+SET\s*\(([^)]*)\)', 'gi') m, unnest(string_to_array(m[2], ',')) col
        UNION
        SELECT f.proname, m[1], trim(col)
          FROM f, regexp_matches(f.d, 'INSERT\s+INTO\s+public\.(\w+)\s*\(([^)]*)\)', 'gi') m, unnest(string_to_array(m[2], ',')) col
        UNION
        SELECT f.proname, v[2], x[1]
          FROM f, regexp_matches(f.d, '\m(v_\w+)\s+public\.(\w+)(?:%ROWTYPE)?\s*;', 'gi') v, regexp_matches(f.d, '\m' || v[1] || '\.(\w+)', 'g') x
    )
    SELECT string_agg(format('%s → %s.%s', proname, tabela, coluna), '; ') INTO v_txt
      FROM citadas c
     WHERE coluna ~ '^\w+$'
       AND to_regclass('public.' || quote_ident(tabela)) IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM pg_attribute a
                        WHERE a.attrelid = to_regclass('public.' || quote_ident(c.tabela)) AND a.attname = c.coluna AND NOT a.attisdropped);
    IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'FALHA D: %', v_txt; END IF;
END $$;

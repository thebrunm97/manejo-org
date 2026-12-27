-- Caminho: supabase/tests/integration/resumo_semanal_test.sql
-- Descrição: o resumo sai no sábado às 8h de cada fuso, uma vez, só para quem pediu.
-- Rodar dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_br uuid := gen_random_uuid(); v_mz uuid := gen_random_uuid(); v_nao uuid := gen_random_uuid();
    v_todos uuid[] := ARRAY[v_br, v_mz, v_nao];
    v_quem uuid[]; v_quando timestamptz;
BEGIN
    INSERT INTO auth.users (id, aud, role, email)
    SELECT u, 'authenticated', 'authenticated', u || '@app.teste' FROM unnest(v_todos) u;
    INSERT INTO public.profiles (id, telefone, resumo_semanal) VALUES
        (v_br, '5500900000001', true), (v_mz, '258000000002', true), (v_nao, '5500900000003', false)
    ON CONFLICT (id) DO UPDATE SET telefone = EXCLUDED.telefone, resumo_semanal = EXCLUDED.resumo_semanal;

    -- 26/12/2026 é sábado. 06:30 UTC: 8h30 em Maputo, 3h30 em Brasília
    SELECT array_agg(user_id) INTO v_quem FROM public.resumos_a_preparar('2026-12-26 06:30+00') WHERE user_id = ANY (v_todos);
    IF v_quem IS DISTINCT FROM ARRAY[v_mz] THEN RAISE EXCEPTION 'FALHA A: %', v_quem; END IF;

    -- 11:05 UTC: 8h05 em Brasília
    SELECT quando INTO v_quando FROM public.resumos_a_preparar('2026-12-26 11:05+00') WHERE user_id = v_br;
    IF v_quando IS DISTINCT FROM '2026-12-26 11:00+00'::timestamptz THEN RAISE EXCEPTION 'FALHA B: %', v_quando; END IF;

    -- Já posto na fila: não volta, e o banco recusa um segundo
    INSERT INTO public.lembretes (user_id, telefone, texto, quando, tentar_em, tipo, status)
    VALUES (v_br, '5500900000001', 'x', v_quando, v_quando, 'resumo', 'enviado');
    IF EXISTS (SELECT 1 FROM public.resumos_a_preparar('2026-12-26 12:00+00') WHERE user_id = v_br) THEN RAISE EXCEPTION 'FALHA C'; END IF;
    BEGIN
        INSERT INTO public.lembretes (user_id, telefone, texto, quando, tentar_em, tipo)
        VALUES (v_br, '5500900000001', 'y', v_quando, v_quando, 'resumo');
        RAISE EXCEPTION 'FALHA D';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    -- Domingo, e sábado à noite: ninguém
    IF EXISTS (SELECT 1 FROM public.resumos_a_preparar('2026-12-27 12:00+00') WHERE user_id = ANY (v_todos))
       OR EXISTS (SELECT 1 FROM public.resumos_a_preparar('2027-01-02 23:30+00') WHERE user_id = ANY (v_todos)) THEN
        RAISE EXCEPTION 'FALHA E';
    END IF;
END $$;

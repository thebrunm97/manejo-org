-- Caminho: supabase/tests/integration/update_talhao_solo_test.sql
-- Descrição: update_talhao grava a análise de solo e as cores, null apaga, chave
-- ausente mantém, e outra pessoa não altera.
-- Rodar dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_dono uuid := gen_random_uuid(); v_outro uuid := gen_random_uuid();
    v_prop bigint; v_id bigint; t public.talhoes;
BEGIN
    INSERT INTO auth.users (id, aud, role, email) VALUES
        (v_dono, 'authenticated', 'authenticated', v_dono || '@app.teste'),
        (v_outro, 'authenticated', 'authenticated', v_outro || '@app.teste');
    INSERT INTO public.propriedades (nome, user_id) VALUES ('Sítio Teste', v_dono) RETURNING id INTO v_prop;
    INSERT INTO public.talhoes (nome, user_id, propriedade_id) VALUES ('Talhão 1', v_dono, v_prop) RETURNING id INTO v_id;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dono, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', v_dono::text, true);

    -- A: grava tudo que o formulário envia
    t := public.update_talhao(v_id, '{"ph_agua":null,"ph_solo":5.4,"v_percent":60,"materia_organica":3.1,"fosforo":50,"fosforo_metodo":"resina","potassio":80,"teor_argila":40,"silte":20,"areia":40}');
    IF (t.fosforo_metodo, t.ph_agua, t.ph_solo, t.v_percent, t.materia_organica, t.fosforo, t.potassio, t.teor_argila, t.silte, t.areia)
       IS DISTINCT FROM ('resina'::text, NULL::numeric, 5.4, 60::numeric, 3.1, 50::numeric, 80::numeric, 40::numeric, 20::numeric, 40::numeric) THEN
        RAISE EXCEPTION 'FALHA A: %', t; END IF;

    -- B: trocar o método limpa o outro pH
    t := public.update_talhao(v_id, '{"ph_agua":6.1,"ph_solo":null}');
    IF t.ph_agua IS DISTINCT FROM 6.1 OR t.ph_solo IS NOT NULL OR t.v_percent IS DISTINCT FROM 60 THEN RAISE EXCEPTION 'FALHA B: %', t; END IF;

    -- C: editar nome e cores não mexe no solo
    t := public.update_talhao(v_id, '{"nome":"Horta","cultura":"Alface","fill_color":"#111111","border_color":"#222222"}');
    IF (t.nome, t.cultura, t.fill_color, t.border_color, t.ph_agua, t.fosforo)
       IS DISTINCT FROM ('Horta'::text, 'Alface'::text, '#111111'::text, '#222222'::text, 6.1, 50::numeric) THEN RAISE EXCEPTION 'FALHA C: %', t; END IF;

    -- D: outra pessoa não altera
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_outro, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', v_outro::text, true);
    BEGIN
        PERFORM public.update_talhao(v_id, '{"ph_agua":1}');
        RAISE EXCEPTION 'FALHA D: talhão alterado por outra pessoa';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'Talhão não encontrado%' THEN RAISE; END IF;
    END;
END $$;

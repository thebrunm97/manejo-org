-- Caminho: supabase/tests/integration/convites_ajudantes_test.sql
-- Descrição: convite, aceite, recusa e remoção de ajudantes (ADR-012, etapa 3).
-- Rodar dentro de BEGIN … ROLLBACK, como postgres.

DO $$
DECLARE
    v_dona uuid := gen_random_uuid(); v_ze uuid := gen_random_uuid(); v_outro uuid := gen_random_uuid(); v_ana uuid := gen_random_uuid();
    v_prop bigint; v_prop_o bigint; v_conv uuid; v_membro uuid; v_n int; v_r jsonb; v_st text;
    f_ze text := '5500911110002'; f_ana text := '258800000004';
BEGIN
    INSERT INTO auth.users (id, aud, role, email) VALUES
        (v_dona, 'authenticated', 'authenticated', 'dona@conv.teste'), (v_ze, 'authenticated', 'authenticated', 'ze@conv.teste'),
        (v_outro, 'authenticated', 'authenticated', 'outro@conv.teste'), (v_ana, 'authenticated', 'authenticated', 'ana@conv.teste');
    UPDATE public.profiles SET telefone = '5500911110001', nome = 'Maria da Silva' WHERE id = v_dona;
    UPDATE public.profiles SET telefone = '550011110002', nome = 'José Lima' WHERE id = v_ze;   -- conta antiga, sem o nono dígito
    UPDATE public.profiles SET telefone = '5500911110003', nome = 'Outro' WHERE id = v_outro;
    UPDATE public.profiles SET telefone = f_ana, nome = 'Ana' WHERE id = v_ana;
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio C', v_dona, 1) RETURNING id INTO v_prop;
    INSERT INTO public.propriedades (nome, user_id, area_total_ha) VALUES ('Sítio CO', v_outro, 1) RETURNING id INTO v_prop_o;
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);

    -- A: recusas de quem convida
    v_st := public.convidar_ajudante(v_dona, v_prop, f_ze)->>'status';
    IF v_st <> 'sem_propriedade' THEN RAISE EXCEPTION 'FALHA A: sem plano deu %', v_st; END IF;
    INSERT INTO public.pmos (nome_identificador, status, user_id, propriedade_id) VALUES ('C', 'ativo', v_dona, v_prop), ('CO', 'ativo', v_outro, v_prop_o);
    v_st := public.convidar_ajudante(v_dona, v_prop_o, f_ze)->>'status';
    IF v_st <> 'sem_propriedade' THEN RAISE EXCEPTION 'FALHA A: sítio alheio deu %', v_st; END IF;
    v_st := public.convidar_ajudante(v_dona, v_prop, '553432101234')->>'status';
    IF v_st <> 'telefone_invalido' THEN RAISE EXCEPTION 'FALHA A: fixo deu %', v_st; END IF;
    v_st := public.convidar_ajudante(v_dona, v_prop, '5500911110001')->>'status';
    IF v_st <> 'proprio_numero' THEN RAISE EXCEPTION 'FALHA A: próprio deu %', v_st; END IF;
    v_st := public.convidar_ajudante(v_dona, v_prop, '5500911110003')->>'status';
    IF v_st <> 'indisponivel' THEN RAISE EXCEPTION 'FALHA A: dono de sítio deu %', v_st; END IF;

    -- B: convida; repetir não cria outro, e outro sítio não disputa o número
    v_r := public.convidar_ajudante(v_dona, v_prop, f_ze, '*José*');
    IF v_r->>'status' <> 'criado' THEN RAISE EXCEPTION 'FALHA B: %', v_r; END IF;
    SELECT id INTO v_conv FROM public.propriedade_convites WHERE telefone = f_ze AND nome_informado = 'José';
    IF public.convidar_ajudante(v_dona, v_prop, f_ze)->>'status' <> 'ja_convidado' THEN RAISE EXCEPTION 'FALHA B: repetiu'; END IF;
    IF public.convidar_ajudante(v_outro, v_prop_o, f_ze)->>'status' <> 'indisponivel' THEN RAISE EXCEPTION 'FALHA B: disputa'; END IF;

    -- C: sai uma vez só; a falha volta à fila e a terceira cancela e avisa
    UPDATE public.propriedade_convites SET enviar_em = now() WHERE id = v_conv;
    SELECT count(*) INTO v_n FROM public.reservar_convites() r WHERE r.id = v_conv AND r.convidado_por_nome = 'Maria';
    IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA C: não reservou'; END IF;
    IF EXISTS (SELECT 1 FROM public.reservar_convites()) OR EXISTS (SELECT 1 FROM public.reservar_convites(v_conv)) THEN RAISE EXCEPTION 'FALHA C: sairia duas vezes'; END IF;
    FOR v_n IN 1..3 LOOP
        PERFORM public.convite_nao_enviado(v_conv);
        SELECT status INTO v_st FROM public.propriedade_convites WHERE id = v_conv;
        IF v_st <> (CASE WHEN v_n < 3 THEN 'pendente' ELSE 'cancelado' END) THEN RAISE EXCEPTION 'FALHA C: tentativa % deixou %', v_n, v_st; END IF;
        PERFORM public.reservar_convites(v_conv);
    END LOOP;
    SELECT count(*) INTO v_n FROM public.lembretes WHERE user_id = v_dona AND tipo = 'aviso' AND texto LIKE 'Não consegui entregar%José%';
    IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA C: a dona não soube da falha'; END IF;

    -- D: convite cancelado, vencido, de outro número ou com a conta de outra pessoa não cria vínculo
    IF public.responder_convite(v_conv, f_ze, v_ze, true)->>'status' <> 'invalido' THEN RAISE EXCEPTION 'FALHA D: cancelado'; END IF;
    PERFORM public.convidar_ajudante(v_dona, v_prop, f_ze, 'José');
    SELECT id INTO v_conv FROM public.propriedade_convites WHERE telefone = f_ze AND status = 'pendente';
    IF public.responder_convite(v_conv, f_ana, v_ana, true)->>'status' <> 'invalido'
    OR public.responder_convite(v_conv, f_ze, v_ana, true)->>'status' <> 'invalido'
    OR public.responder_convite(v_conv, f_ze, NULL, true)->>'status' <> 'invalido'
    THEN RAISE EXCEPTION 'FALHA D: outra pessoa aceitou'; END IF;
    UPDATE public.propriedade_convites SET expira_em = now() - interval '1 minute' WHERE id = v_conv;
    IF public.responder_convite(v_conv, f_ze, v_ze, true)->>'status' <> 'invalido' THEN RAISE EXCEPTION 'FALHA D: vencido'; END IF;
    PERFORM public.reservar_convites();
    SELECT status INTO v_st FROM public.propriedade_convites WHERE id = v_conv;
    IF v_st <> 'expirado' THEN RAISE EXCEPTION 'FALHA D: ficou %', v_st; END IF;
    IF EXISTS (SELECT 1 FROM public.propriedade_membros WHERE user_id IN (v_ze, v_ana)) THEN RAISE EXCEPTION 'FALHA D: criou vínculo'; END IF;

    -- E: recusa não cria vínculo e avisa; NULL não é aceite
    PERFORM public.convidar_ajudante(v_dona, v_prop, f_ana);
    SELECT id INTO v_conv FROM public.propriedade_convites WHERE telefone = f_ana;
    PERFORM public.reservar_convites(v_conv);
    IF public.responder_convite(v_conv, f_ana, v_ana, NULL)->>'status' <> 'recusado' THEN RAISE EXCEPTION 'FALHA E'; END IF;
    IF public.responder_convite(v_conv, f_ana, v_ana, true)->>'status' <> 'invalido' THEN RAISE EXCEPTION 'FALHA E: aceitou depois de recusar'; END IF;

    -- F: dois convites entregues ao mesmo número no mês é o máximo
    IF public.convidar_ajudante(v_dona, v_prop, f_ana)->>'status' <> 'criado' THEN RAISE EXCEPTION 'FALHA F: segundo'; END IF;
    SELECT id INTO v_conv FROM public.propriedade_convites WHERE telefone = f_ana AND status = 'pendente';
    PERFORM public.reservar_convites(v_conv);
    IF public.cancelar_convite(v_conv, v_outro)->>'status' <> 'nao_encontrado' THEN RAISE EXCEPTION 'FALHA F: estranho cancelou'; END IF;
    IF public.cancelar_convite(v_conv, v_dona)->>'status' <> 'cancelado' THEN RAISE EXCEPTION 'FALHA F: cancelar'; END IF;
    IF public.convidar_ajudante(v_dona, v_prop, f_ana)->>'status' <> 'limite_numero' THEN RAISE EXCEPTION 'FALHA F: terceiro'; END IF;

    -- G: o quinto do dia passa, o sexto não
    IF public.convidar_ajudante(v_dona, v_prop, f_ze, 'José')->>'status' <> 'criado' THEN RAISE EXCEPTION 'FALHA G: quinto'; END IF;
    IF public.convidar_ajudante(v_dona, v_prop, '5500911110009')->>'status' <> 'limite_diario' THEN RAISE EXCEPTION 'FALHA G: sexto'; END IF;

    -- H: aceite; o convite perde o telefone, e a pessoa não entra em dois sítios
    SELECT id INTO v_conv FROM public.propriedade_convites WHERE telefone = f_ze AND status = 'pendente';
    v_r := public.responder_convite(v_conv, f_ze, v_ze, true);
    IF v_r->>'status' <> 'aceito' THEN RAISE EXCEPTION 'FALHA H: %', v_r; END IF;
    IF public.responder_convite(v_conv, f_ze, v_ze, true)->>'status' <> 'invalido' THEN RAISE EXCEPTION 'FALHA H: usado duas vezes'; END IF;
    SELECT id INTO v_membro FROM public.propriedade_membros WHERE user_id = v_ze AND propriedade_id = v_prop AND convite_id = v_conv AND removido_em IS NULL;
    IF v_membro IS NULL OR EXISTS (SELECT 1 FROM public.propriedade_convites WHERE id = v_conv AND (telefone IS NOT NULL OR nome_informado IS NOT NULL)) THEN
        RAISE EXCEPTION 'FALHA H: vínculo ou limpeza';
    END IF;
    IF public.convidar_ajudante(v_dona, v_prop, f_ze)->>'status' <> 'ja_ajuda' OR public.convidar_ajudante(v_outro, v_prop_o, f_ze)->>'status' <> 'indisponivel' THEN
        RAISE EXCEPTION 'FALHA H: convidou quem já ajuda';
    END IF;
    SELECT count(*) INTO v_n FROM public.lembretes WHERE user_id = v_dona AND texto LIKE '🤝 *José* aceitou%';
    IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA H: a dona não foi avisada'; END IF;

    -- I: só a dona ou a própria pessoa remove; o outro lado é avisado
    IF public.remover_ajudante(v_membro, v_outro)->>'status' <> 'nao_encontrado' THEN RAISE EXCEPTION 'FALHA I: estranho removeu'; END IF;
    IF public.remover_ajudante(v_membro, v_dona)->>'status' <> 'removido' THEN RAISE EXCEPTION 'FALHA I: dona'; END IF;
    IF public.remover_ajudante(v_membro, v_ze)->>'status' <> 'nao_encontrado' THEN RAISE EXCEPTION 'FALHA I: removeu duas vezes'; END IF;
    SELECT count(*) INTO v_n FROM public.lembretes WHERE user_id = v_ze AND texto LIKE '%junto com *Maria*%';
    IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA I: a pessoa removida não foi avisada'; END IF;
    INSERT INTO public.propriedade_membros (propriedade_id, user_id) VALUES (v_prop, v_ze) RETURNING id INTO v_membro;
    IF public.remover_ajudante(v_membro, v_ze)->>'status' <> 'removido' THEN RAISE EXCEPTION 'FALHA I: sair'; END IF;
    SELECT count(*) INTO v_n FROM public.lembretes WHERE user_id = v_dona AND texto LIKE '*José* saiu%';
    IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA I: a dona não soube da saída'; END IF;

    -- J: três pessoas por sítio
    UPDATE public.propriedade_convites SET criado_em = now() - interval '2 days' WHERE propriedade_id = v_prop;
    FOR v_n IN 1..4 LOOP
        v_st := public.convidar_ajudante(v_dona, v_prop, '550091111002' || v_n)->>'status';
        IF v_st <> (CASE WHEN v_n <= 3 THEN 'criado' ELSE 'limite_pessoas' END) THEN RAISE EXCEPTION 'FALHA J: pessoa % deu %', v_n, v_st; END IF;
    END LOOP;

    -- K: telefone de quem não aceitou some em até 30 dias
    UPDATE public.propriedade_convites SET respondido_em = now() - interval '29 days 1 hour' WHERE status IN ('recusado', 'expirado', 'cancelado');
    PERFORM public.reservar_convites();
    IF EXISTS (SELECT 1 FROM public.propriedade_convites WHERE propriedade_id = v_prop AND status <> 'pendente' AND (telefone IS NOT NULL OR nome_informado IS NOT NULL)) THEN
        RAISE EXCEPTION 'FALHA K: telefone guardado';
    END IF;

    -- L: o app não executa nada disto
    SELECT count(*) INTO v_n FROM pg_proc WHERE pronamespace = 'public'::regnamespace
       AND proname IN ('convidar_ajudante', 'reservar_convites', 'convite_nao_enviado', 'responder_convite', 'remover_ajudante', 'cancelar_convite', 'horario_de_aviso', 'primeiro_nome')
       AND NOT has_function_privilege('authenticated', oid, 'EXECUTE') AND NOT has_function_privilege('anon', oid, 'EXECUTE')
       AND has_function_privilege('service_role', oid, 'EXECUTE');
    IF v_n <> 8 THEN RAISE EXCEPTION 'FALHA L: % de 8 fechadas', v_n; END IF;

    RAISE NOTICE 'convites_ajudantes: OK';
END $$;

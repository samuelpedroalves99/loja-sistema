-- =============================================================================
-- Teste da migration 2d — caixa
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_2d_caixa.sql
--
-- NÃO deixa rastro: termina com erro proposital ("RESULTADO ...") e o
-- Postgres desfaz tudo. A sequence do código da empresa volta ao valor de antes.
-- Pode rodar com dados reais no banco.
--
-- Roteiro (conferido à mão): abre com 100 → sangria 30 → suprimento 50
--   esperado = 100 − 30 + 50 = 120; vendedor conta 115 → diferença −5
-- =============================================================================
do $teste$
declare
    seq_val     bigint;
    seq_called  boolean;
    r        text := '';
    u_g1     uuid := gen_random_uuid();
    u_v1     uuid := gen_random_uuid();
    u_g2     uuid := gen_random_uuid();
    emp_a    uuid;  emp_b uuid;
    loja     uuid;
    ue_g1    uuid;
    cx1      uuid;  cx2 uuid;
    ses      uuid;  ses2 uuid;
    aut      uuid;  aut2 uuid;
    res      jsonb;
    n        bigint;
    v_num    numeric;
    v_txt    text;
begin
    -- Guarda o contador de código de empresa para devolver no fim (sequence não volta com rollback).
    select last_value, is_called into seq_val, seq_called from public.empresa_codigo_seq;

    begin
        -- ---------------------------------------------------------------------
        -- Preparação
        -- ---------------------------------------------------------------------
        insert into auth.users (id, email, aud, role) values
            (u_g1, 'g1@teste.local', 'authenticated', 'authenticated'),
            (u_v1, 'v1@teste.local', 'authenticated', 'authenticated'),
            (u_g2, 'g2@teste.local', 'authenticated', 'authenticated');
        emp_a := public.criar_empresa('Empresa Teste A', 'g1@teste.local', 'Gerente A');
        emp_b := public.criar_empresa('Empresa Teste B', 'g2@teste.local', 'Gerente B');
        insert into public.usuario_empresa (empresa_id, user_id, nome, perfil, desconto_max_pct)
        values (emp_a, u_v1, 'Vendedor A', 'vendedor', 10);
        select id into loja  from public.local where empresa_id = emp_a;
        select id into ue_g1 from public.usuario_empresa where user_id = u_g1;

        execute 'set local role authenticated';

        -- ---------------------------------------------------------------------
        -- Gerente cadastra os terminais e o PIN
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        insert into public.caixa (empresa_id, local_id, nome) values (emp_a, loja, 'Caixa 1') returning id into cx1;
        insert into public.caixa (empresa_id, local_id, nome) values (emp_a, loja, 'Caixa 2') returning id into cx2;
        perform public.definir_meu_pin(emp_a, '1234');
        r := r || E'\nok     T01 gerente cadastra 2 caixas';

        -- ---------------------------------------------------------------------
        -- Vendedor opera
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);

        begin
            insert into public.caixa (empresa_id, local_id, nome) values (emp_a, loja, 'Caixa 3');
            r := r || E'\nFALHOU T02 vendedor não deveria cadastrar caixa';
        exception when others then
            r := r || E'\nok     T02 vendedor não cadastra caixa';
        end;

        ses := public.abrir_caixa(cx1, 100, (public.autorizar_com_pin(ue_g1, '1234', 'abrir_caixa', 'teste')->>'autorizacao_id')::uuid);
        r := r || case when (select numero from public.caixa_sessao where id = ses) = 1
                         and (select status from public.caixa_sessao where id = ses) = 'aberta'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T03 vendedor abre o Caixa 1 (sessão nº 1)';

        begin
            perform public.abrir_caixa(cx1, 50, (public.autorizar_com_pin(ue_g1, '1234', 'abrir_caixa', 'teste')->>'autorizacao_id')::uuid);
            r := r || E'\nFALHOU T04 caixa já aberto não deveria abrir de novo';
        exception when others then
            r := r || E'\nok     T04 terminal só tem uma sessão aberta';
        end;

        begin
            perform public.abrir_caixa(cx2, -10, (public.autorizar_com_pin(ue_g1, '1234', 'abrir_caixa', 'teste')->>'autorizacao_id')::uuid);
            r := r || E'\nFALHOU T05 troco negativo deveria ser recusado';
        exception when others then
            r := r || E'\nok     T05 troco inicial negativo recusado';
        end;

        begin
            perform public.registrar_sangria(ses, 30, null);
            r := r || E'\nFALHOU T06 sangria sem PIN deveria ser recusada';
        exception when others then
            r := r || E'\nok     T06 sangria sem PIN recusada';
        end;

        res := public.autorizar_com_pin(ue_g1, '1234', 'sangria', 'Depósito no banco');
        aut := (res->>'autorizacao_id')::uuid;
        perform public.registrar_sangria(ses, 30, aut, 'envelope 1');
        execute 'reset role';
        r := r || case when exists (select 1 from public.caixa_movimento
                                     where sessao_id = ses and tipo = 'sangria' and valor = 30 and autorizacao_id = aut)
                         and (select consumida_em from public.autorizacao where id = aut) is not null
                       then E'\nok     ' else E'\nFALHOU ' end || 'T07 sangria de 30 com PIN (autorização marcada como usada)';
        execute 'set local role authenticated';

        begin
            perform public.registrar_sangria(ses, 30, aut);
            r := r || E'\nFALHOU T08 autorização reutilizada deveria ser recusada';
        exception when others then
            r := r || E'\nok     T08 autorização não pode ser usada duas vezes';
        end;

        res := public.autorizar_com_pin(ue_g1, '1234', 'suprimento', 'Reforço de troco');
        aut := (res->>'autorizacao_id')::uuid;
        begin
            perform public.registrar_sangria(ses, 10, aut);
            r := r || E'\nFALHOU T09 autorização de suprimento não deveria servir para sangria';
        exception when others then
            r := r || E'\nok     T09 autorização só vale para a ação pedida';
        end;

        perform public.registrar_suprimento(ses, 50, aut);
        r := r || E'\nok     T10 suprimento de 50 com PIN';

        -- autorização vencida (simula 6 minutos atrás, como administrador)
        res := public.autorizar_com_pin(ue_g1, '1234', 'sangria', 'teste validade');
        aut := (res->>'autorizacao_id')::uuid;
        execute 'reset role';
        update public.autorizacao set criado_em = now() - interval '6 minutes' where id = aut;
        execute 'set local role authenticated';
        begin
            perform public.registrar_sangria(ses, 10, aut);
            r := r || E'\nFALHOU T11 autorização vencida deveria ser recusada';
        exception when others then
            r := r || E'\nok     T11 autorização vale só 5 minutos';
        end;

        -- autorização pedida pelo gerente não pode ser usada pelo vendedor
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        res := public.autorizar_com_pin(ue_g1, '1234', 'sangria', 'pedida pelo gerente');
        aut2 := (res->>'autorizacao_id')::uuid;
        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);
        begin
            perform public.registrar_sangria(ses, 10, aut2);
            r := r || E'\nFALHOU T12 autorização de outra pessoa deveria ser recusada';
        exception when others then
            r := r || E'\nok     T12 autorização só vale para quem pediu';
        end;

        select count(*) into n from public.caixa_movimento;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T13 vendedor não vê movimentos de dinheiro';

        select count(*) into n from public.caixa_sessao;
        r := r || case when n = 1 then E'\nok     ' else E'\nFALHOU ' end || 'T14 vendedor vê a sessão (aberta/fechada)';

        n := public.fechar_caixa(ses, 115, (public.autorizar_com_pin(ue_g1, '1234', 'fechar_caixa', 'teste')->>'autorizacao_id')::uuid);
        r := r || case when n = 1 and (select status from public.caixa_sessao where id = ses) = 'fechada'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T15 fechamento às cegas devolve só o nº da sessão';

        select count(*) into n from public.caixa_fechamento;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T16 vendedor não vê esperado nem diferença';

        res := public.autorizar_com_pin(ue_g1, '1234', 'sangria', 'depois de fechado');
        begin
            perform public.registrar_sangria(ses, 10, (res->>'autorizacao_id')::uuid);
            r := r || E'\nFALHOU T17 sangria com caixa fechado deveria falhar';
        exception when others then
            r := r || E'\nok     T17 sem sangria com caixa fechado';
        end;

        -- ---------------------------------------------------------------------
        -- Gerente confere o fechamento
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        select valor_esperado, diferenca into v_num, n from public.caixa_fechamento where sessao_id = ses and vigente;
        r := r || case when v_num = 120 and n = -5 then E'\nok     ' else E'\nFALHOU ' end
               || 'T18 gerente vê esperado 120 e diferença −5 (' || coalesce(v_num::text, '?') || ' / ' || coalesce(n::text, '?') || ')';

        -- ---------------------------------------------------------------------
        -- Reabertura
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);
        begin
            perform public.reabrir_caixa(ses, null);
            r := r || E'\nFALHOU T19 reabrir sem PIN deveria falhar';
        exception when others then
            r := r || E'\nok     T19 reabrir exige PIN';
        end;

        res := public.autorizar_com_pin(ue_g1, '1234', 'reabrir_caixa', 'Esqueceu uma venda');
        perform public.reabrir_caixa(ses, (res->>'autorizacao_id')::uuid);
        r := r || case when (select status from public.caixa_sessao where id = ses) = 'aberta'
                         and (select reaberturas from public.caixa_sessao where id = ses) = 1
                       then E'\nok     ' else E'\nFALHOU ' end || 'T20 caixa reaberto com PIN (reaberturas = 1)';

        perform public.fechar_caixa(ses, 120, (public.autorizar_com_pin(ue_g1, '1234', 'fechar_caixa', 'teste')->>'autorizacao_id')::uuid);
        execute 'reset role';
        select count(*), count(*) filter (where vigente and diferenca = 0) into n, v_num
          from public.caixa_fechamento where sessao_id = ses;
        execute 'set local role authenticated';
        r := r || case when n = 2 and v_num = 1 then E'\nok     ' else E'\nFALHOU ' end
               || 'T21 histórico: 2 fechamentos, o vigente sem diferença';

        ses2 := public.abrir_caixa(cx1, 0, (public.autorizar_com_pin(ue_g1, '1234', 'abrir_caixa', 'teste')->>'autorizacao_id')::uuid);
        res := public.autorizar_com_pin(ue_g1, '1234', 'reabrir_caixa', 'teste');
        begin
            perform public.reabrir_caixa(ses, (res->>'autorizacao_id')::uuid);
            r := r || E'\nFALHOU T22 só a última sessão deveria poder reabrir';
        exception when others then
            r := r || E'\nok     T22 sessão antiga não reabre';
        end;

        r := r || case when not exists (select 1 from public.caixa_sessao where id = ses2 and valor_abertura <> 0)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T23 abertura com troco zero';

        begin
            insert into public.caixa_movimento (empresa_id, sessao_id, tipo, valor) values (emp_a, ses2, 'abertura', 1000);
            r := r || E'\nFALHOU T24 gravação direta em caixa_movimento deveria ser negada';
        exception when insufficient_privilege then
            r := r || E'\nok     T24 ninguém grava direto no caixa';
        end;

        -- ---------------------------------------------------------------------
        -- Gerente B
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g2, 'role', 'authenticated')::text, true);
        select count(*) into n from public.caixa;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T25 gerente B não vê caixas da A';

        begin
            perform public.abrir_caixa(cx2, 10, (public.autorizar_com_pin(ue_g1, '1234', 'abrir_caixa', 'teste')->>'autorizacao_id')::uuid);
            r := r || E'\nFALHOU T26 gerente B não deveria abrir caixa da A';
        exception when others then
            r := r || E'\nok     T26 gerente B não abre caixa da A';
        end;

        execute 'reset role';
        execute 'set local role anon';
        begin
            select count(*) into n from public.caixa_sessao;
            r := r || E'\nFALHOU T27 anon não deveria ler caixa';
        exception when insufficient_privilege then
            r := r || E'\nok     T27 não logado não lê caixa';
        end;
        execute 'reset role';

    exception when others then
        execute 'reset role';
        perform setval('public.empresa_codigo_seq', seq_val, seq_called);
        raise exception E'ERRO INESPERADO: %\nResultados até aqui:%', sqlerrm, r;
    end;

    perform setval('public.empresa_codigo_seq', seq_val, seq_called);

    raise exception E'RESULTADO (rollback proposital, nada foi gravado): % ok, % falha(s)%',
        (length(r) - length(replace(r, E'\nok ', ''))) / 4,
        (length(r) - length(replace(r, 'FALHOU', ''))) / 6,
        coalesce((select string_agg(linha, E'\n')
                    from regexp_split_to_table(r, E'\n') as linha
                   where linha like 'FALHOU%'), '');
end
$teste$;

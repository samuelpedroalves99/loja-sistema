-- =============================================================================
-- Teste da migration 2f — troca, crédito de troca e parâmetros
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_2f_troca_vale.sql
--
-- NÃO deixa rastro: termina com erro proposital ("RESULTADO ...") e o
-- Postgres desfaz tudo. A sequence do código da empresa volta ao valor de antes.
-- Pode rodar com dados reais no banco.
--
-- Roteiro (conferido à mão). Preço BIQ0001 = 100. Estoque: PRE-M 5, BRA-M 2.
--   Venda 1: PRE-M ×2 + BRA-M ×1 = 300; desconto cupom 10% → total 270 (Pix)
--     fator do rateio = 270/300 = 0,9 → cada peça vale 90
--   Troca: PRE-M 1 (volta) + BRA-M 1 (avaria) → crédito 180
--     estoque PRE-M 3→4; BRA-M 1→2→1 (entra e sai como avaria)
--   Venda 2: PRE-M 1 (100) paga com crédito → saldo 80
--   Venda 3: PRE-M 1 (100) = crédito 80 + dinheiro 20 → saldo 0
--   Cancela venda 3 → saldo volta a 80
-- =============================================================================
do $teste$
declare
    seq_val     bigint;
    seq_called  boolean;
    r        text := '';
    v_hint   text;
    u_g1     uuid := gen_random_uuid();
    u_v1     uuid := gen_random_uuid();
    u_g2     uuid := gen_random_uuid();
    emp_a    uuid;  emp_b uuid;
    loja     uuid;
    ue_g1    uuid;
    cat      uuid;  cor_pre uuid;  cor_bra uuid;  t_m uuid;
    prod     uuid;
    sku_pm   uuid;  sku_bm uuid;
    ent      uuid;  cx1 uuid;  ses uuid;
    v1       uuid;  v2 uuid;  v3 uuid;  v4 uuid;
    it_pm    uuid;  it_bm uuid;
    vale     uuid;
    res      jsonb;
    aut      uuid;
    n        bigint;
    v_num    numeric;
    v_txt    text;
    i        integer;
begin
    -- Guarda o contador de código de empresa para devolver no fim (sequence não volta com rollback).
    select last_value, is_called into seq_val, seq_called from public.empresa_codigo_seq;

    begin
        -- ---------------------------------------------------------------------
        -- Preparação (mesma base da 2e)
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
        select id into t_m   from public.tamanho where empresa_id = emp_a and nome = 'M';

        execute 'set local role authenticated';
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        insert into public.categoria (empresa_id, nome, sigla) values (emp_a, 'Biquíni', 'BIQ') returning id into cat;
        insert into public.cor (empresa_id, nome, sigla) values (emp_a, 'Preto', 'PRE') returning id into cor_pre;
        insert into public.cor (empresa_id, nome, sigla) values (emp_a, 'Branco', 'BRA') returning id into cor_bra;
        perform public.definir_grade(cat, array[t_m]);
        prod := public.criar_produto(cat, 'Biquíni cortininha');
        perform public.gerar_skus(prod, array[cor_pre, cor_bra], array[t_m]);
        select id into sku_pm from public.sku where codigo_sku = 'BIQ0001-PRE-M';
        select id into sku_bm from public.sku where codigo_sku = 'BIQ0001-BRA-M';
        perform public.definir_preco(prod, 100, 40);
        ent := public.criar_entrada(loja);
        perform public.salvar_item_entrada(ent, sku_pm, 5, 40);
        perform public.salvar_item_entrada(ent, sku_bm, 2, 40);
        perform public.finalizar_entrada(ent);
        insert into public.caixa (empresa_id, local_id, nome) values (emp_a, loja, 'Caixa 1') returning id into cx1;
        perform public.definir_meu_pin(emp_a, '1234');

        -- ---------------------------------------------------------------------
        -- Parâmetros
        -- ---------------------------------------------------------------------
        update public.empresa set qtd_confirmacao = 3 where id = emp_a;

        begin
            update public.empresa set pin_max_erros = 2 where id = emp_a;
            r := r || E'\nFALHOU T01 PIN com 2 tentativas deveria ser recusado (mínimo 3)';
        exception when check_violation then
            r := r || E'\nok     T01 parâmetros de PIN têm limite de segurança (mínimo 3 tentativas)';
        end;

        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);
        update public.empresa set devolucao_em_dinheiro = true where id = emp_a;   -- RLS: vendedor não altera
        r := r || case when (select not devolucao_em_dinheiro from public.empresa where id = emp_a)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T02 vendedor não altera parâmetros';

        ses := public.abrir_caixa(cx1, 0, (public.autorizar_com_pin(ue_g1, '1234', 'abrir_caixa', 'teste')->>'autorizacao_id')::uuid);
        v1  := public.abrir_venda(ses);
        begin
            perform public.incluir_item(v1, 'BIQ0001-PRE-M', 4);
            r := r || E'\nFALHOU T03 4 peças deveriam pedir confirmação (parâmetro = 3)';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'confirmar_quantidade' then E'\nok     ' else E'\nFALHOU ' end || 'T03 confirmação de quantidade segue o parâmetro (3)';
        end;

        -- ---------------------------------------------------------------------
        -- Venda 1 (sem cliente)
        -- ---------------------------------------------------------------------
        it_pm := public.incluir_item(v1, 'BIQ0001-PRE-M', 2);
        it_bm := public.incluir_item(v1, 'BIQ0001-BRA-M', 1);
        perform public.aplicar_desconto_venda(v1, 'percentual', 10);
        perform public.registrar_pagamento(v1, 'pix', 270);
        res := public.finalizar_venda(v1);
        r := r || case when (res->>'total')::numeric = 270 then E'\nok     ' else E'\nFALHOU ' end || 'T04 venda 1 finalizada (270)';

        -- ---------------------------------------------------------------------
        -- Troca
        -- ---------------------------------------------------------------------
        begin
            perform public.registrar_devolucao(v1, jsonb_build_array(jsonb_build_object('venda_item_id', it_pm, 'quantidade', 1)),
                                               'Tamanho errado', null, null, 'Ana', '11999990000');
            r := r || E'\nFALHOU T05 troca sem PIN deveria falhar';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'pin_obrigatorio' then E'\nok     ' else E'\nFALHOU ' end || 'T05 troca exige PIN';
        end;

        res := public.autorizar_com_pin(ue_g1, '1234', 'troca', 'Tamanho errado');
        aut := (res->>'autorizacao_id')::uuid;
        begin
            perform public.registrar_devolucao(v1, jsonb_build_array(jsonb_build_object('venda_item_id', it_pm, 'quantidade', 1)),
                                               'Tamanho errado', aut);
            r := r || E'\nFALHOU T06 venda sem cliente deveria pedir nome e telefone';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'cliente_obrigatorio' then E'\nok     ' else E'\nFALHOU ' end || 'T06 crédito exige nome e telefone da cliente';
        end;

        begin
            perform public.registrar_devolucao(v1, jsonb_build_array(jsonb_build_object('venda_item_id', it_pm, 'quantidade', 1)),
                                               'Tamanho errado', aut, null, 'Ana', '11999990000', 'dinheiro', ses);
            r := r || E'\nFALHOU T07 dinheiro de volta deveria estar desligado';
        exception when others then
            r := r || E'\nok     T07 devolução em dinheiro bloqueada (parâmetro desligado)';
        end;

        res := public.registrar_devolucao(v1,
                   jsonb_build_array(jsonb_build_object('venda_item_id', it_pm, 'quantidade', 1, 'destino', 'estoque'),
                                     jsonb_build_object('venda_item_id', it_bm, 'quantidade', 1, 'destino', 'avaria')),
                   'Tamanho errado', aut, null, 'Ana Lima', '(11) 99999-0000');
        vale := (res->>'vale_id')::uuid;
        r := r || case when (res->>'valor')::numeric = 180 and res->>'vale_codigo' ~ '^[A-Z2-9]{8}$'
                         and (res->>'validade')::date = (now() at time zone 'America/Sao_Paulo')::date + 90
                       then E'\nok     ' else E'\nFALHOU ' end || 'T08 troca gera crédito de 180, código de 8 caracteres, validade +90 dias';

        r := r || case when (select saldo from public.saldo_estoque where sku_id = sku_pm and local_id = loja) = 4
                         and (select saldo from public.saldo_estoque where sku_id = sku_bm and local_id = loja) = 1
                       then E'\nok     ' else E'\nFALHOU ' end || 'T09 PRE-M voltou ao estoque (3→4); BRA-M avariado não volta (1)';

        r := r || case when exists (select 1 from public.movimento_estoque where sku_id = sku_bm and tipo = 'ajuste' and motivo = 'avaria')
                       then E'\nok     ' else E'\nFALHOU ' end || 'T10 avaria fica registrada como ajuste';

        select saldo into v_num from public.vale_saldo where telefone = '11999990000';
        r := r || case when v_num = 180 then E'\nok     ' else E'\nFALHOU ' end || 'T11 vendedor acha o crédito pelo telefone (180)';

        res := public.autorizar_com_pin(ue_g1, '1234', 'troca', 'de novo');
        begin
            perform public.registrar_devolucao(v1, jsonb_build_array(jsonb_build_object('venda_item_id', it_pm, 'quantidade', 2)),
                                               'de novo', (res->>'autorizacao_id')::uuid);
            r := r || E'\nFALHOU T12 não deveria trocar mais peças do que restam';
        exception when others then
            r := r || E'\nok     T12 não troca mais peças do que restam na linha';
        end;

        -- ---------------------------------------------------------------------
        -- Usando o crédito
        -- ---------------------------------------------------------------------
        v2 := public.abrir_venda(ses);
        perform public.incluir_item(v2, 'BIQ0001-PRE-M');
        perform public.registrar_pagamento(v2, 'credito_loja', 100, 1, vale);
        perform public.finalizar_venda(v2);
        r := r || case when (select saldo from public.vale_saldo where vale_id = vale) = 80
                         and (select cliente_id from public.venda where id = v2) = (select cliente_id from public.vale_troca where id = vale)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T13 crédito paga a compra (saldo 180→80) e liga a venda à cliente';

        v3 := public.abrir_venda(ses);
        perform public.incluir_item(v3, 'BIQ0001-PRE-M');
        begin
            perform public.registrar_pagamento(v3, 'credito_loja', 100, 1, vale);
            r := r || E'\nFALHOU T14 crédito acima do saldo deveria falhar';
        exception when others then
            r := r || E'\nok     T14 não usa mais crédito do que o saldo';
        end;
        perform public.registrar_pagamento(v3, 'credito_loja', 80, 1, vale);
        perform public.registrar_pagamento(v3, 'dinheiro', 20);
        perform public.finalizar_venda(v3);
        r := r || case when (select saldo from public.vale_saldo where vale_id = vale) = 0
                       then E'\nok     ' else E'\nFALHOU ' end || 'T15 crédito 80 + dinheiro 20 → saldo zerado';

        res := public.autorizar_com_pin(ue_g1, '1234', 'cancelar_venda', 'Lançada errado');
        perform public.cancelar_venda(v3, 'lançada errado', (res->>'autorizacao_id')::uuid, ses);
        r := r || case when (select saldo from public.vale_saldo where vale_id = vale) = 80
                       then E'\nok     ' else E'\nFALHOU ' end || 'T16 cancelar a venda devolve o crédito usado (saldo 80)';

        res := public.autorizar_com_pin(ue_g1, '1234', 'cancelar_venda', 'teste');
        begin
            perform public.cancelar_venda(v1, 'teste', (res->>'autorizacao_id')::uuid, ses);
            r := r || E'\nFALHOU T17 venda com troca não deveria ser cancelada';
        exception when others then
            r := r || E'\nok     T17 venda que já teve troca não pode ser cancelada';
        end;

        -- crédito vencido
        execute 'reset role';
        update public.vale_troca set validade = current_date - 1 where id = vale;
        execute 'set local role authenticated';
        v4 := public.abrir_venda(ses);
        perform public.incluir_item(v4, 'BIQ0001-PRE-M');
        begin
            perform public.registrar_pagamento(v4, 'credito_loja', 10, 1, vale);
            r := r || E'\nFALHOU T18 crédito vencido deveria ser recusado';
        exception when others then
            r := r || E'\nok     T18 crédito vencido não é aceito';
        end;
        res := public.autorizar_com_pin(ue_g1, '1234', 'cancelar_venda', 'limpeza');
        perform public.cancelar_venda(v4, 'limpeza', (res->>'autorizacao_id')::uuid);

        -- ---------------------------------------------------------------------
        -- Fora do prazo
        -- ---------------------------------------------------------------------
        execute 'reset role';
        update public.venda set finalizada_em = now() - interval '40 days' where id = v1;
        execute 'set local role authenticated';
        res := public.autorizar_com_pin(ue_g1, '1234', 'troca', 'Cliente viajou');
        aut := (res->>'autorizacao_id')::uuid;
        begin
            perform public.registrar_devolucao(v1, jsonb_build_array(jsonb_build_object('venda_item_id', it_pm, 'quantidade', 1)),
                                               'Cliente viajou', aut);
            r := r || E'\nFALHOU T19 fora do prazo deveria pedir liberação';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'fora_do_prazo' then E'\nok     ' else E'\nFALHOU ' end || 'T19 fora do prazo (30 dias) pede liberação';
        end;
        res := public.registrar_devolucao(v1, jsonb_build_array(jsonb_build_object('venda_item_id', it_pm, 'quantidade', 1)),
                                          'Cliente viajou', aut, (select cliente_id from public.vale_troca where id = vale),
                                          null, null, 'credito', null, true);
        r := r || case when (select fora_do_prazo from public.devolucao where id = (res->>'devolucao_id')::uuid)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T20 liberado com PIN, fica marcado como fora do prazo';

        -- ---------------------------------------------------------------------
        -- Devolução em dinheiro (gerente liga o parâmetro)
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        update public.empresa set devolucao_em_dinheiro = true where id = emp_a;
        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);
        v4 := public.abrir_venda(ses);
        it_pm := public.incluir_item(v4, 'BIQ0001-PRE-M');
        perform public.registrar_pagamento(v4, 'dinheiro', 100);
        perform public.finalizar_venda(v4);
        res := public.autorizar_com_pin(ue_g1, '1234', 'devolucao', 'Defeito');
        res := public.registrar_devolucao(v4, jsonb_build_array(jsonb_build_object('venda_item_id', it_pm, 'quantidade', 1)),
                                          'Defeito', (res->>'autorizacao_id')::uuid, null, 'Bia', '21988887777', 'dinheiro', ses);
        execute 'reset role';
        select valor into v_num from public.caixa_movimento where sessao_id = ses and tipo = 'devolucao_dinheiro';
        execute 'set local role authenticated';
        r := r || case when v_num = 100 and res->>'vale_id' is null
                       then E'\nok     ' else E'\nFALHOU ' end || 'T21 com o parâmetro ligado, devolve 100 em dinheiro (sai da gaveta, sem crédito)';

        -- ---------------------------------------------------------------------
        -- PIN com parâmetros da empresa (3 tentativas, 20 min)
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        update public.empresa set pin_max_erros = 3, pin_bloqueio_min = 20 where id = emp_a;
        for i in 1..3 loop
            res := public.autorizar_com_pin(ue_g1, '0000', 'sangria', 'teste');
        end loop;
        r := r || case when res->>'mensagem' like '%bloqueado por 20 minutos%'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T22 PIN bloqueia no 3º erro por 20 min (' || (res->>'mensagem') || ')';

        -- ---------------------------------------------------------------------
        -- Gerente B e não logado
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g2, 'role', 'authenticated')::text, true);
        select count(*) into n from public.vale_saldo;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T23 gerente B não vê créditos da A';

        execute 'reset role';
        execute 'set local role anon';
        begin
            select count(*) into n from public.vale_troca;
            r := r || E'\nFALHOU T24 anon não deveria ler créditos';
        exception when insufficient_privilege then
            r := r || E'\nok     T24 não logado não lê créditos';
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

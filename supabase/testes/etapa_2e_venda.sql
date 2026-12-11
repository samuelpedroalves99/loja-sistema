-- =============================================================================
-- Teste da migration 2e — venda
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_2e_venda.sql
--
-- NÃO deixa rastro: termina com erro proposital ("RESULTADO ...") e o
-- Postgres desfaz tudo. A sequence do código da empresa volta ao valor de antes.
-- Pode rodar com dados reais no banco.
--
-- Roteiro (conferido à mão). Preço 010001 = 100. Estoque: PRE-M 5, BRA-M 2.
--   Venda 1: PRE-M 2 + PRE-M 1 + BRA-M 1 (+ PRE-M 3 sem saldo, cancelado)
--     bruto 400; desc. item 10% de 200 = 20; desc. cupom R$ 30 → 12,5% (PIN)
--     total 350; paga crédito 3× 200 + dinheiro 200 → troco 50
--   Caixa: abertura 100 + dinheiro 200 − troco 50 = esperado 250
--   Cancela venda 1 finalizada: devolve 150 em dinheiro → esperado 100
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
    ue_g1    uuid;  ue_v1 uuid;
    cat      uuid;  cor_pre uuid;  cor_bra uuid;  t_m uuid;
    prod     uuid;  prod2 uuid;
    sku_pm   uuid;  sku_bm uuid;
    ean_pm   text;  ean2 text;
    ent      uuid;
    cx1      uuid;  ses uuid;  cx2 uuid;  ses2 uuid;
    cli      uuid;
    v1       uuid;  v2 uuid;  v3 uuid;  v4 uuid;
    it1      uuid;  it4 uuid;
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
        values (emp_a, u_v1, 'Vendedor A', 'vendedor', 10) returning id into ue_v1;
        select id into loja  from public.local where empresa_id = emp_a;
        select id into ue_g1 from public.usuario_empresa where user_id = u_g1;
        select id into t_m   from public.tamanho where empresa_id = emp_a and nome = 'M';

        execute 'set local role authenticated';
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);

        insert into public.categoria (empresa_id, nome, codigo) values (emp_a, 'Biquíni', '01') returning id into cat;
        insert into public.cor (empresa_id, nome, codigo) values (emp_a, 'Preto', '01') returning id into cor_pre;
        insert into public.cor (empresa_id, nome, codigo) values (emp_a, 'Branco', '02') returning id into cor_bra;
        perform public.definir_grade(cat, array[t_m]);
        prod  := public.criar_produto(cat, 'Biquíni cortininha');
        prod2 := public.criar_produto(cat, 'Biquíni sem preço');
        perform public.gerar_skus(prod,  array[cor_pre, cor_bra], array[t_m]);
        perform public.gerar_skus(prod2, array[cor_pre], array[t_m]);
        select id, ean into sku_pm, ean_pm from public.sku where codigo_sku = '010001-01-M';
        select id into sku_bm from public.sku where codigo_sku = '010001-02-M';
        select ean into ean2 from public.sku where codigo_sku = '010002-01-M';
        insert into public.sku_codigo_barras (empresa_id, sku_id, codigo) values (emp_a, sku_bm, '7891234567895');
        perform public.definir_preco(prod, 100, 40);
        ent := public.criar_entrada(loja);
        perform public.salvar_item_entrada(ent, sku_pm, 5, 40);
        perform public.salvar_item_entrada(ent, sku_bm, 2, 40);
        perform public.finalizar_entrada(ent);
        insert into public.caixa (empresa_id, local_id, nome) values (emp_a, loja, 'Caixa 1') returning id into cx1;
        insert into public.caixa (empresa_id, local_id, nome) values (emp_a, loja, 'Caixa 2') returning id into cx2;
        perform public.definir_meu_pin(emp_a, '123456');

        -- ---------------------------------------------------------------------
        -- Vendedor: cliente e abertura
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);

        insert into public.cliente (empresa_id, nome, telefone, cpf)
        values (emp_a, '  Maria Souza ', '(11) 98888-7777', '123.456.789-09') returning id into cli;
        select telefone || '|' || cpf into v_txt from public.cliente where id = cli;
        r := r || case when v_txt = '11988887777|12345678909' then E'\nok     ' else E'\nFALHOU ' end || 'T01 vendedor cadastra cliente (telefone e CPF só números)';

        begin
            perform public.abrir_venda(gen_random_uuid());
            r := r || E'\nFALHOU T02 venda sem caixa deveria falhar';
        exception when others then
            r := r || E'\nok     T02 sem caixa não há venda';
        end;

        ses := public.abrir_caixa(cx1, 100);
        v1  := public.abrir_venda(ses, 'instagram', cli);
        r := r || case when (select numero = 1 and status = 'aberta' and vendedor_id = ue_v1 from public.venda where id = v1)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T03 venda nº 1 aberta, vendedor = quem está logado';

        -- ---------------------------------------------------------------------
        -- Itens
        -- ---------------------------------------------------------------------
        it1 := public.incluir_item(v1, ean_pm, 2);                  -- bipe do EAN
        perform public.incluir_item(v1, '010001-01-m');           -- código SKU digitado
        perform public.incluir_item(v1, '7891234567895');           -- código de fábrica
        r := r || case when (select valor_bruto = 400 and total = 400 from public.venda where id = v1)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T04 itens por EAN, código SKU e código de fábrica (bruto 400)';

        begin
            perform public.incluir_item(v1, ean2);
            r := r || E'\nFALHOU T05 item sem preço deveria ser recusado';
        exception when others then
            r := r || E'\nok     T05 item sem preço não entra';
        end;

        begin
            perform public.incluir_item(v1, ean_pm, 11);
            r := r || E'\nFALHOU T06 quantidade 11 sem confirmação deveria pedir confirmação';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'confirmar_quantidade' then E'\nok     ' else E'\nFALHOU ' end || 'T06 quantidade > 10 pede confirmação';
        end;

        begin
            perform public.incluir_item(v1, ean_pm, 3);              -- saldo 5, já tem 3 no cupom
            r := r || E'\nFALHOU T07 sem saldo deveria pedir PIN';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'sem_saldo' then E'\nok     ' else E'\nFALHOU ' end || 'T07 sem saldo pede PIN';
        end;

        res := public.autorizar_com_pin(ue_g1, '123456', 'venda_sem_saldo', 'Peça na vitrine');
        it4 := public.incluir_item(v1, ean_pm, 3, false, (res->>'autorizacao_id')::uuid);
        r := r || case when (select valor_bruto from public.venda where id = v1) = 700
                       then E'\nok     ' else E'\nFALHOU ' end || 'T08 com PIN o item sem saldo entra (bruto 700)';

        begin
            select max(custo_unit) into v_num from public.venda_item;
            r := r || E'\nFALHOU T09 vendedor não deveria ler o custo do item';
        exception when insufficient_privilege then
            r := r || E'\nok     T09 vendedor não lê custo do item';
        end;

        begin
            perform public.cancelar_item(it4, null);
            r := r || E'\nFALHOU T10 cancelar item sem PIN deveria falhar';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'pin_obrigatorio' then E'\nok     ' else E'\nFALHOU ' end || 'T10 cancelar item pede PIN';
        end;

        res := public.autorizar_com_pin(ue_g1, '123456', 'cancelar_item', 'Cliente desistiu');
        perform public.cancelar_item(it4, (res->>'autorizacao_id')::uuid);
        r := r || case when (select valor_bruto from public.venda where id = v1) = 400
                         and (select status from public.venda_item where id = it4) = 'cancelado'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T11 item cancelado com PIN fica no cupom como cancelado (bruto 400)';

        -- ---------------------------------------------------------------------
        -- Descontos (limite do vendedor = 10%)
        -- ---------------------------------------------------------------------
        perform public.aplicar_desconto_item(it1, 'percentual', 10);   -- 10% de 200 = 20 → 5% do bruto
        r := r || case when (select total from public.venda where id = v1) = 380
                       then E'\nok     ' else E'\nFALHOU ' end || 'T12 desconto de 10% no item (total 380)';

        begin
            perform public.aplicar_desconto_venda(v1, 'valor', 30);    -- 50/400 = 12,5%
            r := r || E'\nFALHOU T13 desconto acima do limite deveria pedir PIN';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'desconto_acima_limite'
                             and (select total from public.venda where id = v1) = 380
                           then E'\nok     ' else E'\nFALHOU ' end || 'T13 12,5% passa do limite: pede PIN e não aplica';
        end;

        res := public.autorizar_com_pin(ue_g1, '123456', 'desconto_acima_limite', 'Cliente fiel');
        perform public.aplicar_desconto_venda(v1, 'valor', 30, (res->>'autorizacao_id')::uuid);
        r := r || case when (select total = 350 and desconto_autorizado_pct = 12.5 from public.venda where id = v1)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T14 com PIN: total 350, teto aprovado 12,5%';

        begin
            perform public.aplicar_desconto_item(it1, 'percentual', 101);
            r := r || E'\nFALHOU T15 desconto acima de 100% deveria falhar';
        exception when others then
            r := r || E'\nok     T15 desconto nunca passa de 100%';
        end;

        -- ---------------------------------------------------------------------
        -- Pagamentos
        -- ---------------------------------------------------------------------
        begin
            perform public.registrar_pagamento(v1, 'pix', 400);
            r := r || E'\nFALHOU T16 Pix acima do total deveria falhar';
        exception when others then
            r := r || E'\nok     T16 só dinheiro passa do total (troco)';
        end;

        begin
            perform public.registrar_pagamento(v1, 'debito', 100, 2);
            r := r || E'\nFALHOU T17 débito parcelado deveria falhar';
        exception when others then
            r := r || E'\nok     T17 parcelas só no crédito/link';
        end;

        begin
            perform public.registrar_pagamento(v1, 'link', 100, 13);
            r := r || E'\nFALHOU T18 13 parcelas deveria passar do limite (12)';
        exception when others then
            r := r || E'\nok     T18 limite de 12 parcelas';
        end;

        perform public.registrar_pagamento(v1, 'credito', 200, 3);
        perform public.cancelar_pagamento(public.registrar_pagamento(v1, 'pix', 10));   -- lançado errado
        begin
            perform public.finalizar_venda(v1);
            r := r || E'\nFALHOU T19 venda com pagamento faltando deveria falhar';
        exception when others then
            r := r || E'\nok     T19 não finaliza faltando pagamento';
        end;
        perform public.registrar_pagamento(v1, 'dinheiro', 200);

        begin
            perform public.fechar_caixa(ses, 0, (public.autorizar_com_pin(ue_g1, '123456', 'fechar_caixa', 'teste')->>'autorizacao_id')::uuid);
            r := r || E'\nFALHOU T20 caixa não deveria fechar com venda em andamento';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'venda_em_andamento' then E'\nok     ' else E'\nFALHOU ' end || 'T20 caixa não fecha com venda em andamento';
        end;

        res := public.finalizar_venda(v1);
        r := r || case when (res->>'total')::numeric = 350 and (res->>'troco')::numeric = 50
                       then E'\nok     ' else E'\nFALHOU ' end || 'T21 finalizada: total 350, troco 50';

        r := r || case when (select saldo from public.saldo_estoque where sku_id = sku_pm and local_id = loja) = 2
                         and (select saldo from public.saldo_estoque where sku_id = sku_bm and local_id = loja) = 1
                       then E'\nok     ' else E'\nFALHOU ' end || 'T22 estoque baixado só dos itens ativos (PRE-M 5→2, BRA-M 2→1)';

        begin
            perform public.incluir_item(v1, ean_pm);
            r := r || E'\nFALHOU T23 venda finalizada não deveria aceitar item';
        exception when others then
            r := r || E'\nok     T23 venda finalizada não muda';
        end;

        execute 'reset role';
        v_num := public.caixa_dinheiro_esperado(ses);
        execute 'set local role authenticated';
        r := r || case when v_num = 250 then E'\nok     ' else E'\nFALHOU ' end || 'T24 dinheiro esperado 100 + 200 − 50 = 250 (' || v_num || ')';

        -- ---------------------------------------------------------------------
        -- Duas vendas disputando a última peça
        -- ---------------------------------------------------------------------
        v2 := public.abrir_venda(ses);
        -- 5d: venda única por caixa — a segunda venda no MESMO caixa é recusada
        begin
            perform public.abrir_venda(ses);
            r := r || E'\nFALHOU T24b segunda venda aberta no mesmo caixa deveria falhar';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'venda_em_andamento' then E'\nok     ' else E'\nFALHOU ' end || 'T24b venda única: 2ª venda no mesmo caixa recusada (hint venda_em_andamento)';
        end;
        ses2 := public.abrir_caixa(cx2, 0);                    -- a outra venda vem de outro caixa
        v3 := public.abrir_venda(ses2, 'whatsapp');
        perform public.incluir_item(v2, '7891234567895');     -- BRA-M: saldo 1
        perform public.incluir_item(v3, '7891234567895');     -- também vê saldo 1
        perform public.registrar_pagamento(v3, 'pix', 100);
        perform public.finalizar_venda(v3);
        perform public.registrar_pagamento(v2, 'debito', 100);
        begin
            perform public.finalizar_venda(v2);
            r := r || E'\nFALHOU T25 a segunda venda da última peça deveria parar';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'sem_saldo' then E'\nok     ' else E'\nFALHOU ' end || 'T25 última peça: a segunda venda para pedindo PIN';
        end;

        begin
            perform public.cancelar_venda(v2, 'cliente desistiu');
            r := r || E'\nFALHOU T26 cancelar cupom com itens sem PIN deveria falhar';
        exception when others then
            r := r || E'\nok     T26 cancelar cupom com itens pede PIN';
        end;
        res := public.autorizar_com_pin(ue_g1, '123456', 'cancelar_venda', 'Cliente desistiu');
        perform public.cancelar_venda(v2, 'cliente desistiu', (res->>'autorizacao_id')::uuid);

        v4 := public.abrir_venda(ses);
        perform public.cancelar_venda(v4, 'aberta por engano');
        r := r || case when (select count(*) from public.venda where id in (v2, v4) and status = 'cancelada') = 2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T27 cupom com itens cancela com PIN; cupom vazio sem PIN';

        -- ---------------------------------------------------------------------
        -- Cancelar venda FINALIZADA (pelo número)
        -- ---------------------------------------------------------------------
        select id into v1 from public.venda where numero = 1;
        res := public.autorizar_com_pin(ue_g1, '123456', 'cancelar_venda', 'Cobrança errada');
        begin
            perform public.cancelar_venda(v1, 'cobrança errada', (res->>'autorizacao_id')::uuid, null);
            r := r || E'\nFALHOU T28 cancelar finalizada sem caixa que devolve deveria falhar';
        exception when others then
            r := r || E'\nok     T28 cancelar finalizada exige caixa aberto';
        end;

        perform public.cancelar_venda(v1, 'cobrança errada', (res->>'autorizacao_id')::uuid, ses);
        r := r || case when (select saldo from public.saldo_estoque where sku_id = sku_pm and local_id = loja) = 5
                       then E'\nok     ' else E'\nFALHOU ' end || 'T29 estorno devolve o estoque (PRE-M 2→5)';

        execute 'reset role';
        v_num := public.caixa_dinheiro_esperado(ses);
        select valor into n from public.caixa_movimento where sessao_id = ses and tipo = 'estorno_venda';
        execute 'set local role authenticated';
        r := r || case when v_num = 100 and n = 150 then E'\nok     ' else E'\nFALHOU ' end
               || 'T30 devolveu 150 em dinheiro; esperado volta a 100 (' || v_num || ')';

        n := public.fechar_caixa(ses, 100, (public.autorizar_com_pin(ue_g1, '123456', 'fechar_caixa', 'teste')->>'autorizacao_id')::uuid);
        execute 'reset role';
        select diferenca into v_num from public.caixa_fechamento where sessao_id = ses and vigente;
        execute 'set local role authenticated';
        r := r || case when v_num = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T31 caixa fecha sem diferença';

        begin
            insert into public.venda (empresa_id, numero, sessao_id, local_id, canal, vendedor_id)
            values (emp_a, 999, ses, loja, 'loja', ue_v1);
            r := r || E'\nFALHOU T32 venda não deveria ser gravada direto';
        exception when insufficient_privilege then
            r := r || E'\nok     T32 ninguém grava venda direto na tabela';
        end;

        -- ---------------------------------------------------------------------
        -- Gerente B e não logado
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g2, 'role', 'authenticated')::text, true);
        select count(*) into n from public.venda;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T33 gerente B não vê vendas da A';

        select count(*) into n from public.cliente;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T34 gerente B não vê clientes da A';

        execute 'reset role';
        execute 'set local role anon';
        begin
            select count(*) into n from public.venda;
            r := r || E'\nFALHOU T35 anon não deveria ler vendas';
        exception when insufficient_privilege then
            r := r || E'\nok     T35 não logado não lê vendas';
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

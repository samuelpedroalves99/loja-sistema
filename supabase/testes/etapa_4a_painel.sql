-- =============================================================================
-- Teste da etapa 4a — painel do gerente
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_4a_painel.sql
-- NÃO deixa rastro (rollback proposital). Sequence do código da empresa volta.
--
-- Roteiro. Preço 100, custo 40. Estoque PRE-M: 5.
--   Venda 1 (loja, gerente):     2 peças, desconto no cupom R$ 20 → 180; dinheiro 200, troco 20
--   Venda 2 (instagram, vend.):  1 peça → 100; pix
--   Venda 3: 1 peça, finalizada e depois CANCELADA (fica fora das vendas)
--   Resumo: 2 vendas, 280, 3 peças, ticket 140, desconto 20, custo 120, lucro 160, margem 57,1
--   Saldo PRE-M depois: 5 − 3 = 2 (a cancelada volta)
-- =============================================================================
do $teste$
declare
    seq_val     bigint;
    seq_called  boolean;
    r        text := '';
    u_g1     uuid := gen_random_uuid();
    u_v1     uuid := gen_random_uuid();
    emp_a    uuid;
    loja     uuid;
    ue_g1    uuid;
    cat      uuid;  cor_pre uuid;  t_m uuid;
    prod     uuid;  prod2 uuid;
    ean_pm   text;
    ent      uuid;
    cx1      uuid;  ses uuid;
    v1       uuid;  v2 uuid;  v3 uuid;
    res      jsonb;
    p        jsonb;
    hoje     date := (now() at time zone 'America/Sao_Paulo')::date;
begin
    select last_value, is_called into seq_val, seq_called from public.empresa_codigo_seq;

    begin
        insert into auth.users (id, email, aud, role) values
            (u_g1, 'g1@teste.local', 'authenticated', 'authenticated'),
            (u_v1, 'v1@teste.local', 'authenticated', 'authenticated');
        emp_a := public.criar_empresa('Empresa Teste A', 'g1@teste.local', 'Gerente A');
        insert into public.usuario_empresa (empresa_id, user_id, nome, perfil, desconto_max_pct)
        values (emp_a, u_v1, 'Vendedora A', 'vendedor', 10);
        select id into loja  from public.local where empresa_id = emp_a;
        select id into ue_g1 from public.usuario_empresa where user_id = u_g1;
        select id into t_m   from public.tamanho where empresa_id = emp_a and nome = 'M';

        execute 'set local role authenticated';
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);

        insert into public.categoria (empresa_id, nome) values (emp_a, 'Biquíni') returning id into cat;
        insert into public.cor (empresa_id, nome) values (emp_a, 'Preto') returning id into cor_pre;
        perform public.definir_grade(cat, array[t_m]);
        prod  := public.criar_produto(cat, 'Biquíni cortininha');
        prod2 := public.criar_produto(cat, 'Biquíni sem preço');
        perform public.gerar_skus(prod, array[cor_pre], array[t_m]);
        select ean into ean_pm from public.sku where produto_id = prod;
        perform public.definir_preco(prod, 100, 40);
        ent := public.criar_entrada(loja);
        perform public.salvar_item_entrada(ent, (select id from public.sku where produto_id = prod), 5, 40);
        perform public.finalizar_entrada(ent);
        insert into public.caixa (empresa_id, local_id, nome) values (emp_a, loja, 'Caixa 1') returning id into cx1;
        perform public.definir_meu_pin(emp_a, '123456');
        ses := public.abrir_caixa(cx1, 100);

        -- Venda 1 (gerente): 2 peças, desconto 20, dinheiro 200 → troco 20
        v1 := public.abrir_venda(ses);
        perform public.incluir_item(v1, ean_pm, 2);
        perform public.aplicar_desconto_venda(v1, 'valor', 20);
        perform public.registrar_pagamento(v1, 'dinheiro', 200);
        perform public.finalizar_venda(v1);

        -- Venda 3 (gerente): finaliza e cancela
        v3 := public.abrir_venda(ses);
        perform public.incluir_item(v3, ean_pm, 1);
        perform public.registrar_pagamento(v3, 'pix', 100);
        perform public.finalizar_venda(v3);
        res := public.autorizar_com_pin(ue_g1, '123456', 'cancelar_venda', 'Cliente desistiu');
        perform public.cancelar_venda(v3, 'Cliente desistiu', (res->>'autorizacao_id')::uuid, ses);

        -- Venda 2 (vendedora): instagram, pix
        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);
        v2 := public.abrir_venda(ses, 'instagram');
        perform public.incluir_item(v2, ean_pm, 1);
        perform public.registrar_pagamento(v2, 'pix', 100);
        perform public.finalizar_venda(v2);

        -- T01 vendedora não vê o painel
        begin
            perform public.painel_gerente(emp_a, hoje, hoje);
            r := r || E'\nFALHOU T01 vendedora não deveria ver o painel';
        exception when others then
            r := r || E'\nok     T01 vendedora não vê o painel';
        end;

        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        p := public.painel_gerente(emp_a, hoje, hoje);

        r := r || case when (p->'resumo'->>'vendas')::int = 2 and (p->'resumo'->>'total')::numeric = 280
                       then E'\nok     ' else E'\nFALHOU ' end || 'T02 2 vendas, R$ 280 (cancelada fora) ' || (p->'resumo')::text;
        r := r || case when (p->'resumo'->>'pecas')::int = 3 and (p->'resumo'->>'ticket')::numeric = 140 and (p->'resumo'->>'descontos')::numeric = 20
                       then E'\nok     ' else E'\nFALHOU ' end || 'T03 3 peças, ticket 140, descontos 20';
        r := r || case when (p->'resumo'->>'custo')::numeric = 120 and (p->'resumo'->>'lucro')::numeric = 160 and (p->'resumo'->>'margem')::numeric = 57.1
                       then E'\nok     ' else E'\nFALHOU ' end || 'T04 custo 120, lucro 160, margem 57,1%';
        r := r || case when (p->'resumo_anterior'->>'vendas')::int = 0
                       then E'\nok     ' else E'\nFALHOU ' end || 'T05 período anterior sem vendas';
        r := r || case when jsonb_array_length(p->'por_dia') = 1 and (p->'por_dia'->0->>'total')::numeric = 280
                       then E'\nok     ' else E'\nFALHOU ' end || 'T06 por dia: hoje = 280';
        r := r || case when (p->'mais_vendidos'->0->>'pecas')::int = 3 and (p->'mais_vendidos'->0->>'total')::numeric = 280
                       then E'\nok     ' else E'\nFALHOU ' end || 'T07 mais vendido: 3 peças, 280 (desconto rateado)';
        r := r || case when (select count(*) from jsonb_array_elements(p->'por_pagamento') e
                              where (e->>'forma' = 'dinheiro' and (e->>'total')::numeric = 180)
                                 or (e->>'forma' = 'pix' and (e->>'total')::numeric = 100)) = 2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T08 pagamento: dinheiro 180 (sem troco), pix 100 ' || (p->'por_pagamento')::text;
        r := r || case when (select count(*) from jsonb_array_elements(p->'por_canal') e
                              where (e->>'canal' = 'loja' and (e->>'total')::numeric = 180)
                                 or (e->>'canal' = 'instagram' and (e->>'total')::numeric = 100)) = 2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T09 canal: loja 180, instagram 100';
        r := r || case when (select count(*) from jsonb_array_elements(p->'por_vendedora') e
                              where (e->>'nome' = 'Gerente A' and (e->>'total')::numeric = 180)
                                 or (e->>'nome' = 'Vendedora A' and (e->>'total')::numeric = 100)) = 2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T10 por vendedora';
        r := r || case when (p->'cancelamentos'->>'qtd')::int = 1 and (p->'cancelamentos'->>'valor')::numeric = 100
                       then E'\nok     ' else E'\nFALHOU ' end || 'T11 1 cancelamento de 100';
        r := r || case when jsonb_array_length(p->'pendencias'->'caixas_abertos') = 1
                       then E'\nok     ' else E'\nFALHOU ' end || 'T12 pendência: 1 caixa aberto';
        r := r || case when jsonb_array_length(p->'pendencias'->'sem_preco') = 1
                        and p->'pendencias'->'sem_preco'->0->>'descricao' = 'Biquíni sem preço'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T13 pendência: 1 produto sem preço';
        r := r || case when jsonb_array_length(p->'pendencias'->'estoque_baixo') = 0
                       then E'\nok     ' else E'\nFALHOU ' end || 'T14 saldo 2 não é estoque baixo (limite 1)';

        update public.empresa set estoque_baixo_qtd = 2 where id = emp_a;
        p := public.painel_gerente(emp_a, hoje, hoje);
        r := r || case when jsonb_array_length(p->'pendencias'->'estoque_baixo') = 1
                        and (p->'pendencias'->'estoque_baixo'->0->>'saldo')::int = 2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T15 gerente muda limite para 2: peça aparece';

        -- T16 vendedora não muda o limite
        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);
        update public.empresa set estoque_baixo_qtd = 50 where id = emp_a;
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        r := r || case when (select estoque_baixo_qtd from public.empresa where id = emp_a) = 2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T16 vendedora não altera o limite';

        -- T17 período anterior: olhando amanhã, as vendas de hoje viram "anterior"
        p := public.painel_gerente(emp_a, hoje + 1, hoje + 1);
        r := r || case when (p->'resumo'->>'vendas')::int = 0 and (p->'resumo_anterior'->>'vendas')::int = 2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T17 comparação com o período anterior';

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

-- =============================================================================
-- Teste da migration 2c — estoque
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_2c_estoque.sql
--
-- NÃO deixa rastro: termina com erro proposital ("RESULTADO ...") e o
-- Postgres desfaz tudo. A sequence do código da empresa volta ao valor de antes.
-- Pode rodar com dados reais no banco.
--
-- Roteiro de saldo do SKU BIQ0001-PRE-M na Loja (conferido à mão):
--   entrada 1: +10 → 10 | entrada 2: +15 → 25 | transferência p/ depósito: −5 → 20
--   avaria: −2 → 18 | cancela entrada 2: −15 → 3 | balanço parcial contou 2 → 2
-- Custo médio do produto BIQ0001:
--   entrada 1 (saldo 0): 15 peças a 40 → 40,00
--   entrada 2 (saldo 15 a 40): 15 a 50 → (600 + 750) / 30 = 45,00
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
    loja     uuid;  deposito uuid;
    cat      uuid;  cor_pre uuid;  cor_bra uuid;
    t_m      uuid;
    prod     uuid;  prod2 uuid;
    sku_pm   uuid;  sku_bm uuid;  sku2 uuid;
    ent1     uuid;  ent2 uuid;  ent3 uuid;
    bal      uuid;
    res      jsonb;
    n        bigint;
    v_num    numeric;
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
        select id into loja from public.local where empresa_id = emp_a;
        select id into t_m  from public.tamanho where empresa_id = emp_a and nome = 'M';

        execute 'set local role authenticated';
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);

        insert into public.local (empresa_id, nome, tipo) values (emp_a, 'Depósito', 'deposito') returning id into deposito;
        insert into public.categoria (empresa_id, nome, sigla) values (emp_a, 'Biquíni', 'BIQ') returning id into cat;
        insert into public.cor (empresa_id, nome, sigla) values (emp_a, 'Preto', 'PRE') returning id into cor_pre;
        insert into public.cor (empresa_id, nome, sigla) values (emp_a, 'Branco', 'BRA') returning id into cor_bra;
        perform public.definir_grade(cat, array[t_m]);
        prod  := public.criar_produto(cat, 'Biquíni cortininha');
        prod2 := public.criar_produto(cat, 'Biquíni sem preço');
        perform public.gerar_skus(prod,  array[cor_pre, cor_bra], array[t_m]);
        perform public.gerar_skus(prod2, array[cor_pre], array[t_m]);
        select id into sku_pm from public.sku where codigo_sku = 'BIQ0001-PRE-M';
        select id into sku_bm from public.sku where codigo_sku = 'BIQ0001-BRA-M';
        select id into sku2   from public.sku where codigo_sku = 'BIQ0002-PRE-M';
        perform public.definir_preco(prod, 99.90, 35);

        -- ---------------------------------------------------------------------
        -- Entrada
        -- ---------------------------------------------------------------------
        ent1 := public.criar_entrada(loja, null, 'NF 123');
        r := r || case when (select numero from public.entrada where id = ent1) = 1
                         and (select status from public.entrada where id = ent1) = 'rascunho'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T01 entrada nº 1 criada em rascunho';

        perform public.salvar_item_entrada(ent1, sku_pm, 7, 40);
        perform public.salvar_item_entrada(ent1, sku_pm, 10, 40);     -- corrige a quantidade
        perform public.salvar_item_entrada(ent1, sku_bm, 5, 40);
        perform public.salvar_item_entrada(ent1, sku2, 3, 20);
        select quantidade into n from public.entrada_item where entrada_id = ent1 and sku_id = sku_pm;
        r := r || case when n = 10 then E'\nok     ' else E'\nFALHOU ' end || 'T02 salvar o mesmo SKU de novo substitui a quantidade (10)';

        perform public.salvar_item_entrada(ent1, sku2, 0, 0);
        perform public.salvar_item_entrada(ent1, sku2, 3, 20);
        select count(*) into n from public.entrada_item where entrada_id = ent1;
        r := r || case when n = 3 then E'\nok     ' else E'\nFALHOU ' end || 'T03 quantidade 0 remove a linha do rascunho';

        begin
            perform public.finalizar_entrada(public.criar_entrada(loja));
            r := r || E'\nFALHOU T04 entrada sem itens deveria ser recusada';
        exception when others then
            r := r || E'\nok     T04 entrada sem itens não finaliza';
        end;

        res := public.finalizar_entrada(ent1);
        r := r || case when (res->>'itens')::int = 3 and (res->>'custos_atualizados')::int = 1
                         and res->'produtos_sem_preco' = '["BIQ0002"]'::jsonb
                       then E'\nok     ' else E'\nFALHOU ' end || 'T05 finalizar: 3 itens, 1 custo, BIQ0002 sem preço';

        select custo into v_num from public.precos_com_custo(emp_a) where produto_id = prod;
        r := r || case when v_num = 40 then E'\nok     ' else E'\nFALHOU ' end || 'T06 custo médio após 1ª entrada = 40,00 (' || v_num || ')';

        select saldo into n from public.saldo_estoque where sku_id = sku_pm and local_id = loja;
        r := r || case when n = 10 then E'\nok     ' else E'\nFALHOU ' end || 'T07 saldo PRE-M na loja = 10';

        begin
            perform public.salvar_item_entrada(ent1, sku_pm, 99, 40);
            r := r || E'\nFALHOU T08 entrada finalizada não deveria aceitar alteração';
        exception when others then
            r := r || E'\nok     T08 entrada finalizada não muda';
        end;

        ent2 := public.criar_entrada(loja);
        perform public.salvar_item_entrada(ent2, sku_pm, 15, 50);
        perform public.finalizar_entrada(ent2);
        select preco_venda, custo into v_num, n from public.precos_com_custo(emp_a) where produto_id = prod;
        r := r || case when n = 45 then E'\nok     ' else E'\nFALHOU ' end || 'T09 custo médio após 2ª entrada = 45,00 (' || n || ')';
        r := r || case when v_num = 99.90 then E'\nok     ' else E'\nFALHOU ' end || 'T10 preço de venda continua 99,90';

        -- ---------------------------------------------------------------------
        -- Transferência e ajuste
        -- ---------------------------------------------------------------------
        perform public.transferir(loja, deposito, jsonb_build_array(jsonb_build_object('sku_id', sku_pm, 'quantidade', 5)));
        r := r || case when coalesce((select saldo from public.saldo_estoque where sku_id = sku_pm and local_id = loja), 0) = 20 and coalesce((select saldo from public.saldo_estoque where sku_id = sku_pm and local_id = deposito), 0) = 5
                       then E'\nok     ' else E'\nFALHOU ' end || 'T11 transferência: loja 20, depósito 5';

        begin
            perform public.transferir(deposito, loja, jsonb_build_array(jsonb_build_object('sku_id', sku_pm, 'quantidade', 6)));
            r := r || E'\nFALHOU T12 transferência acima do saldo deveria falhar';
        exception when others then
            r := r || E'\nok     T12 transferência acima do saldo recusada';
        end;

        perform public.ajustar_estoque(loja, sku_pm, -2, 'avaria', 'costura aberta');
        r := r || case when coalesce((select saldo from public.saldo_estoque where sku_id = sku_pm and local_id = loja), 0) = 18 then E'\nok     ' else E'\nFALHOU ' end || 'T13 ajuste avaria −2 → 18';

        begin
            perform public.ajustar_estoque(loja, sku_pm, -1, 'outro');
            r := r || E'\nFALHOU T14 motivo "outro" sem observação deveria falhar';
        exception when others then
            r := r || E'\nok     T14 motivo "outro" exige observação';
        end;

        begin
            perform public.ajustar_estoque(loja, sku_pm, -100, 'perda');
            r := r || E'\nFALHOU T15 ajuste não deveria deixar saldo negativo';
        exception when others then
            r := r || E'\nok     T15 ajuste não deixa saldo negativo';
        end;

        -- ---------------------------------------------------------------------
        -- Cancelamento de entrada (estorno)
        -- ---------------------------------------------------------------------
        perform public.cancelar_entrada(ent2, 'Nota lançada em duplicidade');
        r := r || case when coalesce((select saldo from public.saldo_estoque where sku_id = sku_pm and local_id = loja), 0) = 3
                         and (select status from public.entrada where id = ent2) = 'cancelada'
                         and exists (select 1 from public.movimento_estoque where documento_id = ent2 and tipo = 'estorno')
                       then E'\nok     ' else E'\nFALHOU ' end || 'T16 cancelar entrada finalizada gera estorno (saldo 3)';

        begin
            perform public.cancelar_entrada(ent1, 'teste');
            r := r || E'\nFALHOU T17 não deveria estornar mais do que há no local';
        exception when others then
            r := r || E'\nok     T17 cancelamento recusado quando a mercadoria já saiu';
        end;

        ent3 := public.criar_entrada(loja);
        perform public.cancelar_entrada(ent3, 'aberta por engano');
        r := r || case when (select status from public.entrada where id = ent3) = 'cancelada'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T18 rascunho cancelado sem movimento';

        -- ---------------------------------------------------------------------
        -- Balanço
        -- ---------------------------------------------------------------------
        bal := public.abrir_balanco(loja, 'parcial');
        perform public.registrar_contagem(bal, sku_pm, 1);          -- bipe
        n := public.registrar_contagem(bal, sku_pm, 1);             -- bipe
        r := r || case when n = 2 then E'\nok     ' else E'\nFALHOU ' end || 'T19 dois bipes somam contagem 2';

        begin
            perform public.abrir_balanco(loja, 'total');
            r := r || E'\nFALHOU T20 não deveria abrir 2 balanços no mesmo local';
        exception when others then
            r := r || E'\nok     T20 um balanço aberto por local';
        end;

        res := public.finalizar_balanco(bal);
        r := r || case when coalesce((select saldo from public.saldo_estoque where sku_id = sku_pm and local_id = loja), 0) = 2 and coalesce((select saldo from public.saldo_estoque where sku_id = sku_bm and local_id = loja), 0) = 5
                         and (res->>'diferenca_pecas')::int = -1
                       then E'\nok     ' else E'\nFALHOU ' end || 'T21 balanço parcial: PRE-M 3→2, BRA-M intocado (5)';

        bal := public.abrir_balanco(deposito, 'total');
        perform public.registrar_contagem(bal, sku_bm, 1);
        perform public.finalizar_balanco(bal);
        r := r || case when coalesce((select saldo from public.saldo_estoque where sku_id = sku_pm and local_id = deposito), 0) = 0 and coalesce((select saldo from public.saldo_estoque where sku_id = sku_bm and local_id = deposito), 0) = 1
                       then E'\nok     ' else E'\nFALHOU ' end || 'T22 balanço total: não contado zera (PRE-M 5→0), contado entra (BRA-M 1)';

        -- custo_unit não é legível pelo app (nem pelo gerente); confere como admin.
        execute 'reset role';
        select count(*) into n from public.movimento_estoque where documento_id = bal and custo_unit = 45;
        r := r || case when n = 2 then E'\nok     ' else E'\nFALHOU ' end || 'T23 ajustes do balanço valorizados pelo custo vigente (45)';
        execute 'set local role authenticated';

        -- ---------------------------------------------------------------------
        -- Vendedor
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);

        select saldo into n from public.estoque_consulta where codigo_sku = 'BIQ0001-PRE-M' and local = 'Loja';
        r := r || case when n = 2 then E'\nok     ' else E'\nFALHOU ' end || 'T24 vendedor consulta saldo (PRE-M loja = 2)';

        begin
            select max(custo_unit) into v_num from public.movimento_estoque;
            r := r || E'\nFALHOU T25 vendedor não deveria ler custo_unit';
        exception when insufficient_privilege then
            r := r || E'\nok     T25 vendedor não lê custo dos movimentos';
        end;

        select count(*) into n from public.entrada;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T26 vendedor não vê entradas (têm custo)';

        begin
            perform public.ajustar_estoque(loja, sku_pm, -1, 'perda');
            r := r || E'\nFALHOU T27 vendedor não deveria ajustar estoque';
        exception when others then
            r := r || E'\nok     T27 vendedor não ajusta estoque';
        end;

        begin
            insert into public.movimento_estoque (empresa_id, sku_id, local_id, tipo, quantidade)
            values (emp_a, sku_pm, loja, 'entrada', 1000);
            r := r || E'\nFALHOU T28 gravação direta no livro deveria ser negada';
        exception when insufficient_privilege then
            r := r || E'\nok     T28 ninguém grava direto no livro de estoque';
        end;

        -- ---------------------------------------------------------------------
        -- Gerente B
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g2, 'role', 'authenticated')::text, true);

        select count(*) into n from public.movimento_estoque;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T29 gerente B não vê movimentos da A';

        begin
            perform public.ajustar_estoque(loja, sku_pm, 1, 'perda');
            r := r || E'\nFALHOU T30 gerente B não deveria mexer no estoque da A';
        exception when others then
            r := r || E'\nok     T30 gerente B não mexe no estoque da A';
        end;

        execute 'reset role';
        execute 'set local role anon';
        begin
            select count(*) into n from public.saldo_estoque;
            r := r || E'\nFALHOU T31 anon não deveria ler saldo';
        exception when insufficient_privilege then
            r := r || E'\nok     T31 não logado não lê estoque';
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

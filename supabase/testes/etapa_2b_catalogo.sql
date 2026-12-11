-- =============================================================================
-- Teste da migration 2b — catálogo
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_2b_catalogo.sql
--
-- NÃO deixa rastro: termina com erro proposital ("RESULTADO ...") e o
-- Postgres desfaz tudo. A sequence do código da empresa volta ao valor de antes.
-- Pode rodar com dados reais no banco.
-- =============================================================================
do $teste$
declare
    seq_val     bigint;
    ean1        text;   -- 1º EAN esperado da empresa A
    seq_called  boolean;
    r        text := '';
    u_g1     uuid := gen_random_uuid();   -- gerente A
    u_v1     uuid := gen_random_uuid();   -- vendedor A
    u_g2     uuid := gen_random_uuid();   -- gerente B
    emp_a    uuid;
    emp_b    uuid;
    t_p      uuid;  t_m uuid;  t_g uuid;  t_gg uuid;
    t_b_p    uuid;                        -- tamanho P da empresa B
    cat      uuid;
    cor_pre  uuid;  cor_bra uuid;
    forn     uuid;
    col      uuid;
    prod     uuid;
    prod2    uuid;
    sku_a    uuid;                        -- um SKU da empresa A
    v_txt    text;
    n        bigint;
    v_num    numeric;
begin
    -- Guarda o contador de código de empresa para devolver no fim (sequence não volta com rollback).
    select last_value, is_called into seq_val, seq_called from public.empresa_codigo_seq;

    begin
        -- ---------------------------------------------------------------------
        -- Preparação (administrador)
        -- ---------------------------------------------------------------------
        insert into auth.users (id, email, aud, role) values
            (u_g1, 'g1@teste.local', 'authenticated', 'authenticated'),
            (u_v1, 'v1@teste.local', 'authenticated', 'authenticated'),
            (u_g2, 'g2@teste.local', 'authenticated', 'authenticated');

        emp_a := public.criar_empresa('Empresa Teste A', 'g1@teste.local', 'Gerente A');
        emp_b := public.criar_empresa('Empresa Teste B', 'g2@teste.local', 'Gerente B');
        insert into public.usuario_empresa (empresa_id, user_id, nome, perfil, desconto_max_pct)
        values (emp_a, u_v1, 'Vendedor A', 'vendedor', 10);

        select count(*) into n from public.tamanho where empresa_id = emp_a;
        r := r || case when n = 6 then E'\nok     ' else E'\nFALHOU ' end || 'T01 criar_empresa semeia 6 tamanhos (' || n || ')';

        select id into t_p  from public.tamanho where empresa_id = emp_a and nome = 'P';
        select id into t_m  from public.tamanho where empresa_id = emp_a and nome = 'M';
        select id into t_g  from public.tamanho where empresa_id = emp_a and nome = 'G';
        select id into t_gg from public.tamanho where empresa_id = emp_a and nome = 'GG';
        select id into t_b_p from public.tamanho where empresa_id = emp_b and nome = 'P';

        -- ---------------------------------------------------------------------
        -- GERENTE A monta o catálogo
        -- ---------------------------------------------------------------------
        execute 'set local role authenticated';
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);

        insert into public.categoria (empresa_id, nome, codigo) values (emp_a, 'Biquíni', null)
        returning id into cat;
        select codigo into v_txt from public.categoria where id = cat;
        r := r || case when v_txt = '01' then E'\nok     ' else E'\nFALHOU ' end || 'T02 categoria sem código ganha 01 automático';

        begin
            insert into public.categoria (empresa_id, nome, codigo) values (emp_a, 'Maiô', '123');
            r := r || E'\nFALHOU T03 código de categoria com 3 dígitos deveria ser recusado';
        exception when others then
            r := r || E'\nok     T03 código inválido recusado';
        end;

        insert into public.cor (empresa_id, nome, codigo) values (emp_a, 'Preto', '1') returning id into cor_pre;
        insert into public.cor (empresa_id, nome, codigo) values (emp_a, 'Branco', '02') returning id into cor_bra;
        r := r || E'\nok     T04 cores cadastradas';

        insert into public.fornecedor (empresa_id, nome, documento)
        values (emp_a, 'Confecções Mar', '12.345.678/0001-90') returning id into forn;
        select documento into v_txt from public.fornecedor where id = forn;
        r := r || case when v_txt = '12345678000190' then E'\nok     ' else E'\nFALHOU ' end || 'T05 CNPJ com pontuação gravado só com números';

        begin
            insert into public.fornecedor (empresa_id, nome, documento) values (emp_a, 'X', '123');
            r := r || E'\nFALHOU T06 documento com 3 dígitos deveria ser recusado';
        exception when others then
            r := r || E'\nok     T06 documento inválido recusado';
        end;

        insert into public.colecao (empresa_id, nome) values (emp_a, 'Verão 2027') returning id into col;

        perform public.definir_grade(cat, array[t_p, t_m, t_g]);
        select count(*) into n from public.categoria_tamanho where categoria_id = cat and ativo;
        r := r || case when n = 3 then E'\nok     ' else E'\nFALHOU ' end || 'T07 grade da categoria com P, M, G (' || n || ')';

        begin
            perform public.definir_grade(cat, array[t_p, t_b_p]);
            r := r || E'\nFALHOU T08 grade não deveria aceitar tamanho de outra empresa';
        exception when others then
            r := r || E'\nok     T08 grade recusa tamanho de outra empresa';
        end;

        prod  := public.criar_produto(cat, 'Biquíni cortininha', forn, col);
        prod2 := public.criar_produto(cat, 'Biquíni asa delta');
        select string_agg(referencia, ',' order by referencia) into v_txt from public.produto;
        r := r || case when v_txt = '010001,010002' then E'\nok     ' else E'\nFALHOU ' end || 'T09 referências 010001 e 010002 (' || v_txt || ')';

        n := public.gerar_skus(prod, array[cor_pre, cor_bra], array[t_p, t_m]);
        r := r || case when n = 4 then E'\nok     ' else E'\nFALHOU ' end || 'T10 2 cores × 2 tamanhos = 4 SKUs (' || n || ')';

        select id into sku_a from public.sku where codigo_sku = '010001-01-M';
        r := r || case when sku_a is not null
                       then E'\nok     ' else E'\nFALHOU ' end || 'T11 código SKU no formato 010001-01-M';

        -- 1º EAN da empresa A: 2 + código da empresa (3) + 00000001 + dígito GS1.
        -- Com a empresa 001 dá 2001000000012 (dígito 2 conferido à mão).
        select '2' || lpad(codigo::text, 3, '0') || '00000001' into ean1 from public.empresa where id = emp_a;
        ean1 := ean1 || public.ean13_digito(ean1)::text;
        r := r || case when exists (select 1 from public.sku where ean = ean1)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T12 primeiro EAN = ' || ean1 || ' (empresa 001 → 2001000000012)';

        select count(*) into n from public.sku
         where right(ean, 1)::int <> public.ean13_digito(left(ean, 12));
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T13 todos os EANs com dígito verificador correto';

        n := public.gerar_skus(prod, array[cor_pre, cor_bra], array[t_p, t_m]);
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T14 gerar de novo não duplica SKUs';

        begin
            perform public.gerar_skus(prod, array[cor_pre], array[t_gg]);
            r := r || E'\nFALHOU T15 GG está fora da grade e deveria ser recusado';
        exception when others then
            r := r || E'\nok     T15 tamanho fora da grade recusado';
        end;

        begin
            update public.cor set codigo = '09' where id = cor_pre;
            r := r || E'\nFALHOU T16 código de cor em uso não deveria mudar';
        exception when others then
            r := r || E'\nok     T16 código de cor em uso não muda';
        end;

        begin
            update public.categoria set codigo = '09' where id = cat;
            r := r || E'\nFALHOU T17 código de categoria em uso não deveria mudar';
        exception when others then
            r := r || E'\nok     T17 código de categoria em uso não muda';
        end;

        begin
            update public.produto set categoria_id = cat where id = prod;
            r := r || E'\nFALHOU T18 categoria do produto não deveria ser alterável';
        exception when insufficient_privilege then
            r := r || E'\nok     T18 categoria do produto não muda (permissão negada)';
        end;

        begin
            insert into public.produto (empresa_id, referencia, descricao, categoria_id)
            values (emp_a, '019999', 'pirata', cat);
            r := r || E'\nFALHOU T19 produto só deveria nascer por criar_produto';
        exception when insufficient_privilege then
            r := r || E'\nok     T19 produto não é inserido direto na tabela';
        end;

        begin
            perform public.definir_preco(prod, 0, 10);
            r := r || E'\nFALHOU T20 preço zero deveria ser recusado';
        exception when others then
            r := r || E'\nok     T20 preço zero recusado';
        end;

        begin
            perform public.definir_preco(prod, 89.90, null);
            r := r || E'\nFALHOU T21 preço sem custo deveria ser recusado';
        exception when others then
            r := r || E'\nok     T21 preço sem custo recusado';
        end;

        perform public.definir_preco(prod, 89.90, 35);
        perform public.definir_preco(prod, 99.90, 35);
        select count(*) filter (where fim is null), count(*) into n, v_num from public.preco where produto_id = prod;
        r := r || case when n = 1 and v_num = 2 then E'\nok     ' else E'\nFALHOU ' end || 'T22 troca de preço: 2 registros, 1 vigente';

        select custo into v_num from public.precos_com_custo(emp_a) where produto_id = prod;
        r := r || case when v_num = 35 then E'\nok     ' else E'\nFALHOU ' end || 'T23 gerente vê o custo (35)';

        insert into public.sku_codigo_barras (empresa_id, sku_id, codigo)
        select emp_a, id, '7891234567895' from public.sku where codigo_sku = '010001-01-M';
        r := r || E'\nok     T24 EAN de fábrica cadastrado';

        begin
            insert into public.sku_codigo_barras (empresa_id, sku_id, codigo)
            select emp_a, id, ean1 from public.sku where codigo_sku = '010001-02-P';
            r := r || E'\nFALHOU T25 código igual a EAN interno deveria ser recusado';
        exception when others then
            r := r || E'\nok     T25 código de fábrica não repete EAN interno';
        end;

        -- ---------------------------------------------------------------------
        -- VENDEDOR A
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);

        select preco_venda into v_num from public.preco_vigente where produto_id = prod;
        r := r || case when v_num = 99.90 then E'\nok     ' else E'\nFALHOU ' end || 'T26 vendedor vê o preço vigente (99,90)';

        r := r || case when not exists (select 1 from public.preco_vigente where produto_id = prod2)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T27 produto sem preço não aparece em preco_vigente';

        begin
            select custo into v_num from public.preco where produto_id = prod and fim is null;
            r := r || E'\nFALHOU T28 vendedor não deveria ler o custo';
        exception when insufficient_privilege then
            r := r || E'\nok     T28 vendedor não lê o custo (permissão negada)';
        end;

        begin
            perform * from public.precos_com_custo(emp_a);
            r := r || E'\nFALHOU T29 vendedor não deveria usar precos_com_custo';
        exception when others then
            r := r || E'\nok     T29 precos_com_custo bloqueado para vendedor';
        end;

        begin
            insert into public.categoria (empresa_id, nome, codigo) values (emp_a, 'Maiô', '02');
            r := r || E'\nFALHOU T30 vendedor não deveria cadastrar categoria';
        exception when others then
            r := r || E'\nok     T30 vendedor não cadastra categoria';
        end;

        begin
            perform public.criar_produto(cat, 'Tentativa do vendedor');
            r := r || E'\nFALHOU T31 vendedor não deveria criar produto';
        exception when others then
            r := r || E'\nok     T31 vendedor não cria produto';
        end;

        -- ---------------------------------------------------------------------
        -- GERENTE B
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g2, 'role', 'authenticated')::text, true);

        select count(*) into n from public.produto;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T32 gerente B não vê produtos da A';

        select count(*) into n from public.tamanho;
        r := r || case when n = 6 then E'\nok     ' else E'\nFALHOU ' end || 'T33 gerente B vê só os próprios 6 tamanhos (' || n || ')';

        begin
            perform public.gerar_skus(prod, array[cor_pre], array[t_g]);
            r := r || E'\nFALHOU T34 gerente B não deveria gerar SKU no produto da A';
        exception when others then
            r := r || E'\nok     T34 gerente B não mexe no produto da A';
        end;

        -- Mesmo sabendo o id de um SKU da A, a FK composta (empresa_id, sku_id) barra.
        begin
            insert into public.sku_codigo_barras (empresa_id, sku_id, codigo)
            values (emp_b, sku_a, '7890000000001');
            r := r || E'\nFALHOU T35 gerente B não deveria ligar código a SKU da A';
        exception when foreign_key_violation then
            r := r || E'\nok     T35 código de barras não liga a SKU de outra empresa (FK composta)';
        end;

        -- Não logado
        execute 'reset role';
        execute 'set local role anon';
        begin
            select count(*) into n from public.produto;
            r := r || E'\nFALHOU T36 anon não deveria ler produto';
        exception when insufficient_privilege then
            r := r || E'\nok     T36 não logado não lê catálogo';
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

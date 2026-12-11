-- =============================================================================
-- Teste da etapa 3i — sigla da loja, código da venda (SBE-482913) e
-- códigos numéricos de produto (010012-01-M)
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_3i_codigo_venda.sql
--
-- NÃO deixa rastro: termina com erro proposital ("RESULTADO ...") e o
-- Postgres desfaz tudo. A sequence do código da empresa volta ao valor de antes.
-- =============================================================================
do $teste$
declare
    seq_val     bigint;
    seq_called  boolean;
    r        text := '';
    u_g1     uuid := gen_random_uuid();
    u_g2     uuid := gen_random_uuid();
    emp_a    uuid;  emp_b uuid;
    loja     uuid;
    cx1      uuid;  ses uuid;
    v1       uuid;
    v_cod    text;
    cat      uuid;  cor1 uuid;  t_m uuid;  prod uuid;
    n        bigint;
begin
    select last_value, is_called into seq_val, seq_called from public.empresa_codigo_seq;

    begin
        -- Preparação
        insert into auth.users (id, email, aud, role) values
            (u_g1, 'g1@teste.local', 'authenticated', 'authenticated'),
            (u_g2, 'g2@teste.local', 'authenticated', 'authenticated');
        emp_a := public.criar_empresa('Empresa Teste A', 'g1@teste.local', 'Gerente A', 'qzx');
        emp_b := public.criar_empresa('Empresa Teste B', 'g2@teste.local', 'Gerente B');
        select id into loja from public.local where empresa_id = emp_a;
        select id into t_m  from public.tamanho where empresa_id = emp_a and nome = 'M';

        -- T09 sigla informada é gravada em maiúsculas
        select sigla into v_cod from public.empresa where id = emp_a;
        r := r || case when v_cod = 'QZX' then E'\nok     ' else E'\nFALHOU ' end || 'T09 sigla da loja informada (QZX)';

        -- T10 loja sem sigla informada ganha uma de 3 letras, diferente das outras
        select sigla into v_cod from public.empresa where id = emp_b;
        r := r || case when v_cod ~ '^[A-Z]{3}$' and v_cod <> 'QZX' then E'\nok     ' else E'\nFALHOU ' end || 'T10 loja sem sigla ganha uma automática (' || v_cod || ')';

        -- T11 sigla repetida é recusada
        begin
            perform public.criar_empresa('Outra', 'g2@teste.local', 'X', 'QZX');
            r := r || E'\nFALHOU T11 sigla repetida deveria ser recusada';
        exception when others then
            r := r || E'\nok     T11 sigla repetida recusada';
        end;

        execute 'set local role authenticated';
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);

        insert into public.caixa (empresa_id, local_id, nome) values (emp_a, loja, 'Caixa 1') returning id into cx1;
        ses := public.abrir_caixa(cx1, 100);

        -- T01 venda nova nasce com código de 6 caracteres sem I, L, O, 0, 1
        v1 := public.abrir_venda(ses);
        select codigo into v_cod from public.venda where id = v1;
        r := r || case when v_cod ~ '^QZX-[0-9]{6}$'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T01 venda nova tem código sigla + 6 dígitos (' || coalesce(v_cod, 'nulo') || ')';

        -- T02 30 vendas, 30 códigos diferentes
        perform public.cancelar_venda(v1, 'teste');          -- 5d: uma venda aberta por vez
        for n in 1..29 loop
            perform public.cancelar_venda(public.abrir_venda(ses), 'teste');
        end loop;
        select count(distinct codigo) into n from public.venda where empresa_id = emp_a;
        r := r || case when n = 30 then E'\nok     ' else E'\nFALHOU ' end || 'T02 30 vendas com 30 códigos diferentes (' || n || ')';

        -- T03 o número sequencial continua existindo
        select max(numero) into n from public.venda where empresa_id = emp_a;
        r := r || case when n = 30 then E'\nok     ' else E'\nFALHOU ' end || 'T03 número sequencial segue (1 a 30)';

        -- T04 o app acha a venda pelo código
        select count(*) into n from public.venda where empresa_id = emp_a and codigo = v_cod;
        r := r || case when n = 1 then E'\nok     ' else E'\nFALHOU ' end || 'T04 gerente acha a venda pelo código';

        -- T12 a T14 códigos numéricos de produto
        insert into public.categoria (empresa_id, nome) values (emp_a, 'Biquíni') returning id into cat;
        insert into public.cor (empresa_id, nome) values (emp_a, 'Preto') returning id into cor1;
        select codigo into v_cod from public.categoria where id = cat;
        r := r || case when v_cod = '01' then E'\nok     ' else E'\nFALHOU ' end || 'T12 categoria nova ganha código 01';
        perform public.definir_grade(cat, array[t_m]);
        prod := public.criar_produto(cat, 'Biquíni teste');
        perform public.gerar_skus(prod, array[cor1], array[t_m]);
        select referencia into v_cod from public.produto where id = prod;
        r := r || case when v_cod = '010001' then E'\nok     ' else E'\nFALHOU ' end || 'T13 referência em números (' || v_cod || ')';
        select codigo_sku into v_cod from public.sku where produto_id = prod;
        r := r || case when v_cod = '010001-01-M' then E'\nok     ' else E'\nFALHOU ' end || 'T14 código da peça (' || v_cod || ')';

        -- T05 outra empresa não enxerga a venda pelo código
        perform set_config('request.jwt.claims', json_build_object('sub', u_g2, 'role', 'authenticated')::text, true);
        select count(*) into n from public.venda where codigo = v_cod;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T05 outra empresa não vê a venda pelo código';

        -- T06 o código não muda (nem pelo administrador)
        execute 'reset role';
        begin
            update public.venda set codigo = 'QZX-000000' where id = v1;
            r := r || E'\nFALHOU T06 trocar o código deveria ser recusado';
        exception when others then
            r := r || E'\nok     T06 código não pode ser alterado';
        end;

        -- T07 código informado na criação é ignorado (o banco sorteia)
        insert into public.venda (empresa_id, numero, sessao_id, local_id, canal, vendedor_id, codigo)
        select empresa_id, 999, sessao_id, local_id, canal, vendedor_id, 'QZX-000000' from public.venda where id = v1
        returning codigo into v_cod;
        r := r || case when v_cod <> 'QZX-000000' and v_cod ~ '^QZX-[0-9]{6}$' then E'\nok     ' else E'\nFALHOU ' end || 'T07 código informado é trocado pelo sorteado';

        -- T08 nenhuma venda no banco sem código
        select count(*) into n from public.venda where codigo is null;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T08 todas as vendas do banco têm código';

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

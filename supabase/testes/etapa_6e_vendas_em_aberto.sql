-- =============================================================================
-- Teste da etapa 6e — vendas em aberto (sem venda vazia, entrar na venda) e reconectar aparelho
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_6e_vendas_em_aberto.sql
-- NÃO deixa rastro (rollback proposital). Sequence do código da empresa volta.
-- "Logar" como um aparelho = claims do login da loja + session_id daquele aparelho.
-- =============================================================================
do $teste$
declare
    seq_val     bigint;
    seq_called  boolean;
    r        text := '';
    v_hint   text;
    u_g1     uuid := gen_random_uuid();    -- gerente (e-mail)
    u_l      uuid := gen_random_uuid();    -- login da loja
    s1       uuid := gen_random_uuid();    -- celular 1
    s2       uuid := gen_random_uuid();    -- celular 2
    s3       uuid := gen_random_uuid();    -- celular 1 de novo, depois de perder a chave
    c3       text;  tok3 text;
    c1       text;  c2 text;  cg text;
    emp      uuid;  loja uuid;  ue_g1 uuid;
    cat      uuid;  cor_pre uuid;  t_m uuid;  prod uuid;  sku_pm uuid;  ent uuid;
    cx1      uuid;  cx2 uuid;  ses uuid;  ses2 uuid;
    ap1      uuid;  ap2 uuid;  tok1 text;  tok2 text;
    ana      uuid;  cod_ana text;  bia uuid;  cod_bia text;
    v1       uuid;  v2 uuid;  v3 uuid;
    res      jsonb;
    n        bigint;
begin
    select last_value, is_called into seq_val, seq_called from public.empresa_codigo_seq;

    begin
        -- ---------------------------------------------------------------------
        -- Preparação: loja, peça com estoque, dois caixas, duas vendedoras
        -- ---------------------------------------------------------------------
        insert into auth.users (id, email, aud, role) values
            (u_g1, 'g1@teste.local', 'authenticated', 'authenticated'),
            (u_l,  'lojae@lojas.selling.app', 'authenticated', 'authenticated');
        insert into auth.sessions (id, user_id, created_at) values (s1, u_l, now()), (s2, u_l, now());
        c1 := json_build_object('sub', u_l, 'role', 'authenticated', 'session_id', s1)::text;
        c2 := json_build_object('sub', u_l, 'role', 'authenticated', 'session_id', s2)::text;
        cg := json_build_object('sub', u_g1, 'role', 'authenticated')::text;

        emp := public.criar_empresa('Empresa Teste E', 'g1@teste.local', 'Gerente C');
        select id into loja  from public.local where empresa_id = emp;
        select id into ue_g1 from public.usuario_empresa where user_id = u_g1;
        select id into t_m   from public.tamanho where empresa_id = emp and nome = 'M';
        perform public.definir_login_loja(emp, 'lojae');

        execute 'set local role authenticated';
        perform set_config('request.jwt.claims', cg, true);
        insert into public.categoria (empresa_id, nome, codigo) values (emp, 'Biquíni', '01') returning id into cat;
        insert into public.cor (empresa_id, nome, codigo) values (emp, 'Preto', '01') returning id into cor_pre;
        perform public.definir_grade(cat, array[t_m]);
        prod := public.criar_produto(cat, 'Biquíni cortininha');
        perform public.gerar_skus(prod, array[cor_pre], array[t_m]);
        select id into sku_pm from public.sku where empresa_id = emp and codigo_sku = '010001-01-M';
        perform public.definir_preco(prod, 100, 40);
        ent := public.criar_entrada(loja);
        perform public.salvar_item_entrada(ent, sku_pm, 10, 40);
        perform public.finalizar_entrada(ent);
        insert into public.caixa (empresa_id, local_id, nome) values (emp, loja, 'Caixa da loja') returning id into cx1;
        insert into public.caixa (empresa_id, local_id, nome) values (emp, loja, 'Caixa 2') returning id into cx2;
        perform public.definir_meu_pin(emp, '123456');
        res := public.cadastrar_vendedor(emp, 'Ana', 10);  ana := (res->>'usuario_id')::uuid;  cod_ana := res->>'codigo';
        res := public.cadastrar_vendedor(emp, 'Bia', 10);  bia := (res->>'usuario_id')::uuid;  cod_bia := res->>'codigo';

        -- dois celulares liberados
        perform set_config('request.jwt.claims', c1, true);
        perform public.loja_estado(null);
        res := public.liberar_aparelho('Celular da Ana', ue_g1, '123456');  tok1 := res->>'token';  ap1 := (res->>'aparelho_id')::uuid;
        perform set_config('request.jwt.claims', c2, true);
        perform public.loja_estado(null);
        res := public.liberar_aparelho('Celular da Bia', ue_g1, '123456');  tok2 := res->>'token';  ap2 := (res->>'aparelho_id')::uuid;

        -- ---------------------------------------------------------------------
        -- Os dois no mesmo caixa
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', cg, true);
        perform public.vincular_caixa(cx1, ap1);
        perform public.vincular_caixa(cx1, ap2);
        perform public.vincular_caixa(cx1, ap2);   -- repetir não faz nada
        select count(*) into n from public.terminal where caixa_id = cx1 and ativo;
        r := r || case when n = 2 then E'\nok     ' else E'\nFALHOU ' end || 'S01 dois celulares ligados ao mesmo caixa';

        perform set_config('request.jwt.claims', c1, true);
        perform public.loja_estado(tok1);
        perform public.entrar_caixa();
        perform public.identificar_vendedor(cod_ana);
        ses := public.abrir_caixa(cx1, 50);

        perform set_config('request.jwt.claims', c2, true);
        perform public.loja_estado(tok2);
        res := public.entrar_caixa();
        r := r || case when (res->>'sessao_id')::uuid = ses and res->>'caixa_nome' = 'Caixa da loja'
                       then E'\nok     ' else E'\nFALHOU ' end || 'S02 celular 2 vê o caixa que o celular 1 abriu (mesma gaveta)';
        perform public.identificar_vendedor(cod_bia);

        -- ---------------------------------------------------------------------
        -- Venda vazia não aparece; venda com peça aparece para o outro celular
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', c1, true);
        v1 := public.abrir_venda(ses);                 -- Ana abriu e não bipou nada
        perform set_config('request.jwt.claims', c2, true);
        v2 := public.abrir_venda(ses);                 -- Bia bipou uma peça e largou
        perform public.incluir_item(v2, '010001-01-M');

        perform set_config('request.jwt.claims', c1, true);
        select count(*) into n from public.vendas_em_aberto();
        r := r || case when n = 1 then E'\nok     ' else E'\nFALHOU ' end || 'T01 venda vazia não aparece em vendas em aberto';
        r := r || case when exists (select 1 from public.vendas_em_aberto()
                                     where venda_id = v2 and not deste_aparelho and aparelho = 'Celular da Bia'
                                       and vendedor = 'Bia' and pecas = 1 and total = 100)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T02 celular da Ana vê a venda da Bia (aparelho, vendedora, peças, total)';

        -- ---------------------------------------------------------------------
        -- Entrar na venda do outro celular
        -- ---------------------------------------------------------------------
        perform public.assumir_venda(v2);
        r := r || case when (select status from public.venda where id = v1) = 'cancelada'
                         and (public.minha_venda_aberta()->>'id')::uuid = v2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T03 Ana entra na venda da Bia (a vazia dela é descartada)';
        r := r || case when (select vendedor_id from public.venda where id = v2) = bia
                       then E'\nok     ' else E'\nFALHOU ' end || 'T04 a vendedora da venda continua a Bia';

        perform set_config('request.jwt.claims', c2, true);
        begin
            perform public.incluir_item(v2, '010001-01-M');
            r := r || E'\nFALHOU T05 o celular da Bia não deveria mais mexer na venda';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'venda_de_outro_aparelho' then E'\nok     ' else E'\nFALHOU ' end || 'T05 celular que perdeu a venda recebe a dica venda_de_outro_aparelho';
        end;

        v3 := public.abrir_venda(ses);
        perform public.incluir_item(v3, '010001-01-M');
        perform set_config('request.jwt.claims', c1, true);
        begin
            perform public.assumir_venda(v3);
            r := r || E'\nFALHOU T06 não deveria entrar em outra venda tendo uma com peças';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'venda_em_andamento' then E'\nok     ' else E'\nFALHOU ' end || 'T06 aparelho com venda em andamento não entra em outra';
        end;

        perform set_config('request.jwt.claims', cg, true);
        begin
            perform public.assumir_venda(v3);
            r := r || E'\nFALHOU T07 gerente pelo e-mail (sem aparelho de caixa) não deveria assumir';
        exception when others then
            r := r || case when sqlerrm like '%aparelho de caixa%' then E'\nok     ' else E'\nFALHOU ' end || 'T07 só aparelho de caixa entra em venda em aberto';
        end;

        -- ---------------------------------------------------------------------
        -- Fechar: vendas vazias somem sozinhas; com peça, recusa
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', c1, true);
        perform public.registrar_pagamento(v2, 'dinheiro', 100);
        perform public.finalizar_venda(v2);

        res := public.autorizar_com_pin(ue_g1, '123456', 'fechar_caixa', 'Fim do dia');
        begin
            perform public.fechar_caixa(ses, 150, (res->>'autorizacao_id')::uuid);
            r := r || E'\nFALHOU T08 não deveria fechar com venda com peça em aberto';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'venda_em_andamento' and sqlerrm like '%Entre na venda%' then E'\nok     ' else E'\nFALHOU ' end || 'T08 fechamento recusa venda com peça e manda entrar nela';
        end;

        perform set_config('request.jwt.claims', c2, true);
        perform public.cancelar_item((select id from public.venda_item where venda_id = v3));   -- v3 ficou vazia
        perform set_config('request.jwt.claims', c1, true);
        res := public.autorizar_com_pin(ue_g1, '123456', 'fechar_caixa', 'Fim do dia');
        perform public.fechar_caixa(ses, 150, (res->>'autorizacao_id')::uuid);
        r := r || case when (select status from public.venda where id = v3) = 'cancelada'
                         and (select status from public.caixa_sessao where id = ses) = 'fechada'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T09 fechamento descarta a venda vazia sozinho e fecha';

        -- ---------------------------------------------------------------------
        -- Celular que perdeu a chave: reconecta como o MESMO aparelho
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', cg, true);
        execute 'reset role';
        insert into auth.sessions (id, user_id, created_at) values (s3, u_l, now());
        execute 'set local role authenticated';
        c3 := json_build_object('sub', u_l, 'role', 'authenticated', 'session_id', s3)::text;
        perform set_config('request.jwt.claims', c3, true);
        res := public.loja_estado(null);
        r := r || case when not (res->>'liberado')::boolean
                         and exists (select 1 from jsonb_array_elements(res->'aparelhos') e where (e->>'id')::uuid = ap1 and e->>'nome' = 'Celular da Ana')
                       then E'\nok     ' else E'\nFALHOU ' end || 'T10 tela de liberar mostra os aparelhos já liberados';

        res := public.liberar_aparelho('', ue_g1, '000000', ap1);
        r := r || case when not (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T11 reconectar exige o PIN certo do gerente';

        select count(*) into n from public.aparelho where empresa_id = emp;
        res := public.liberar_aparelho('', ue_g1, '123456', ap1);
        tok3 := res->>'token';
        r := r || case when (res->>'ok')::boolean and (res->>'aparelho_id')::uuid = ap1
                         and (select count(*) from public.aparelho where empresa_id = emp) = n
                       then E'\nok     ' else E'\nFALHOU ' end || 'T12 reconectar não cria aparelho novo';
        res := public.loja_estado(tok3);
        r := r || case when (res->>'liberado')::boolean and (res->>'aparelho_id')::uuid = ap1
                         and res->>'aparelho_nome' = 'Celular da Ana' and res->'caixa'->>'caixa_nome' = 'Caixa da loja'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T13 volta com o mesmo nome e o mesmo caixa';
        perform set_config('request.jwt.claims', c1, true);
        res := public.loja_estado(tok1);
        r := r || case when not (res->>'liberado')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T14 a chave antiga deixa de valer';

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

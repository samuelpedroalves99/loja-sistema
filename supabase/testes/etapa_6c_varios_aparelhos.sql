-- =============================================================================
-- Teste da etapa 6c — vários aparelhos (celulares) vendendo no mesmo caixa
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_6c_varios_aparelhos.sql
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
    c1       text;  c2 text;  cg text;
    emp      uuid;  loja uuid;  ue_g1 uuid;
    cat      uuid;  cor_pre uuid;  t_m uuid;  prod uuid;  sku_pm uuid;  ent uuid;
    cx1      uuid;  cx2 uuid;  ses uuid;  ses2 uuid;
    ap1      uuid;  ap2 uuid;  tok1 text;  tok2 text;
    ana      uuid;  cod_ana text;  bia uuid;  cod_bia text;
    v1       uuid;  v2 uuid;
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
            (u_l,  'lojac@lojas.selling.app', 'authenticated', 'authenticated');
        insert into auth.sessions (id, user_id, created_at) values (s1, u_l, now()), (s2, u_l, now());
        c1 := json_build_object('sub', u_l, 'role', 'authenticated', 'session_id', s1)::text;
        c2 := json_build_object('sub', u_l, 'role', 'authenticated', 'session_id', s2)::text;
        cg := json_build_object('sub', u_g1, 'role', 'authenticated')::text;

        emp := public.criar_empresa('Empresa Teste C', 'g1@teste.local', 'Gerente C');
        select id into loja  from public.local where empresa_id = emp;
        select id into ue_g1 from public.usuario_empresa where user_id = u_g1;
        select id into t_m   from public.tamanho where empresa_id = emp and nome = 'M';
        perform public.definir_login_loja(emp, 'lojac');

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
        r := r || case when n = 2 then E'\nok     ' else E'\nFALHOU ' end || 'T01 dois celulares ligados ao mesmo caixa';

        perform set_config('request.jwt.claims', c1, true);
        perform public.loja_estado(tok1);
        perform public.entrar_caixa();
        perform public.identificar_vendedor(cod_ana);
        ses := public.abrir_caixa(cx1, 50);

        perform set_config('request.jwt.claims', c2, true);
        perform public.loja_estado(tok2);
        res := public.entrar_caixa();
        r := r || case when (res->>'sessao_id')::uuid = ses and res->>'caixa_nome' = 'Caixa da loja'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T02 celular 2 vê o caixa que o celular 1 abriu (mesma gaveta)';
        perform public.identificar_vendedor(cod_bia);

        -- ---------------------------------------------------------------------
        -- Uma venda em andamento por celular, ao mesmo tempo
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', c1, true);
        v1 := public.abrir_venda(ses);
        perform public.incluir_item(v1, '010001-01-M');
        perform set_config('request.jwt.claims', c2, true);
        v2 := public.abrir_venda(ses);
        perform public.incluir_item(v2, '010001-01-M');
        r := r || case when (select vendedor_id from public.venda where id = v1) = ana
                         and (select vendedor_id from public.venda where id = v2) = bia
                       then E'\nok     ' else E'\nFALHOU ' end || 'T03 Ana e Bia vendem ao mesmo tempo no mesmo caixa';

        begin
            perform public.abrir_venda(ses);
            r := r || E'\nFALHOU T04 o celular não deveria abrir uma segunda venda';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'venda_em_andamento' then E'\nok     ' else E'\nFALHOU ' end || 'T04 cada celular tem uma venda em andamento por vez';
        end;

        begin
            perform public.incluir_item(v1, '010001-01-M');
            r := r || E'\nFALHOU T05 celular 2 não deveria mexer na venda do celular 1';
        exception when others then
            r := r || case when sqlerrm like '%outro aparelho%' then E'\nok     ' else E'\nFALHOU ' end || 'T05 um celular não mexe na venda do outro';
        end;

        begin
            perform public.cancelar_venda(v1, 'tentando cancelar a venda da Ana',
                                          (public.autorizar_com_pin(ue_g1, '123456', 'cancelar_venda', 'teste')->>'autorizacao_id')::uuid);
            r := r || E'\nFALHOU T05b celular 2 não deveria cancelar a venda do celular 1';
        exception when others then
            r := r || case when sqlerrm like '%outro aparelho%' then E'\nok     ' else E'\nFALHOU ' end || 'T05b um celular não cancela a venda do outro';
        end;

        r := r || case when (public.minha_venda_aberta()->>'id')::uuid = v2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T06 cada celular retoma a própria venda';

        -- fechar o caixa com venda em andamento em qualquer celular: recusa
        res := public.autorizar_com_pin(ue_g1, '123456', 'fechar_caixa', 'Fim do dia');
        begin
            perform public.fechar_caixa(ses, 50, (res->>'autorizacao_id')::uuid);
            r := r || E'\nFALHOU T07 não deveria fechar com venda em andamento';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'venda_em_andamento' then E'\nok     ' else E'\nFALHOU ' end || 'T07 caixa não fecha com venda em andamento em outro celular';
        end;

        perform public.registrar_pagamento(v2, 'dinheiro', 100);
        perform public.finalizar_venda(v2);

        -- ---------------------------------------------------------------------
        -- Celular tirado do caixa: a venda dele não fica presa
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', c1, true);
        perform public.cancelar_item((select id from public.venda_item where venda_id = v1),
                                     (public.autorizar_com_pin(ue_g1, '123456', 'cancelar_item', 'teste')->>'autorizacao_id')::uuid);
        perform set_config('request.jwt.claims', cg, true);
        perform public.desvincular_aparelho(ap1);
        select count(*) into n from public.terminal where caixa_id = cx1 and ativo;
        r := r || case when n = 1 and exists (select 1 from public.aparelho where id = ap1 and ativo)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T08 gerente tira um celular do caixa (continua liberado)';

        perform set_config('request.jwt.claims', c2, true);
        res := public.minha_venda_aberta();
        execute 'reset role';   -- terminal_atual é interna (o app não chama direto)
        n := case when (select terminal_id from public.venda where id = v1) = (public.terminal_atual()).id then 1 else 0 end;
        execute 'set local role authenticated';
        r := r || case when (res->>'id')::uuid = v1 and n = 1
                       then E'\nok     ' else E'\nFALHOU ' end || 'T09 venda do celular tirado é assumida por outro celular do caixa';
        perform public.cancelar_venda(v1, 'Celular saiu do caixa');
        r := r || case when (select status from public.venda where id = v1) = 'cancelada'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T10 a venda assumida pode ser cancelada';

        -- ---------------------------------------------------------------------
        -- Fechar tira a vendedora de todos os celulares do caixa
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', cg, true);
        perform public.vincular_caixa(cx1, ap1);
        perform set_config('request.jwt.claims', c1, true);
        perform public.identificar_vendedor(cod_ana);
        perform set_config('request.jwt.claims', c2, true);
        res := public.autorizar_com_pin(ue_g1, '123456', 'fechar_caixa', 'Fim do dia');
        perform public.fechar_caixa(ses, 150, (res->>'autorizacao_id')::uuid);
        execute 'reset role';
        select count(*) into n from public.terminal where caixa_id = cx1 and ativo and operador_id is not null;
        execute 'set local role authenticated';
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T11 fechar o caixa tira a vendedora de todos os celulares';

        -- ---------------------------------------------------------------------
        -- Celular de outro caixa não mexe na gaveta deste
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', cg, true);
        ses2 := public.abrir_caixa(cx1, 0);
        perform public.vincular_caixa(cx2, ap2);
        execute 'reset role';
        select count(*) into n from public.terminal where aparelho_id = ap2 and ativo;
        execute 'set local role authenticated';
        r := r || case when n = 1 and (select caixa_id from public.terminal where aparelho_id = ap2 and ativo) = cx2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T12 ligar o celular a outro caixa tira ele do primeiro';

        perform set_config('request.jwt.claims', c2, true);
        perform public.identificar_vendedor(cod_bia);
        res := public.autorizar_com_pin(ue_g1, '123456', 'sangria', 'teste');
        begin
            perform public.registrar_sangria(ses2, 10, (res->>'autorizacao_id')::uuid);
            r := r || E'\nFALHOU T13 celular do Caixa 2 não deveria tirar dinheiro do outro caixa';
        exception when others then
            r := r || case when sqlerrm like '%outro caixa%' then E'\nok     ' else E'\nFALHOU ' end || 'T13 sangria só pelo aparelho do próprio caixa';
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

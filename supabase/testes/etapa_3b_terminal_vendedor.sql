-- =============================================================================
-- Teste das migrations 3b + 3d — terminal (computador-caixa), código de vendedor
-- (sem senha desde a 3d), caixa do dia (abrir sem PIN, fechar com PIN) e
-- gerente logado autorizando sem PIN.
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_3b_terminal_vendedor.sql
--
-- NÃO deixa rastro: termina com erro proposital ("RESULTADO ...") e o
-- Postgres desfaz tudo. A sequence do código da empresa volta ao valor de antes.
-- Pode rodar com dados reais no banco.
--
-- Desde a 5b o caixa é um APARELHO liberado do login da loja (não existe mais o
-- login anônimo). "Logar" como o aparelho = claims do login da loja + session_id.
-- =============================================================================
do $teste$
declare
    seq_val     bigint;
    seq_called  boolean;
    r        text := '';
    v_hint   text;
    u_g1     uuid := gen_random_uuid();    -- gerente A (e-mail)
    u_v1     uuid := gen_random_uuid();    -- vendedor A com e-mail (para testar recusa)
    u_g2     uuid := gen_random_uuid();    -- gerente B
    u_t      uuid := gen_random_uuid();    -- login da loja A (shopa)
    s1       uuid := gen_random_uuid();    -- sessão do aparelho do Caixa 1
    s2       uuid := gen_random_uuid();    -- sessão de outro aparelho (não liberado)
    c_t      text;                         -- claims do aparelho do caixa
    c_t2     text;                         -- claims do outro aparelho
    apar     uuid;
    emp_a    uuid;  emp_b uuid;
    loja     uuid;  ue_g1 uuid;
    cat      uuid;  cor_pre uuid;  t_m uuid;  prod uuid;  sku_pm uuid;  ent uuid;
    cx1      uuid;  cx2 uuid;  ses uuid;  v1 uuid;
    vend     uuid;  cod text;  cod_g text;
    token    text;
    aut_abre uuid;
    res      jsonb;
    n        bigint;
    i        integer;
begin
    select last_value, is_called into seq_val, seq_called from public.empresa_codigo_seq;

    begin
        -- ---------------------------------------------------------------------
        -- Preparação
        -- ---------------------------------------------------------------------
        insert into auth.users (id, email, aud, role) values
            (u_g1, 'g1@teste.local', 'authenticated', 'authenticated'),
            (u_v1, 'v1@teste.local', 'authenticated', 'authenticated'),
            (u_g2, 'g2@teste.local', 'authenticated', 'authenticated');
        insert into auth.users (id, email, aud, role) values
            (u_t, 'shopa@lojas.selling.app', 'authenticated', 'authenticated');
        insert into auth.sessions (id, user_id, created_at) values (s1, u_t, now()), (s2, u_t, now());
        c_t  := json_build_object('sub', u_t, 'role', 'authenticated', 'session_id', s1)::text;
        c_t2 := json_build_object('sub', u_t, 'role', 'authenticated', 'session_id', s2)::text;
        emp_a := public.criar_empresa('Empresa Teste A', 'g1@teste.local', 'Gerente A');
        emp_b := public.criar_empresa('Empresa Teste B', 'g2@teste.local', 'Gerente B');
        insert into public.usuario_empresa (empresa_id, user_id, nome, perfil, desconto_max_pct)
        values (emp_a, u_v1, 'Vendedor com e-mail', 'vendedor', 10);
        select id into loja  from public.local where empresa_id = emp_a;
        select id into ue_g1 from public.usuario_empresa where user_id = u_g1;
        select id into t_m   from public.tamanho where empresa_id = emp_a and nome = 'M';
        perform public.definir_login_loja(emp_a, 'shopa');   -- como no SQL Editor (sem login)

        execute 'set local role authenticated';
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        insert into public.categoria (empresa_id, nome, codigo) values (emp_a, 'Biquíni', '01') returning id into cat;
        insert into public.cor (empresa_id, nome, codigo) values (emp_a, 'Preto', '01') returning id into cor_pre;
        perform public.definir_grade(cat, array[t_m]);
        prod := public.criar_produto(cat, 'Biquíni cortininha');
        perform public.gerar_skus(prod, array[cor_pre], array[t_m]);
        select id into sku_pm from public.sku where empresa_id = emp_a and codigo_sku = '010001-01-M';
        perform public.definir_preco(prod, 100, 40);
        ent := public.criar_entrada(loja);
        perform public.salvar_item_entrada(ent, sku_pm, 5, 40);
        perform public.finalizar_entrada(ent);
        insert into public.caixa (empresa_id, local_id, nome) values (emp_a, loja, 'Caixa 1') returning id into cx1;
        insert into public.caixa (empresa_id, local_id, nome) values (emp_a, loja, 'Caixa 2') returning id into cx2;
        perform public.definir_meu_pin(emp_a, '123456');

        -- ---------------------------------------------------------------------
        -- Gerente cadastra vendedor e gera códigos
        -- ---------------------------------------------------------------------
        res  := public.cadastrar_vendedor(emp_a, 'Ana Souza', 10);
        vend := (res->>'usuario_id')::uuid;
        cod  := res->>'codigo';
        r := r || case when cod ~ '^[0-9]{4}$'
                         and (select user_id from public.usuario_empresa where id = vend) is null
                       then E'\nok     ' else E'\nFALHOU ' end || 'T01 vendedor cadastrado sem e-mail, com código de 4 dígitos';

        cod_g := public.gerar_codigo_vendedor(ue_g1);
        r := r || case when cod_g ~ '^[0-9]{4}$' and cod_g <> cod
                       then E'\nok     ' else E'\nFALHOU ' end || 'T02 gerente gera código para si (diferente do da Ana)';

        begin
            perform public.gerar_codigo_vendedor(ue_g1);
            r := r || E'\nFALHOU T03 código só deveria ser gerado uma vez';
        exception when others then
            r := r || E'\nok     T03 código é gerado uma vez só';
        end;

        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);
        begin
            perform public.cadastrar_vendedor(emp_a, 'Intruso', 0);
            r := r || E'\nFALHOU T04 vendedor não deveria cadastrar vendedor';
        exception when others then
            r := r || E'\nok     T04 só gerente cadastra vendedor';
        end;
        begin
            perform public.vincular_caixa(cx1, gen_random_uuid());
            r := r || E'\nFALHOU T05 vendedor não deveria ligar aparelho ao caixa';
        exception when others then
            r := r || E'\nok     T05 só gerente liga aparelho ao caixa';
        end;

        -- ---------------------------------------------------------------------
        -- Aparelho do caixa: login da loja + liberação com PIN + ligar ao caixa
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', c_t, true);
        res := public.loja_estado(null);
        -- 6f: aparelho novo entra sozinho (sem liberação); sem ambiente ainda não lê nada
        r := r || case when (res->>'liberado')::boolean and res->>'token' is not null and res->'gerentes'->0->>'nome' = 'Gerente A'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T06 login da loja em aparelho novo: registrado sozinho, lista o gerente';
        select count(*) into n from public.estoque_consulta;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T07 aparelho sem ambiente (Gestão/Caixa) não lê nada';

        res := public.liberar_aparelho('Caixa da frente', ue_g1, '000000');
        r := r || case when not (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T08 PIN errado não libera o aparelho';

        res := public.liberar_aparelho('Caixa da frente', ue_g1, '123456');
        token := res->>'token';
        apar  := (res->>'aparelho_id')::uuid;
        res := public.loja_estado(token);
        r := r || case when (res->>'liberado')::boolean and res->>'aparelho_nome' = 'Caixa da frente' and res->'caixa' = 'null'::jsonb
                       then E'\nok     ' else E'\nFALHOU ' end || 'T09 PIN certo libera o aparelho (ainda não é caixa)';

        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        perform public.vincular_caixa(cx1, apar);
        perform set_config('request.jwt.claims', c_t, true);
        res := public.entrar_caixa();
        r := r || case when res->>'caixa_nome' = 'Caixa 1' and res->'operador' = 'null'::jsonb and res->>'sessao_id' is null
                       then E'\nok     ' else E'\nFALHOU ' end || 'T10 aparelho ligado ao Caixa 1, ninguém dentro, caixa fechado';

        -- ---------------------------------------------------------------------
        -- Terminal sem ninguém dentro / limites do terminal
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', c_t, true);
        begin
            perform public.abrir_caixa(cx1, 0);
            r := r || E'\nFALHOU T11 sem vendedor dentro não deveria abrir caixa';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'operador_obrigatorio' then E'\nok     ' else E'\nFALHOU ' end || 'T11 sem código digitado, o caixa não opera';
        end;

        select count(*) into n from public.estoque_consulta;
        r := r || case when n > 0 then E'\nok     ' else E'\nFALHOU ' end || 'T12 caixa consulta estoque da loja';

        begin
            perform public.precos_com_custo(emp_a);
            r := r || E'\nFALHOU T13 caixa não deveria ver custo';
        exception when others then
            r := r || E'\nok     T13 caixa não vê custo';
        end;
        begin
            perform public.cadastrar_vendedor(emp_a, 'Intruso', 0);
            r := r || E'\nFALHOU T14 caixa não deveria cadastrar vendedor';
        exception when others then
            r := r || E'\nok     T14 caixa não mexe na retaguarda';
        end;

        -- ---------------------------------------------------------------------
        -- Vendedora se identifica só com o código (3d: sem senha)
        -- ---------------------------------------------------------------------
        res := public.identificar_vendedor('0000');
        r := r || case when not (res->>'ok')::boolean and res->>'mensagem' = 'Código não encontrado.'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T15 código inexistente: "Código não encontrado."';
        -- (códigos sorteados vão de 1000 a 9999, então 0000 nunca existe)

        res := public.identificar_vendedor(cod);
        r := r || case when (res->>'ok')::boolean and res->>'nome' = 'Ana Souza'
                         and public.meu_terminal()->'operador'->>'nome' = 'Ana Souza'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T16 Ana digita o código e o caixa mostra o nome dela';

        -- ---------------------------------------------------------------------
        -- Caixa do dia: abre sem PIN, fecha com PIN
        -- ---------------------------------------------------------------------
        begin
            perform public.abrir_caixa(cx2, 100);
            r := r || E'\nFALHOU T17 computador do Caixa 1 não deveria abrir o Caixa 2';
        exception when others then
            r := r || E'\nok     T17 computador só opera o próprio caixa';
        end;

        ses := public.abrir_caixa(cx1, 100);
        r := r || case when (select aberta_por from public.caixa_sessao where id = ses) = vend
                         and (public.meu_terminal()->>'sessao_id')::uuid = ses
                       then E'\nok     ' else E'\nFALHOU ' end || 'T18 caixa aberto sem PIN, em nome da Ana';

        v1 := public.abrir_venda(ses);
        perform public.incluir_item(v1, '010001-01-M');
        perform public.registrar_pagamento(v1, 'dinheiro', 100);
        perform public.finalizar_venda(v1);
        r := r || case when (select vendedor_id from public.venda where id = v1) = vend
                       then E'\nok     ' else E'\nFALHOU ' end || 'T19 venda registrada com a Ana como vendedora';

        perform public.identificar_vendedor(cod_g);   -- gerente vende com o próprio código
        v1 := public.abrir_venda(ses);
        perform public.cancelar_venda(v1, 'desistiu');
        r := r || case when (select vendedor_id from public.venda where id = v1) = ue_g1
                       then E'\nok     ' else E'\nFALHOU ' end || 'T20 outro código digitado: a venda é de quem digitou';

        begin
            perform public.fechar_caixa(ses, 200);
            r := r || E'\nFALHOU T21 fechar sem PIN deveria falhar';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'pin_obrigatorio' then E'\nok     ' else E'\nFALHOU ' end || 'T21 fechar caixa exige PIN do gerente';
        end;
        res := public.autorizar_com_pin(ue_g1, '123456', 'fechar_caixa', 'Fim do dia');
        aut_abre := (res->>'autorizacao_id')::uuid;   -- conferido no T31 (o computador não lê autorizacao)
        n := public.fechar_caixa(ses, 200, aut_abre);
        r := r || case when (select status from public.caixa_sessao where id = ses) = 'fechada'
                         and public.meu_terminal()->'operador' = 'null'::jsonb
                       then E'\nok     ' else E'\nFALHOU ' end || 'T22 caixa fechado com PIN; computador fica sem ninguém';

        begin
            perform public.autorizar_como_gerente(emp_a, 'sangria', 'teste no caixa');
            r := r || E'\nFALHOU T23 no computador do caixa não deveria autorizar sem PIN';
        exception when others then
            r := r || E'\nok     T23 no computador do caixa é sempre PIN';
        end;

        -- ---------------------------------------------------------------------
        -- Gerente logado por e-mail autoriza sem PIN; vendedor não
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        ses := public.abrir_caixa(cx2, 0);
        res := public.autorizar_como_gerente(emp_a, 'fechar_caixa', 'Fechando pela retaguarda');
        n := public.fechar_caixa(ses, 0, (res->>'autorizacao_id')::uuid);
        r := r || case when (select status from public.caixa_sessao where id = ses) = 'fechada'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T24 gerente logado fecha caixa sem digitar PIN';
        begin
            perform public.autorizar_como_gerente(emp_a, 'sangria', '');
            r := r || E'\nFALHOU T25 sem motivo deveria falhar';
        exception when others then
            r := r || E'\nok     T25 autorização do gerente logado exige motivo';
        end;

        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);
        begin
            perform public.autorizar_como_gerente(emp_a, 'sangria', 'tentativa');
            r := r || E'\nFALHOU T26 vendedor não deveria autorizar sem PIN';
        exception when others then
            r := r || E'\nok     T26 vendedor logado não autoriza sem PIN';
        end;

        -- ---------------------------------------------------------------------
        -- Gerente volta à área dele no PC do caixa só com o PIN (conferir_meu_pin)
        -- ---------------------------------------------------------------------
        begin
            perform public.conferir_meu_pin(emp_a, '123456');   -- ainda como vendedor com e-mail
            r := r || E'\nFALHOU T33 vendedor não deveria usar conferir_meu_pin';
        exception when others then
            r := r || E'\nok     T33 só gerente confere o próprio PIN';
        end;

        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        res := public.conferir_meu_pin(emp_a, '9999');
        r := r || case when not (res->>'ok')::boolean and res->>'mensagem' like 'PIN incorreto%'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T34 PIN errado não destrava a área do gerente';
        res := public.conferir_meu_pin(emp_a, '123456');
        r := r || case when (res->>'ok')::boolean
                       then E'\nok     ' else E'\nFALHOU ' end || 'T35 PIN certo destrava a área do gerente';

        perform set_config('request.jwt.claims', c_t, true);
        begin
            perform public.conferir_meu_pin(emp_a, '123456');
            r := r || E'\nFALHOU T36 computador do caixa não deveria conferir PIN de gerente';
        exception when others then
            r := r || E'\nok     T36 login do computador não destrava a área do gerente';
        end;

        -- ---------------------------------------------------------------------
        -- Desativação
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g2, 'role', 'authenticated')::text, true);
        select count(*) into n from public.terminal;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T27 gerente B não vê computadores da A';

        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        perform public.desativar_terminal(cx1);
        perform set_config('request.jwt.claims', c_t, true);
        r := r || case when public.meu_terminal() is null
                       then E'\nok     ' else E'\nFALHOU ' end || 'T28 caixa desligado do aparelho deixa de operar';
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        perform public.desligar_aparelho(apar);
        perform set_config('request.jwt.claims', c_t, true);
        select count(*) into n from public.estoque_consulta;
        begin
            perform public.loja_estado(token);
            r := r || E'\nFALHOU T29 aparelho desconectado não deveria continuar logado';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when n = 0 and v_hint = 'sessao_invalida' then E'\nok     ' else E'\nFALHOU ' end || 'T29 aparelho desconectado sai do login da loja e não lê mais nada';
        end;

        execute 'reset role';
        begin
            insert into public.usuario_empresa (empresa_id, nome, perfil) values (emp_a, 'Sem acesso', 'vendedor');
            r := r || E'\nFALHOU T30 cadastro sem e-mail e sem código deveria ser recusado';
        exception when check_violation then
            r := r || E'\nok     T30 toda pessoa tem e-mail ou código';
        end;
        r := r || case when (select solicitante_id from public.autorizacao where id = aut_abre) = ue_g1
                       then E'\nok     ' else E'\nFALHOU ' end || 'T31 PIN do fechamento registrado como pedido de quem digitou o código';

        execute 'set local role anon';
        begin
            perform public.identificar_vendedor(cod);
            r := r || E'\nFALHOU T32 não logado não deveria chamar identificar_vendedor';
        exception when insufficient_privilege then
            r := r || E'\nok     T32 sem login de computador, ninguém entra por código';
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

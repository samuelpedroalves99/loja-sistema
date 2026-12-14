-- =============================================================================
-- Teste da etapa 5b — admin master, login da loja, aparelhos, Gestão com PIN,
-- travas contra chute e troca da senha da loja
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_5b_login_loja.sql
-- NÃO deixa rastro (rollback proposital). Sequence do código da empresa volta.
-- =============================================================================
do $teste$
declare
    seq_val     bigint;
    seq_called  boolean;
    r        text := '';
    v_hint   text;
    u_adm    uuid := gen_random_uuid();    -- admin master
    u_g1     uuid := gen_random_uuid();    -- gerente A por e-mail
    u_g2     uuid := gen_random_uuid();    -- gerente B por e-mail
    u_la     uuid := gen_random_uuid();    -- login da loja A
    s1       uuid := gen_random_uuid();    -- aparelho 1 (liberado)
    s2       uuid := gen_random_uuid();    -- aparelho 2 (outra sessão)
    c1       text;  c2 text;
    emp_a    uuid;  emp_b uuid;
    ue_g1    uuid;  ger_l uuid;  cod_l text;
    tok      text;  apar uuid;
    res      jsonb;
    n        bigint;
    i        integer;
begin
    select last_value, is_called into seq_val, seq_called from public.empresa_codigo_seq;

    begin
        insert into auth.users (id, email, aud, role) values
            (u_adm, 'adm@teste.local', 'authenticated', 'authenticated'),
            (u_g1,  'g1@teste.local',  'authenticated', 'authenticated'),
            (u_g2,  'g2@teste.local',  'authenticated', 'authenticated'),
            (u_la,  'lojaa@lojas.selling.app', 'authenticated', 'authenticated');
        insert into auth.sessions (id, user_id, created_at) values (s1, u_la, now()), (s2, u_la, now());
        c1 := json_build_object('sub', u_la, 'role', 'authenticated', 'session_id', s1)::text;
        c2 := json_build_object('sub', u_la, 'role', 'authenticated', 'session_id', s2)::text;

        emp_a := public.criar_empresa('Empresa Teste A', 'g1@teste.local', 'Gerente A');
        emp_b := public.criar_empresa('Empresa Teste B', 'g2@teste.local', 'Gerente B');
        select id into ue_g1 from public.usuario_empresa where user_id = u_g1;
        perform public.definir_login_loja(emp_a, 'LojaA');      -- SQL Editor; vira minúsculo
        perform public.tornar_admin('adm@teste.local');

        r := r || case when (select login_usuario from public.empresa where id = emp_a) = 'lojaa'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T01 login da loja ligado (lojaa)';

        execute 'set local role authenticated';

        -- --- admin master ------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_adm, 'role', 'authenticated')::text, true);
        n := public.admin_sincronizar();
        r := r || case when n >= 2 and public.eh_gerente(emp_a) and public.eh_gerente(emp_b)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T02 admin entra como gerente em todas as lojas';
        r := r || case when (select bool_and(eh_admin) from public.usuario_empresa where user_id = u_adm)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T03 linhas do admin marcadas como admin';
        begin
            perform public.alterar_usuario((select id from public.usuario_empresa where user_id = u_adm and empresa_id = emp_a),
                                           'X', 'gerente', 100, false);
            r := r || E'\nFALHOU T04 admin não deveria ser alterado pela tela';
        exception when others then
            r := r || E'\nok     T04 acesso do admin não muda pela tela';
        end;

        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        begin
            perform public.definir_login_loja(emp_a, 'outra');
            r := r || E'\nFALHOU T05 gerente não deveria definir login da loja';
        exception when others then
            r := r || E'\nok     T05 só o admin define o login da loja';
        end;
        res := public.definir_meu_pin(emp_a, '123456');
        begin
            perform public.definir_meu_pin(emp_a, '4321', '123456');
            r := r || E'\nFALHOU T06 PIN de 4 dígitos deveria ser recusado';
        exception when others then
            r := r || E'\nok     T06 PIN novo precisa de 6 dígitos';
        end;
        res := public.cadastrar_gerente(emp_a, 'Gerente da Loja', '654321');
        ger_l := (res->>'id')::uuid;  cod_l := res->>'codigo';
        r := r || case when cod_l ~ '^[0-9]{4}$' and (select user_id from public.usuario_empresa where id = ger_l) is null
                       then E'\nok     ' else E'\nFALHOU ' end || 'T07 gerente sem e-mail cadastrado com PIN e código';

        -- --- aparelho 1: liberar ----------------------------------------------
        perform set_config('request.jwt.claims', c1, true);
        res := public.loja_estado(null);
        r := r || case when (res->>'liberado')::boolean and res->>'token' is not null and jsonb_array_length(res->'gerentes') = 2
                         and not (res->'gerentes')::text like '%adm%'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T08 aparelho novo entra sozinho (6f): lista 2 gerentes, sem o admin';
        execute 'reset role';   -- usuario_atual é interna (o app não chama direto)
        begin
            perform public.usuario_atual(emp_a);
            r := r || E'\nFALHOU T09 aparelho sem ambiente não deveria ter identidade';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'ambiente_obrigatorio' then E'\nok     ' else E'\nFALHOU ' end || 'T09 sem Gestão/Caixa: hint ambiente_obrigatorio';
        end;
        execute 'set local role authenticated';
        res := public.liberar_aparelho('PC do escritório', ger_l, '654321');
        tok := res->>'token';  apar := (res->>'aparelho_id')::uuid;
        res := public.loja_estado(tok);
        r := r || case when (res->>'liberado')::boolean and res->>'modo' is null
                       then E'\nok     ' else E'\nFALHOU ' end || 'T10 gerente da loja libera o aparelho com PIN';

        -- --- Gestão no aparelho -------------------------------------------------
        r := r || case when not public.eh_gerente(emp_a) then E'\nok     ' else E'\nFALHOU ' end || 'T11 liberado mas sem Gestão: não é gerente';
        begin
            perform public.precos_com_custo(emp_a);
            r := r || E'\nFALHOU T12 sem Gestão não deveria ver custo';
        exception when others then
            r := r || E'\nok     T12 sem Gestão não vê custo';
        end;
        res := public.entrar_gestao(ger_l, '111111');
        r := r || case when not (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T13 PIN errado não abre a Gestão';
        res := public.entrar_gestao(ger_l, '654321');
        execute 'reset role';
        n := case when public.usuario_atual(emp_a) = ger_l then 1 else 0 end;
        execute 'set local role authenticated';
        r := r || case when (res->>'ok')::boolean and public.eh_gerente(emp_a) and n = 1
                       then E'\nok     ' else E'\nFALHOU ' end || 'T14 PIN certo: Gestão aberta em nome do gerente da loja';
        select count(*) into n from public.precos_com_custo(emp_a);
        r := r || E'\nok     T15 na Gestão o gerente vê custo';
        r := r || case when not public.eh_gerente(emp_b) then E'\nok     ' else E'\nFALHOU ' end || 'T16 Gestão da loja A não vale na B';

        res := public.definir_meu_pin(emp_a, '777777', '654321');
        r := r || case when (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T17 gerente da loja troca o próprio PIN na Gestão';

        res := public.manter_gestao();
        r := r || case when (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T18 uso da Gestão renova os 10 minutos';

        execute 'reset role';
        update public.aparelho_sessao set gestao_ate = now() - interval '1 second' where session_id = s1;
        execute 'set local role authenticated';
        r := r || case when not public.eh_gerente(emp_a) then E'\nok     ' else E'\nFALHOU ' end || 'T19 parada 10 min: Gestão tranca';
        execute 'reset role';
        begin
            perform public.usuario_atual(emp_a);
            r := r || E'\nFALHOU T20 Gestão vencida não deveria ter identidade';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'gestao_trancada' then E'\nok     ' else E'\nFALHOU ' end || 'T20 hint gestao_trancada';
        end;
        execute 'set local role authenticated';
        res := public.manter_gestao();
        r := r || case when (res->>'trancou')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T21 Gestão vencida volta para a escolha';

        -- --- aparelho 2: outra sessão, mesma senha, sem token -------------------
        perform set_config('request.jwt.claims', c2, true);
        select count(*) into n from public.usuario_empresa;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T22 outra sessão sem token não vê nada (mesmo com a senha)';
        begin
            select count(*) into n from public.aparelho_sessao;
            r := r || E'\nFALHOU T23 app não deveria ler aparelho_sessao';
        exception when insufficient_privilege then
            r := r || E'\nok     T23 app não lê aparelho_sessao';
        end;

        -- trava contra chute: 10 erros em 15 min
        for i in 1..10 loop
            res := public.liberar_aparelho('Intruso', ger_l, '000000');
        end loop;
        res := public.liberar_aparelho('Intruso', ger_l, '777777');
        r := r || case when not (res->>'ok')::boolean and res->>'mensagem' like 'Muitas tentativas%'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T24 10 erros travam a sessão (nem o PIN certo passa)';

        -- --- gerente por e-mail: aparelhos, acessos e senha da loja -------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        select count(*) into n from public.acesso_registro where empresa_id = emp_a and not ok;
        r := r || case when n >= 11 then E'\nok     ' else E'\nFALHOU ' end || 'T25 gerente vê as tentativas erradas (' || n || ')';
        begin
            select count(*) into n from (select token_hash from public.aparelho) x;
            r := r || E'\nFALHOU T26 app não deveria ler o hash do token';
        exception when insufficient_privilege then
            r := r || E'\nok     T26 hash do token do aparelho é invisível';
        end;
        select count(*) into n from public.aparelho where empresa_id = emp_a and ativo;
        r := r || case when n >= 1 then E'\nok     ' else E'\nFALHOU ' end || 'T27 gerente vê os aparelhos conectados';

        execute 'reset role';
        begin
            update auth.users set encrypted_password = 'x' where id = u_la;
            r := r || E'\nFALHOU T28 trocar a senha da loja por fora deveria ser bloqueado';
        exception when others then
            r := r || E'\nok     T28 senha da loja não muda por fora do sistema';
        end;
        execute 'set local role authenticated';

        begin
            perform public.trocar_senha_loja(emp_a, '123456', 'curta');
            r := r || E'\nFALHOU T29 senha fraca deveria ser recusada';
        exception when others then
            r := r || E'\nok     T29 senha da loja: 8+ caracteres com letras e números';
        end;
        res := public.trocar_senha_loja(emp_a, '000000', 'NovaSenha2026');
        r := r || case when not (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T30 PIN errado não troca a senha da loja';
        res := public.trocar_senha_loja(emp_a, '123456', 'NovaSenha2026');
        r := r || case when (res->>'ok')::boolean and (res->>'desconectados')::int = 2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T31 senha trocada: 2 sessões desconectadas';

        perform set_config('request.jwt.claims', c1, true);
        select count(*) into n from public.usuario_empresa;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T32 aparelho desconectado perde acesso na hora';

        -- desligar aparelho
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        perform public.desligar_aparelho(apar);
        select count(*) into n from public.aparelho where id = apar and not ativo;
        r := r || case when n = 1 then E'\nok     ' else E'\nFALHOU ' end || 'T33 gerente desliga aparelho';

        perform set_config('request.jwt.claims', json_build_object('sub', u_g2, 'role', 'authenticated')::text, true);
        select count(*) into n from public.acesso_registro;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T34 gerente B não vê acessos da A';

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

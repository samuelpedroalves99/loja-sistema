-- =============================================================================
-- Teste da etapa 6f — entrada sem liberação de aparelho, horário do caixa, trocar código
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_6f_acesso_sem_liberacao.sql
-- NÃO deixa rastro (rollback proposital). Sequence do código da empresa volta.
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
    cx1      uuid;  cx2 uuid;  ses uuid;
    tok1     text;  ap1 uuid;  ap2 uuid;
    ana      uuid;  cod_ana text;  cod_novo text;
    res      jsonb;
    n        bigint;
    agora    time := (now() at time zone 'America/Sao_Paulo')::time;
begin
    select last_value, is_called into seq_val, seq_called from public.empresa_codigo_seq;

    begin
        insert into auth.users (id, email, aud, role) values
            (u_g1, 'g1@teste.local', 'authenticated', 'authenticated'),
            (u_l,  'lojaf@lojas.selling.app', 'authenticated', 'authenticated');
        insert into auth.sessions (id, user_id, created_at) values (s1, u_l, now()), (s2, u_l, now());
        c1 := json_build_object('sub', u_l, 'role', 'authenticated', 'session_id', s1)::text;
        c2 := json_build_object('sub', u_l, 'role', 'authenticated', 'session_id', s2)::text;
        cg := json_build_object('sub', u_g1, 'role', 'authenticated')::text;

        emp := public.criar_empresa('Empresa Teste F', 'g1@teste.local', 'Gerente F');
        select id into loja  from public.local where empresa_id = emp;
        select id into ue_g1 from public.usuario_empresa where user_id = u_g1;
        perform public.definir_login_loja(emp, 'lojaf');

        execute 'set local role authenticated';
        perform set_config('request.jwt.claims', cg, true);
        insert into public.caixa (empresa_id, local_id, nome) values (emp, loja, 'Caixa da loja') returning id into cx1;
        perform public.definir_meu_pin(emp, '123456');
        res := public.cadastrar_vendedor(emp, 'Ana', 10);  ana := (res->>'usuario_id')::uuid;  cod_ana := res->>'codigo';

        -- ---------------------------------------------------------------------
        -- Aparelho novo entra sozinho, sem PIN; com um caixa só, já cai nele
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', c1, true);
        res := public.loja_estado(null, 'Android · Chrome');
        tok1 := res->>'token';  ap1 := (res->>'aparelho_id')::uuid;
        r := r || case when (res->>'liberado')::boolean and tok1 is not null and res->>'aparelho_nome' = 'Android · Chrome'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T01 aparelho novo entra sem liberação (registrado sozinho)';
        r := r || case when res->'caixa'->>'caixa_nome' = 'Caixa da loja'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T02 loja com um caixa só: o aparelho já é desse caixa';
        res := public.loja_estado(tok1, 'Android · Chrome');
        execute 'reset role';
        select count(*) into n from public.aparelho where empresa_id = emp;
        execute 'set local role authenticated';
        r := r || case when (res->>'aparelho_id')::uuid = ap1 and res->>'token' is null and n = 1
                       then E'\nok     ' else E'\nFALHOU ' end || 'T03 voltando com a chave é o mesmo aparelho (não duplica)';

        -- chave gerada pelo próprio app: duas chamadas com a mesma chave = um aparelho só
        perform set_config('request.jwt.claims', c2, true);
        res := public.loja_estado(repeat('ab', 32), 'PC Windows · Edge');
        ap2 := (res->>'aparelho_id')::uuid;
        res := public.loja_estado(repeat('ab', 32), 'PC Windows · Edge');
        execute 'reset role';
        select count(*) into n from public.aparelho where empresa_id = emp;
        update public.aparelho set ativo = false where id = ap2;   -- tira do caminho do resto do teste
        delete from public.aparelho_sessao where session_id = s2;
        execute 'set local role authenticated';
        r := r || case when (res->>'aparelho_id')::uuid = ap2 and n = 2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T03b chave gerada no aparelho: chamar duas vezes não duplica';
        perform set_config('request.jwt.claims', c1, true);

        perform public.entrar_caixa();
        res := public.identificar_vendedor(cod_ana);
        r := r || case when (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T04 vendedora entra no caixa só com o código';
        ses := public.abrir_caixa(cx1, 0);

        -- ---------------------------------------------------------------------
        -- Mais de um caixa: o aparelho escolhe
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', cg, true);
        insert into public.caixa (empresa_id, local_id, nome) values (emp, loja, 'Caixa 2') returning id into cx2;
        perform set_config('request.jwt.claims', c2, true);
        res := public.loja_estado(null, 'iPhone · Safari');
        ap2 := (res->>'aparelho_id')::uuid;
        r := r || case when res->'caixa' = 'null'::jsonb and jsonb_array_length(res->'caixas') = 2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T05 com dois caixas, o aparelho novo vê a lista para escolher';
        res := public.escolher_caixa(cx2);
        r := r || case when res->>'caixa_nome' = 'Caixa 2' then E'\nok     ' else E'\nFALHOU ' end || 'T06 aparelho escolhe o caixa sem gerente';

        -- ---------------------------------------------------------------------
        -- Horário do caixa
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', cg, true);
        begin
            perform public.definir_horario_caixa(emp, '08:00', '08:00');
            r := r || E'\nFALHOU T07 horário igual não deveria valer';
        exception when others then
            r := r || E'\nok     T07 abrir e fechar no mesmo horário é recusado';
        end;
        -- janela de 1 minuto que já passou (agora está fora do horário)
        perform public.definir_horario_caixa(emp, (agora - interval '3 hours')::time, (agora - interval '2 hours')::time);

        perform set_config('request.jwt.claims', c1, true);
        res := public.identificar_vendedor(cod_ana);
        r := r || case when not (res->>'ok')::boolean and res->>'mensagem' like 'Fora do horário%'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T08 fora do horário o código da vendedora não entra';
        begin
            perform public.abrir_venda(ses);
            r := r || E'\nFALHOU T09 não deveria abrir venda fora do horário';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'fora_do_horario' then E'\nok     ' else E'\nFALHOU ' end || 'T09 fora do horário não abre venda';
        end;

        perform set_config('request.jwt.claims', cg, true);
        perform public.definir_horario_caixa(emp, (agora - interval '1 hour')::time, (agora + interval '1 hour')::time);
        perform set_config('request.jwt.claims', c1, true);
        res := public.identificar_vendedor(cod_ana);
        r := r || case when (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T10 dentro do horário volta a funcionar';

        -- ---------------------------------------------------------------------
        -- Trocar o código da vendedora
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', cg, true);
        cod_novo := public.trocar_codigo_vendedor(ana);
        r := r || case when cod_novo <> cod_ana and cod_novo ~ '^\d{4}$'
                         and position(cod_novo in '0123456789') = 0 and cod_novo !~ '^(\d)\1{3}$'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T11 gerente troca o código (sorteado, sem código fácil)';
        perform set_config('request.jwt.claims', c1, true);
        res := public.identificar_vendedor(cod_ana);
        r := r || case when not (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T12 o código antigo para de funcionar';
        res := public.identificar_vendedor(cod_novo);
        r := r || case when (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T13 o código novo funciona';
        begin
            perform public.trocar_codigo_vendedor(ana);
            r := r || E'\nFALHOU T14 vendedora não deveria trocar código';
        exception when others then
            r := r || E'\nok     T14 só gerente troca código';
        end;

        -- ---------------------------------------------------------------------
        -- Desconectar aparelho derruba o login da loja nele
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', cg, true);
        perform public.desligar_aparelho(ap2);
        perform set_config('request.jwt.claims', c2, true);
        begin
            perform public.loja_estado(null, 'iPhone · Safari');
            r := r || E'\nFALHOU T15 aparelho desconectado não deveria continuar logado';
        exception when others then
            get stacked diagnostics v_hint = pg_exception_hint;
            r := r || case when v_hint = 'sessao_invalida' then E'\nok     ' else E'\nFALHOU ' end || 'T15 desconectar derruba o login da loja no aparelho';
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

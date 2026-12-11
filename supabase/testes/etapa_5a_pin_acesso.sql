-- =============================================================================
-- Teste da etapa 5a+ — troca de PIN exige o atual; ninguém desativa a si mesmo
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_5a_pin_acesso.sql
-- NÃO deixa rastro (rollback proposital). Sequence do código da empresa volta.
-- =============================================================================
do $teste$
declare
    seq_val     bigint;
    seq_called  boolean;
    r        text := '';
    u_g1     uuid := gen_random_uuid();
    u_g2     uuid := gen_random_uuid();
    emp_a    uuid;
    ue_g1    uuid;
    ue_g2    uuid;
    res      jsonb;
    n        int;
begin
    select last_value, is_called into seq_val, seq_called from public.empresa_codigo_seq;

    begin
        insert into auth.users (id, email, aud, role) values
            (u_g1, 'g1@teste.local', 'authenticated', 'authenticated'),
            (u_g2, 'g2@teste.local', 'authenticated', 'authenticated');
        emp_a := public.criar_empresa('Empresa Teste A', 'g1@teste.local', 'Gerente A');
        insert into public.usuario_empresa (empresa_id, user_id, nome, perfil, desconto_max_pct)
        values (emp_a, u_g2, 'Gerente B', 'gerente', 100) returning id into ue_g2;
        select id into ue_g1 from public.usuario_empresa where user_id = u_g1;

        execute 'set local role authenticated';
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);

        -- --- PIN ---------------------------------------------------------------
        r := r || case when not public.tenho_pin(emp_a) then E'\nok     ' else E'\nFALHOU ' end || 'T01 sem PIN ainda';

        res := public.definir_meu_pin(emp_a, '123456');
        r := r || case when (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T02 primeiro PIN sem pedir o atual';
        r := r || case when public.tenho_pin(emp_a) then E'\nok     ' else E'\nFALHOU ' end || 'T03 tenho_pin = sim';

        res := public.definir_meu_pin(emp_a, '567890');
        r := r || case when not (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T04 trocar sem o atual é recusado';

        res := public.definir_meu_pin(emp_a, '567890', '000000');
        r := r || case when not (res->>'ok')::boolean and res->>'mensagem' like 'PIN atual incorreto. Restam%'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T05 atual errado recusado e conta erro (' || (res->>'mensagem') || ')';

        begin
            perform public.definir_meu_pin(emp_a, '123456', '123456');
            r := r || E'\nFALHOU T06 novo PIN igual ao atual deveria ser recusado';
        exception when others then
            r := r || E'\nok     T06 novo PIN igual ao atual recusado';
        end;

        res := public.definir_meu_pin(emp_a, '567890', '123456');
        r := r || case when (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T07 troca com o atual certo';

        res := public.conferir_meu_pin(emp_a, '567890');
        r := r || case when (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T08 PIN novo vale';
        res := public.conferir_meu_pin(emp_a, '123456');
        r := r || case when not (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T09 PIN antigo não vale mais';

        -- erra até bloquear (padrão 5): já há 1 erro do T09
        for n in 1..4 loop
            res := public.definir_meu_pin(emp_a, '999999', '000000');
        end loop;
        r := r || case when res->>'mensagem' like '%bloqueado%' then E'\nok     ' else E'\nFALHOU ' end || 'T10 errar o atual bloqueia (' || (res->>'mensagem') || ')';
        res := public.definir_meu_pin(emp_a, '999999', '567890');
        r := r || case when not (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T11 bloqueado: nem o atual certo troca';

        -- --- próprio acesso ----------------------------------------------------
        begin
            perform public.alterar_usuario(ue_g1, 'Gerente A', 'gerente', 100, false);
            r := r || E'\nFALHOU T12 gerente não deveria se desativar';
        exception when others then
            r := r || case when sqlerrm like '%próprio acesso%' then E'\nok     ' else E'\nFALHOU ' end || 'T12 gerente não se desativa (' || sqlerrm || ')';
        end;

        begin
            perform public.alterar_usuario(ue_g1, 'Gerente A', 'vendedor', 10, true);
            r := r || E'\nFALHOU T13 gerente não deveria mudar o próprio perfil';
        exception when others then
            r := r || case when sqlerrm like '%próprio perfil%' then E'\nok     ' else E'\nFALHOU ' end || 'T13 gerente não muda o próprio perfil';
        end;

        perform public.alterar_usuario(ue_g1, 'Gerente A (novo nome)', 'gerente', 100, true);
        r := r || case when (select nome from public.usuario_empresa where id = ue_g1) = 'Gerente A (novo nome)'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T14 gerente muda o próprio nome';

        perform public.alterar_usuario(ue_g2, 'Gerente B', 'gerente', 100, false);
        r := r || case when not (select ativo from public.usuario_empresa where id = ue_g2)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T15 gerente desativa OUTRO gerente';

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

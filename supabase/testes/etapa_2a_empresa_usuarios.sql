-- =============================================================================
-- Teste da migration 2a — empresa, usuários, PIN, autorizações e RLS
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_2a_empresa_usuarios.sql
--
-- NÃO deixa rastro: tudo roda num bloco que termina com um erro proposital
-- ("RESULTADO ...") e o Postgres desfaz todas as gravações.
-- Exceção: sequences não voltam com rollback, então o script guarda
-- empresa_codigo_seq no início e devolve o mesmo valor antes de sair.
-- Pode rodar com dados reais no banco: só enxerga e altera o que ele mesmo cria.
--
-- Como "logar" como alguém no SQL: set local role authenticated +
-- request.jwt.claims com o id do usuário — é o que o Supabase faz por baixo.
-- =============================================================================
do $teste$
declare
    seq_val     bigint;
    seq_called  boolean;
    r        text := '';
    u_g1     uuid := gen_random_uuid();   -- gerente da empresa A
    u_v1     uuid := gen_random_uuid();   -- vendedor da empresa A
    u_g2     uuid := gen_random_uuid();   -- gerente da empresa B
    u_x      uuid := gen_random_uuid();   -- login sem empresa
    emp_a    uuid;
    emp_b    uuid;
    ue_g1    uuid;
    ue_v1    uuid;
    res      jsonb;
    n        bigint;
    i        int;
begin
    -- Guarda o contador de código de empresa para devolver no fim (sequence não volta com rollback).
    select last_value, is_called into seq_val, seq_called from public.empresa_codigo_seq;

    begin
        -- ---------------------------------------------------------------------
        -- Preparação (como administrador)
        -- ---------------------------------------------------------------------
        insert into auth.users (id, email, aud, role) values
            (u_g1, 'g1@teste.local', 'authenticated', 'authenticated'),
            (u_v1, 'v1@teste.local', 'authenticated', 'authenticated'),
            (u_g2, 'g2@teste.local', 'authenticated', 'authenticated'),
            (u_x,  'x@teste.local',  'authenticated', 'authenticated');

        emp_a := public.criar_empresa('Empresa Teste A', 'G1@Teste.local', 'Gerente A');
        emp_b := public.criar_empresa('Empresa Teste B', 'g2@teste.local', 'Gerente B');

        select id into ue_g1 from public.usuario_empresa where user_id = u_g1;

        -- Banco vazio: 001 e 002. Com lojas reais: os próximos códigos livres, em sequência.
        r := r || case when (select codigo from public.empresa where id = emp_b)
                          = (select codigo from public.empresa where id = emp_a) + 1
                         and (select codigo from public.empresa where id = emp_a) > coalesce(
                             (select max(codigo) from public.empresa where id not in (emp_a, emp_b)), 0)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T01 criar_empresa gera códigos em sequência (001, 002…)';
        r := r || case when (select count(*) from public.local where empresa_id = emp_a and tipo = 'loja') = 1
                       then E'\nok     ' else E'\nFALHOU ' end || 'T02 criar_empresa cria o local "Loja"';
        r := r || case when (select desconto_max_pct from public.usuario_empresa where id = ue_g1) = 100
                       then E'\nok     ' else E'\nFALHOU ' end || 'T03 primeiro gerente com desconto 100%';

        begin
            perform public.criar_empresa('X', 'naoexiste@teste.local', 'X');
            r := r || E'\nFALHOU T04 criar_empresa com e-mail inexistente deveria falhar';
        exception when others then
            r := r || E'\nok     T04 criar_empresa recusa e-mail sem login';
        end;

        -- ---------------------------------------------------------------------
        -- Como GERENTE da empresa A
        -- ---------------------------------------------------------------------
        execute 'set local role authenticated';
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);

        ue_v1 := public.adicionar_usuario(emp_a, 'v1@teste.local', 'Vendedor 1', 'vendedor', 10);
        r := r || case when ue_v1 is not null then E'\nok     ' else E'\nFALHOU ' end || 'T05 gerente adiciona vendedor';

        select count(*) into n from public.empresa;
        r := r || case when n = 1 then E'\nok     ' else E'\nFALHOU ' end || 'T06 gerente A vê só a própria empresa (' || n || ')';

        begin
            perform public.adicionar_usuario(emp_b, 'x@teste.local', 'X', 'vendedor', 0);
            r := r || E'\nFALHOU T07 gerente A não deveria adicionar usuário na empresa B';
        exception when others then
            r := r || E'\nok     T07 gerente A não mexe na empresa B';
        end;

        begin
            perform public.definir_meu_pin(emp_a, '12a');
            r := r || E'\nFALHOU T08 PIN com letra deveria ser recusado';
        exception when others then
            r := r || E'\nok     T08 PIN inválido recusado';
        end;

        begin
            perform public.definir_meu_pin(emp_a, '1234567');
            r := r || E'\nFALHOU T09 PIN com 7 dígitos deveria ser recusado';
        exception when others then
            r := r || E'\nok     T09 PIN com 7 dígitos recusado';
        end;

        perform public.definir_meu_pin(emp_a, '123456');
        r := r || E'\nok     T10 gerente cadastra PIN 1234';

        begin
            select count(*) into n from public.usuario_pin;
            r := r || E'\nFALHOU T11 app não deveria ler usuario_pin';
        exception when insufficient_privilege then
            r := r || E'\nok     T11 app não lê usuario_pin (permissão negada)';
        end;

        begin
            insert into public.autorizacao (empresa_id, solicitante_id, gerente_id, acao, motivo)
            values (emp_a, ue_g1, ue_g1, 'sangria', 'fraude');
            r := r || E'\nFALHOU T12 gravação direta em autorizacao deveria ser negada';
        exception when insufficient_privilege then
            r := r || E'\nok     T12 gravação direta em autorizacao negada';
        end;

        begin
            update public.empresa set codigo = 500 where id = emp_a;
            r := r || E'\nFALHOU T13 gerente não deveria alterar o código da empresa';
        exception when insufficient_privilege then
            r := r || E'\nok     T13 código da empresa não pode ser alterado';
        end;

        update public.empresa set prazo_troca_dias = 15 where id = emp_a;
        r := r || case when (select prazo_troca_dias from public.empresa where id = emp_a) = 15
                       then E'\nok     ' else E'\nFALHOU ' end || 'T14 gerente altera prazo de troca';

        update public.empresa set prazo_troca_dias = 15 where id = emp_b;
        execute 'reset role';
        r := r || case when (select prazo_troca_dias from public.empresa where id = emp_b) = 30
                       then E'\nok     ' else E'\nFALHOU ' end || 'T15 gerente A não altera a empresa B (RLS)';

        -- ---------------------------------------------------------------------
        -- Como VENDEDOR da empresa A
        -- ---------------------------------------------------------------------
        execute 'set local role authenticated';
        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);

        select count(*) into n from public.usuario_empresa;
        r := r || case when n = 2 then E'\nok     ' else E'\nFALHOU ' end || 'T16 vendedor vê os 2 usuários da A e nenhum da B (' || n || ')';

        begin
            perform public.definir_meu_pin(emp_a, '9999');
            r := r || E'\nFALHOU T17 vendedor não deveria ter PIN';
        exception when others then
            r := r || E'\nok     T17 vendedor não cadastra PIN';
        end;

        begin
            perform public.adicionar_usuario(emp_a, 'x@teste.local', 'X', 'vendedor', 0);
            r := r || E'\nFALHOU T18 vendedor não deveria adicionar usuário';
        exception when others then
            r := r || E'\nok     T18 vendedor não adiciona usuário';
        end;

        begin
            perform public.autorizar_com_pin(ue_g1, '123456', 'sangria', '  ');
            r := r || E'\nFALHOU T19 motivo vazio deveria ser recusado';
        exception when others then
            r := r || E'\nok     T19 motivo vazio recusado';
        end;

        begin
            perform public.autorizar_com_pin(ue_g1, '123456', 'pular_fila', 'teste');
            r := r || E'\nFALHOU T20 ação inexistente deveria ser recusada';
        exception when others then
            r := r || E'\nok     T20 ação inexistente recusada';
        end;

        res := public.autorizar_com_pin(ue_g1, '0000', 'sangria', 'Retirada para troco');
        r := r || case when (res->>'ok')::boolean = false and res->>'mensagem' like '%Restam 4%'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T21 PIN errado → ok=false, restam 4 (' || (res->>'mensagem') || ')';

        res := public.autorizar_com_pin(ue_g1, '123456', 'sangria', 'Retirada para troco');
        r := r || case when (res->>'ok')::boolean and res ? 'autorizacao_id'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T22 PIN certo → autorização gravada';

        select count(*) into n from public.autorizacao;
        r := r || case when n = 1 then E'\nok     ' else E'\nFALHOU ' end || 'T23 vendedor vê a autorização que pediu';

        -- ---------------------------------------------------------------------
        -- GERENTE autoriza a própria ação
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        res := public.autorizar_com_pin(ue_g1, '123456', 'reabrir_caixa', 'Fechou por engano');
        r := r || case when (res->>'ok')::boolean then E'\nok     ' else E'\nFALHOU ' end || 'T24 gerente autoriza a própria ação';

        select count(*) into n from public.autorizacao;
        r := r || case when n = 2 then E'\nok     ' else E'\nFALHOU ' end || 'T25 gerente vê todas as autorizações da empresa (' || n || ')';

        begin
            perform public.alterar_usuario(ue_g1, 'Gerente A', 'vendedor', 0, true);
            r := r || E'\nFALHOU T26 empresa ficaria sem gerente';
        exception when others then
            r := r || E'\nok     T26 último gerente não pode virar vendedor';
        end;

        -- ---------------------------------------------------------------------
        -- Bloqueio: 5 erros seguidos → 15 min
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);
        for i in 1..5 loop
            res := public.autorizar_com_pin(ue_g1, '0000', 'sangria', 'teste bloqueio');
        end loop;
        r := r || case when res->>'mensagem' like '%bloqueado por 15 minutos%'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T27 5º erro bloqueia o PIN (' || (res->>'mensagem') || ')';

        res := public.autorizar_com_pin(ue_g1, '123456', 'sangria', 'teste bloqueio');
        r := r || case when (res->>'ok')::boolean = false and res->>'mensagem' like '%bloqueado%'
                       then E'\nok     ' else E'\nFALHOU ' end || 'T28 bloqueado: nem o PIN certo passa';

        -- ---------------------------------------------------------------------
        -- GERENTE da empresa B não enxerga nem usa nada da A
        -- ---------------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_g2, 'role', 'authenticated')::text, true);
        select count(*) into n from public.autorizacao;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T29 gerente B não vê autorizações da A';

        begin
            perform public.autorizar_com_pin(ue_g1, '123456', 'sangria', 'tentativa');
            r := r || E'\nFALHOU T30 usuário da B não deveria usar gerente da A';
        exception when others then
            r := r || E'\nok     T30 usuário da B não usa gerente da A';
        end;

        -- Login sem empresa
        perform set_config('request.jwt.claims', json_build_object('sub', u_x, 'role', 'authenticated')::text, true);
        select count(*) into n from public.empresa;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T31 login sem vínculo não vê empresa nenhuma';

        -- Não logado
        execute 'reset role';
        execute 'set local role anon';
        begin
            select count(*) into n from public.empresa;
            r := r || E'\nFALHOU T32 anon não deveria ler empresa';
        exception when insufficient_privilege then
            r := r || E'\nok     T32 não logado não acessa nada';
        end;
        execute 'reset role';

    exception when others then
        execute 'reset role';
        perform setval('public.empresa_codigo_seq', seq_val, seq_called);
        raise exception E'ERRO INESPERADO: %\nResultados até aqui:%', sqlerrm, r;
    end;

    -- Devolve o contador de código da empresa ao início (sequence não sofre rollback).
    perform setval('public.empresa_codigo_seq', seq_val, seq_called);

    -- Erro proposital: desfaz tudo e mostra o resultado.
    -- (Resumo curto: a API do Supabase corta mensagens longas. Só lista falhas.)
    raise exception E'RESULTADO (rollback proposital, nada foi gravado): % ok, % falha(s)%',
        (length(r) - length(replace(r, E'\nok ', ''))) / 4,
        (length(r) - length(replace(r, 'FALHOU', ''))) / 6,
        coalesce((select string_agg(linha, E'\n')
                    from regexp_split_to_table(r, E'\n') as linha
                   where linha like 'FALHOU%'), '');
end
$teste$;

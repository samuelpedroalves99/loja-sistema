-- =============================================================================
-- Teste da etapa 6d — fotos dos produtos (uma por cor)
-- -----------------------------------------------------------------------------
-- Como rodar:  npx supabase db query --remote --yes -f supabase/testes/etapa_6d_fotos_produto.sql
-- NÃO deixa rastro (rollback proposital). Sequence do código da empresa volta.
-- O "envio" do arquivo é simulado gravando a linha em storage.objects.
-- =============================================================================
do $teste$
declare
    seq_val     bigint;
    seq_called  boolean;
    r        text := '';
    u_g1     uuid := gen_random_uuid();    -- gerente A
    u_g2     uuid := gen_random_uuid();    -- gerente B
    u_v1     uuid := gen_random_uuid();    -- vendedor A (e-mail)
    emp_a    uuid;  emp_b uuid;
    cat      uuid;  k_pre uuid;  k_ver uuid;  k_bra uuid;  t_m uuid;  prod uuid;
    cam1     text;  cam2 text;  cam_b text;
    f1       uuid;  f2 uuid;
    n        bigint;
    ok       boolean;
begin
    select last_value, is_called into seq_val, seq_called from public.empresa_codigo_seq;

    begin
        insert into auth.users (id, email, aud, role) values
            (u_g1, 'g1@teste.local', 'authenticated', 'authenticated'),
            (u_g2, 'g2@teste.local', 'authenticated', 'authenticated'),
            (u_v1, 'v1@teste.local', 'authenticated', 'authenticated');
        emp_a := public.criar_empresa('Empresa Teste A', 'g1@teste.local', 'Gerente A');
        emp_b := public.criar_empresa('Empresa Teste B', 'g2@teste.local', 'Gerente B');
        insert into public.usuario_empresa (empresa_id, user_id, nome, perfil, desconto_max_pct)
        values (emp_a, u_v1, 'Vendedor A', 'vendedor', 10);
        select id into t_m from public.tamanho where empresa_id = emp_a and nome = 'M';

        execute 'set local role authenticated';
        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        insert into public.categoria (empresa_id, nome, codigo) values (emp_a, 'Biquíni', '01') returning id into cat;
        insert into public.cor (empresa_id, nome, codigo) values (emp_a, 'Preto', '01') returning id into k_pre;
        insert into public.cor (empresa_id, nome, codigo) values (emp_a, 'Vermelho', '02') returning id into k_ver;
        insert into public.cor (empresa_id, nome, codigo) values (emp_a, 'Branco', '03') returning id into k_bra;
        perform public.definir_grade(cat, array[t_m]);
        prod := public.criar_produto(cat, 'Biquíni cortininha');
        perform public.gerar_skus(prod, array[k_pre, k_ver], array[t_m]);

        cam1  := emp_a || '/' || prod || '/' || k_pre || '-1.webp';
        cam2  := emp_a || '/' || prod || '/' || k_pre || '-2.webp';
        cam_b := emp_b || '/' || prod || '/' || k_pre || '-1.webp';

        -- --- quem pode gravar arquivo no Storage --------------------------------
        r := r || case when public.pode_gravar_foto(cam1) and not public.pode_gravar_foto(cam_b) and not public.pode_gravar_foto('lixo/x.jpg')
                       then E'\nok     ' else E'\nFALHOU ' end || 'T01 gerente grava arquivo só na pasta da própria loja';
        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);
        r := r || case when not public.pode_gravar_foto(cam1)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T02 vendedor não grava arquivo de foto';

        -- "envio" dos arquivos
        execute 'reset role';
        insert into storage.objects (bucket_id, name) values ('produtos', cam1), ('produtos', cam2), ('produtos', cam_b);
        execute 'set local role authenticated';

        -- --- definir a foto ------------------------------------------------------
        begin
            perform public.definir_foto_produto(prod, k_pre, cam1);
            r := r || E'\nFALHOU T03 vendedor não deveria definir foto';
        exception when others then
            r := r || E'\nok     T03 só gerente define a foto';
        end;

        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        f1 := public.definir_foto_produto(prod, k_pre, cam1);
        r := r || case when f1 is not null then E'\nok     ' else E'\nFALHOU ' end || 'T04 gerente define a foto da cor Preto';

        begin
            perform public.definir_foto_produto(prod, k_bra, cam1);
            r := r || E'\nFALHOU T05 cor que o produto não tem deveria ser recusada';
        exception when others then
            r := r || E'\nok     T05 foto só de cor que o produto tem';
        end;
        begin
            perform public.definir_foto_produto(prod, k_pre, cam_b);
            r := r || E'\nFALHOU T06 caminho de outra loja deveria ser recusado';
        exception when others then
            r := r || E'\nok     T06 caminho precisa ser da loja e do produto';
        end;
        begin
            perform public.definir_foto_produto(prod, k_ver, emp_a || '/' || prod || '/' || k_ver || '-nao-enviada.webp');
            r := r || E'\nFALHOU T07 arquivo que não existe deveria ser recusado';
        exception when others then
            r := r || E'\nok     T07 foto só depois do arquivo enviado';
        end;

        f2 := public.definir_foto_produto(prod, k_pre, cam2);
        select count(*) into n from public.produto_foto where produto_id = prod and cor_id = k_pre and ativo;
        r := r || case when n = 1 and (select caminho from public.produto_foto where id = f2 and ativo) = cam2
                         and exists (select 1 from public.produto_foto where id = f1 and not ativo)
                       then E'\nok     ' else E'\nFALHOU ' end || 'T08 trocar a foto guarda a anterior desativada';

        -- --- quem vê --------------------------------------------------------------
        perform set_config('request.jwt.claims', json_build_object('sub', u_v1, 'role', 'authenticated')::text, true);
        select count(*) into n from public.produto_foto where produto_id = prod and ativo;
        r := r || case when n = 1 then E'\nok     ' else E'\nFALHOU ' end || 'T09 vendedor vê a foto';
        begin
            insert into public.produto_foto (empresa_id, produto_id, cor_id, caminho) values (emp_a, prod, k_ver, cam1);
            r := r || E'\nFALHOU T10 app não deveria gravar direto na tabela';
        exception when insufficient_privilege then
            r := r || E'\nok     T10 foto só pela função (sem escrita direta)';
        end;

        perform set_config('request.jwt.claims', json_build_object('sub', u_g2, 'role', 'authenticated')::text, true);
        select count(*) into n from public.produto_foto where empresa_id = emp_a;
        r := r || case when n = 0 then E'\nok     ' else E'\nFALHOU ' end || 'T11 gerente B não vê fotos da loja A';

        perform set_config('request.jwt.claims', json_build_object('sub', u_g1, 'role', 'authenticated')::text, true);
        perform public.remover_foto_produto(prod, k_pre);
        select count(*) into n from public.produto_foto where produto_id = prod and ativo;
        r := r || case when n = 0 and (select count(*) from public.produto_foto where produto_id = prod) = 2
                       then E'\nok     ' else E'\nFALHOU ' end || 'T12 tirar a foto desativa (não apaga)';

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

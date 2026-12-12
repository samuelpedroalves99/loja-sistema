-- =============================================================================
-- Dados de demonstração da Shop Be — parte 2 (2026-12-12, apresentação para a dona)
-- -----------------------------------------------------------------------------
-- GRAVA DE VERDADE no banco (não é teste com rollback). Usa as mesmas funções do
-- app, "logado" como o admin (gerente) da Shop Be. Só roda uma vez (para se a
-- categoria Colar já existir). Cria:
--   categorias Colar, Brinco, Pulseira, Chapéu, Canga (tamanho único)
--   cores Azul, Verde, Rosa, Dourado, Prateado
--   15 produtos novos (preço e custo), com as cores e a grade
--   entrada de estoque: roupas P 3 / M 5 / G 3; acessórios 6 a 10 peças;
--   + 2 peças de cada peça dos 5 produtos que já existiam
-- Rodar:  npx supabase db query --remote --yes -f supabase/dados/demo_shopbe_2.sql
-- =============================================================================
do $demo$
declare
    emp   uuid;
    ger   uuid;
    loja  uuid;
    t_p uuid; t_m uuid; t_g uuid; t_u uuid;
    c_biq uuid; c_bol uuid; c_mai uuid; c_sai uuid;
    c_col uuid; c_bri uuid; c_pul uuid; c_cha uuid; c_can uuid;
    k_bra uuid; k_est uuid; k_nat uuid; k_pre uuid; k_ver uuid;
    k_azu uuid; k_vrd uuid; k_ros uuid; k_dou uuid; k_pra uuid;
    novos uuid[] := '{}';
    p     uuid;
    ent   uuid;
    v_skus uuid[]; v_qtds int[]; v_custos numeric[];
    i     int;
begin
    select id into emp from public.empresa where sigla = 'SBE';
    if emp is null then raise exception 'Empresa Shop Be não encontrada.'; end if;
    if exists (select 1 from public.categoria where empresa_id = emp and nome = 'Colar') then
        raise exception 'A parte 2 já foi gravada (categoria Colar existe); nada foi feito.';
    end if;
    select user_id into ger from public.usuario_empresa
     where empresa_id = emp and perfil = 'gerente' and ativo and user_id is not null limit 1;
    select id into loja from public.local where empresa_id = emp and nome = 'Loja';
    select id into t_p from public.tamanho where empresa_id = emp and nome = 'P';
    select id into t_m from public.tamanho where empresa_id = emp and nome = 'M';
    select id into t_g from public.tamanho where empresa_id = emp and nome = 'G';
    select id into t_u from public.tamanho where empresa_id = emp and nome = 'U';
    select id into c_biq from public.categoria where empresa_id = emp and nome = 'Biquíni';
    select id into c_bol from public.categoria where empresa_id = emp and nome = 'Bolsa';
    select id into c_mai from public.categoria where empresa_id = emp and nome = 'Maiô';
    select id into c_sai from public.categoria where empresa_id = emp and nome = 'Saída de praia';
    select id into k_bra from public.cor where empresa_id = emp and nome = 'Branco';
    select id into k_est from public.cor where empresa_id = emp and nome = 'Estampado';
    select id into k_nat from public.cor where empresa_id = emp and nome = 'Natural';
    select id into k_pre from public.cor where empresa_id = emp and nome = 'Preto';
    select id into k_ver from public.cor where empresa_id = emp and nome = 'Vermelho';

    -- "Loga" como o gerente para as funções registrarem o autor
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', json_build_object('sub', ger, 'role', 'authenticated')::text, true);

    -- categorias novas (código em branco = próximo livre) e cores novas
    insert into public.categoria (empresa_id, nome) values (emp, 'Colar')    returning id into c_col;
    insert into public.categoria (empresa_id, nome) values (emp, 'Brinco')   returning id into c_bri;
    insert into public.categoria (empresa_id, nome) values (emp, 'Pulseira') returning id into c_pul;
    insert into public.categoria (empresa_id, nome) values (emp, 'Chapéu')   returning id into c_cha;
    insert into public.categoria (empresa_id, nome) values (emp, 'Canga')    returning id into c_can;
    perform public.definir_grade(c_col, array[t_u]);
    perform public.definir_grade(c_bri, array[t_u]);
    perform public.definir_grade(c_pul, array[t_u]);
    perform public.definir_grade(c_cha, array[t_u]);
    perform public.definir_grade(c_can, array[t_u]);

    insert into public.cor (empresa_id, nome) values (emp, 'Azul')     returning id into k_azu;
    insert into public.cor (empresa_id, nome) values (emp, 'Verde')    returning id into k_vrd;
    insert into public.cor (empresa_id, nome) values (emp, 'Rosa')     returning id into k_ros;
    insert into public.cor (empresa_id, nome) values (emp, 'Dourado')  returning id into k_dou;
    insert into public.cor (empresa_id, nome) values (emp, 'Prateado') returning id into k_pra;

    -- produtos novos: categoria, descrição, cores, tamanhos, preço, custo
    p := public.criar_produto(c_biq, 'Biquíni Lacinho');
    perform public.gerar_skus(p, array[k_azu, k_ros], array[t_p, t_m, t_g]);   perform public.definir_preco(p, 119.90, 42);  novos := novos || p;
    p := public.criar_produto(c_biq, 'Biquíni Top Faixa');
    perform public.gerar_skus(p, array[k_vrd, k_pre], array[t_p, t_m, t_g]);   perform public.definir_preco(p, 134.90, 48);  novos := novos || p;
    p := public.criar_produto(c_mai, 'Maiô Frente Única');
    perform public.gerar_skus(p, array[k_ver, k_azu], array[t_p, t_m, t_g]);   perform public.definir_preco(p, 199.90, 72);  novos := novos || p;
    p := public.criar_produto(c_sai, 'Kimono Leve');
    perform public.gerar_skus(p, array[k_est], array[t_u]);                    perform public.definir_preco(p, 169.90, 60);  novos := novos || p;
    p := public.criar_produto(c_sai, 'Vestido Saída Longo');
    perform public.gerar_skus(p, array[k_bra], array[t_u]);                    perform public.definir_preco(p, 179.90, 65);  novos := novos || p;
    p := public.criar_produto(c_bol, 'Bolsa de Praia Listrada');
    perform public.gerar_skus(p, array[k_azu], array[t_u]);                    perform public.definir_preco(p, 89.90, 30);   novos := novos || p;
    p := public.criar_produto(c_col, 'Colar de Conchas');
    perform public.gerar_skus(p, array[k_nat], array[t_u]);                    perform public.definir_preco(p, 59.90, 18);   novos := novos || p;
    p := public.criar_produto(c_col, 'Colar Corrente Dourada');
    perform public.gerar_skus(p, array[k_dou], array[t_u]);                    perform public.definir_preco(p, 79.90, 25);   novos := novos || p;
    p := public.criar_produto(c_col, 'Colar de Pérolas');
    perform public.gerar_skus(p, array[k_bra], array[t_u]);                    perform public.definir_preco(p, 89.90, 28);   novos := novos || p;
    p := public.criar_produto(c_bri, 'Brinco Argola');
    perform public.gerar_skus(p, array[k_dou, k_pra], array[t_u]);             perform public.definir_preco(p, 49.90, 14);   novos := novos || p;
    p := public.criar_produto(c_bri, 'Brinco de Concha');
    perform public.gerar_skus(p, array[k_nat], array[t_u]);                    perform public.definir_preco(p, 39.90, 11);   novos := novos || p;
    p := public.criar_produto(c_pul, 'Pulseira de Miçangas');
    perform public.gerar_skus(p, array[k_ros, k_azu], array[t_u]);             perform public.definir_preco(p, 29.90, 8);    novos := novos || p;
    p := public.criar_produto(c_pul, 'Pulseira Trançada');
    perform public.gerar_skus(p, array[k_nat], array[t_u]);                    perform public.definir_preco(p, 34.90, 10);   novos := novos || p;
    p := public.criar_produto(c_cha, 'Chapéu de Palha Aba Larga');
    perform public.gerar_skus(p, array[k_nat], array[t_u]);                    perform public.definir_preco(p, 119.90, 40);  novos := novos || p;
    p := public.criar_produto(c_can, 'Canga Estampada');
    perform public.gerar_skus(p, array[k_est], array[t_u]);                    perform public.definir_preco(p, 69.90, 22);   novos := novos || p;

    -- entrada de estoque (custo = custo vigente de cada produto; o app não lê preco.custo)
    execute 'reset role';
    select array_agg(k.id order by k.codigo_sku),
           array_agg(case when k.produto_id = any(novos) then
                          case t.nome when 'P' then 3 when 'M' then 5 when 'G' then 3
                                      else 6 + (abs(hashtext(k.codigo_sku)) % 5) end   -- acessórios: 6 a 10
                          else 2 end order by k.codigo_sku),
           array_agg(coalesce(public.custo_vigente(k.produto_id), 0) order by k.codigo_sku)
      into v_skus, v_qtds, v_custos
      from public.sku k
      join public.tamanho t on t.id = k.tamanho_id
     where k.empresa_id = emp and k.ativo;
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', json_build_object('sub', ger, 'role', 'authenticated')::text, true);

    ent := public.criar_entrada(loja, null, null, 'Estoque para a apresentação');
    for i in 1 .. array_length(v_skus, 1) loop
        perform public.salvar_item_entrada(ent, v_skus[i], v_qtds[i], v_custos[i]);
    end loop;
    perform public.finalizar_entrada(ent);

    execute 'reset role';
    raise notice 'Shop Be parte 2: % produtos novos, entrada % finalizada.', array_length(novos, 1), ent;
end
$demo$;

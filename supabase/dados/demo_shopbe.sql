-- =============================================================================
-- Dados de demonstração da Shop Be (para testar o PDV antes das telas de cadastro)
-- -----------------------------------------------------------------------------
-- GRAVA DE VERDADE no banco (não é teste com rollback). Usa as mesmas funções
-- do app, "logado" como o gerente da Shop Be. Só roda se a loja ainda não tem
-- produtos. Cria:
--   categorias Biquíni (BIQ), Maiô (MAI), Saída de praia (SAI), Bolsa (BOL)
--   cores Preto (PRE), Branco (BRA), Estampado (EST), Natural (NAT)
--   4 produtos com preço e custo, SKUs e 3 peças de cada SKU na "Loja"
-- Rodar:  npx supabase db query --remote --yes -f supabase/dados/demo_shopbe.sql
-- =============================================================================
do $demo$
declare
    emp   uuid;
    ger   uuid;
    loja  uuid;
    t_p uuid; t_m uuid; t_g uuid; t_u uuid;
    c_biq uuid; c_mai uuid; c_sai uuid; c_bol uuid;
    k_pre uuid; k_bra uuid; k_est uuid; k_nat uuid;
    p1 uuid; p2 uuid; p3 uuid; p4 uuid;
    ent   uuid;
    s     record;
begin
    select id into emp from public.empresa where nome = 'Shop Be';
    if emp is null then raise exception 'Empresa Shop Be não encontrada.'; end if;
    if exists (select 1 from public.produto where empresa_id = emp) then
        raise exception 'A Shop Be já tem produtos; nada foi feito.';
    end if;
    select user_id into ger from public.usuario_empresa
     where empresa_id = emp and perfil = 'gerente' and ativo and user_id is not null limit 1;
    select id into loja from public.local where empresa_id = emp and nome = 'Loja';
    select id into t_p from public.tamanho where empresa_id = emp and nome = 'P';
    select id into t_m from public.tamanho where empresa_id = emp and nome = 'M';
    select id into t_g from public.tamanho where empresa_id = emp and nome = 'G';
    select id into t_u from public.tamanho where empresa_id = emp and nome = 'U';

    -- "Loga" como o gerente para as funções registrarem o autor
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', json_build_object('sub', ger, 'role', 'authenticated')::text, true);

    insert into public.categoria (empresa_id, nome, codigo) values (emp, 'Biquíni', '01') returning id into c_biq;
    insert into public.categoria (empresa_id, nome, codigo) values (emp, 'Maiô', '02') returning id into c_mai;
    insert into public.categoria (empresa_id, nome, codigo) values (emp, 'Saída de praia', '03') returning id into c_sai;
    insert into public.categoria (empresa_id, nome, codigo) values (emp, 'Bolsa', '04') returning id into c_bol;
    insert into public.cor (empresa_id, nome, codigo) values (emp, 'Preto', '01') returning id into k_pre;
    insert into public.cor (empresa_id, nome, codigo) values (emp, 'Branco', '02') returning id into k_bra;
    insert into public.cor (empresa_id, nome, codigo) values (emp, 'Estampado', '03') returning id into k_est;
    insert into public.cor (empresa_id, nome, codigo) values (emp, 'Natural', '04') returning id into k_nat;

    perform public.definir_grade(c_biq, array[t_p, t_m, t_g]);
    perform public.definir_grade(c_mai, array[t_p, t_m, t_g]);
    perform public.definir_grade(c_sai, array[t_u]);
    perform public.definir_grade(c_bol, array[t_u]);

    p1 := public.criar_produto(c_biq, 'Biquíni cortininha');
    perform public.gerar_skus(p1, array[k_pre, k_est], array[t_p, t_m, t_g]);
    perform public.definir_preco(p1, 129.90, 45);

    p2 := public.criar_produto(c_mai, 'Maiô decote V');
    perform public.gerar_skus(p2, array[k_pre, k_bra], array[t_p, t_m, t_g]);
    perform public.definir_preco(p2, 189.90, 70);

    p3 := public.criar_produto(c_sai, 'Saída de praia crochê');
    perform public.gerar_skus(p3, array[k_bra], array[t_u]);
    perform public.definir_preco(p3, 149.90, 55);

    p4 := public.criar_produto(c_bol, 'Bolsa de palha');
    perform public.gerar_skus(p4, array[k_nat], array[t_u]);
    perform public.definir_preco(p4, 99.90, 35);

    -- Entrada: 3 peças de cada SKU na Loja
    ent := public.criar_entrada(loja, null, null, 'Estoque de demonstração');
    for s in
        select k.id, case k.produto_id when p1 then 45 when p2 then 70 when p3 then 55 else 35 end as custo
          from public.sku k               -- (o app não lê preco.custo; custo repetido aqui)
         where k.empresa_id = emp
    loop
        perform public.salvar_item_entrada(ent, s.id, 3, s.custo);
    end loop;
    perform public.finalizar_entrada(ent);

    execute 'reset role';
    raise notice 'Demonstração criada: 4 produtos, % SKUs com 3 peças cada.',
        (select count(*) from public.sku where empresa_id = emp);
end
$demo$;

-- Lista para consulta: códigos que dá para digitar no PDV
select k.codigo_sku, k.ean, p.descricao, pv.preco_venda
  from public.sku k
  join public.produto p on p.id = k.produto_id
  join public.empresa e on e.id = k.empresa_id and e.nome = 'Shop Be'
  left join public.preco_vigente pv on pv.produto_id = p.id
 order by k.codigo_sku;

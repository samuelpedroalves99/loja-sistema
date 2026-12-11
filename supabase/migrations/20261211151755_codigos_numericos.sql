-- =============================================================================
-- Etapa 3i (parte 2) — Códigos com a cara da loja e em números
-- -----------------------------------------------------------------------------
-- Decisões do Samuel (2026-12-11):
--   1. Cada loja tem uma SIGLA de 3 letras (Shop Be = SBE), definida pelo
--      administrador em criar_empresa. Única no sistema e não muda.
--   2. Código da venda = sigla + 6 dígitos sorteados: SBE-482913.
--      (substitui o código de 6 letras da migration anterior)
--   3. Código do produto em números:
--        categoria tem código de 2 dígitos (Biquíni = 01)
--        cor tem código de 2 dígitos (Preto = 01; passa a 3 dígitos após 99)
--        referência = categoria + sequência de 4 → 010012
--        peça (SKU) = referência-cor-tamanho  → 010012-01-M
--      As siglas de 3 letras de categoria e cor deixam de existir.
--   Produtos e peças já cadastrados são recodificados aqui (nada impresso ainda).
--   O EAN não muda.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Sigla da loja
-- -----------------------------------------------------------------------------
alter table public.empresa add column sigla text;
update public.empresa set sigla = 'SBE' where nome = 'Shop Be' and sigla is null;
-- outras lojas (se houver): 3 primeiras letras do nome
update public.empresa
   set sigla = upper(left(regexp_replace(translate(lower(nome), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '[^a-z]', '', 'g') || 'xxx', 3))
 where sigla is null;
alter table public.empresa alter column sigla set not null;
alter table public.empresa add constraint empresa_sigla_formato check (sigla ~ '^[A-Z]{3}$');
alter table public.empresa add constraint empresa_sigla_key unique (sigla);
comment on column public.empresa.sigla is 'Sigla da loja (3 letras), abre o código da venda (SBE-482913). Definida pelo administrador; não muda.';

drop function public.criar_empresa(text, text, text);
create or replace function public.criar_empresa(
    p_nome          text,
    p_email_gerente text,
    p_nome_gerente  text,
    p_sigla         text default null      -- 3 letras da loja (ex.: SBE); vazio = sugere pelo nome
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_user_id    uuid;
    v_empresa_id uuid;
    v_sigla      text;
begin
    -- Sigla da loja: informada, ou as 3 primeiras letras do nome; se já existir, sorteia.
    v_sigla := upper(coalesce(nullif(trim(p_sigla), ''),
                 left(regexp_replace(translate(lower(p_nome), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'),
                                     '[^a-z]', '', 'g'), 3)));
    if p_sigla is not null and v_sigla !~ '^[A-Z]{3}$' then
        raise exception 'A sigla da loja precisa ter 3 letras.';
    end if;
    if exists (select 1 from public.empresa where sigla = v_sigla) then
        if p_sigla is not null then
            raise exception 'A sigla % já é de outra loja.', v_sigla;
        end if;
        v_sigla := null;
    end if;
    while v_sigla is null or v_sigla !~ '^[A-Z]{3}$' or exists (select 1 from public.empresa where sigla = v_sigla) loop
        v_sigla := chr(65 + floor(random() * 26)::int) || chr(65 + floor(random() * 26)::int) || chr(65 + floor(random() * 26)::int);
    end loop;

    select u.id into v_user_id
      from auth.users u
     where lower(u.email) = lower(trim(p_email_gerente));

    if v_user_id is null then
        raise exception 'Nenhum login encontrado com o e-mail %. A pessoa precisa criar a conta antes.', p_email_gerente;
    end if;

    insert into public.empresa (nome, sigla) values (trim(p_nome), v_sigla)
    returning id into v_empresa_id;

    insert into public.local (empresa_id, nome, tipo)
    values (v_empresa_id, 'Loja', 'loja');

    insert into public.usuario_empresa (empresa_id, user_id, nome, perfil, desconto_max_pct)
    values (v_empresa_id, v_user_id, trim(p_nome_gerente), 'gerente', 100);

    perform public.semear_tamanhos_padrao(v_empresa_id);   -- novo na 2b

    return v_empresa_id;
end;
$$;
revoke execute on function public.criar_empresa(text, text, text, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Código da venda: SIGLA-000000 (6 dígitos sorteados, único na loja)
-- -----------------------------------------------------------------------------
drop function public.gerar_codigo_venda();
create or replace function public.gerar_codigo_venda(p_empresa_id uuid)
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
    v_sigla  text;
    v_bytes  bytea;
    v_codigo text;
begin
    select sigla into v_sigla from public.empresa where id = p_empresa_id;
    loop
        v_bytes  := extensions.gen_random_bytes(3);
        v_codigo := v_sigla || '-' || lpad(((get_byte(v_bytes, 0) * 65536 + get_byte(v_bytes, 1) * 256
                                           + get_byte(v_bytes, 2)) % 1000000)::text, 6, '0');
        exit when not exists (select 1 from public.venda
                               where empresa_id = p_empresa_id and codigo = v_codigo);
    end loop;
    return v_codigo;
end;
$$;
revoke execute on function public.gerar_codigo_venda(uuid) from public, anon, authenticated;

create or replace function public.venda_definir_codigo()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    new.codigo := public.gerar_codigo_venda(new.empresa_id);
    return new;
end;
$$;

-- Recodifica as vendas que já existem (só testes até aqui)
alter table public.venda drop constraint venda_codigo_formato;
alter table public.venda disable trigger venda_codigo_fixo;
update public.venda set codigo = 'TMP' || id::text;               -- libera os códigos antigos
update public.venda set codigo = public.gerar_codigo_venda(empresa_id);
alter table public.venda enable trigger venda_codigo_fixo;
alter table public.venda add constraint venda_codigo_formato check (codigo ~ '^[A-Z]{3}-[0-9]{6}$');
comment on column public.venda.codigo is
    'Código para a cliente: sigla da loja + 6 dígitos sorteados (SBE-482913). Único por empresa; gerado pelo banco; não muda.';

-- -----------------------------------------------------------------------------
-- 3. Categoria e cor ganham código numérico (no lugar da sigla)
-- -----------------------------------------------------------------------------
alter table public.categoria add column codigo text;
alter table public.cor       add column codigo text;

-- numeração inicial na ordem em que foram cadastradas
update public.categoria c set codigo = lpad(x.n::text, 2, '0')
  from (select id, row_number() over (partition by empresa_id order by criado_em, nome) n from public.categoria) x
 where x.id = c.id;
update public.cor c set codigo = case when x.n < 100 then lpad(x.n::text, 2, '0') else x.n::text end
  from (select id, row_number() over (partition by empresa_id order by criado_em, nome) n from public.cor) x
 where x.id = c.id;

alter table public.categoria alter column codigo set not null;
alter table public.categoria add constraint categoria_codigo_formato check (codigo ~ '^[0-9]{2}$');
alter table public.categoria add constraint categoria_empresa_codigo_key unique (empresa_id, codigo);
alter table public.cor alter column codigo set not null;
alter table public.cor add constraint cor_codigo_formato check (codigo ~ '^[0-9]{2,3}$');
alter table public.cor add constraint cor_empresa_codigo_key unique (empresa_id, codigo);
comment on column public.categoria.codigo is 'Código de 2 dígitos; abre a referência do produto (01 + 0012 = 010012).';
comment on column public.cor.codigo is 'Código de 2 dígitos (3 após 99); vai no código da peça (010012-01-M).';
comment on table public.categoria is 'Tipo de produto (Biquíni, Maiô...). O código (2 dígitos) abre a referência do produto.';

create or replace function public.trg_catalogo_normalizar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    case tg_table_name
        when 'categoria' then
            -- código de 2 dígitos; vazio = próximo livre (01, 02...)
            new.codigo := nullif(regexp_replace(coalesce(new.codigo, ''), '[^0-9]', '', 'g'), '');
            if new.codigo is null then
                select lpad(min(n)::text, 2, '0') into new.codigo
                  from generate_series(1, 99) n
                 where not exists (select 1 from public.categoria c
                                    where c.empresa_id = new.empresa_id and c.codigo = lpad(n::text, 2, '0'));
                if new.codigo is null then
                    raise exception 'A loja chegou ao limite de 99 categorias.';
                end if;
            elsif length(new.codigo) = 1 then
                new.codigo := '0' || new.codigo;
            end if;
            if tg_op = 'UPDATE' and new.codigo is distinct from old.codigo
               and exists (select 1 from public.produto where categoria_id = new.id) then
                raise exception 'O código da categoria não pode mudar: já existem produtos com o código %.', old.codigo;
            end if;

        when 'cor' then
            -- código de 2 dígitos (3 depois de 99 cores); vazio = próximo livre
            new.codigo := nullif(regexp_replace(coalesce(new.codigo, ''), '[^0-9]', '', 'g'), '');
            if new.codigo is null then
                select case when min(n) < 100 then lpad(min(n)::text, 2, '0') else min(n)::text end
                  into new.codigo
                  from generate_series(1, 999) n
                 where not exists (select 1 from public.cor c
                                    where c.empresa_id = new.empresa_id
                                      and c.codigo = case when n < 100 then lpad(n::text, 2, '0') else n::text end);
                if new.codigo is null then
                    raise exception 'A loja chegou ao limite de 999 cores.';
                end if;
            elsif length(new.codigo) = 1 then
                new.codigo := '0' || new.codigo;
            end if;
            if tg_op = 'UPDATE' and new.codigo is distinct from old.codigo
               and exists (select 1 from public.sku where cor_id = new.id) then
                raise exception 'O código da cor não pode mudar: já existem peças com o código %.', old.codigo;
            end if;

        when 'tamanho' then
            new.nome := upper(trim(new.nome));
            if tg_op = 'UPDATE' and new.nome is distinct from old.nome
               and exists (select 1 from public.sku where tamanho_id = new.id) then
                raise exception 'O tamanho % não pode ser renomeado: já existem SKUs com ele.', old.nome;
            end if;

        when 'fornecedor' then
            new.documento := nullif(regexp_replace(coalesce(new.documento, ''), '[^0-9]', '', 'g'), '');
    end case;

    return new;
end;
$$;

-- Permissões de escrita: sai sigla, entra código (o gerente pode informar ou deixar automático)
revoke insert, update on public.categoria from authenticated;
revoke insert, update on public.cor       from authenticated;
grant insert (empresa_id, nome, codigo) on public.categoria to authenticated;
grant update (nome, codigo, ativo)      on public.categoria to authenticated;
grant insert (empresa_id, nome, codigo) on public.cor       to authenticated;
grant update (nome, codigo, ativo)      on public.cor       to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Referência e código da peça em números
-- -----------------------------------------------------------------------------
alter table public.produto drop constraint if exists produto_referencia_check;
update public.produto p
   set referencia = c.codigo || right(p.referencia, 4)
  from public.categoria c
 where c.id = p.categoria_id;
alter table public.produto add constraint produto_referencia_check check (referencia ~ '^[0-9]{6}$');

update public.sku k
   set codigo_sku = p.referencia || '-' || c.codigo || '-' || t.nome
  from public.produto p, public.cor c, public.tamanho t
 where p.id = k.produto_id and c.id = k.cor_id and t.id = k.tamanho_id;

create or replace function public.criar_produto(
    p_categoria_id   uuid,
    p_descricao      text,
    p_fornecedor_id  uuid default null,
    p_colecao_id     uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_cat  public.categoria%rowtype;
    v_num  bigint;
    v_id   uuid;
begin
    select * into v_cat from public.categoria where id = p_categoria_id;

    if not found or not public.eh_gerente(v_cat.empresa_id) then
        raise exception 'Somente gerente da empresa pode cadastrar produto.';
    end if;
    if not v_cat.ativo then
        raise exception 'A categoria % está inativa.', v_cat.nome;
    end if;
    if p_fornecedor_id is not null and not exists (
           select 1 from public.fornecedor where id = p_fornecedor_id and empresa_id = v_cat.empresa_id and ativo) then
        raise exception 'Fornecedor inexistente ou inativo.';
    end if;
    if p_colecao_id is not null and not exists (
           select 1 from public.colecao where id = p_colecao_id and empresa_id = v_cat.empresa_id and ativo) then
        raise exception 'Coleção inexistente ou inativa.';
    end if;

    v_num := public.proximo_numero(v_cat.empresa_id, 'referencia:' || v_cat.id);
    if v_num > 9999 then
        raise exception 'A categoria % chegou ao limite de 9999 referências.', v_cat.nome;
    end if;

    insert into public.produto (empresa_id, referencia, descricao, categoria_id, fornecedor_id, colecao_id)
    values (v_cat.empresa_id, v_cat.codigo || lpad(v_num::text, 4, '0'), trim(p_descricao),
            v_cat.id, p_fornecedor_id, p_colecao_id)
    returning id into v_id;

    return v_id;
end;
$$;

create or replace function public.gerar_skus(
    p_produto_id   uuid,
    p_cor_ids      uuid[],
    p_tamanho_ids  uuid[]
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
    v_prod     public.produto%rowtype;
    v_codigo   integer;     -- código da empresa (001..999)
    v_comb     record;
    v_num      bigint;
    v_base     text;
    v_ean      text;
    v_criados  integer := 0;
begin
    -- trava o produto: duas chamadas simultâneas não criam o mesmo SKU
    select * into v_prod from public.produto where id = p_produto_id for update;

    if not found or not public.eh_gerente(v_prod.empresa_id) then
        raise exception 'Somente gerente da empresa pode gerar SKUs.';
    end if;
    if not v_prod.ativo then
        raise exception 'O produto % está inativo.', v_prod.referencia;
    end if;
    if coalesce(cardinality(p_cor_ids), 0) = 0 or coalesce(cardinality(p_tamanho_ids), 0) = 0 then
        raise exception 'Informe pelo menos uma cor e um tamanho.';
    end if;

    if exists (select 1 from unnest(p_cor_ids) as c(id)
                where not exists (select 1 from public.cor
                                   where cor.id = c.id and cor.empresa_id = v_prod.empresa_id and cor.ativo)) then
        raise exception 'Há cor inexistente, inativa ou de outra empresa na lista.';
    end if;

    if exists (select 1 from unnest(p_tamanho_ids) as t(id)
                where not exists (select 1 from public.categoria_tamanho ct
                                   join public.tamanho tm on tm.id = ct.tamanho_id
                                  where ct.categoria_id = v_prod.categoria_id
                                    and ct.tamanho_id = t.id and ct.ativo and tm.ativo)) then
        raise exception 'Há tamanho fora da grade da categoria deste produto.';
    end if;

    select codigo into v_codigo from public.empresa where id = v_prod.empresa_id;

    for v_comb in
        select c.id as cor_id, c.codigo as cor_codigo, tm.id as tamanho_id, tm.nome as tamanho
          from public.cor c
         cross join public.tamanho tm
         where c.id  in (select unnest(p_cor_ids))
           and tm.id in (select unnest(p_tamanho_ids))
           and not exists (select 1 from public.sku s
                            where s.produto_id = v_prod.id and s.cor_id = c.id and s.tamanho_id = tm.id)
         order by c.codigo, tm.ordem
    loop
        -- EAN interno: 2 + empresa(3) + sequência(8) + dígito.
        -- Pula números que coincidam com um código de fábrica já cadastrado.
        loop
            v_num := public.proximo_numero(v_prod.empresa_id, 'ean');
            if v_num > 99999999 then
                raise exception 'A empresa chegou ao limite de EANs internos.';
            end if;
            v_base := '2' || lpad(v_codigo::text, 3, '0') || lpad(v_num::text, 8, '0');
            v_ean  := v_base || public.ean13_digito(v_base);
            exit when not exists (select 1 from public.sku_codigo_barras
                                   where empresa_id = v_prod.empresa_id and codigo = v_ean);
        end loop;

        insert into public.sku (empresa_id, produto_id, cor_id, tamanho_id, codigo_sku, ean)
        values (v_prod.empresa_id, v_prod.id, v_comb.cor_id, v_comb.tamanho_id,
                v_prod.referencia || '-' || v_comb.cor_codigo || '-' || v_comb.tamanho, v_ean);

        v_criados := v_criados + 1;
    end loop;

    return v_criados;
end;
$$;

alter table public.categoria drop column sigla;
alter table public.cor       drop column sigla;

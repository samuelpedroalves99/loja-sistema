-- =============================================================================
-- Migration 2b — Catálogo
-- -----------------------------------------------------------------------------
-- Objetivo:
--   Cadastro de tudo o que se vende: tamanhos e grade por categoria, cores,
--   fornecedores, coleções, produtos, SKUs (produto × cor × tamanho), códigos
--   de barras de fábrica e preço com vigência.
--
-- Regras (CLAUDE.md):
--   - Referência: sigla da categoria + 4 dígitos por empresa/categoria (BIQ0012)
--   - SKU: referencia-siglacor-tamanho (BIQ0012-PRE-M)
--   - EAN-13 interno: 2 + código da empresa (3) + sequência (8) + dígito GS1
--   - Preço é do produto, vale a partir de agora (sem agendamento), custo
--     obrigatório e visível só para gerente
--
-- Decisões técnicas:
--   - FKs compostas (empresa_id, id): o banco garante que nada de uma empresa
--     aponta para cadastro de outra.
--   - Contadores numa tabela própria (contador), com trava de linha, em vez de
--     uma sequence por empresa: sem número repetido e sem criar objetos por
--     empresa.
--   - Siglas da categoria/cor e nome do tamanho só mudam enquanto não há
--     produto/SKU usando (eles compõem códigos já impressos em etiquetas).
--
-- Também nesta migration (pendência da 2a):
--   - Política autorizacao_select com (select auth.uid()) — desempenho.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 0. Pendência da 2a: política de autorizacao com auth.uid() avaliado 1 vez
-- -----------------------------------------------------------------------------
drop policy autorizacao_select on public.autorizacao;

create policy autorizacao_select on public.autorizacao
    for select to authenticated
    using (
        public.eh_gerente(empresa_id)
        or solicitante_id in (
            select ue.id from public.usuario_empresa ue
             where ue.user_id = (select auth.uid()) and ue.ativo
        )
    );


-- -----------------------------------------------------------------------------
-- 1. Funções utilitárias
-- -----------------------------------------------------------------------------

-- 1.1 Dígito verificador GS1 do EAN-13 (recebe os 12 primeiros dígitos).
--     Pesos 1 e 3 alternados a partir da esquerda; dígito = (10 - soma%10) % 10.
create or replace function public.ean13_digito(p_12 text)
returns integer
language plpgsql
immutable
set search_path = public
as $$
declare
    v_soma integer := 0;
    i      integer;
begin
    if p_12 !~ '^[0-9]{12}$' then
        raise exception 'EAN: esperava 12 dígitos, recebeu "%".', p_12;
    end if;

    for i in 1..12 loop
        v_soma := v_soma + substr(p_12, i, 1)::integer * case when i % 2 = 1 then 1 else 3 end;
    end loop;

    return (10 - v_soma % 10) % 10;
end;
$$;


-- 1.2 Contador por empresa (referência por categoria, EAN interno).
--     O "on conflict do update" trava a linha: duas chamadas simultâneas
--     esperam uma pela outra e nunca recebem o mesmo número.
create table public.contador (
    empresa_id  uuid    not null references public.empresa(id),
    chave       text    not null,          -- 'ean' ou 'referencia:<categoria_id>'
    valor       bigint  not null,
    primary key (empresa_id, chave)
);

comment on table public.contador is 'Numeradores internos por empresa. Inacessível ao app; só funções do banco.';

create or replace function public.proximo_numero(p_empresa_id uuid, p_chave text)
returns bigint
language sql
security definer
set search_path = public
as $$
    insert into public.contador (empresa_id, chave, valor)
    values (p_empresa_id, p_chave, 1)
    on conflict (empresa_id, chave) do update
       set valor = public.contador.valor + 1
    returning valor;
$$;


-- 1.3 Normalização e proteção de códigos do catálogo (trigger genérico).
--     - siglas/nomes de tamanho em maiúsculas, documento só com números
--     - bloqueia trocar sigla/nome de tamanho que já compõe código existente
create or replace function public.trg_catalogo_normalizar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    case tg_table_name
        when 'categoria' then
            new.sigla := upper(trim(new.sigla));
            if tg_op = 'UPDATE' and new.sigla is distinct from old.sigla
               and exists (select 1 from public.produto where categoria_id = new.id) then
                raise exception 'A sigla da categoria não pode mudar: já existem produtos com a sigla %.', old.sigla;
            end if;

        when 'cor' then
            new.sigla := upper(trim(new.sigla));
            if tg_op = 'UPDATE' and new.sigla is distinct from old.sigla
               and exists (select 1 from public.sku where cor_id = new.id) then
                raise exception 'A sigla da cor não pode mudar: já existem SKUs com %.', old.sigla;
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


-- -----------------------------------------------------------------------------
-- 2. Tabelas
-- -----------------------------------------------------------------------------
-- Toda tabela tem unique (empresa_id, id) para servir de alvo às FKs compostas.

-- 2.1 tamanho -------------------------------------------------------------------
create table public.tamanho (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    nome            text        not null check (nome ~ '^[A-Z0-9]{1,4}$'),   -- PP, M, U, 36...
    ordem           integer     not null default 0,                          -- ordem de exibição
    ativo           boolean     not null default true,
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid        references auth.users(id),
    unique (empresa_id, id),
    unique (empresa_id, nome)
);
comment on table public.tamanho is 'Tamanhos disponíveis na empresa. A grade de cada categoria escolhe entre eles.';


-- 2.2 categoria -----------------------------------------------------------------
create table public.categoria (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    nome            text        not null check (length(trim(nome)) > 0),
    sigla           text        not null check (sigla ~ '^[A-Z]{3}$'),     -- BIQ, MAI...
    ativo           boolean     not null default true,
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid        references auth.users(id),
    unique (empresa_id, id),
    unique (empresa_id, sigla)
);
create unique index categoria_nome_uk on public.categoria (empresa_id, lower(nome));
comment on table public.categoria is 'Tipo de produto (Biquíni, Maiô...). A sigla abre a referência do produto.';


-- 2.3 categoria_tamanho (grade) ------------------------------------------------
create table public.categoria_tamanho (
    empresa_id      uuid        not null,
    categoria_id    uuid        not null,
    tamanho_id      uuid        not null,
    ativo           boolean     not null default true,
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid        references auth.users(id),
    primary key (categoria_id, tamanho_id),
    foreign key (empresa_id, categoria_id) references public.categoria (empresa_id, id),
    foreign key (empresa_id, tamanho_id)   references public.tamanho   (empresa_id, id)
);
comment on table public.categoria_tamanho is 'Grade: quais tamanhos cada categoria usa. Alterada só por definir_grade().';


-- 2.4 cor -------------------------------------------------------------------------
create table public.cor (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    nome            text        not null check (length(trim(nome)) > 0),
    sigla           text        not null check (sigla ~ '^[A-Z]{3}$'),     -- PRE, BRA...
    ativo           boolean     not null default true,
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid        references auth.users(id),
    unique (empresa_id, id),
    unique (empresa_id, sigla)
);
create unique index cor_nome_uk on public.cor (empresa_id, lower(nome));


-- 2.5 fornecedor ----------------------------------------------------------------
create table public.fornecedor (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    nome            text        not null check (length(trim(nome)) > 0),
    documento       text        check (documento ~ '^([0-9]{11}|[0-9]{14})$'),  -- CPF ou CNPJ, só números
    ativo           boolean     not null default true,
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid        references auth.users(id),
    unique (empresa_id, id)
);
create unique index fornecedor_nome_uk      on public.fornecedor (empresa_id, lower(nome));
create unique index fornecedor_documento_uk on public.fornecedor (empresa_id, documento) where documento is not null;


-- 2.6 colecao -------------------------------------------------------------------
create table public.colecao (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    nome            text        not null check (length(trim(nome)) > 0),
    ativo           boolean     not null default true,
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid        references auth.users(id),
    unique (empresa_id, id)
);
create unique index colecao_nome_uk on public.colecao (empresa_id, lower(nome));


-- 2.7 produto -------------------------------------------------------------------
-- Criado só por criar_produto() (gera a referência). A categoria não muda
-- depois de criado, porque a referência carrega a sigla dela.
create table public.produto (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    referencia      text        not null check (referencia ~ '^[A-Z]{3}[0-9]{4}$'),
    descricao       text        not null check (length(trim(descricao)) > 0),
    categoria_id    uuid        not null,
    fornecedor_id   uuid,
    colecao_id      uuid,
    ativo           boolean     not null default true,
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid        references auth.users(id),
    unique (empresa_id, id),
    unique (empresa_id, referencia),
    foreign key (empresa_id, categoria_id)  references public.categoria  (empresa_id, id),
    foreign key (empresa_id, fornecedor_id) references public.fornecedor (empresa_id, id),
    foreign key (empresa_id, colecao_id)    references public.colecao    (empresa_id, id)
);
create index produto_categoria_idx  on public.produto (categoria_id);
create index produto_fornecedor_idx on public.produto (fornecedor_id);
create index produto_colecao_idx    on public.produto (colecao_id);


-- 2.8 sku -----------------------------------------------------------------------
-- Criado só por gerar_skus() (gera código e EAN).
create table public.sku (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    produto_id      uuid        not null,
    cor_id          uuid        not null,
    tamanho_id      uuid        not null,
    codigo_sku      text        not null,                                    -- BIQ0012-PRE-M
    ean             text        not null unique check (ean ~ '^2[0-9]{12}$'),
    ativo           boolean     not null default true,
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid        references auth.users(id),
    unique (empresa_id, id),
    unique (empresa_id, codigo_sku),
    unique (produto_id, cor_id, tamanho_id),
    foreign key (empresa_id, produto_id) references public.produto (empresa_id, id),
    foreign key (empresa_id, cor_id)     references public.cor     (empresa_id, id),
    foreign key (empresa_id, tamanho_id) references public.tamanho (empresa_id, id)
);
create index sku_cor_idx     on public.sku (cor_id);
create index sku_tamanho_idx on public.sku (tamanho_id);


-- 2.9 sku_codigo_barras (EAN de fábrica) ----------------------------------------
create table public.sku_codigo_barras (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    sku_id          uuid        not null,
    codigo          text        not null check (codigo ~ '^[0-9]{8,14}$'),   -- EAN-8, UPC, EAN-13, DUN-14
    ativo           boolean     not null default true,
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid        references auth.users(id),
    unique (empresa_id, codigo),
    foreign key (empresa_id, sku_id) references public.sku (empresa_id, id)
);
create index sku_codigo_barras_sku_idx on public.sku_codigo_barras (sku_id);

-- Um código de fábrica não pode ser igual a um EAN interno da mesma empresa.
create or replace function public.trg_codigo_barras_unico()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    if exists (select 1 from public.sku
                where empresa_id = new.empresa_id and ean = new.codigo) then
        raise exception 'O código % já é o EAN interno de outro SKU.', new.codigo;
    end if;
    return new;
end;
$$;


-- 2.10 preco --------------------------------------------------------------------
-- Um preço aberto (fim nulo) por produto. Gravado só por definir_preco().
create table public.preco (
    id              uuid          primary key default gen_random_uuid(),
    empresa_id      uuid          not null references public.empresa(id),
    produto_id      uuid          not null,
    preco_venda     numeric(12,2) not null check (preco_venda > 0),
    custo           numeric(12,2) not null check (custo >= 0),
    inicio          timestamptz   not null default now(),
    fim             timestamptz,
    criado_em       timestamptz   not null default now(),
    criado_por      uuid          references auth.users(id),
    check (fim is null or fim >= inicio),
    foreign key (empresa_id, produto_id) references public.produto (empresa_id, id)
);
create unique index preco_aberto_uk on public.preco (produto_id) where fim is null;
create index preco_produto_idx on public.preco (produto_id, inicio desc);

comment on column public.preco.custo is 'Visível só para gerente (via precos_com_custo). O app não tem permissão de ler esta coluna.';


-- -----------------------------------------------------------------------------
-- 3. Triggers
-- -----------------------------------------------------------------------------
create trigger tamanho_normalizar   before insert or update on public.tamanho    for each row execute function public.trg_catalogo_normalizar();
create trigger categoria_normalizar before insert or update on public.categoria  for each row execute function public.trg_catalogo_normalizar();
create trigger cor_normalizar       before insert or update on public.cor        for each row execute function public.trg_catalogo_normalizar();
create trigger fornecedor_normalizar before insert or update on public.fornecedor for each row execute function public.trg_catalogo_normalizar();

create trigger sku_codigo_barras_unico before insert or update of codigo on public.sku_codigo_barras
    for each row execute function public.trg_codigo_barras_unico();

-- Auditoria (funções criadas na 2a)
create trigger tamanho_auditoria_ins            before insert on public.tamanho            for each row execute function public.trg_auditoria_insercao();
create trigger tamanho_auditoria_upd            before update on public.tamanho            for each row execute function public.trg_auditoria_alteracao();
create trigger categoria_auditoria_ins          before insert on public.categoria          for each row execute function public.trg_auditoria_insercao();
create trigger categoria_auditoria_upd          before update on public.categoria          for each row execute function public.trg_auditoria_alteracao();
create trigger categoria_tamanho_auditoria_ins  before insert on public.categoria_tamanho  for each row execute function public.trg_auditoria_insercao();
create trigger categoria_tamanho_auditoria_upd  before update on public.categoria_tamanho  for each row execute function public.trg_auditoria_alteracao();
create trigger cor_auditoria_ins                before insert on public.cor                for each row execute function public.trg_auditoria_insercao();
create trigger cor_auditoria_upd                before update on public.cor                for each row execute function public.trg_auditoria_alteracao();
create trigger fornecedor_auditoria_ins         before insert on public.fornecedor         for each row execute function public.trg_auditoria_insercao();
create trigger fornecedor_auditoria_upd         before update on public.fornecedor         for each row execute function public.trg_auditoria_alteracao();
create trigger colecao_auditoria_ins            before insert on public.colecao            for each row execute function public.trg_auditoria_insercao();
create trigger colecao_auditoria_upd            before update on public.colecao            for each row execute function public.trg_auditoria_alteracao();
create trigger produto_auditoria_ins            before insert on public.produto            for each row execute function public.trg_auditoria_insercao();
create trigger produto_auditoria_upd            before update on public.produto            for each row execute function public.trg_auditoria_alteracao();
create trigger sku_auditoria_ins                before insert on public.sku                for each row execute function public.trg_auditoria_insercao();
create trigger sku_auditoria_upd                before update on public.sku                for each row execute function public.trg_auditoria_alteracao();
create trigger sku_codigo_barras_auditoria_ins  before insert on public.sku_codigo_barras  for each row execute function public.trg_auditoria_insercao();
create trigger sku_codigo_barras_auditoria_upd  before update on public.sku_codigo_barras  for each row execute function public.trg_auditoria_alteracao();
create trigger preco_auditoria_ins              before insert on public.preco              for each row execute function public.trg_auditoria_insercao();


-- -----------------------------------------------------------------------------
-- 4. Grade padrão de tamanhos para cada empresa
-- -----------------------------------------------------------------------------
-- PP, P, M, G, GG, U. Idempotente: não duplica se já existir.
create or replace function public.semear_tamanhos_padrao(p_empresa_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
    insert into public.tamanho (empresa_id, nome, ordem)
    select p_empresa_id, t.nome, t.ordem
      from (values ('PP', 10), ('P', 20), ('M', 30), ('G', 40), ('GG', 50), ('U', 60)) as t(nome, ordem)
    on conflict (empresa_id, nome) do nothing;
$$;

-- Empresas que já existem (hoje nenhuma, mas a migration fica correta sempre).
select public.semear_tamanhos_padrao(id) from public.empresa;

-- criar_empresa passa a semear os tamanhos. Mesmo corpo da 2a + 1 linha.
create or replace function public.criar_empresa(
    p_nome          text,
    p_email_gerente text,
    p_nome_gerente  text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_user_id    uuid;
    v_empresa_id uuid;
begin
    select u.id into v_user_id
      from auth.users u
     where lower(u.email) = lower(trim(p_email_gerente));

    if v_user_id is null then
        raise exception 'Nenhum login encontrado com o e-mail %. A pessoa precisa criar a conta antes.', p_email_gerente;
    end if;

    insert into public.empresa (nome) values (trim(p_nome))
    returning id into v_empresa_id;

    insert into public.local (empresa_id, nome, tipo)
    values (v_empresa_id, 'Loja', 'loja');

    insert into public.usuario_empresa (empresa_id, user_id, nome, perfil, desconto_max_pct)
    values (v_empresa_id, v_user_id, trim(p_nome_gerente), 'gerente', 100);

    perform public.semear_tamanhos_padrao(v_empresa_id);   -- novo na 2b

    return v_empresa_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Funções de negócio (RPC)
-- -----------------------------------------------------------------------------

-- 5.1 definir_grade -------------------------------------------------------------
-- Define exatamente quais tamanhos a categoria usa. Os que saem da lista ficam
-- inativos (não apaga; SKUs existentes continuam valendo).
create or replace function public.definir_grade(
    p_categoria_id  uuid,
    p_tamanho_ids   uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_empresa_id uuid;
begin
    select empresa_id into v_empresa_id from public.categoria where id = p_categoria_id;

    if v_empresa_id is null or not public.eh_gerente(v_empresa_id) then
        raise exception 'Somente gerente da empresa pode alterar a grade.';
    end if;

    if coalesce(cardinality(p_tamanho_ids), 0) = 0 then
        raise exception 'A grade precisa de pelo menos um tamanho.';
    end if;

    if exists (select 1 from unnest(p_tamanho_ids) as t(id)
                where not exists (select 1 from public.tamanho tm
                                   where tm.id = t.id and tm.empresa_id = v_empresa_id and tm.ativo)) then
        raise exception 'Há tamanho inexistente, inativo ou de outra empresa na lista.';
    end if;

    -- liga (ou religa) os da lista
    insert into public.categoria_tamanho (empresa_id, categoria_id, tamanho_id)
    select v_empresa_id, p_categoria_id, t.id
      from (select distinct unnest(p_tamanho_ids) as id) t
    on conflict (categoria_id, tamanho_id) do update set ativo = true
     where public.categoria_tamanho.ativo = false;

    -- desliga os que não estão na lista
    update public.categoria_tamanho
       set ativo = false
     where categoria_id = p_categoria_id
       and ativo
       and tamanho_id <> all (p_tamanho_ids);
end;
$$;


-- 5.2 criar_produto -------------------------------------------------------------
-- Gera a referência: sigla da categoria + próximo número da categoria (4 dígitos).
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
    values (v_cat.empresa_id, v_cat.sigla || lpad(v_num::text, 4, '0'), trim(p_descricao),
            v_cat.id, p_fornecedor_id, p_colecao_id)
    returning id into v_id;

    return v_id;
end;
$$;


-- 5.3 gerar_skus ----------------------------------------------------------------
-- Cria os SKUs de todas as combinações cor × tamanho informadas.
-- Combinações que já existem são puladas (pode chamar de novo para incluir
-- uma cor nova). Retorna quantos SKUs foram criados.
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
        select c.id as cor_id, c.sigla, tm.id as tamanho_id, tm.nome as tamanho
          from public.cor c
         cross join public.tamanho tm
         where c.id  in (select unnest(p_cor_ids))
           and tm.id in (select unnest(p_tamanho_ids))
           and not exists (select 1 from public.sku s
                            where s.produto_id = v_prod.id and s.cor_id = c.id and s.tamanho_id = tm.id)
         order by c.sigla, tm.ordem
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
                v_prod.referencia || '-' || v_comb.sigla || '-' || v_comb.tamanho, v_ean);

        v_criados := v_criados + 1;
    end loop;

    return v_criados;
end;
$$;


-- 5.4 definir_preco -------------------------------------------------------------
-- Encerra o preço atual agora e abre o novo a partir de agora.
-- Se preço e custo forem iguais aos atuais, não faz nada.
create or replace function public.definir_preco(
    p_produto_id   uuid,
    p_preco_venda  numeric,
    p_custo        numeric
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_prod   public.produto%rowtype;
    v_atual  public.preco%rowtype;
    v_id     uuid;
begin
    select * into v_prod from public.produto where id = p_produto_id for update;

    if not found or not public.eh_gerente(v_prod.empresa_id) then
        raise exception 'Somente gerente da empresa pode definir preço.';
    end if;
    if p_preco_venda is null or p_preco_venda <= 0 then
        raise exception 'O preço de venda deve ser maior que zero.';
    end if;
    if p_custo is null or p_custo < 0 then
        raise exception 'Informe o custo (zero ou mais).';
    end if;

    select * into v_atual from public.preco where produto_id = p_produto_id and fim is null;

    if found and v_atual.preco_venda = round(p_preco_venda, 2) and v_atual.custo = round(p_custo, 2) then
        return v_atual.id;
    end if;

    update public.preco set fim = now() where produto_id = p_produto_id and fim is null;

    insert into public.preco (empresa_id, produto_id, preco_venda, custo, inicio)
    values (v_prod.empresa_id, p_produto_id, round(p_preco_venda, 2), round(p_custo, 2), now())
    returning id into v_id;

    return v_id;
end;
$$;


-- 5.5 precos_com_custo (só gerente) -------------------------------------------
-- Única forma do app ler o custo. Por padrão só os preços vigentes.
create or replace function public.precos_com_custo(
    p_empresa_id         uuid,
    p_somente_vigentes   boolean default true
)
returns table (
    produto_id   uuid,
    referencia   text,
    preco_venda  numeric,
    custo        numeric,
    inicio       timestamptz,
    fim          timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
    if not public.eh_gerente(p_empresa_id) then
        raise exception 'Somente gerente pode ver custos.';
    end if;

    return query
        select p.produto_id, pr.referencia, p.preco_venda, p.custo, p.inicio, p.fim
          from public.preco p
          join public.produto pr on pr.id = p.produto_id
         where p.empresa_id = p_empresa_id
           and (not p_somente_vigentes or p.fim is null)
         order by pr.referencia, p.inicio desc;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. View de preço vigente (sem custo) — para PDV e consultas
-- -----------------------------------------------------------------------------
-- security_invoker: a view respeita a RLS e as permissões de quem consulta.
create view public.preco_vigente
with (security_invoker = true)
as
select p.empresa_id, p.produto_id, p.preco_venda, p.inicio
  from public.preco p
 where p.fim is null;

comment on view public.preco_vigente is 'Preço de venda atual de cada produto (sem custo). Produto ausente aqui = sem preço = não vende.';


-- -----------------------------------------------------------------------------
-- 7. RLS e permissões
-- -----------------------------------------------------------------------------
alter table public.contador           enable row level security;
alter table public.tamanho            enable row level security;
alter table public.categoria          enable row level security;
alter table public.categoria_tamanho  enable row level security;
alter table public.cor                enable row level security;
alter table public.fornecedor         enable row level security;
alter table public.colecao            enable row level security;
alter table public.produto            enable row level security;
alter table public.sku                enable row level security;
alter table public.sku_codigo_barras  enable row level security;
alter table public.preco              enable row level security;

revoke all on public.contador, public.tamanho, public.categoria, public.categoria_tamanho,
              public.cor, public.fornecedor, public.colecao, public.produto, public.sku,
              public.sku_codigo_barras, public.preco, public.preco_vigente
  from anon, authenticated;

-- contador: nada (só funções).

-- Leitura: qualquer membro ativo da empresa.
grant select on public.tamanho, public.categoria, public.categoria_tamanho, public.cor,
                public.fornecedor, public.colecao, public.produto, public.sku,
                public.sku_codigo_barras, public.preco_vigente
  to authenticated;
-- preco: todas as colunas MENOS custo.
grant select (id, empresa_id, produto_id, preco_venda, inicio, fim, criado_em, criado_por)
    on public.preco to authenticated;

-- Escrita direta (só gerente, só estas colunas). O resto é por RPC.
grant insert (empresa_id, nome, ordem)        on public.tamanho           to authenticated;
grant update (nome, ordem, ativo)             on public.tamanho           to authenticated;
grant insert (empresa_id, nome, sigla)        on public.categoria         to authenticated;
grant update (nome, sigla, ativo)             on public.categoria         to authenticated;
grant insert (empresa_id, nome, sigla)        on public.cor               to authenticated;
grant update (nome, sigla, ativo)             on public.cor               to authenticated;
grant insert (empresa_id, nome, documento)    on public.fornecedor        to authenticated;
grant update (nome, documento, ativo)         on public.fornecedor        to authenticated;
grant insert (empresa_id, nome)               on public.colecao           to authenticated;
grant update (nome, ativo)                    on public.colecao           to authenticated;
grant update (descricao, fornecedor_id, colecao_id, ativo) on public.produto to authenticated;
grant update (ativo)                          on public.sku               to authenticated;
grant insert (empresa_id, sku_id, codigo)     on public.sku_codigo_barras to authenticated;
grant update (ativo)                          on public.sku_codigo_barras to authenticated;

-- Políticas: membro lê; gerente grava (onde houver permissão de escrita).
create policy tamanho_select    on public.tamanho    for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy tamanho_insert    on public.tamanho    for insert to authenticated with check (public.eh_gerente(empresa_id));
create policy tamanho_update    on public.tamanho    for update to authenticated using (public.eh_gerente(empresa_id)) with check (public.eh_gerente(empresa_id));

create policy categoria_select  on public.categoria  for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy categoria_insert  on public.categoria  for insert to authenticated with check (public.eh_gerente(empresa_id));
create policy categoria_update  on public.categoria  for update to authenticated using (public.eh_gerente(empresa_id)) with check (public.eh_gerente(empresa_id));

create policy categoria_tamanho_select on public.categoria_tamanho for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));

create policy cor_select        on public.cor        for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy cor_insert        on public.cor        for insert to authenticated with check (public.eh_gerente(empresa_id));
create policy cor_update        on public.cor        for update to authenticated using (public.eh_gerente(empresa_id)) with check (public.eh_gerente(empresa_id));

create policy fornecedor_select on public.fornecedor for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy fornecedor_insert on public.fornecedor for insert to authenticated with check (public.eh_gerente(empresa_id));
create policy fornecedor_update on public.fornecedor for update to authenticated using (public.eh_gerente(empresa_id)) with check (public.eh_gerente(empresa_id));

create policy colecao_select    on public.colecao    for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy colecao_insert    on public.colecao    for insert to authenticated with check (public.eh_gerente(empresa_id));
create policy colecao_update    on public.colecao    for update to authenticated using (public.eh_gerente(empresa_id)) with check (public.eh_gerente(empresa_id));

create policy produto_select    on public.produto    for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy produto_update    on public.produto    for update to authenticated using (public.eh_gerente(empresa_id)) with check (public.eh_gerente(empresa_id));

create policy sku_select        on public.sku        for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy sku_update        on public.sku        for update to authenticated using (public.eh_gerente(empresa_id)) with check (public.eh_gerente(empresa_id));

create policy sku_codigo_barras_select on public.sku_codigo_barras for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy sku_codigo_barras_insert on public.sku_codigo_barras for insert to authenticated with check (public.eh_gerente(empresa_id));
create policy sku_codigo_barras_update on public.sku_codigo_barras for update to authenticated using (public.eh_gerente(empresa_id)) with check (public.eh_gerente(empresa_id));

create policy preco_select      on public.preco      for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));


-- Execução de funções -----------------------------------------------------------
-- Internas: ninguém do app chama.
revoke execute on function public.proximo_numero(uuid, text)        from public, anon, authenticated;
revoke execute on function public.semear_tamanhos_padrao(uuid)      from public, anon, authenticated;
revoke execute on function public.trg_catalogo_normalizar()         from public, anon, authenticated;
revoke execute on function public.trg_codigo_barras_unico()         from public, anon, authenticated;
-- criar_empresa foi recriada: reforça que continua só para admin.
revoke execute on function public.criar_empresa(text, text, text)   from public, anon, authenticated;

-- RPCs do app: só logado.
revoke execute on function public.ean13_digito(text)                          from public, anon;
revoke execute on function public.definir_grade(uuid, uuid[])                 from public, anon;
revoke execute on function public.criar_produto(uuid, text, uuid, uuid)       from public, anon;
revoke execute on function public.gerar_skus(uuid, uuid[], uuid[])            from public, anon;
revoke execute on function public.definir_preco(uuid, numeric, numeric)       from public, anon;
revoke execute on function public.precos_com_custo(uuid, boolean)             from public, anon;

grant execute on function public.ean13_digito(text)                           to authenticated;
grant execute on function public.definir_grade(uuid, uuid[])                  to authenticated;
grant execute on function public.criar_produto(uuid, text, uuid, uuid)        to authenticated;
grant execute on function public.gerar_skus(uuid, uuid[], uuid[])             to authenticated;
grant execute on function public.definir_preco(uuid, numeric, numeric)        to authenticated;
grant execute on function public.precos_com_custo(uuid, boolean)              to authenticated;

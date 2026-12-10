-- =============================================================================
-- Migration 2c — Estoque
-- -----------------------------------------------------------------------------
-- Objetivo:
--   Livro de movimentos de estoque por local (nunca existe saldo digitado) e
--   os documentos que geram movimento nesta etapa: entrada de mercadoria,
--   balanço, transferência entre locais e ajuste avulso.
--
-- Regras (CLAUDE.md + decisões de 2026-12-10):
--   - Saldo = soma dos movimentos (view saldo_estoque).
--   - Entrada: rascunho → finalizada. Ao finalizar gera movimentos e atualiza
--     o custo do produto pelo CUSTO MÉDIO PONDERADO.
--   - Balanço: parcial (ajusta só o contado) ou total (não contado vira zero),
--     escolhido ao abrir. Diferença calculada contra o saldo NA HORA de
--     finalizar.
--   - Transferência: sai da origem e entra no destino na hora.
--   - Ajuste avulso: com motivo (perda, avaria, furto, brinde, uso interno,
--     outro).
--   - Saldo negativo só pela venda sem saldo autorizada com PIN (etapa de
--     venda). Transferência e ajuste avulso nunca deixam saldo negativo.
--   - Tudo isso é do gerente. Vendedor só consulta saldo.
--   - Custo é só do gerente: vendedor não lê custo_unit nem entradas.
--
-- Nada se apaga: entrada finalizada cancelada vira ESTORNO (movimentos
-- inversos). Exceção: linha de entrada/balanço ainda em rascunho/aberto pode
-- ser removida (ainda não gerou movimento nenhum).
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 0. Ajuste em local: alvo para FK composta (empresa_id, id)
-- -----------------------------------------------------------------------------
alter table public.local add constraint local_empresa_id_uk unique (empresa_id, id);


-- -----------------------------------------------------------------------------
-- 1. movimento_estoque — o livro
-- -----------------------------------------------------------------------------
create table public.movimento_estoque (
    id              uuid          primary key default gen_random_uuid(),
    empresa_id      uuid          not null references public.empresa(id),
    sku_id          uuid          not null,
    local_id        uuid          not null,
    tipo            text          not null check (tipo in
                        ('entrada', 'venda', 'devolucao', 'ajuste', 'estorno', 'transferencia')),
    quantidade      integer       not null check (quantidade <> 0),     -- + entra, − sai
    custo_unit      numeric(12,2) check (custo_unit >= 0),               -- visível só ao gerente
    documento_tipo  text,                                                -- entrada, balanco, transferencia, venda...
    documento_id    uuid,
    motivo          text          check (motivo in
                        ('perda', 'avaria', 'furto', 'brinde', 'uso_interno', 'outro')),  -- só ajuste avulso
    observacao      text,
    criado_em       timestamptz   not null default now(),
    criado_por      uuid          references auth.users(id),
    foreign key (empresa_id, sku_id)   references public.sku   (empresa_id, id),
    foreign key (empresa_id, local_id) references public.local (empresa_id, id)
);
create index movimento_sku_local_idx on public.movimento_estoque (sku_id, local_id);
create index movimento_documento_idx on public.movimento_estoque (documento_tipo, documento_id);
create index movimento_empresa_data_idx on public.movimento_estoque (empresa_id, criado_em desc);

comment on table public.movimento_estoque is 'Livro de estoque. Só funções do banco gravam; nunca se altera nem apaga.';

create trigger movimento_estoque_auditoria_ins before insert on public.movimento_estoque
    for each row execute function public.trg_auditoria_insercao();


-- -----------------------------------------------------------------------------
-- 2. Documentos
-- -----------------------------------------------------------------------------

-- 2.1 entrada ------------------------------------------------------------------
create table public.entrada (
    id                   uuid        primary key default gen_random_uuid(),
    empresa_id           uuid        not null references public.empresa(id),
    numero               integer     not null,                      -- sequencial por empresa
    local_id             uuid        not null,
    fornecedor_id        uuid,
    nota_fiscal          text,                                       -- nº da NF do fornecedor (opcional)
    observacao           text,
    status               text        not null default 'rascunho'
                                     check (status in ('rascunho', 'finalizada', 'cancelada')),
    finalizada_em        timestamptz,
    finalizada_por       uuid        references auth.users(id),
    cancelada_em         timestamptz,
    cancelada_por        uuid        references auth.users(id),
    motivo_cancelamento  text,
    criado_em            timestamptz not null default now(),
    criado_por           uuid        references auth.users(id),
    atualizado_em        timestamptz,
    atualizado_por       uuid        references auth.users(id),
    unique (empresa_id, id),
    unique (empresa_id, numero),
    foreign key (empresa_id, local_id)      references public.local      (empresa_id, id),
    foreign key (empresa_id, fornecedor_id) references public.fornecedor (empresa_id, id)
);

create table public.entrada_item (
    id              uuid          primary key default gen_random_uuid(),
    empresa_id      uuid          not null,
    entrada_id      uuid          not null,
    sku_id          uuid          not null,
    quantidade      integer       not null check (quantidade > 0),
    custo_unit      numeric(12,2) not null check (custo_unit >= 0),
    criado_em       timestamptz   not null default now(),
    criado_por      uuid          references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid          references auth.users(id),
    unique (entrada_id, sku_id),
    foreign key (empresa_id, entrada_id) references public.entrada (empresa_id, id),
    foreign key (empresa_id, sku_id)     references public.sku     (empresa_id, id)
);

create trigger entrada_auditoria_ins      before insert on public.entrada      for each row execute function public.trg_auditoria_insercao();
create trigger entrada_auditoria_upd      before update on public.entrada      for each row execute function public.trg_auditoria_alteracao();
create trigger entrada_item_auditoria_ins before insert on public.entrada_item for each row execute function public.trg_auditoria_insercao();
create trigger entrada_item_auditoria_upd before update on public.entrada_item for each row execute function public.trg_auditoria_alteracao();


-- 2.2 balanco ------------------------------------------------------------------
create table public.balanco (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    numero          integer     not null,
    local_id        uuid        not null,
    tipo            text        not null check (tipo in ('parcial', 'total')),
    status          text        not null default 'aberto'
                                check (status in ('aberto', 'finalizado', 'cancelado')),
    observacao      text,
    finalizado_em   timestamptz,
    finalizado_por  uuid        references auth.users(id),
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid        references auth.users(id),
    unique (empresa_id, id),
    unique (empresa_id, numero),
    foreign key (empresa_id, local_id) references public.local (empresa_id, id)
);
-- Um balanço aberto por local de cada vez.
create unique index balanco_aberto_uk on public.balanco (local_id) where status = 'aberto';

create table public.balanco_item (
    id                  uuid        primary key default gen_random_uuid(),
    empresa_id          uuid        not null,
    balanco_id          uuid        not null,
    sku_id              uuid        not null,
    quantidade_contada  integer     not null check (quantidade_contada >= 0),
    saldo_sistema       integer,                -- gravado ao finalizar
    criado_em           timestamptz not null default now(),
    criado_por          uuid        references auth.users(id),
    atualizado_em       timestamptz,
    atualizado_por      uuid        references auth.users(id),
    unique (balanco_id, sku_id),
    foreign key (empresa_id, balanco_id) references public.balanco (empresa_id, id),
    foreign key (empresa_id, sku_id)     references public.sku     (empresa_id, id)
);

create trigger balanco_auditoria_ins      before insert on public.balanco      for each row execute function public.trg_auditoria_insercao();
create trigger balanco_auditoria_upd      before update on public.balanco      for each row execute function public.trg_auditoria_alteracao();
create trigger balanco_item_auditoria_ins before insert on public.balanco_item for each row execute function public.trg_auditoria_insercao();
create trigger balanco_item_auditoria_upd before update on public.balanco_item for each row execute function public.trg_auditoria_alteracao();


-- 2.3 transferencia --------------------------------------------------------------
create table public.transferencia (
    id                uuid        primary key default gen_random_uuid(),
    empresa_id        uuid        not null references public.empresa(id),
    numero            integer     not null,
    local_origem_id   uuid        not null,
    local_destino_id  uuid        not null,
    observacao        text,
    criado_em         timestamptz not null default now(),
    criado_por        uuid        references auth.users(id),
    check (local_origem_id <> local_destino_id),
    unique (empresa_id, id),
    unique (empresa_id, numero),
    foreign key (empresa_id, local_origem_id)  references public.local (empresa_id, id),
    foreign key (empresa_id, local_destino_id) references public.local (empresa_id, id)
);

create table public.transferencia_item (
    id                uuid        primary key default gen_random_uuid(),
    empresa_id        uuid        not null,
    transferencia_id  uuid        not null,
    sku_id            uuid        not null,
    quantidade        integer     not null check (quantidade > 0),
    criado_em         timestamptz not null default now(),
    criado_por        uuid        references auth.users(id),
    unique (transferencia_id, sku_id),
    foreign key (empresa_id, transferencia_id) references public.transferencia (empresa_id, id),
    foreign key (empresa_id, sku_id)           references public.sku           (empresa_id, id)
);

create trigger transferencia_auditoria_ins      before insert on public.transferencia      for each row execute function public.trg_auditoria_insercao();
create trigger transferencia_item_auditoria_ins before insert on public.transferencia_item for each row execute function public.trg_auditoria_insercao();


-- -----------------------------------------------------------------------------
-- 3. Saldo
-- -----------------------------------------------------------------------------

-- 3.1 View de saldo (respeita RLS de quem consulta)
create view public.saldo_estoque
with (security_invoker = true)
as
select m.empresa_id, m.local_id, m.sku_id, sum(m.quantidade)::integer as saldo
  from public.movimento_estoque m
 group by m.empresa_id, m.local_id, m.sku_id;

comment on view public.saldo_estoque is 'Saldo por SKU e local = soma dos movimentos. SKU sem movimento não aparece (saldo zero).';

-- 3.2 View de consulta para as telas (sem custo)
create view public.estoque_consulta
with (security_invoker = true)
as
select s.empresa_id,
       s.local_id,
       l.nome        as local,
       s.sku_id,
       k.codigo_sku,
       k.ean,
       p.referencia,
       p.descricao,
       c.nome        as cor,
       t.nome        as tamanho,
       s.saldo
  from public.saldo_estoque s
  join public.local    l on l.id = s.local_id
  join public.sku      k on k.id = s.sku_id
  join public.produto  p on p.id = k.produto_id
  join public.cor      c on c.id = k.cor_id
  join public.tamanho  t on t.id = k.tamanho_id;

-- 3.3 Saldo de um SKU num local (uso interno das funções)
create or replace function public.saldo_sku(p_sku_id uuid, p_local_id uuid)
returns integer
language sql
stable
set search_path = public
as $$
    select coalesce(sum(quantidade), 0)::integer
      from public.movimento_estoque
     where sku_id = p_sku_id and local_id = p_local_id;
$$;

-- 3.4 Trava de concorrência por SKU+local (até o fim da transação).
--     Evita que duas operações leiam o mesmo saldo e as duas tirem estoque.
--     As funções de venda (próximas etapas) usam a mesma trava.
create or replace function public.travar_estoque(p_sku_id uuid, p_local_id uuid)
returns void
language sql
set search_path = public
as $$
    select pg_advisory_xact_lock(hashtextextended(p_sku_id::text || ':' || p_local_id::text, 0));
$$;

-- 3.5 Custo vigente do produto (para valorizar ajustes)
create or replace function public.custo_vigente(p_produto_id uuid)
returns numeric
language sql
stable
set search_path = public
as $$
    select custo from public.preco where produto_id = p_produto_id and fim is null;
$$;


-- -----------------------------------------------------------------------------
-- 4. Validações comuns (uso interno)
-- -----------------------------------------------------------------------------

-- Local ativo da empresa, e quem chama é gerente dela.
create or replace function public.validar_gerente_local(p_local_id uuid)
returns uuid      -- devolve a empresa
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_empresa_id uuid;
    v_ativo      boolean;
begin
    select empresa_id, ativo into v_empresa_id, v_ativo from public.local where id = p_local_id;

    if v_empresa_id is null or not public.eh_gerente(v_empresa_id) then
        raise exception 'Somente gerente da empresa pode movimentar estoque neste local.';
    end if;
    if not v_ativo then
        raise exception 'O local está inativo.';
    end if;
    return v_empresa_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Entrada de mercadoria (RPC)
-- -----------------------------------------------------------------------------

-- 5.1 criar_entrada: abre um rascunho.
create or replace function public.criar_entrada(
    p_local_id       uuid,
    p_fornecedor_id  uuid default null,
    p_nota_fiscal    text default null,
    p_observacao     text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_empresa_id uuid;
    v_id         uuid;
begin
    v_empresa_id := public.validar_gerente_local(p_local_id);

    if p_fornecedor_id is not null and not exists (
           select 1 from public.fornecedor where id = p_fornecedor_id and empresa_id = v_empresa_id and ativo) then
        raise exception 'Fornecedor inexistente ou inativo.';
    end if;

    insert into public.entrada (empresa_id, numero, local_id, fornecedor_id, nota_fiscal, observacao)
    values (v_empresa_id, public.proximo_numero(v_empresa_id, 'entrada'), p_local_id, p_fornecedor_id,
            nullif(trim(p_nota_fiscal), ''), nullif(trim(p_observacao), ''))
    returning id into v_id;

    return v_id;
end;
$$;


-- 5.2 salvar_item_entrada: inclui/atualiza uma linha do rascunho.
--     Quantidade 0 remove a linha (rascunho ainda não gerou movimento).
create or replace function public.salvar_item_entrada(
    p_entrada_id  uuid,
    p_sku_id      uuid,
    p_quantidade  integer,
    p_custo_unit  numeric
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ent public.entrada%rowtype;
begin
    select * into v_ent from public.entrada where id = p_entrada_id for update;

    if not found or not public.eh_gerente(v_ent.empresa_id) then
        raise exception 'Somente gerente da empresa pode alterar a entrada.';
    end if;
    if v_ent.status <> 'rascunho' then
        raise exception 'A entrada nº % já está %; não pode ser alterada.', v_ent.numero, v_ent.status;
    end if;
    if not exists (select 1 from public.sku where id = p_sku_id and empresa_id = v_ent.empresa_id and ativo) then
        raise exception 'SKU inexistente ou inativo.';
    end if;
    if p_quantidade is null or p_quantidade < 0 then
        raise exception 'Quantidade inválida.';
    end if;

    if p_quantidade = 0 then
        delete from public.entrada_item where entrada_id = p_entrada_id and sku_id = p_sku_id;
        return;
    end if;

    if p_custo_unit is null or p_custo_unit < 0 then
        raise exception 'Informe o custo unitário (zero ou mais).';
    end if;

    insert into public.entrada_item (empresa_id, entrada_id, sku_id, quantidade, custo_unit)
    values (v_ent.empresa_id, p_entrada_id, p_sku_id, p_quantidade, round(p_custo_unit, 2))
    on conflict (entrada_id, sku_id) do update
       set quantidade = excluded.quantidade,
           custo_unit = excluded.custo_unit;
end;
$$;


-- 5.3 finalizar_entrada: gera os movimentos e atualiza o custo médio.
--
--   Custo médio por PRODUTO (o custo é do produto, não do SKU), somando o
--   saldo de todos os SKUs em todos os locais ANTES desta entrada:
--       novo = (saldo × custo_atual + Σ qtd × custo_entrada) / (saldo + Σ qtd)
--   Se o saldo for ≤ 0 (ou não houver custo atual), vale o custo desta entrada.
--   O novo custo abre um registro de preço novo com o MESMO preço de venda.
--   Produto ainda sem preço: o custo não tem onde ser gravado; ele volta na
--   lista "produtos_sem_preco" para a tela avisar o gerente.
create or replace function public.finalizar_entrada(p_entrada_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ent         public.entrada%rowtype;
    v_prod        record;
    v_saldo       integer;
    v_preco       public.preco%rowtype;
    v_novo_custo  numeric(12,2);
    v_sem_preco   text[] := '{}';
    v_custos      integer := 0;
    v_itens       integer;
begin
    select * into v_ent from public.entrada where id = p_entrada_id for update;

    if not found or not public.eh_gerente(v_ent.empresa_id) then
        raise exception 'Somente gerente da empresa pode finalizar a entrada.';
    end if;
    if v_ent.status <> 'rascunho' then
        raise exception 'A entrada nº % já está %.', v_ent.numero, v_ent.status;
    end if;

    select count(*) into v_itens from public.entrada_item where entrada_id = p_entrada_id;
    if v_itens = 0 then
        raise exception 'A entrada nº % não tem itens.', v_ent.numero;
    end if;

    -- Custo médio, produto a produto (antes de lançar os movimentos).
    for v_prod in
        select k.produto_id,
               p.referencia,
               sum(i.quantidade)                as qtd,
               sum(i.quantidade * i.custo_unit) as valor
          from public.entrada_item i
          join public.sku     k on k.id = i.sku_id
          join public.produto p on p.id = k.produto_id
         where i.entrada_id = p_entrada_id
         group by k.produto_id, p.referencia
    loop
        select * into v_preco from public.preco
         where produto_id = v_prod.produto_id and fim is null
           for update;

        if not found then
            v_sem_preco := v_sem_preco || v_prod.referencia;
            continue;
        end if;

        select coalesce(sum(m.quantidade), 0) into v_saldo
          from public.movimento_estoque m
          join public.sku k on k.id = m.sku_id
         where k.produto_id = v_prod.produto_id;

        if v_saldo <= 0 then
            v_novo_custo := round(v_prod.valor / v_prod.qtd, 2);
        else
            v_novo_custo := round((v_saldo * v_preco.custo + v_prod.valor) / (v_saldo + v_prod.qtd), 2);
        end if;

        if v_novo_custo <> v_preco.custo then
            update public.preco set fim = now() where id = v_preco.id;
            insert into public.preco (empresa_id, produto_id, preco_venda, custo, inicio)
            values (v_ent.empresa_id, v_prod.produto_id, v_preco.preco_venda, v_novo_custo, now());
            v_custos := v_custos + 1;
        end if;
    end loop;

    -- Movimentos de entrada.
    insert into public.movimento_estoque
        (empresa_id, sku_id, local_id, tipo, quantidade, custo_unit, documento_tipo, documento_id)
    select v_ent.empresa_id, i.sku_id, v_ent.local_id, 'entrada', i.quantidade, i.custo_unit,
           'entrada', v_ent.id
      from public.entrada_item i
     where i.entrada_id = p_entrada_id;

    update public.entrada
       set status = 'finalizada', finalizada_em = now(), finalizada_por = auth.uid()
     where id = p_entrada_id;

    return jsonb_build_object(
        'itens', v_itens,
        'custos_atualizados', v_custos,
        'produtos_sem_preco', to_jsonb(v_sem_preco));
end;
$$;


-- 5.4 cancelar_entrada
--   Rascunho: só marca cancelada.
--   Finalizada: lança ESTORNO (movimentos inversos). Não deixa o saldo de
--   nenhum SKU ficar negativo (a mercadoria já pode ter sido vendida).
--   O custo médio NÃO é recalculado; se precisar, o gerente ajusta em definir_preco.
create or replace function public.cancelar_entrada(p_entrada_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ent  public.entrada%rowtype;
    v_item record;
begin
    select * into v_ent from public.entrada where id = p_entrada_id for update;

    if not found or not public.eh_gerente(v_ent.empresa_id) then
        raise exception 'Somente gerente da empresa pode cancelar a entrada.';
    end if;
    if v_ent.status = 'cancelada' then
        raise exception 'A entrada nº % já está cancelada.', v_ent.numero;
    end if;
    if p_motivo is null or length(trim(p_motivo)) < 3 then
        raise exception 'Informe o motivo do cancelamento.';
    end if;

    if v_ent.status = 'finalizada' then
        for v_item in
            select i.sku_id, i.quantidade, i.custo_unit, k.codigo_sku
              from public.entrada_item i
              join public.sku k on k.id = i.sku_id
             where i.entrada_id = p_entrada_id
             order by i.sku_id               -- ordem fixa de travas: evita deadlock
        loop
            perform public.travar_estoque(v_item.sku_id, v_ent.local_id);
            if public.saldo_sku(v_item.sku_id, v_ent.local_id) < v_item.quantidade then
                raise exception 'Não dá para cancelar: o SKU % já não tem as % peças no local (parte foi vendida ou movida).',
                    v_item.codigo_sku, v_item.quantidade;
            end if;

            insert into public.movimento_estoque
                (empresa_id, sku_id, local_id, tipo, quantidade, custo_unit, documento_tipo, documento_id, observacao)
            values (v_ent.empresa_id, v_item.sku_id, v_ent.local_id, 'estorno', -v_item.quantidade,
                    v_item.custo_unit, 'entrada', v_ent.id, trim(p_motivo));
        end loop;
    end if;

    update public.entrada
       set status = 'cancelada', cancelada_em = now(), cancelada_por = auth.uid(),
           motivo_cancelamento = trim(p_motivo)
     where id = p_entrada_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Balanço (RPC)
-- -----------------------------------------------------------------------------

-- 6.1 abrir_balanco
create or replace function public.abrir_balanco(
    p_local_id    uuid,
    p_tipo        text,             -- 'parcial' ou 'total'
    p_observacao  text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_empresa_id uuid;
    v_id         uuid;
begin
    v_empresa_id := public.validar_gerente_local(p_local_id);

    if p_tipo not in ('parcial', 'total') then
        raise exception 'Tipo de balanço deve ser parcial ou total.';
    end if;
    if exists (select 1 from public.balanco where local_id = p_local_id and status = 'aberto') then
        raise exception 'Já existe um balanço aberto neste local.';
    end if;

    insert into public.balanco (empresa_id, numero, local_id, tipo, observacao)
    values (v_empresa_id, public.proximo_numero(v_empresa_id, 'balanco'), p_local_id, p_tipo,
            nullif(trim(p_observacao), ''))
    returning id into v_id;

    return v_id;
end;
$$;


-- 6.2 registrar_contagem
--   p_somar = true  → soma à contagem (cada bipe do leitor = +1)
--   p_somar = false → substitui a contagem (corrigir um número digitado)
--   Contagem final 0 num balanço parcial remove a linha; no total, grava 0.
create or replace function public.registrar_contagem(
    p_balanco_id  uuid,
    p_sku_id      uuid,
    p_quantidade  integer,
    p_somar       boolean default true
)
returns integer         -- contagem atual do SKU
language plpgsql
security definer
set search_path = public
as $$
declare
    v_bal  public.balanco%rowtype;
    v_qtd  integer;
begin
    select * into v_bal from public.balanco where id = p_balanco_id for update;

    if not found or not public.eh_gerente(v_bal.empresa_id) then
        raise exception 'Somente gerente da empresa pode registrar contagem.';
    end if;
    if v_bal.status <> 'aberto' then
        raise exception 'O balanço nº % está %.', v_bal.numero, v_bal.status;
    end if;
    if not exists (select 1 from public.sku where id = p_sku_id and empresa_id = v_bal.empresa_id) then
        raise exception 'SKU não encontrado.';
    end if;
    if p_quantidade is null then
        raise exception 'Quantidade inválida.';
    end if;

    select quantidade_contada into v_qtd
      from public.balanco_item where balanco_id = p_balanco_id and sku_id = p_sku_id;

    v_qtd := case when p_somar then coalesce(v_qtd, 0) + p_quantidade else p_quantidade end;

    if v_qtd < 0 then
        raise exception 'A contagem não pode ficar negativa.';
    end if;

    if v_qtd = 0 and v_bal.tipo = 'parcial' then
        delete from public.balanco_item where balanco_id = p_balanco_id and sku_id = p_sku_id;
        return 0;
    end if;

    insert into public.balanco_item (empresa_id, balanco_id, sku_id, quantidade_contada)
    values (v_bal.empresa_id, p_balanco_id, p_sku_id, v_qtd)
    on conflict (balanco_id, sku_id) do update set quantidade_contada = excluded.quantidade_contada;

    return v_qtd;
end;
$$;


-- 6.3 finalizar_balanco
--   Diferença = contado − saldo NA HORA de finalizar. Gera movimento 'ajuste'.
--   Total: SKUs com saldo ≠ 0 no local que não foram contados entram com 0.
create or replace function public.finalizar_balanco(p_balanco_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_bal     public.balanco%rowtype;
    v_item    record;
    v_saldo   integer;
    v_ajustes integer := 0;
    v_pecas   integer := 0;
begin
    select * into v_bal from public.balanco where id = p_balanco_id for update;

    if not found or not public.eh_gerente(v_bal.empresa_id) then
        raise exception 'Somente gerente da empresa pode finalizar o balanço.';
    end if;
    if v_bal.status <> 'aberto' then
        raise exception 'O balanço nº % está %.', v_bal.numero, v_bal.status;
    end if;

    -- Total: o que tem saldo e não foi contado entra com contagem 0.
    if v_bal.tipo = 'total' then
        insert into public.balanco_item (empresa_id, balanco_id, sku_id, quantidade_contada)
        select v_bal.empresa_id, v_bal.id, s.sku_id, 0
          from public.saldo_estoque s
         where s.local_id = v_bal.local_id
           and s.saldo <> 0
           and not exists (select 1 from public.balanco_item bi
                            where bi.balanco_id = v_bal.id and bi.sku_id = s.sku_id);
    end if;

    if not exists (select 1 from public.balanco_item where balanco_id = v_bal.id) then
        raise exception 'O balanço nº % não tem contagem.', v_bal.numero;
    end if;

    for v_item in
        select bi.id, bi.sku_id, bi.quantidade_contada, k.produto_id
          from public.balanco_item bi
          join public.sku k on k.id = bi.sku_id
         where bi.balanco_id = v_bal.id
         order by bi.sku_id
    loop
        perform public.travar_estoque(v_item.sku_id, v_bal.local_id);
        v_saldo := public.saldo_sku(v_item.sku_id, v_bal.local_id);

        update public.balanco_item set saldo_sistema = v_saldo where id = v_item.id;

        if v_item.quantidade_contada <> v_saldo then
            insert into public.movimento_estoque
                (empresa_id, sku_id, local_id, tipo, quantidade, custo_unit, documento_tipo, documento_id)
            values (v_bal.empresa_id, v_item.sku_id, v_bal.local_id, 'ajuste',
                    v_item.quantidade_contada - v_saldo, public.custo_vigente(v_item.produto_id),
                    'balanco', v_bal.id);
            v_ajustes := v_ajustes + 1;
            v_pecas   := v_pecas + (v_item.quantidade_contada - v_saldo);
        end if;
    end loop;

    update public.balanco
       set status = 'finalizado', finalizado_em = now(), finalizado_por = auth.uid()
     where id = v_bal.id;

    return jsonb_build_object('skus_ajustados', v_ajustes, 'diferenca_pecas', v_pecas);
end;
$$;


-- 6.4 cancelar_balanco (só aberto; finalizado não se desfaz — faça outro balanço)
create or replace function public.cancelar_balanco(p_balanco_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_bal public.balanco%rowtype;
begin
    select * into v_bal from public.balanco where id = p_balanco_id for update;

    if not found or not public.eh_gerente(v_bal.empresa_id) then
        raise exception 'Somente gerente da empresa pode cancelar o balanço.';
    end if;
    if v_bal.status <> 'aberto' then
        raise exception 'Só balanço aberto pode ser cancelado (este está %).', v_bal.status;
    end if;

    update public.balanco set status = 'cancelado' where id = v_bal.id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 7. Transferência (RPC)
-- -----------------------------------------------------------------------------
-- p_itens: [{"sku_id": "...", "quantidade": 3}, ...]
-- Não deixa a origem negativa. Para desfazer: transferir de volta.
create or replace function public.transferir(
    p_local_origem_id   uuid,
    p_local_destino_id  uuid,
    p_itens             jsonb,
    p_observacao        text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_empresa_id  uuid;
    v_id          uuid;
    v_item        record;
begin
    v_empresa_id := public.validar_gerente_local(p_local_origem_id);
    if public.validar_gerente_local(p_local_destino_id) <> v_empresa_id then
        raise exception 'Os dois locais precisam ser da mesma empresa.';
    end if;
    if p_local_origem_id = p_local_destino_id then
        raise exception 'Origem e destino são o mesmo local.';
    end if;
    if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
        raise exception 'Informe os itens a transferir.';
    end if;

    insert into public.transferencia (empresa_id, numero, local_origem_id, local_destino_id, observacao)
    values (v_empresa_id, public.proximo_numero(v_empresa_id, 'transferencia'),
            p_local_origem_id, p_local_destino_id, nullif(trim(p_observacao), ''))
    returning id into v_id;

    for v_item in
        select (e->>'sku_id')::uuid as sku_id, sum((e->>'quantidade')::integer) as quantidade
          from jsonb_array_elements(p_itens) e
         group by 1
         order by 1
    loop
        if v_item.quantidade is null or v_item.quantidade <= 0 then
            raise exception 'Quantidade inválida na transferência.';
        end if;
        if not exists (select 1 from public.sku where id = v_item.sku_id and empresa_id = v_empresa_id) then
            raise exception 'SKU não encontrado.';
        end if;

        perform public.travar_estoque(v_item.sku_id, p_local_origem_id);
        if public.saldo_sku(v_item.sku_id, p_local_origem_id) < v_item.quantidade then
            raise exception 'Saldo insuficiente na origem para o SKU % (tem %, pediu %).',
                (select codigo_sku from public.sku where id = v_item.sku_id),
                public.saldo_sku(v_item.sku_id, p_local_origem_id), v_item.quantidade;
        end if;

        insert into public.transferencia_item (empresa_id, transferencia_id, sku_id, quantidade)
        values (v_empresa_id, v_id, v_item.sku_id, v_item.quantidade);

        insert into public.movimento_estoque
            (empresa_id, sku_id, local_id, tipo, quantidade, documento_tipo, documento_id)
        values
            (v_empresa_id, v_item.sku_id, p_local_origem_id,  'transferencia', -v_item.quantidade, 'transferencia', v_id),
            (v_empresa_id, v_item.sku_id, p_local_destino_id, 'transferencia',  v_item.quantidade, 'transferencia', v_id);
    end loop;

    return v_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 8. Ajuste avulso (RPC)
-- -----------------------------------------------------------------------------
-- quantidade negativa = saída (perda, avaria...); positiva = entrada (achado).
-- Motivo 'outro' exige observação. Nunca deixa o saldo negativo.
create or replace function public.ajustar_estoque(
    p_local_id    uuid,
    p_sku_id      uuid,
    p_quantidade  integer,
    p_motivo      text,
    p_observacao  text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_empresa_id  uuid;
    v_produto_id  uuid;
    v_id          uuid;
begin
    v_empresa_id := public.validar_gerente_local(p_local_id);

    select produto_id into v_produto_id from public.sku where id = p_sku_id and empresa_id = v_empresa_id;
    if v_produto_id is null then
        raise exception 'SKU não encontrado.';
    end if;
    if p_quantidade is null or p_quantidade = 0 then
        raise exception 'Informe a quantidade (negativa para saída, positiva para entrada).';
    end if;
    if p_motivo is null or p_motivo not in ('perda', 'avaria', 'furto', 'brinde', 'uso_interno', 'outro') then
        raise exception 'Motivo inválido.';
    end if;
    if p_motivo = 'outro' and coalesce(length(trim(p_observacao)), 0) < 3 then
        raise exception 'Para o motivo "outro", descreva na observação.';
    end if;

    perform public.travar_estoque(p_sku_id, p_local_id);
    if public.saldo_sku(p_sku_id, p_local_id) + p_quantidade < 0 then
        raise exception 'O ajuste deixaria o saldo negativo (saldo atual: %).', public.saldo_sku(p_sku_id, p_local_id);
    end if;

    insert into public.movimento_estoque
        (empresa_id, sku_id, local_id, tipo, quantidade, custo_unit, motivo, observacao)
    values (v_empresa_id, p_sku_id, p_local_id, 'ajuste', p_quantidade,
            public.custo_vigente(v_produto_id), p_motivo, nullif(trim(p_observacao), ''))
    returning id into v_id;

    return v_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 9. RLS e permissões
-- -----------------------------------------------------------------------------
alter table public.movimento_estoque   enable row level security;
alter table public.entrada             enable row level security;
alter table public.entrada_item        enable row level security;
alter table public.balanco             enable row level security;
alter table public.balanco_item        enable row level security;
alter table public.transferencia       enable row level security;
alter table public.transferencia_item  enable row level security;

revoke all on public.movimento_estoque, public.entrada, public.entrada_item, public.balanco,
              public.balanco_item, public.transferencia, public.transferencia_item,
              public.saldo_estoque, public.estoque_consulta
  from anon, authenticated;

-- Ninguém grava direto: só pelas funções. Leitura:
-- movimento_estoque: membros, MENOS a coluna custo_unit.
grant select (id, empresa_id, sku_id, local_id, tipo, quantidade, documento_tipo, documento_id,
              motivo, observacao, criado_em, criado_por)
    on public.movimento_estoque to authenticated;
grant select on public.saldo_estoque, public.estoque_consulta to authenticated;
-- entrada/entrada_item: só gerente (têm custo).
grant select on public.entrada, public.entrada_item to authenticated;
-- balanço e transferência: membros.
grant select on public.balanco, public.balanco_item, public.transferencia, public.transferencia_item to authenticated;

create policy movimento_estoque_select  on public.movimento_estoque  for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy entrada_select            on public.entrada            for select to authenticated using (public.eh_gerente(empresa_id));
create policy entrada_item_select       on public.entrada_item       for select to authenticated using (public.eh_gerente(empresa_id));
create policy balanco_select            on public.balanco            for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy balanco_item_select       on public.balanco_item       for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy transferencia_select      on public.transferencia      for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy transferencia_item_select on public.transferencia_item for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));

-- Funções internas.
revoke execute on function public.saldo_sku(uuid, uuid)            from public, anon, authenticated;
revoke execute on function public.travar_estoque(uuid, uuid)       from public, anon, authenticated;
revoke execute on function public.custo_vigente(uuid)              from public, anon, authenticated;
revoke execute on function public.validar_gerente_local(uuid)      from public, anon, authenticated;

-- RPCs do app.
revoke execute on function public.criar_entrada(uuid, uuid, text, text)                 from public, anon;
revoke execute on function public.salvar_item_entrada(uuid, uuid, integer, numeric)     from public, anon;
revoke execute on function public.finalizar_entrada(uuid)                               from public, anon;
revoke execute on function public.cancelar_entrada(uuid, text)                          from public, anon;
revoke execute on function public.abrir_balanco(uuid, text, text)                       from public, anon;
revoke execute on function public.registrar_contagem(uuid, uuid, integer, boolean)      from public, anon;
revoke execute on function public.finalizar_balanco(uuid)                               from public, anon;
revoke execute on function public.cancelar_balanco(uuid)                                from public, anon;
revoke execute on function public.transferir(uuid, uuid, jsonb, text)                   from public, anon;
revoke execute on function public.ajustar_estoque(uuid, uuid, integer, text, text)      from public, anon;

grant execute on function public.criar_entrada(uuid, uuid, text, text)                  to authenticated;
grant execute on function public.salvar_item_entrada(uuid, uuid, integer, numeric)      to authenticated;
grant execute on function public.finalizar_entrada(uuid)                                to authenticated;
grant execute on function public.cancelar_entrada(uuid, text)                           to authenticated;
grant execute on function public.abrir_balanco(uuid, text, text)                        to authenticated;
grant execute on function public.registrar_contagem(uuid, uuid, integer, boolean)       to authenticated;
grant execute on function public.finalizar_balanco(uuid)                                to authenticated;
grant execute on function public.cancelar_balanco(uuid)                                 to authenticated;
grant execute on function public.transferir(uuid, uuid, jsonb, text)                    to authenticated;
grant execute on function public.ajustar_estoque(uuid, uuid, integer, text, text)       to authenticated;

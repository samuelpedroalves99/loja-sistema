-- =============================================================================
-- Migration 2e — Venda
-- -----------------------------------------------------------------------------
-- Objetivo:
--   Cupom montado inteiramente no banco, por RPC: abrir venda, incluir item,
--   cancelar item, descontos, pagamentos, finalizar e cancelar. Baixa de
--   estoque, integração com caixa e com as autorizações de PIN.
--
-- Regras (CLAUDE.md + decisões de 2026-12-10):
--   - Toda venda exige caixa aberto (qualquer canal). Várias vendas abertas
--     por caixa ao mesmo tempo.
--   - Vendedor da venda = quem a abriu (logado).
--   - Cliente: cadastro opcional (nome, telefone, CPF opcional).
--   - Pagamentos: dinheiro, débito, crédito, Pix, link de pagamento.
--     Parcelas só em crédito e link, até empresa.parcelas_max.
--     Pagamentos fecham exatamente o total; troco só sai do dinheiro.
--   - Item: preço e custo gravados na inclusão (preço vigente). Sem preço não
--     entra. Quantidade > 10 numa linha exige confirmação.
--   - Estoque: baixa só ao FINALIZAR, do local do caixa. Sem saldo só com
--     PIN (venda_sem_saldo), por linha.
--   - Desconto no item e/ou no cupom, em R$ ou %. Limite do operador
--     (desconto_max_pct) sobre desconto total ÷ valor bruto. Acima: PIN
--     (desconto_acima_limite). Nunca negativo, nunca acima de 100%.
--   - Cancelar item (venda aberta): PIN. Cancelar cupom com itens: PIN.
--     Cupom vazio cancela sem PIN.
--   - Cancelar venda FINALIZADA: a qualquer tempo, pelo número da venda, com
--     PIN e motivo, exigindo um caixa ABERTO que faz a devolução. Estoque
--     volta (estorno); dinheiro devolvido sai da gaveta do caixa que devolve
--     (caixa_movimento 'estorno_venda'). Cartão/Pix/link: só registro.
--   - Caixa não fecha com venda em andamento (fechar_caixa recriada).
--   - Vendedor não vê custo (venda_item.custo_unit fora das permissões).
--
-- Erros que a tela trata de forma especial vêm com HINT:
--   'confirmar_quantidade', 'sem_saldo', 'desconto_acima_limite',
--   'pin_obrigatorio', 'venda_em_andamento'
--
-- Devolução, troca e vale-troca: etapa 2f.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Cliente
-- -----------------------------------------------------------------------------
create table public.cliente (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    nome            text        not null check (length(trim(nome)) > 0),
    telefone        text        check (telefone ~ '^[0-9]{10,13}$'),     -- só números (com DDD)
    cpf             text        check (cpf ~ '^[0-9]{11}$'),
    ativo           boolean     not null default true,
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid        references auth.users(id),
    unique (empresa_id, id)
);
create unique index cliente_cpf_uk on public.cliente (empresa_id, cpf) where cpf is not null;
create index cliente_nome_idx      on public.cliente (empresa_id, lower(nome));
create index cliente_telefone_idx  on public.cliente (empresa_id, telefone);

create or replace function public.trg_cliente_normalizar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    new.nome     := trim(new.nome);
    new.telefone := nullif(regexp_replace(coalesce(new.telefone, ''), '[^0-9]', '', 'g'), '');
    new.cpf      := nullif(regexp_replace(coalesce(new.cpf, ''), '[^0-9]', '', 'g'), '');
    return new;
end;
$$;

create trigger cliente_normalizar     before insert or update on public.cliente for each row execute function public.trg_cliente_normalizar();
create trigger cliente_auditoria_ins  before insert on public.cliente for each row execute function public.trg_auditoria_insercao();
create trigger cliente_auditoria_upd  before update on public.cliente for each row execute function public.trg_auditoria_alteracao();


-- -----------------------------------------------------------------------------
-- 2. Venda
-- -----------------------------------------------------------------------------
create table public.venda (
    id                       uuid          primary key default gen_random_uuid(),
    empresa_id               uuid          not null references public.empresa(id),
    numero                   integer       not null,
    sessao_id                uuid          not null,                  -- caixa onde foi feita
    local_id                 uuid          not null,                  -- de onde sai o estoque
    canal                    text          not null check (canal in ('loja', 'instagram', 'whatsapp')),
    status                   text          not null default 'aberta'
                                           check (status in ('aberta', 'finalizada', 'cancelada')),
    vendedor_id              uuid          not null references public.usuario_empresa(id),
    cliente_id               uuid,
    -- Valores (recalculados pelo banco a cada mudança)
    valor_bruto              numeric(12,2) not null default 0 check (valor_bruto >= 0),     -- Σ qtd × preço
    desconto_itens           numeric(12,2) not null default 0 check (desconto_itens >= 0),
    desconto_venda           numeric(12,2) not null default 0 check (desconto_venda >= 0),
    total                    numeric(12,2) not null default 0 check (total >= 0),
    troco                    numeric(12,2) not null default 0 check (troco >= 0),
    -- Desconto do cupom como foi informado
    desconto_venda_modo      text          check (desconto_venda_modo in ('valor', 'percentual')),
    desconto_venda_informado numeric(12,2) check (desconto_venda_informado >= 0),
    desconto_autorizado_pct  numeric(5,2),                             -- maior % já aprovado (limite de quem aplicou ou PIN)
    -- Fechamento / cancelamento
    finalizada_em            timestamptz,
    finalizada_por           uuid          references public.usuario_empresa(id),
    cancelada_em             timestamptz,
    cancelada_por            uuid          references public.usuario_empresa(id),
    motivo_cancelamento      text,
    cancelamento_sessao_id   uuid,                                     -- caixa que devolveu
    criado_em                timestamptz   not null default now(),
    criado_por               uuid          references auth.users(id),
    atualizado_em            timestamptz,
    atualizado_por           uuid          references auth.users(id),
    check (total = valor_bruto - desconto_itens - desconto_venda),
    unique (empresa_id, id),
    unique (empresa_id, numero),
    foreign key (empresa_id, sessao_id)              references public.caixa_sessao (empresa_id, id),
    foreign key (empresa_id, local_id)               references public.local        (empresa_id, id),
    foreign key (empresa_id, cliente_id)             references public.cliente      (empresa_id, id),
    foreign key (empresa_id, cancelamento_sessao_id) references public.caixa_sessao (empresa_id, id)
);
create index venda_sessao_idx  on public.venda (sessao_id, status);
create index venda_data_idx    on public.venda (empresa_id, criado_em desc);
create index venda_cliente_idx on public.venda (cliente_id);

create trigger venda_auditoria_ins before insert on public.venda for each row execute function public.trg_auditoria_insercao();
create trigger venda_auditoria_upd before update on public.venda for each row execute function public.trg_auditoria_alteracao();


create table public.venda_item (
    id                           uuid          primary key default gen_random_uuid(),
    empresa_id                   uuid          not null,
    venda_id                     uuid          not null,
    sequencia                    integer       not null,              -- nº da linha no cupom
    sku_id                       uuid          not null,
    quantidade                   integer       not null check (quantidade > 0),
    preco_unit                   numeric(12,2) not null check (preco_unit > 0),
    custo_unit                   numeric(12,2) not null check (custo_unit >= 0),   -- só gerente
    valor_bruto                  numeric(12,2) not null check (valor_bruto > 0),
    desconto_modo                text          check (desconto_modo in ('valor', 'percentual')),
    desconto_informado           numeric(12,2) check (desconto_informado >= 0),
    desconto_valor               numeric(12,2) not null default 0 check (desconto_valor >= 0),
    status                       text          not null default 'ativo' check (status in ('ativo', 'cancelado')),
    sem_saldo_autorizacao_id     uuid          references public.autorizacao(id),
    cancelado_em                 timestamptz,
    cancelado_por                uuid          references public.usuario_empresa(id),
    cancelamento_autorizacao_id  uuid          references public.autorizacao(id),
    criado_em                    timestamptz   not null default now(),
    criado_por                   uuid          references auth.users(id),
    atualizado_em                timestamptz,
    atualizado_por               uuid          references auth.users(id),
    check (desconto_valor <= valor_bruto),
    check (valor_bruto = quantidade * preco_unit),
    unique (venda_id, sequencia),
    foreign key (empresa_id, venda_id) references public.venda (empresa_id, id),
    foreign key (empresa_id, sku_id)   references public.sku   (empresa_id, id)
);
create index venda_item_sku_idx on public.venda_item (sku_id);

create trigger venda_item_auditoria_ins before insert on public.venda_item for each row execute function public.trg_auditoria_insercao();
create trigger venda_item_auditoria_upd before update on public.venda_item for each row execute function public.trg_auditoria_alteracao();


create table public.venda_pagamento (
    id              uuid          primary key default gen_random_uuid(),
    empresa_id      uuid          not null,
    venda_id        uuid          not null,
    forma           text          not null check (forma in ('dinheiro', 'debito', 'credito', 'pix', 'link')),
    valor           numeric(12,2) not null check (valor > 0),
    parcelas        integer       not null default 1 check (parcelas >= 1),
    status          text          not null default 'ativo' check (status in ('ativo', 'cancelado')),
    criado_em       timestamptz   not null default now(),
    criado_por      uuid          references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid          references auth.users(id),
    check (parcelas = 1 or forma in ('credito', 'link')),
    foreign key (empresa_id, venda_id) references public.venda (empresa_id, id)
);
create index venda_pagamento_venda_idx on public.venda_pagamento (venda_id);

create trigger venda_pagamento_auditoria_ins before insert on public.venda_pagamento for each row execute function public.trg_auditoria_insercao();
create trigger venda_pagamento_auditoria_upd before update on public.venda_pagamento for each row execute function public.trg_auditoria_alteracao();


-- -----------------------------------------------------------------------------
-- 3. Caixa: estorno de venda sai da gaveta
-- -----------------------------------------------------------------------------
alter table public.caixa_movimento drop constraint caixa_movimento_tipo_check;
alter table public.caixa_movimento add constraint caixa_movimento_tipo_check
    check (tipo in ('abertura', 'suprimento', 'sangria', 'estorno_venda'));
alter table public.caixa_movimento add column venda_id uuid;
alter table public.caixa_movimento add constraint caixa_movimento_venda_fk
    foreign key (empresa_id, venda_id) references public.venda (empresa_id, id);

-- Dinheiro esperado na gaveta, agora com vendas.
--   + abertura + suprimentos − sangrias − estornos de venda (desta gaveta)
--   + dinheiro recebido − troco das vendas FEITAS nesta sessão (finalizadas
--     ou canceladas depois: o cancelamento devolve pelo 'estorno_venda')
create or replace function public.caixa_dinheiro_esperado(p_sessao_id uuid)
returns numeric
language sql
stable
set search_path = public
as $$
    select
        coalesce((select sum(case when m.tipo in ('sangria', 'estorno_venda') then -m.valor else m.valor end)
                    from public.caixa_movimento m
                   where m.sessao_id = p_sessao_id), 0)
      + coalesce((select sum(p.valor)
                    from public.venda_pagamento p
                    join public.venda v on v.id = p.venda_id
                   where v.sessao_id = p_sessao_id
                     and (v.finalizada_em is not null)
                     and p.status = 'ativo'
                     and p.forma = 'dinheiro'), 0)
      - coalesce((select sum(v.troco)
                    from public.venda v
                   where v.sessao_id = p_sessao_id
                     and v.finalizada_em is not null), 0);
$$;


-- -----------------------------------------------------------------------------
-- 4. Funções internas
-- -----------------------------------------------------------------------------

-- 4.1 Acha o SKU por EAN interno, código SKU ou código de fábrica.
create or replace function public.buscar_sku(p_empresa_id uuid, p_codigo text)
returns uuid
language sql
stable
set search_path = public
as $$
    select k.id
      from public.sku k
     where k.empresa_id = p_empresa_id
       and (k.ean = trim(p_codigo) or k.codigo_sku = upper(trim(p_codigo)))
    union all
    select b.sku_id
      from public.sku_codigo_barras b
     where b.empresa_id = p_empresa_id and b.codigo = trim(p_codigo) and b.ativo
    limit 1;
$$;

-- 4.2 Carrega a venda travada e valida: membro da empresa, status esperado.
create or replace function public.venda_para_alterar(p_venda_id uuid, p_status text default 'aberta')
returns public.venda
language plpgsql
security definer
set search_path = public
as $$
declare
    v_venda public.venda%rowtype;
begin
    select * into v_venda from public.venda where id = p_venda_id for update;
    if not found then
        raise exception 'Venda não encontrada.';
    end if;
    perform public.usuario_atual(v_venda.empresa_id);
    if v_venda.status <> p_status then
        raise exception 'A venda nº % está %.', v_venda.numero, v_venda.status;
    end if;
    return v_venda;
end;
$$;

-- 4.3 Recalcula os totais da venda.
create or replace function public.recalcular_venda(p_venda_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_venda   public.venda%rowtype;
    v_bruto   numeric(12,2);
    v_d_itens numeric(12,2);
    v_d_venda numeric(12,2) := 0;
begin
    select * into v_venda from public.venda where id = p_venda_id;

    select coalesce(sum(valor_bruto), 0), coalesce(sum(desconto_valor), 0)
      into v_bruto, v_d_itens
      from public.venda_item
     where venda_id = p_venda_id and status = 'ativo';

    if v_venda.desconto_venda_modo = 'valor' then
        v_d_venda := v_venda.desconto_venda_informado;
    elsif v_venda.desconto_venda_modo = 'percentual' then
        v_d_venda := round((v_bruto - v_d_itens) * v_venda.desconto_venda_informado / 100, 2);
    end if;

    if v_d_venda > v_bruto - v_d_itens then
        raise exception 'O desconto do cupom (R$ %) ficaria maior que o valor dos itens (R$ %). Ajuste o desconto.',
            v_d_venda, v_bruto - v_d_itens;
    end if;

    update public.venda
       set valor_bruto = v_bruto, desconto_itens = v_d_itens, desconto_venda = v_d_venda,
           total = v_bruto - v_d_itens - v_d_venda
     where id = p_venda_id;
end;
$$;

-- 4.4 Confere o limite de desconto.
--     Aprovado = dentro do limite de quem está aplicando, ou dentro do maior %
--     já aprovado nesta venda (por alguém com limite maior ou por PIN).
--     Acima disso: exige autorização 'desconto_acima_limite', que é consumida
--     e vira o novo teto aprovado.
create or replace function public.validar_limite_desconto(p_venda_id uuid, p_autorizacao_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_venda   public.venda%rowtype;
    v_pct     numeric;
    v_limite  numeric;
begin
    select * into v_venda from public.venda where id = p_venda_id;
    if v_venda.valor_bruto = 0 then
        return;
    end if;

    v_pct := round((v_venda.desconto_itens + v_venda.desconto_venda) * 100 / v_venda.valor_bruto, 2);

    select desconto_max_pct into v_limite
      from public.usuario_empresa where id = public.usuario_atual(v_venda.empresa_id);

    -- Dentro do limite de quem aplicou ou do teto já aprovado: aprova e guarda o teto.
    if v_pct <= greatest(v_limite, coalesce(v_venda.desconto_autorizado_pct, 0)) then
        if v_pct > coalesce(v_venda.desconto_autorizado_pct, 0) then
            update public.venda set desconto_autorizado_pct = v_pct where id = p_venda_id;
        end if;
        return;
    end if;

    if p_autorizacao_id is null then
        raise exception 'Desconto de % %% passa do seu limite (% %%). Peça o PIN do gerente.', v_pct, v_limite
            using hint = 'desconto_acima_limite';
    end if;

    perform public.consumir_autorizacao(p_autorizacao_id, v_venda.empresa_id, 'desconto_acima_limite', 'venda', p_venda_id);
    update public.venda set desconto_autorizado_pct = v_pct where id = p_venda_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. RPCs da venda
-- -----------------------------------------------------------------------------

-- 5.1 abrir_venda ----------------------------------------------------------------
create or replace function public.abrir_venda(
    p_sessao_id   uuid,
    p_canal       text default 'loja',
    p_cliente_id  uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ses      public.caixa_sessao%rowtype;
    v_local    uuid;
    v_usuario  uuid;
    v_id       uuid;
begin
    select * into v_ses from public.caixa_sessao where id = p_sessao_id;
    if not found then
        raise exception 'Caixa não encontrado.';
    end if;
    v_usuario := public.usuario_atual(v_ses.empresa_id);

    if v_ses.status <> 'aberta' then
        raise exception 'O caixa está fechado. Abra o caixa para vender.';
    end if;
    if p_canal not in ('loja', 'instagram', 'whatsapp') then
        raise exception 'Canal inválido.';
    end if;
    if p_cliente_id is not null and not exists (
           select 1 from public.cliente where id = p_cliente_id and empresa_id = v_ses.empresa_id and ativo) then
        raise exception 'Cliente não encontrado.';
    end if;

    select local_id into v_local from public.caixa where id = v_ses.caixa_id;

    insert into public.venda (empresa_id, numero, sessao_id, local_id, canal, vendedor_id, cliente_id)
    values (v_ses.empresa_id, public.proximo_numero(v_ses.empresa_id, 'venda'), p_sessao_id, v_local,
            p_canal, v_usuario, p_cliente_id)
    returning id into v_id;

    return v_id;
end;
$$;


-- 5.2 alterar_venda (canal e cliente, enquanto aberta) ---------------------------
create or replace function public.alterar_venda(p_venda_id uuid, p_canal text, p_cliente_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_venda public.venda%rowtype;
begin
    v_venda := public.venda_para_alterar(p_venda_id);

    if p_canal not in ('loja', 'instagram', 'whatsapp') then
        raise exception 'Canal inválido.';
    end if;
    if p_cliente_id is not null and not exists (
           select 1 from public.cliente where id = p_cliente_id and empresa_id = v_venda.empresa_id and ativo) then
        raise exception 'Cliente não encontrado.';
    end if;

    update public.venda set canal = p_canal, cliente_id = p_cliente_id where id = p_venda_id;
end;
$$;


-- 5.3 incluir_item --------------------------------------------------------------
-- p_codigo: EAN (bipado), código SKU (BIQ0001-PRE-M) ou código de fábrica.
-- Cada chamada cria uma linha nova no cupom.
create or replace function public.incluir_item(
    p_venda_id                 uuid,
    p_codigo                   text,
    p_quantidade               integer default 1,
    p_confirmar_quantidade     boolean default false,
    p_autorizacao_sem_saldo    uuid    default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_venda    public.venda%rowtype;
    v_sku      public.sku%rowtype;
    v_preco    public.preco%rowtype;
    v_saldo    integer;
    v_na_venda integer;
    v_seq      integer;
    v_id       uuid := gen_random_uuid();
begin
    v_venda := public.venda_para_alterar(p_venda_id);

    if p_quantidade is null or p_quantidade < 1 then
        raise exception 'Quantidade inválida.';
    end if;
    if p_quantidade > 10 and not p_confirmar_quantidade then
        raise exception 'Confirma % peças do mesmo item?', p_quantidade using hint = 'confirmar_quantidade';
    end if;

    select * into v_sku from public.sku where id = public.buscar_sku(v_venda.empresa_id, p_codigo);
    if not found then
        raise exception 'Código % não encontrado.', p_codigo;
    end if;
    if not v_sku.ativo or not exists (select 1 from public.produto where id = v_sku.produto_id and ativo) then
        raise exception 'O item % está inativo.', v_sku.codigo_sku;
    end if;

    select * into v_preco from public.preco where produto_id = v_sku.produto_id and fim is null;
    if not found then
        raise exception 'O item % está sem preço e não pode ser vendido.', v_sku.codigo_sku;
    end if;

    -- Saldo no local da venda, descontando o que já está neste cupom.
    v_saldo := public.saldo_sku(v_sku.id, v_venda.local_id);
    select coalesce(sum(quantidade), 0) into v_na_venda
      from public.venda_item where venda_id = p_venda_id and sku_id = v_sku.id and status = 'ativo';

    if v_saldo - v_na_venda < p_quantidade then
        if p_autorizacao_sem_saldo is null then
            raise exception 'Sem saldo de % (disponível: %).', v_sku.codigo_sku, greatest(v_saldo - v_na_venda, 0)
                using hint = 'sem_saldo';
        end if;
        perform public.consumir_autorizacao(p_autorizacao_sem_saldo, v_venda.empresa_id, 'venda_sem_saldo', 'venda_item', v_id);
    else
        p_autorizacao_sem_saldo := null;   -- não precisou: não consome
    end if;

    select coalesce(max(sequencia), 0) + 1 into v_seq from public.venda_item where venda_id = p_venda_id;

    insert into public.venda_item
        (id, empresa_id, venda_id, sequencia, sku_id, quantidade, preco_unit, custo_unit, valor_bruto,
         sem_saldo_autorizacao_id)
    values
        (v_id, v_venda.empresa_id, p_venda_id, v_seq, v_sku.id, p_quantidade, v_preco.preco_venda,
         v_preco.custo, p_quantidade * v_preco.preco_venda, p_autorizacao_sem_saldo);

    perform public.recalcular_venda(p_venda_id);
    return v_id;
end;
$$;


-- 5.4 cancelar_item (PIN) ---------------------------------------------------------
create or replace function public.cancelar_item(p_item_id uuid, p_autorizacao_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_item  public.venda_item%rowtype;
    v_venda public.venda%rowtype;
begin
    select * into v_item from public.venda_item where id = p_item_id;
    if not found then
        raise exception 'Item não encontrado.';
    end if;
    v_venda := public.venda_para_alterar(v_item.venda_id);

    if v_item.status <> 'ativo' then
        raise exception 'O item já está cancelado.';
    end if;
    if p_autorizacao_id is null then
        raise exception 'Cancelar item exige PIN do gerente.' using hint = 'pin_obrigatorio';
    end if;
    perform public.consumir_autorizacao(p_autorizacao_id, v_venda.empresa_id, 'cancelar_item', 'venda_item', p_item_id);

    update public.venda_item
       set status = 'cancelado', cancelado_em = now(),
           cancelado_por = public.usuario_atual(v_venda.empresa_id),
           cancelamento_autorizacao_id = p_autorizacao_id
     where id = p_item_id;

    perform public.recalcular_venda(v_item.venda_id);
end;
$$;


-- 5.5 Descontos ------------------------------------------------------------------
-- p_modo 'valor' (R$) ou 'percentual' (%). Valor 0 tira o desconto.
create or replace function public.aplicar_desconto_item(
    p_item_id         uuid,
    p_modo            text,
    p_valor           numeric,
    p_autorizacao_id  uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_item     public.venda_item%rowtype;
    v_venda    public.venda%rowtype;
    v_desconto numeric(12,2);
begin
    select * into v_item from public.venda_item where id = p_item_id;
    if not found then
        raise exception 'Item não encontrado.';
    end if;
    v_venda := public.venda_para_alterar(v_item.venda_id);

    if v_item.status <> 'ativo' then
        raise exception 'O item está cancelado.';
    end if;
    if p_modo not in ('valor', 'percentual') or p_valor is null or p_valor < 0 then
        raise exception 'Desconto inválido.';
    end if;
    if p_modo = 'percentual' and p_valor > 100 then
        raise exception 'Desconto não pode passar de 100%%.';
    end if;

    v_desconto := case when p_modo = 'valor' then round(p_valor, 2)
                       else round(v_item.valor_bruto * p_valor / 100, 2) end;
    if v_desconto > v_item.valor_bruto then
        raise exception 'O desconto (R$ %) é maior que o valor do item (R$ %).', v_desconto, v_item.valor_bruto;
    end if;

    update public.venda_item
       set desconto_modo      = case when p_valor = 0 then null else p_modo end,
           desconto_informado = case when p_valor = 0 then null else round(p_valor, 2) end,
           desconto_valor     = v_desconto
     where id = p_item_id;

    perform public.recalcular_venda(v_item.venda_id);
    perform public.validar_limite_desconto(v_item.venda_id, p_autorizacao_id);
end;
$$;

create or replace function public.aplicar_desconto_venda(
    p_venda_id        uuid,
    p_modo            text,
    p_valor           numeric,
    p_autorizacao_id  uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_venda public.venda%rowtype;
begin
    v_venda := public.venda_para_alterar(p_venda_id);

    if p_modo not in ('valor', 'percentual') or p_valor is null or p_valor < 0 then
        raise exception 'Desconto inválido.';
    end if;
    if p_modo = 'percentual' and p_valor > 100 then
        raise exception 'Desconto não pode passar de 100%%.';
    end if;

    update public.venda
       set desconto_venda_modo      = case when p_valor = 0 then null else p_modo end,
           desconto_venda_informado = case when p_valor = 0 then null else round(p_valor, 2) end
     where id = p_venda_id;

    perform public.recalcular_venda(p_venda_id);
    perform public.validar_limite_desconto(p_venda_id, p_autorizacao_id);
end;
$$;


-- 5.6 Pagamentos ------------------------------------------------------------------
create or replace function public.registrar_pagamento(
    p_venda_id  uuid,
    p_forma     text,
    p_valor     numeric,
    p_parcelas  integer default 1
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_venda    public.venda%rowtype;
    v_max      integer;
    v_pago     numeric(12,2);
    v_id       uuid;
begin
    v_venda := public.venda_para_alterar(p_venda_id);

    if p_forma not in ('dinheiro', 'debito', 'credito', 'pix', 'link') then
        raise exception 'Forma de pagamento inválida.';
    end if;
    if p_valor is null or p_valor <= 0 then
        raise exception 'Informe um valor maior que zero.';
    end if;
    p_parcelas := coalesce(p_parcelas, 1);
    select parcelas_max into v_max from public.empresa where id = v_venda.empresa_id;
    if p_parcelas < 1 or (p_parcelas > 1 and p_forma not in ('credito', 'link')) then
        raise exception 'Parcelamento só no crédito ou no link de pagamento.';
    end if;
    if p_parcelas > v_max then
        raise exception 'Máximo de % parcelas.', v_max;
    end if;

    -- Só dinheiro pode passar do que falta (gera troco).
    select coalesce(sum(valor), 0) into v_pago
      from public.venda_pagamento where venda_id = p_venda_id and status = 'ativo';
    if p_forma <> 'dinheiro' and v_pago + round(p_valor, 2) > v_venda.total then
        raise exception 'Valor maior que o que falta pagar (R$ %). Troco só em dinheiro.',
            greatest(v_venda.total - v_pago, 0);
    end if;

    insert into public.venda_pagamento (empresa_id, venda_id, forma, valor, parcelas)
    values (v_venda.empresa_id, p_venda_id, p_forma, round(p_valor, 2), p_parcelas)
    returning id into v_id;

    return v_id;
end;
$$;

-- Tirar um pagamento lançado errado (venda ainda aberta).
create or replace function public.cancelar_pagamento(p_pagamento_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_pag   public.venda_pagamento%rowtype;
begin
    select * into v_pag from public.venda_pagamento where id = p_pagamento_id;
    if not found then
        raise exception 'Pagamento não encontrado.';
    end if;
    perform public.venda_para_alterar(v_pag.venda_id);

    update public.venda_pagamento set status = 'cancelado' where id = p_pagamento_id and status = 'ativo';
end;
$$;


-- 5.7 finalizar_venda -------------------------------------------------------------
create or replace function public.finalizar_venda(p_venda_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_venda     public.venda%rowtype;
    v_pago      numeric(12,2);
    v_dinheiro  numeric(12,2);
    v_troco     numeric(12,2);
    v_sku       record;
begin
    v_venda := public.venda_para_alterar(p_venda_id);

    if (select status from public.caixa_sessao where id = v_venda.sessao_id) <> 'aberta' then
        raise exception 'O caixa desta venda está fechado.';
    end if;
    if not exists (select 1 from public.venda_item where venda_id = p_venda_id and status = 'ativo') then
        raise exception 'A venda não tem itens.';
    end if;

    perform public.recalcular_venda(p_venda_id);
    perform public.validar_limite_desconto(p_venda_id, null);
    select * into v_venda from public.venda where id = p_venda_id;

    -- Pagamentos: fecham exatamente o total; o excesso é troco e sai do dinheiro.
    select coalesce(sum(valor), 0), coalesce(sum(valor) filter (where forma = 'dinheiro'), 0)
      into v_pago, v_dinheiro
      from public.venda_pagamento where venda_id = p_venda_id and status = 'ativo';

    if v_pago < v_venda.total then
        raise exception 'Falta pagar R$ %.', v_venda.total - v_pago;
    end if;
    v_troco := v_pago - v_venda.total;
    if v_troco > v_dinheiro then
        raise exception 'Pagamentos passam do total em R$ % e só dinheiro dá troco.', v_troco;
    end if;

    -- Estoque: trava e confere SKU a SKU (ordem fixa evita deadlock).
    for v_sku in
        select i.sku_id, k.codigo_sku, sum(i.quantidade) as qtd,
               bool_or(i.sem_saldo_autorizacao_id is not null) as autorizado
          from public.venda_item i
          join public.sku k on k.id = i.sku_id
         where i.venda_id = p_venda_id and i.status = 'ativo'
         group by i.sku_id, k.codigo_sku
         order by i.sku_id
    loop
        perform public.travar_estoque(v_sku.sku_id, v_venda.local_id);
        if not v_sku.autorizado and public.saldo_sku(v_sku.sku_id, v_venda.local_id) < v_sku.qtd then
            raise exception 'O saldo de % acabou enquanto a venda estava aberta. Cancele o item ou peça o PIN.', v_sku.codigo_sku
                using hint = 'sem_saldo';
        end if;
    end loop;

    insert into public.movimento_estoque
        (empresa_id, sku_id, local_id, tipo, quantidade, custo_unit, documento_tipo, documento_id)
    select v_venda.empresa_id, i.sku_id, v_venda.local_id, 'venda', -i.quantidade, i.custo_unit, 'venda', p_venda_id
      from public.venda_item i
     where i.venda_id = p_venda_id and i.status = 'ativo';

    update public.venda
       set status = 'finalizada', troco = v_troco, finalizada_em = now(),
           finalizada_por = public.usuario_atual(v_venda.empresa_id)
     where id = p_venda_id;

    return jsonb_build_object('numero', v_venda.numero, 'total', v_venda.total, 'troco', v_troco);
end;
$$;


-- 5.8 cancelar_venda --------------------------------------------------------------
--   Aberta sem itens ativos: sem PIN.  Aberta com itens: PIN.
--   Finalizada: PIN + caixa aberto que devolve (p_sessao_devolucao_id).
create or replace function public.cancelar_venda(
    p_venda_id             uuid,
    p_motivo               text,
    p_autorizacao_id       uuid default null,
    p_sessao_devolucao_id  uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_venda     public.venda%rowtype;
    v_usuario   uuid;
    v_ses       public.caixa_sessao%rowtype;
    v_dinheiro  numeric(12,2);
    v_item      record;
begin
    select * into v_venda from public.venda where id = p_venda_id for update;
    if not found then
        raise exception 'Venda não encontrada.';
    end if;
    v_usuario := public.usuario_atual(v_venda.empresa_id);

    if v_venda.status = 'cancelada' then
        raise exception 'A venda nº % já está cancelada.', v_venda.numero;
    end if;
    if p_motivo is null or length(trim(p_motivo)) < 3 then
        raise exception 'Informe o motivo do cancelamento.';
    end if;

    if v_venda.status = 'aberta' then
        if exists (select 1 from public.venda_item where venda_id = p_venda_id and status = 'ativo') then
            if p_autorizacao_id is null then
                raise exception 'Cancelar cupom exige PIN do gerente.' using hint = 'pin_obrigatorio';
            end if;
            perform public.consumir_autorizacao(p_autorizacao_id, v_venda.empresa_id, 'cancelar_venda', 'venda', p_venda_id);
        end if;

    else  -- finalizada
        if p_autorizacao_id is null then
            raise exception 'Cancelar venda finalizada exige PIN do gerente.' using hint = 'pin_obrigatorio';
        end if;

        select * into v_ses from public.caixa_sessao where id = p_sessao_devolucao_id;
        if not found or v_ses.empresa_id <> v_venda.empresa_id or v_ses.status <> 'aberta' then
            raise exception 'Para cancelar uma venda finalizada é preciso um caixa aberto (que faz a devolução).';
        end if;

        perform public.consumir_autorizacao(p_autorizacao_id, v_venda.empresa_id, 'cancelar_venda', 'venda', p_venda_id);

        -- Estoque volta para o local da venda.
        for v_item in
            select i.sku_id, sum(i.quantidade) as qtd, max(i.custo_unit) as custo
              from public.venda_item i
             where i.venda_id = p_venda_id and i.status = 'ativo'
             group by i.sku_id
             order by i.sku_id
        loop
            perform public.travar_estoque(v_item.sku_id, v_venda.local_id);
        end loop;

        insert into public.movimento_estoque
            (empresa_id, sku_id, local_id, tipo, quantidade, custo_unit, documento_tipo, documento_id, observacao)
        select v_venda.empresa_id, i.sku_id, v_venda.local_id, 'estorno', i.quantidade, i.custo_unit,
               'venda', p_venda_id, trim(p_motivo)
          from public.venda_item i
         where i.venda_id = p_venda_id and i.status = 'ativo';

        -- Dinheiro devolvido sai da gaveta do caixa que devolve.
        select coalesce(sum(valor), 0) into v_dinheiro
          from public.venda_pagamento
         where venda_id = p_venda_id and status = 'ativo' and forma = 'dinheiro';
        v_dinheiro := v_dinheiro - v_venda.troco;

        if v_dinheiro > 0 then
            insert into public.caixa_movimento (empresa_id, sessao_id, tipo, valor, autorizacao_id, venda_id, observacao)
            values (v_venda.empresa_id, p_sessao_devolucao_id, 'estorno_venda', v_dinheiro, p_autorizacao_id,
                    p_venda_id, trim(p_motivo));
        end if;
    end if;

    update public.venda
       set status = 'cancelada', cancelada_em = now(), cancelada_por = v_usuario,
           motivo_cancelamento = trim(p_motivo),
           cancelamento_sessao_id = case when v_venda.status = 'finalizada' then p_sessao_devolucao_id end
     where id = p_venda_id;
end;
$$;


-- 5.9 fechar_caixa: agora recusa com venda em andamento ------------------------
create or replace function public.fechar_caixa(p_sessao_id uuid, p_dinheiro_contado numeric)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ses       public.caixa_sessao%rowtype;
    v_usuario   uuid;
    v_esperado  numeric(12,2);
    v_abertas   text;
begin
    select * into v_ses from public.caixa_sessao where id = p_sessao_id for update;
    if not found then
        raise exception 'Sessão de caixa não encontrada.';
    end if;
    v_usuario := public.usuario_atual(v_ses.empresa_id);

    if v_ses.status <> 'aberta' then
        raise exception 'O caixa já está fechado.';
    end if;
    if p_dinheiro_contado is null or p_dinheiro_contado < 0 then
        raise exception 'Informe o dinheiro contado na gaveta (zero ou mais).';
    end if;

    select string_agg(numero::text, ', ' order by numero) into v_abertas
      from public.venda where sessao_id = p_sessao_id and status = 'aberta';
    if v_abertas is not null then
        raise exception 'Há venda em andamento neste caixa (nº %). Finalize ou cancele antes de fechar.', v_abertas
            using hint = 'venda_em_andamento';
    end if;

    v_esperado := public.caixa_dinheiro_esperado(p_sessao_id);

    insert into public.caixa_fechamento (empresa_id, sessao_id, valor_contado, valor_esperado, diferenca)
    values (v_ses.empresa_id, p_sessao_id, round(p_dinheiro_contado, 2), v_esperado,
            round(p_dinheiro_contado, 2) - v_esperado);

    update public.caixa_sessao
       set status = 'fechada', fechada_em = now(), fechada_por = v_usuario
     where id = p_sessao_id;

    return v_ses.numero;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. RLS e permissões
-- -----------------------------------------------------------------------------
alter table public.cliente          enable row level security;
alter table public.venda            enable row level security;
alter table public.venda_item       enable row level security;
alter table public.venda_pagamento  enable row level security;

revoke all on public.cliente, public.venda, public.venda_item, public.venda_pagamento from anon, authenticated;

-- cliente: qualquer membro cadastra e corrige.
grant select on public.cliente to authenticated;
grant insert (empresa_id, nome, telefone, cpf) on public.cliente to authenticated;
grant update (nome, telefone, cpf, ativo)      on public.cliente to authenticated;
create policy cliente_select on public.cliente for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy cliente_insert on public.cliente for insert to authenticated with check (empresa_id in (select public.empresas_do_usuario()));
create policy cliente_update on public.cliente for update to authenticated
    using (empresa_id in (select public.empresas_do_usuario()))
    with check (empresa_id in (select public.empresas_do_usuario()));

-- venda: leitura para membros; escrita só por RPC. Custo do item fora.
grant select on public.venda, public.venda_pagamento to authenticated;
grant select (id, empresa_id, venda_id, sequencia, sku_id, quantidade, preco_unit, valor_bruto,
              desconto_modo, desconto_informado, desconto_valor, status, sem_saldo_autorizacao_id,
              cancelado_em, cancelado_por, cancelamento_autorizacao_id, criado_em, criado_por,
              atualizado_em, atualizado_por)
    on public.venda_item to authenticated;

create policy venda_select           on public.venda           for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy venda_item_select      on public.venda_item      for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy venda_pagamento_select on public.venda_pagamento for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));

-- Funções internas.
revoke execute on function public.trg_cliente_normalizar()                    from public, anon, authenticated;
revoke execute on function public.buscar_sku(uuid, text)                      from public, anon, authenticated;
revoke execute on function public.venda_para_alterar(uuid, text)              from public, anon, authenticated;
revoke execute on function public.recalcular_venda(uuid)                      from public, anon, authenticated;
revoke execute on function public.validar_limite_desconto(uuid, uuid)         from public, anon, authenticated;
revoke execute on function public.caixa_dinheiro_esperado(uuid)               from public, anon, authenticated;
revoke execute on function public.fechar_caixa(uuid, numeric)                 from public, anon;
grant  execute on function public.fechar_caixa(uuid, numeric)                 to authenticated;

-- RPCs do app.
revoke execute on function public.abrir_venda(uuid, text, uuid)                              from public, anon;
revoke execute on function public.alterar_venda(uuid, text, uuid)                            from public, anon;
revoke execute on function public.incluir_item(uuid, text, integer, boolean, uuid)           from public, anon;
revoke execute on function public.cancelar_item(uuid, uuid)                                  from public, anon;
revoke execute on function public.aplicar_desconto_item(uuid, text, numeric, uuid)           from public, anon;
revoke execute on function public.aplicar_desconto_venda(uuid, text, numeric, uuid)          from public, anon;
revoke execute on function public.registrar_pagamento(uuid, text, numeric, integer)          from public, anon;
revoke execute on function public.cancelar_pagamento(uuid)                                   from public, anon;
revoke execute on function public.finalizar_venda(uuid)                                      from public, anon;
revoke execute on function public.cancelar_venda(uuid, text, uuid, uuid)                     from public, anon;

grant execute on function public.abrir_venda(uuid, text, uuid)                               to authenticated;
grant execute on function public.alterar_venda(uuid, text, uuid)                             to authenticated;
grant execute on function public.incluir_item(uuid, text, integer, boolean, uuid)            to authenticated;
grant execute on function public.cancelar_item(uuid, uuid)                                   to authenticated;
grant execute on function public.aplicar_desconto_item(uuid, text, numeric, uuid)            to authenticated;
grant execute on function public.aplicar_desconto_venda(uuid, text, numeric, uuid)           to authenticated;
grant execute on function public.registrar_pagamento(uuid, text, numeric, integer)           to authenticated;
grant execute on function public.cancelar_pagamento(uuid)                                    to authenticated;
grant execute on function public.finalizar_venda(uuid)                                       to authenticated;
grant execute on function public.cancelar_venda(uuid, text, uuid, uuid)                      to authenticated;

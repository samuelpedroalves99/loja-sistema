-- =============================================================================
-- Migration 2f — Troca, crédito de troca (vale) e parâmetros da empresa
-- -----------------------------------------------------------------------------
-- Objetivo:
--   1. Parâmetros que o gerente ajusta na tela de configurações.
--   2. Devolução/troca a partir do número da venda: a peça volta ao estoque
--      (ou é registrada como avaria) e a cliente recebe um CRÉDITO DE TROCA
--      (vale) ligado ao cadastro dela, usado como pagamento na próxima compra.
--
-- Decisões (2026-12-10):
--   - Reembolso padrão: só crédito (vale). Dinheiro de volta só se o gerente
--     ligar o parâmetro devolucao_em_dinheiro (começa desligado).
--   - Crédito ligado a cliente (nome + telefone obrigatórios).
--   - Crédito entra na venda como FORMA DE PAGAMENTO 'credito_loja' (não como
--     desconto): não consome limite de desconto nem distorce margem.
--   - Valor do crédito = o que a cliente efetivamente pagou pela peça
--     (preço − desconto do item − rateio do desconto do cupom).
--   - Toda devolução/troca exige PIN ('troca' para crédito, 'devolucao' para
--     dinheiro). Fora do prazo de troca: aceita só com confirmação explícita
--     (p_liberar_fora_prazo), que fica registrada.
--   - Peça devolvida: por item, volta ao estoque ou é avaria (entra e sai
--     como ajuste 'avaria' — a perda fica registrada e valorizada).
--   - Vale tem código aleatório de 8 caracteres (impresso no comprovante) e
--     também é achado pelo telefone da cliente. Saldo = soma dos movimentos.
--   - Venda finalizada que já teve devolução não pode ser cancelada.
--
-- Parâmetros novos (com limites de segurança definidos aqui):
--   devolucao_em_dinheiro (false), qtd_confirmacao (10, de 2 a 100),
--   pin_max_erros (5, de 3 a 10), pin_bloqueio_min (15, de 5 a 120),
--   autorizacao_validade_min (5, de 1 a 30)
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Parâmetros da empresa
-- -----------------------------------------------------------------------------
alter table public.empresa
    add column devolucao_em_dinheiro     boolean  not null default false,
    add column qtd_confirmacao           integer  not null default 10 check (qtd_confirmacao between 2 and 100),
    add column pin_max_erros             smallint not null default 5  check (pin_max_erros between 3 and 10),
    add column pin_bloqueio_min          integer  not null default 15 check (pin_bloqueio_min between 5 and 120),
    add column autorizacao_validade_min  integer  not null default 5  check (autorizacao_validade_min between 1 and 30);

comment on column public.empresa.qtd_confirmacao is 'Acima desta quantidade numa linha do cupom, pede confirmação.';

-- Gerente altera (política empresa_update da 2a já restringe a gerente).
grant update (devolucao_em_dinheiro, qtd_confirmacao, pin_max_erros, pin_bloqueio_min, autorizacao_validade_min)
    on public.empresa to authenticated;


-- 1.1 autorizar_com_pin passa a ler tentativas e bloqueio da empresa ----------
create or replace function public.autorizar_com_pin(
    p_gerente_id      uuid,
    p_pin             text,
    p_acao            text,
    p_motivo          text,
    p_documento_tipo  text default null,
    p_documento_id    uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_max_erros     smallint;
    v_bloqueio      interval;
    v_gerente       public.usuario_empresa%rowtype;
    v_solicitante   uuid;
    v_pin           public.usuario_pin%rowtype;
    v_autorizacao   uuid;
begin
    if p_motivo is null or length(trim(p_motivo)) < 3 then
        raise exception 'Informe o motivo da autorização.';
    end if;

    select * into v_gerente
      from public.usuario_empresa
     where id = p_gerente_id and perfil = 'gerente' and ativo;
    if not found then
        raise exception 'Gerente não encontrado ou inativo.';
    end if;

    select id into v_solicitante
      from public.usuario_empresa
     where user_id = auth.uid() and empresa_id = v_gerente.empresa_id and ativo;
    if v_solicitante is null then
        raise exception 'Você não tem acesso a esta empresa.';
    end if;

    select pin_max_erros, make_interval(mins => pin_bloqueio_min)
      into v_max_erros, v_bloqueio
      from public.empresa where id = v_gerente.empresa_id;

    select * into v_pin from public.usuario_pin where usuario_empresa_id = p_gerente_id for update;
    if not found then
        return jsonb_build_object('ok', false, 'mensagem', 'Este gerente ainda não cadastrou PIN.');
    end if;

    if v_pin.bloqueado_ate is not null and v_pin.bloqueado_ate > now() then
        return jsonb_build_object('ok', false,
            'mensagem', format('PIN bloqueado por excesso de erros. Tente novamente às %s.',
                               to_char(v_pin.bloqueado_ate at time zone 'America/Sao_Paulo', 'HH24:MI')));
    end if;

    if p_pin is null or v_pin.pin_hash <> extensions.crypt(p_pin, v_pin.pin_hash) then
        if v_pin.erros_seguidos + 1 >= v_max_erros then
            update public.usuario_pin
               set erros_seguidos = 0, bloqueado_ate = now() + v_bloqueio
             where usuario_empresa_id = p_gerente_id;
            return jsonb_build_object('ok', false,
                'mensagem', format('PIN incorreto. PIN bloqueado por %s minutos.', extract(epoch from v_bloqueio)::int / 60));
        end if;

        update public.usuario_pin set erros_seguidos = erros_seguidos + 1
         where usuario_empresa_id = p_gerente_id;
        return jsonb_build_object('ok', false,
            'mensagem', format('PIN incorreto. Restam %s tentativas.', v_max_erros - (v_pin.erros_seguidos + 1)));
    end if;

    update public.usuario_pin
       set erros_seguidos = 0, bloqueado_ate = null
     where usuario_empresa_id = p_gerente_id
       and (erros_seguidos <> 0 or bloqueado_ate is not null);

    insert into public.autorizacao
        (empresa_id, solicitante_id, gerente_id, acao, documento_tipo, documento_id, motivo)
    values
        (v_gerente.empresa_id, v_solicitante, p_gerente_id, p_acao, p_documento_tipo, p_documento_id, trim(p_motivo))
    returning id into v_autorizacao;

    return jsonb_build_object('ok', true, 'autorizacao_id', v_autorizacao);
end;
$$;


-- 1.2 consumir_autorizacao passa a ler a validade da empresa ------------------
create or replace function public.consumir_autorizacao(
    p_autorizacao_id  uuid,
    p_empresa_id      uuid,
    p_acao            text,
    p_documento_tipo  text,
    p_documento_id    uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_validade_min integer;
    v_aut          public.autorizacao%rowtype;
begin
    if p_autorizacao_id is null then
        raise exception 'Esta operação exige autorização do gerente (PIN).' using hint = 'pin_obrigatorio';
    end if;

    select autorizacao_validade_min into v_validade_min from public.empresa where id = p_empresa_id;
    select * into v_aut from public.autorizacao where id = p_autorizacao_id for update;

    if not found
       or v_aut.empresa_id <> p_empresa_id
       or v_aut.acao <> p_acao
       or v_aut.solicitante_id <> public.usuario_atual(p_empresa_id) then
        raise exception 'Autorização inválida para esta operação.';
    end if;
    if v_aut.consumida_em is not null then
        raise exception 'Esta autorização já foi usada. Peça o PIN de novo.';
    end if;
    if v_aut.criado_em < now() - make_interval(mins => v_validade_min) then
        raise exception 'A autorização expirou (vale % minutos). Peça o PIN de novo.', v_validade_min;
    end if;

    update public.autorizacao
       set consumida_em   = now(),
           documento_tipo = coalesce(documento_tipo, p_documento_tipo),
           documento_id   = coalesce(documento_id, p_documento_id)
     where id = p_autorizacao_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. Devolução
-- -----------------------------------------------------------------------------
create table public.devolucao (
    id                uuid          primary key default gen_random_uuid(),
    empresa_id        uuid          not null references public.empresa(id),
    numero            integer       not null,
    venda_id          uuid          not null,
    cliente_id        uuid          not null,
    reembolso         text          not null check (reembolso in ('credito', 'dinheiro')),
    valor_total       numeric(12,2) not null check (valor_total > 0),
    fora_do_prazo     boolean       not null default false,
    sessao_id         uuid,                                   -- caixa (obrigatório se dinheiro)
    autorizacao_id    uuid          not null references public.autorizacao(id),
    motivo            text          not null check (length(trim(motivo)) >= 3),
    realizada_por     uuid          not null references public.usuario_empresa(id),
    criado_em         timestamptz   not null default now(),
    criado_por        uuid          references auth.users(id),
    check (reembolso = 'credito' or sessao_id is not null),
    unique (empresa_id, id),
    unique (empresa_id, numero),
    foreign key (empresa_id, venda_id)   references public.venda        (empresa_id, id),
    foreign key (empresa_id, cliente_id) references public.cliente      (empresa_id, id),
    foreign key (empresa_id, sessao_id)  references public.caixa_sessao (empresa_id, id)
);
create index devolucao_venda_idx on public.devolucao (venda_id);

create table public.devolucao_item (
    id              uuid          primary key default gen_random_uuid(),
    empresa_id      uuid          not null,
    devolucao_id    uuid          not null,
    venda_item_id   uuid          not null references public.venda_item(id),
    sku_id          uuid          not null,
    quantidade      integer       not null check (quantidade > 0),
    valor_unit      numeric(12,2) not null check (valor_unit >= 0),    -- o que a cliente pagou por peça
    valor_total     numeric(12,2) not null check (valor_total >= 0),
    destino         text          not null check (destino in ('estoque', 'avaria')),
    criado_em       timestamptz   not null default now(),
    criado_por      uuid          references auth.users(id),
    unique (devolucao_id, venda_item_id),
    foreign key (empresa_id, devolucao_id) references public.devolucao (empresa_id, id),
    foreign key (empresa_id, sku_id)       references public.sku       (empresa_id, id)
);
create index devolucao_item_venda_item_idx on public.devolucao_item (venda_item_id);

create trigger devolucao_auditoria_ins      before insert on public.devolucao      for each row execute function public.trg_auditoria_insercao();
create trigger devolucao_item_auditoria_ins before insert on public.devolucao_item for each row execute function public.trg_auditoria_insercao();


-- -----------------------------------------------------------------------------
-- 3. Crédito de troca (vale)
-- -----------------------------------------------------------------------------
create table public.vale_troca (
    id              uuid          primary key default gen_random_uuid(),
    empresa_id      uuid          not null references public.empresa(id),
    codigo          text          not null check (codigo ~ '^[A-Z2-9]{8}$'),
    cliente_id      uuid          not null,
    devolucao_id    uuid          not null,
    valor_inicial   numeric(12,2) not null check (valor_inicial > 0),
    validade        date          not null,                -- usável até este dia, inclusive
    criado_em       timestamptz   not null default now(),
    criado_por      uuid          references auth.users(id),
    unique (empresa_id, id),
    unique (empresa_id, codigo),
    foreign key (empresa_id, cliente_id)   references public.cliente   (empresa_id, id),
    foreign key (empresa_id, devolucao_id) references public.devolucao (empresa_id, id)
);
create index vale_troca_cliente_idx on public.vale_troca (cliente_id);

create table public.vale_movimento (
    id              uuid          primary key default gen_random_uuid(),
    empresa_id      uuid          not null,
    vale_id         uuid          not null,
    tipo            text          not null check (tipo in ('emissao', 'uso', 'estorno_uso')),
    valor           numeric(12,2) not null check (valor <> 0),    -- + crédito, − uso
    venda_id        uuid,
    criado_em       timestamptz   not null default now(),
    criado_por      uuid          references auth.users(id),
    foreign key (empresa_id, vale_id)  references public.vale_troca (empresa_id, id),
    foreign key (empresa_id, venda_id) references public.venda      (empresa_id, id)
);
create index vale_movimento_vale_idx on public.vale_movimento (vale_id);

create trigger vale_troca_auditoria_ins     before insert on public.vale_troca     for each row execute function public.trg_auditoria_insercao();
create trigger vale_movimento_auditoria_ins before insert on public.vale_movimento for each row execute function public.trg_auditoria_insercao();

-- Saldo de cada vale (para a tela: buscar por código ou por cliente).
create view public.vale_saldo
with (security_invoker = true)
as
select v.id as vale_id, v.empresa_id, v.codigo, v.cliente_id, c.nome as cliente, c.telefone,
       v.valor_inicial, v.validade,
       coalesce(sum(m.valor), 0)::numeric(12,2)       as saldo,
       v.validade < (now() at time zone 'America/Sao_Paulo')::date as vencido
  from public.vale_troca v
  join public.cliente c on c.id = v.cliente_id
  left join public.vale_movimento m on m.vale_id = v.id
 group by v.id, c.nome, c.telefone;

-- Código aleatório: 8 caracteres sem os confusos (I, L, O, 0, 1).
create or replace function public.gerar_codigo_vale()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
    c_alfabeto constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   -- 31 símbolos
    v_bytes    bytea := extensions.gen_random_bytes(8);
    v_codigo   text := '';
    i          integer;
begin
    for i in 0..7 loop
        v_codigo := v_codigo || substr(c_alfabeto, (get_byte(v_bytes, i) % 31) + 1, 1);
    end loop;
    return v_codigo;
end;
$$;

-- Saldo de um vale (uso interno).
create or replace function public.saldo_vale(p_vale_id uuid)
returns numeric
language sql
stable
set search_path = public
as $$
    select coalesce(sum(valor), 0) from public.vale_movimento where vale_id = p_vale_id;
$$;


-- -----------------------------------------------------------------------------
-- 4. Caixa e pagamento: novos tipos
-- -----------------------------------------------------------------------------
alter table public.caixa_movimento drop constraint caixa_movimento_tipo_check;
alter table public.caixa_movimento add constraint caixa_movimento_tipo_check
    check (tipo in ('abertura', 'suprimento', 'sangria', 'estorno_venda', 'devolucao_dinheiro'));

alter table public.venda_pagamento drop constraint venda_pagamento_forma_check;
alter table public.venda_pagamento add constraint venda_pagamento_forma_check
    check (forma in ('dinheiro', 'debito', 'credito', 'pix', 'link', 'credito_loja'));
alter table public.venda_pagamento add column vale_id uuid;
alter table public.venda_pagamento add constraint venda_pagamento_vale_fk
    foreign key (empresa_id, vale_id) references public.vale_troca (empresa_id, id);
alter table public.venda_pagamento add constraint venda_pagamento_vale_ck
    check ((forma = 'credito_loja') = (vale_id is not null));

-- Dinheiro esperado: devolução em dinheiro também sai da gaveta.
create or replace function public.caixa_dinheiro_esperado(p_sessao_id uuid)
returns numeric
language sql
stable
set search_path = public
as $$
    select
        coalesce((select sum(case when m.tipo in ('sangria', 'estorno_venda', 'devolucao_dinheiro')
                                  then -m.valor else m.valor end)
                    from public.caixa_movimento m
                   where m.sessao_id = p_sessao_id), 0)
      + coalesce((select sum(p.valor)
                    from public.venda_pagamento p
                    join public.venda v on v.id = p.venda_id
                   where v.sessao_id = p_sessao_id
                     and v.finalizada_em is not null
                     and p.status = 'ativo'
                     and p.forma = 'dinheiro'), 0)
      - coalesce((select sum(v.troco)
                    from public.venda v
                   where v.sessao_id = p_sessao_id
                     and v.finalizada_em is not null), 0);
$$;


-- -----------------------------------------------------------------------------
-- 5. registrar_devolucao (RPC)
-- -----------------------------------------------------------------------------
-- p_itens: [{"venda_item_id": "...", "quantidade": 1, "destino": "estoque"|"avaria"}]
-- Cliente: o da venda; senão p_cliente_id; senão cria com nome + telefone.
-- Retorna: { devolucao_id, numero, valor, vale_id, vale_codigo, validade }
create or replace function public.registrar_devolucao(
    p_venda_id             uuid,
    p_itens                jsonb,
    p_motivo               text,
    p_autorizacao_id       uuid,
    p_cliente_id           uuid    default null,
    p_cliente_nome         text    default null,
    p_cliente_telefone     text    default null,
    p_reembolso            text    default 'credito',
    p_sessao_id            uuid    default null,
    p_liberar_fora_prazo   boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_venda      public.venda%rowtype;
    v_emp        public.empresa%rowtype;
    v_usuario    uuid;
    v_cliente    uuid;
    v_fora       boolean;
    v_fator      numeric;
    v_dev_id     uuid := gen_random_uuid();
    v_total      numeric(12,2) := 0;
    v_item       record;
    v_vi         public.venda_item%rowtype;
    v_ja         integer;
    v_unit       numeric(12,2);
    v_vale_id    uuid;
    v_codigo     text;
    v_validade   date;
begin
    select * into v_venda from public.venda where id = p_venda_id for update;
    if not found then
        raise exception 'Venda não encontrada.';
    end if;
    v_usuario := public.usuario_atual(v_venda.empresa_id);
    select * into v_emp from public.empresa where id = v_venda.empresa_id;

    if v_venda.status <> 'finalizada' then
        raise exception 'Só venda finalizada aceita troca (a venda nº % está %).', v_venda.numero, v_venda.status;
    end if;
    if p_motivo is null or length(trim(p_motivo)) < 3 then
        raise exception 'Informe o motivo da troca.';
    end if;
    if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
        raise exception 'Informe as peças devolvidas.';
    end if;

    -- Reembolso
    if p_reembolso not in ('credito', 'dinheiro') then
        raise exception 'Reembolso inválido.';
    end if;
    if p_reembolso = 'dinheiro' then
        if not v_emp.devolucao_em_dinheiro then
            raise exception 'Esta loja não devolve em dinheiro; a troca gera crédito.';
        end if;
        if not exists (select 1 from public.caixa_sessao
                        where id = p_sessao_id and empresa_id = v_venda.empresa_id and status = 'aberta') then
            raise exception 'Devolução em dinheiro exige um caixa aberto.';
        end if;
    end if;

    -- Prazo de troca
    v_fora := now() > v_venda.finalizada_em + make_interval(days => v_emp.prazo_troca_dias);
    if v_fora and not coalesce(p_liberar_fora_prazo, false) then
        raise exception 'A venda nº % passou do prazo de troca (% dias). Só com liberação do gerente.',
            v_venda.numero, v_emp.prazo_troca_dias using hint = 'fora_do_prazo';
    end if;

    -- Cliente
    v_cliente := coalesce(v_venda.cliente_id, p_cliente_id);
    if v_cliente is not null then
        if not exists (select 1 from public.cliente where id = v_cliente and empresa_id = v_venda.empresa_id) then
            raise exception 'Cliente não encontrado.';
        end if;
    else
        if coalesce(length(trim(p_cliente_nome)), 0) = 0
           or coalesce(length(regexp_replace(coalesce(p_cliente_telefone, ''), '[^0-9]', '', 'g')), 0) < 10 then
            raise exception 'Informe nome e telefone (com DDD) da cliente para gerar o crédito.' using hint = 'cliente_obrigatorio';
        end if;
        insert into public.cliente (empresa_id, nome, telefone)
        values (v_venda.empresa_id, p_cliente_nome, p_cliente_telefone)
        returning id into v_cliente;
    end if;

    -- Fator do desconto do cupom (rateio proporcional por item)
    v_fator := case when v_venda.valor_bruto - v_venda.desconto_itens > 0
                    then v_venda.total / (v_venda.valor_bruto - v_venda.desconto_itens)
                    else 0 end;

    perform public.consumir_autorizacao(p_autorizacao_id, v_venda.empresa_id,
        case when p_reembolso = 'dinheiro' then 'devolucao' else 'troca' end, 'devolucao', v_dev_id);

    insert into public.devolucao
        (id, empresa_id, numero, venda_id, cliente_id, reembolso, valor_total, fora_do_prazo,
         sessao_id, autorizacao_id, motivo, realizada_por)
    values
        (v_dev_id, v_venda.empresa_id, public.proximo_numero(v_venda.empresa_id, 'devolucao'), p_venda_id,
         v_cliente, p_reembolso, 0.01, v_fora,          -- valor_total acertado abaixo
         case when p_reembolso = 'dinheiro' then p_sessao_id end, p_autorizacao_id, trim(p_motivo), v_usuario);

    for v_item in
        select (e->>'venda_item_id')::uuid              as venda_item_id,
               sum((e->>'quantidade')::integer)         as quantidade,
               min(coalesce(e->>'destino', 'estoque'))  as destino
          from jsonb_array_elements(p_itens) e
         group by 1
         order by 1
    loop
        select * into v_vi from public.venda_item
         where id = v_item.venda_item_id and venda_id = p_venda_id and status = 'ativo';
        if not found then
            raise exception 'Item não pertence a esta venda (ou foi cancelado).';
        end if;
        if v_item.destino not in ('estoque', 'avaria') then
            raise exception 'Destino da peça deve ser estoque ou avaria.';
        end if;

        select coalesce(sum(di.quantidade), 0) into v_ja
          from public.devolucao_item di where di.venda_item_id = v_vi.id;
        if v_item.quantidade is null or v_item.quantidade <= 0 or v_item.quantidade > v_vi.quantidade - v_ja then
            raise exception 'Quantidade inválida: a linha % tem % peça(s) que ainda podem ser trocadas.',
                v_vi.sequencia, v_vi.quantidade - v_ja;
        end if;

        v_unit := round((v_vi.valor_bruto - v_vi.desconto_valor) * v_fator / v_vi.quantidade, 2);

        insert into public.devolucao_item
            (empresa_id, devolucao_id, venda_item_id, sku_id, quantidade, valor_unit, valor_total, destino)
        values (v_venda.empresa_id, v_dev_id, v_vi.id, v_vi.sku_id, v_item.quantidade, v_unit,
                v_unit * v_item.quantidade, v_item.destino);
        v_total := v_total + v_unit * v_item.quantidade;

        -- Estoque: a peça entra de volta no local da venda...
        insert into public.movimento_estoque
            (empresa_id, sku_id, local_id, tipo, quantidade, custo_unit, documento_tipo, documento_id)
        values (v_venda.empresa_id, v_vi.sku_id, v_venda.local_id, 'devolucao', v_item.quantidade,
                v_vi.custo_unit, 'devolucao', v_dev_id);

        -- ...e, se for avaria, sai como perda registrada.
        if v_item.destino = 'avaria' then
            insert into public.movimento_estoque
                (empresa_id, sku_id, local_id, tipo, quantidade, custo_unit, documento_tipo, documento_id,
                 motivo, observacao)
            values (v_venda.empresa_id, v_vi.sku_id, v_venda.local_id, 'ajuste', -v_item.quantidade,
                    v_vi.custo_unit, 'devolucao', v_dev_id, 'avaria', 'Peça devolvida com avaria');
        end if;
    end loop;

    if v_total <= 0 then
        raise exception 'O valor da troca ficou zero (venda com 100%% de desconto).';
    end if;
    update public.devolucao set valor_total = v_total where id = v_dev_id;

    if p_reembolso = 'credito' then
        v_validade := (now() at time zone 'America/Sao_Paulo')::date + v_emp.validade_vale_troca_dias;
        loop
            v_codigo := public.gerar_codigo_vale();
            exit when not exists (select 1 from public.vale_troca
                                   where empresa_id = v_venda.empresa_id and codigo = v_codigo);
        end loop;

        insert into public.vale_troca (empresa_id, codigo, cliente_id, devolucao_id, valor_inicial, validade)
        values (v_venda.empresa_id, v_codigo, v_cliente, v_dev_id, v_total, v_validade)
        returning id into v_vale_id;

        insert into public.vale_movimento (empresa_id, vale_id, tipo, valor)
        values (v_venda.empresa_id, v_vale_id, 'emissao', v_total);
    else
        insert into public.caixa_movimento (empresa_id, sessao_id, tipo, valor, autorizacao_id, venda_id, observacao)
        values (v_venda.empresa_id, p_sessao_id, 'devolucao_dinheiro', v_total, p_autorizacao_id, p_venda_id, trim(p_motivo));
    end if;

    return jsonb_build_object(
        'devolucao_id', v_dev_id,
        'numero',       (select numero from public.devolucao where id = v_dev_id),
        'valor',        v_total,
        'vale_id',      v_vale_id,
        'vale_codigo',  v_codigo,
        'validade',     v_validade);
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Venda: usar crédito de troca, parâmetro de confirmação, cancelamento
-- -----------------------------------------------------------------------------

-- 6.1 registrar_pagamento ganha p_vale_id (forma 'credito_loja') -------------
drop function public.registrar_pagamento(uuid, text, numeric, integer);

create or replace function public.registrar_pagamento(
    p_venda_id  uuid,
    p_forma     text,
    p_valor     numeric,
    p_parcelas  integer default 1,
    p_vale_id   uuid    default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_venda     public.venda%rowtype;
    v_vale      public.vale_troca%rowtype;
    v_max       integer;
    v_pago      numeric(12,2);
    v_reservado numeric(12,2);
    v_id        uuid;
begin
    v_venda := public.venda_para_alterar(p_venda_id);

    if p_forma not in ('dinheiro', 'debito', 'credito', 'pix', 'link', 'credito_loja') then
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

    select coalesce(sum(valor), 0) into v_pago
      from public.venda_pagamento where venda_id = p_venda_id and status = 'ativo';
    if p_forma <> 'dinheiro' and v_pago + round(p_valor, 2) > v_venda.total then
        raise exception 'Valor maior que o que falta pagar (R$ %). Troco só em dinheiro.',
            greatest(v_venda.total - v_pago, 0);
    end if;

    -- Crédito de troca
    if p_forma = 'credito_loja' then
        select * into v_vale from public.vale_troca
         where id = p_vale_id and empresa_id = v_venda.empresa_id;
        if not found then
            raise exception 'Crédito de troca não encontrado.';
        end if;
        if v_vale.validade < (now() at time zone 'America/Sao_Paulo')::date then
            raise exception 'Este crédito venceu em %.', to_char(v_vale.validade, 'DD/MM/YYYY');
        end if;
        if v_venda.cliente_id is not null and v_venda.cliente_id <> v_vale.cliente_id then
            raise exception 'Este crédito é de outra cliente.';
        end if;

        -- saldo menos o que já está reservado em vendas abertas
        select coalesce(sum(p.valor), 0) into v_reservado
          from public.venda_pagamento p
          join public.venda v on v.id = p.venda_id
         where p.vale_id = v_vale.id and p.status = 'ativo' and v.status = 'aberta';
        if public.saldo_vale(v_vale.id) - v_reservado < round(p_valor, 2) then
            raise exception 'Saldo do crédito insuficiente (disponível: R$ %).',
                public.saldo_vale(v_vale.id) - v_reservado;
        end if;

        if v_venda.cliente_id is null then
            update public.venda set cliente_id = v_vale.cliente_id where id = p_venda_id;
        end if;
    elsif p_vale_id is not null then
        raise exception 'Crédito de troca só com a forma credito_loja.';
    end if;

    insert into public.venda_pagamento (empresa_id, venda_id, forma, valor, parcelas, vale_id)
    values (v_venda.empresa_id, p_venda_id, p_forma, round(p_valor, 2), p_parcelas,
            case when p_forma = 'credito_loja' then p_vale_id end)
    returning id into v_id;

    return v_id;
end;
$$;


-- 6.2 incluir_item: confirmação de quantidade vem da empresa ----------------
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
    v_limite   integer;
    v_saldo    integer;
    v_na_venda integer;
    v_seq      integer;
    v_id       uuid := gen_random_uuid();
begin
    v_venda := public.venda_para_alterar(p_venda_id);
    select qtd_confirmacao into v_limite from public.empresa where id = v_venda.empresa_id;

    if p_quantidade is null or p_quantidade < 1 then
        raise exception 'Quantidade inválida.';
    end if;
    if p_quantidade > v_limite and not p_confirmar_quantidade then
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
        p_autorizacao_sem_saldo := null;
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


-- 6.3 finalizar_venda: debita os créditos de troca usados --------------------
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
    v_pag       record;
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

    -- Créditos de troca: trava o vale, confere validade e saldo, debita.
    for v_pag in
        select p.vale_id, sum(p.valor) as valor
          from public.venda_pagamento p
         where p.venda_id = p_venda_id and p.status = 'ativo' and p.forma = 'credito_loja'
         group by p.vale_id
         order by p.vale_id
    loop
        perform 1 from public.vale_troca where id = v_pag.vale_id for update;
        if (select validade from public.vale_troca where id = v_pag.vale_id)
           < (now() at time zone 'America/Sao_Paulo')::date then
            raise exception 'Um crédito de troca usado nesta venda venceu. Remova o pagamento.';
        end if;
        if public.saldo_vale(v_pag.vale_id) < v_pag.valor then
            raise exception 'O saldo de um crédito de troca usado nesta venda não é mais suficiente.';
        end if;
        insert into public.vale_movimento (empresa_id, vale_id, tipo, valor, venda_id)
        values (v_venda.empresa_id, v_pag.vale_id, 'uso', -v_pag.valor, p_venda_id);
    end loop;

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


-- 6.4 cancelar_venda: devolve crédito usado; bloqueia se já houve troca ------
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
        if exists (select 1 from public.devolucao where venda_id = p_venda_id) then
            raise exception 'A venda nº % já teve troca/devolução e não pode ser cancelada.', v_venda.numero;
        end if;
        if p_autorizacao_id is null then
            raise exception 'Cancelar venda finalizada exige PIN do gerente.' using hint = 'pin_obrigatorio';
        end if;

        select * into v_ses from public.caixa_sessao where id = p_sessao_devolucao_id;
        if not found or v_ses.empresa_id <> v_venda.empresa_id or v_ses.status <> 'aberta' then
            raise exception 'Para cancelar uma venda finalizada é preciso um caixa aberto (que faz a devolução).';
        end if;

        perform public.consumir_autorizacao(p_autorizacao_id, v_venda.empresa_id, 'cancelar_venda', 'venda', p_venda_id);

        for v_item in
            select i.sku_id from public.venda_item i
             where i.venda_id = p_venda_id and i.status = 'ativo'
             group by i.sku_id order by i.sku_id
        loop
            perform public.travar_estoque(v_item.sku_id, v_venda.local_id);
        end loop;

        insert into public.movimento_estoque
            (empresa_id, sku_id, local_id, tipo, quantidade, custo_unit, documento_tipo, documento_id, observacao)
        select v_venda.empresa_id, i.sku_id, v_venda.local_id, 'estorno', i.quantidade, i.custo_unit,
               'venda', p_venda_id, trim(p_motivo)
          from public.venda_item i
         where i.venda_id = p_venda_id and i.status = 'ativo';

        -- Crédito de troca usado volta para o vale.
        insert into public.vale_movimento (empresa_id, vale_id, tipo, valor, venda_id)
        select v_venda.empresa_id, p.vale_id, 'estorno_uso', sum(p.valor), p_venda_id
          from public.venda_pagamento p
         where p.venda_id = p_venda_id and p.status = 'ativo' and p.forma = 'credito_loja'
         group by p.vale_id;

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


-- -----------------------------------------------------------------------------
-- 7. RLS e permissões
-- -----------------------------------------------------------------------------
alter table public.devolucao       enable row level security;
alter table public.devolucao_item  enable row level security;
alter table public.vale_troca      enable row level security;
alter table public.vale_movimento  enable row level security;

revoke all on public.devolucao, public.devolucao_item, public.vale_troca, public.vale_movimento, public.vale_saldo
  from anon, authenticated;

-- Todos da empresa consultam (o PDV precisa achar o crédito). Escrita só por RPC.
grant select on public.devolucao, public.devolucao_item, public.vale_troca, public.vale_movimento, public.vale_saldo
  to authenticated;

create policy devolucao_select      on public.devolucao      for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy devolucao_item_select on public.devolucao_item for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy vale_troca_select     on public.vale_troca     for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy vale_movimento_select on public.vale_movimento for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));

-- Internas
revoke execute on function public.gerar_codigo_vale()            from public, anon, authenticated;
revoke execute on function public.saldo_vale(uuid)               from public, anon, authenticated;
revoke execute on function public.caixa_dinheiro_esperado(uuid)  from public, anon, authenticated;
revoke execute on function public.consumir_autorizacao(uuid, uuid, text, text, uuid) from public, anon, authenticated;

-- RPCs
revoke execute on function public.registrar_devolucao(uuid, jsonb, text, uuid, uuid, text, text, text, uuid, boolean) from public, anon;
revoke execute on function public.registrar_pagamento(uuid, text, numeric, integer, uuid)                            from public, anon;
grant  execute on function public.registrar_devolucao(uuid, jsonb, text, uuid, uuid, text, text, text, uuid, boolean) to authenticated;
grant  execute on function public.registrar_pagamento(uuid, text, numeric, integer, uuid)                            to authenticated;

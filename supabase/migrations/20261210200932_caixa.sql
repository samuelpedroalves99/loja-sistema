-- =============================================================================
-- Migration 2d — Caixa
-- -----------------------------------------------------------------------------
-- Objetivo:
--   Terminais de caixa, sessões (abertura → fechamento), movimentos de
--   dinheiro (abertura, suprimento, sangria) e fechamento às cegas.
--
-- Regras (CLAUDE.md + decisões de 2026-12-10):
--   - Caixa por TERMINAL: o gerente cadastra os caixas físicos; um caixa
--     aberto por terminal; qualquer membro ativo da empresa abre, vende e fecha.
--   - Sangria e suprimento exigem PIN de gerente + motivo (autorizacao).
--   - Fechamento às cegas: o operador informa só o DINHEIRO contado. O banco
--     calcula esperado e diferença, grava, e NÃO devolve nada disso.
--     Esperado/diferença são visíveis só ao gerente (caixa_fechamento).
--   - Reabertura exige PIN. O fechamento anterior fica no histórico.
--   - "Caixa não fecha com venda em andamento": a checagem entra na etapa de
--     venda, quando a tabela venda existir (fechar_caixa será recriada).
--   - Dinheiro esperado = abertura + suprimentos − sangrias
--     (+ vendas em dinheiro − troco, a partir da etapa de venda).
--
-- Autorizações (PIN):
--   A tela chama autorizar_com_pin (2a) e recebe autorizacao_id; depois passa
--   esse id para a operação. A operação CONSOME a autorização: precisa ser da
--   mesma ação, pedida pelo mesmo usuário, não usada antes e ter no máximo
--   5 minutos. Depois de consumida, não serve para mais nada.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 0. Autorização: nova ação 'suprimento' + consumo
-- -----------------------------------------------------------------------------
alter table public.autorizacao drop constraint autorizacao_acao_check;
alter table public.autorizacao add constraint autorizacao_acao_check check (acao in (
    'sangria',
    'suprimento',
    'devolucao',
    'troca',
    'cancelar_item',
    'cancelar_venda',
    'desconto_acima_limite',
    'venda_sem_saldo',
    'reabrir_caixa'
));

-- Membro ativo da empresa que está chamando (usuario_empresa.id), ou erro.
create or replace function public.usuario_atual(p_empresa_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_id uuid;
begin
    select ue.id into v_id
      from public.usuario_empresa ue
      join public.empresa e on e.id = ue.empresa_id and e.ativo
     where ue.empresa_id = p_empresa_id
       and ue.user_id    = auth.uid()
       and ue.ativo;

    if v_id is null then
        raise exception 'Você não tem acesso a esta empresa.';
    end if;
    return v_id;
end;
$$;

-- Usa (consome) uma autorização de PIN. Erro se não servir.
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
    c_validade constant interval := interval '5 minutes';
    v_aut      public.autorizacao%rowtype;
begin
    if p_autorizacao_id is null then
        raise exception 'Esta operação exige autorização do gerente (PIN).';
    end if;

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
    if v_aut.criado_em < now() - c_validade then
        raise exception 'A autorização expirou (vale 5 minutos). Peça o PIN de novo.';
    end if;

    update public.autorizacao
       set consumida_em   = now(),
           documento_tipo = coalesce(documento_tipo, p_documento_tipo),
           documento_id   = coalesce(documento_id, p_documento_id)
     where id = p_autorizacao_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 1. Tabelas
-- -----------------------------------------------------------------------------

-- 1.1 caixa (terminal) ------------------------------------------------------------
create table public.caixa (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    local_id        uuid        not null,
    nome            text        not null check (length(trim(nome)) > 0),   -- "Caixa 1"
    ativo           boolean     not null default true,
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid        references auth.users(id),
    unique (empresa_id, id),
    foreign key (empresa_id, local_id) references public.local (empresa_id, id)
);
create unique index caixa_nome_uk on public.caixa (empresa_id, lower(nome));
comment on table public.caixa is 'Terminal de caixa (gaveta física). O estoque da venda sai do local do caixa.';

create trigger caixa_auditoria_ins before insert on public.caixa for each row execute function public.trg_auditoria_insercao();
create trigger caixa_auditoria_upd before update on public.caixa for each row execute function public.trg_auditoria_alteracao();


-- 1.2 caixa_sessao ------------------------------------------------------------------
-- Visível a todos da empresa (saber se o caixa está aberto). Não tem esperado
-- nem diferença: isso fica em caixa_fechamento (só gerente).
create table public.caixa_sessao (
    id              uuid          primary key default gen_random_uuid(),
    empresa_id      uuid          not null references public.empresa(id),
    caixa_id        uuid          not null,
    numero          integer       not null,
    status          text          not null default 'aberta' check (status in ('aberta', 'fechada')),
    valor_abertura  numeric(12,2) not null check (valor_abertura >= 0),
    aberta_em       timestamptz   not null default now(),
    aberta_por      uuid          not null references public.usuario_empresa(id),
    fechada_em      timestamptz,
    fechada_por     uuid          references public.usuario_empresa(id),
    reaberturas     integer       not null default 0,
    criado_em       timestamptz   not null default now(),
    criado_por      uuid          references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid          references auth.users(id),
    unique (empresa_id, id),
    unique (empresa_id, numero),
    foreign key (empresa_id, caixa_id) references public.caixa (empresa_id, id)
);
create unique index caixa_sessao_aberta_uk on public.caixa_sessao (caixa_id) where status = 'aberta';
create index caixa_sessao_caixa_idx on public.caixa_sessao (caixa_id, aberta_em desc);

create trigger caixa_sessao_auditoria_ins before insert on public.caixa_sessao for each row execute function public.trg_auditoria_insercao();
create trigger caixa_sessao_auditoria_upd before update on public.caixa_sessao for each row execute function public.trg_auditoria_alteracao();


-- 1.3 caixa_movimento ---------------------------------------------------------------
-- Dinheiro que entra/sai da gaveta fora das vendas. Valor sempre positivo;
-- o tipo diz o sentido (abertura e suprimento entram, sangria sai).
create table public.caixa_movimento (
    id              uuid          primary key default gen_random_uuid(),
    empresa_id      uuid          not null references public.empresa(id),
    sessao_id       uuid          not null,
    tipo            text          not null check (tipo in ('abertura', 'suprimento', 'sangria')),
    valor           numeric(12,2) not null check (valor > 0),
    autorizacao_id  uuid          references public.autorizacao(id),
    observacao      text,
    criado_em       timestamptz   not null default now(),
    criado_por      uuid          references auth.users(id),
    check (tipo = 'abertura' or autorizacao_id is not null),
    foreign key (empresa_id, sessao_id) references public.caixa_sessao (empresa_id, id)
);
create index caixa_movimento_sessao_idx on public.caixa_movimento (sessao_id);

create trigger caixa_movimento_auditoria_ins before insert on public.caixa_movimento for each row execute function public.trg_auditoria_insercao();


-- 1.4 caixa_fechamento (só gerente) ---------------------------------------------------
-- Uma linha por fechamento. Se o caixa for reaberto, a linha fica com
-- vigente = false e o próximo fechamento cria outra.
create table public.caixa_fechamento (
    id              uuid          primary key default gen_random_uuid(),
    empresa_id      uuid          not null references public.empresa(id),
    sessao_id       uuid          not null,
    valor_contado   numeric(12,2) not null check (valor_contado >= 0),
    valor_esperado  numeric(12,2) not null,
    diferenca       numeric(12,2) not null,          -- contado − esperado (negativo = falta)
    vigente         boolean       not null default true,
    reaberto_em     timestamptz,
    autorizacao_reabertura_id uuid references public.autorizacao(id),
    criado_em       timestamptz   not null default now(),
    criado_por      uuid          references auth.users(id),
    foreign key (empresa_id, sessao_id) references public.caixa_sessao (empresa_id, id)
);
create unique index caixa_fechamento_vigente_uk on public.caixa_fechamento (sessao_id) where vigente;

comment on table public.caixa_fechamento is 'Resultado do fechamento às cegas. Só gerente lê (esperado e diferença).';

create trigger caixa_fechamento_auditoria_ins before insert on public.caixa_fechamento for each row execute function public.trg_auditoria_insercao();


-- -----------------------------------------------------------------------------
-- 2. Dinheiro esperado na gaveta (uso interno)
-- -----------------------------------------------------------------------------
-- Será recriada na etapa de venda para somar vendas em dinheiro − troco.
create or replace function public.caixa_dinheiro_esperado(p_sessao_id uuid)
returns numeric
language sql
stable
set search_path = public
as $$
    select coalesce(sum(case when tipo = 'sangria' then -valor else valor end), 0)
      from public.caixa_movimento
     where sessao_id = p_sessao_id;
$$;


-- -----------------------------------------------------------------------------
-- 3. Funções de negócio (RPC)
-- -----------------------------------------------------------------------------

-- 3.1 abrir_caixa ----------------------------------------------------------------
create or replace function public.abrir_caixa(p_caixa_id uuid, p_valor_abertura numeric)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_cx        public.caixa%rowtype;
    v_usuario   uuid;
    v_sessao_id uuid;
begin
    select * into v_cx from public.caixa where id = p_caixa_id for update;
    if not found then
        raise exception 'Caixa não encontrado.';
    end if;

    v_usuario := public.usuario_atual(v_cx.empresa_id);

    if not v_cx.ativo then
        raise exception 'O caixa % está inativo.', v_cx.nome;
    end if;
    if not exists (select 1 from public.local where id = v_cx.local_id and ativo) then
        raise exception 'O local deste caixa está inativo.';
    end if;
    if p_valor_abertura is null or p_valor_abertura < 0 then
        raise exception 'Informe o troco inicial (zero ou mais).';
    end if;
    if exists (select 1 from public.caixa_sessao where caixa_id = p_caixa_id and status = 'aberta') then
        raise exception 'O caixa % já está aberto.', v_cx.nome;
    end if;

    insert into public.caixa_sessao (empresa_id, caixa_id, numero, valor_abertura, aberta_por)
    values (v_cx.empresa_id, p_caixa_id, public.proximo_numero(v_cx.empresa_id, 'caixa_sessao'),
            round(p_valor_abertura, 2), v_usuario)
    returning id into v_sessao_id;

    if p_valor_abertura > 0 then
        insert into public.caixa_movimento (empresa_id, sessao_id, tipo, valor)
        values (v_cx.empresa_id, v_sessao_id, 'abertura', round(p_valor_abertura, 2));
    end if;

    return v_sessao_id;
end;
$$;


-- 3.2 Sangria e suprimento (mesma lógica, sentidos opostos) ------------------
create or replace function public.registrar_movimento_caixa(
    p_sessao_id       uuid,
    p_tipo            text,       -- 'sangria' ou 'suprimento'
    p_valor           numeric,
    p_autorizacao_id  uuid,
    p_observacao      text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ses public.caixa_sessao%rowtype;
    v_id  uuid;
begin
    if p_tipo not in ('sangria', 'suprimento') then
        raise exception 'Tipo de movimento inválido.';
    end if;

    select * into v_ses from public.caixa_sessao where id = p_sessao_id for update;
    if not found then
        raise exception 'Sessão de caixa não encontrada.';
    end if;
    perform public.usuario_atual(v_ses.empresa_id);

    if v_ses.status <> 'aberta' then
        raise exception 'O caixa está fechado.';
    end if;
    if p_valor is null or p_valor <= 0 then
        raise exception 'Informe um valor maior que zero.';
    end if;

    v_id := gen_random_uuid();
    perform public.consumir_autorizacao(p_autorizacao_id, v_ses.empresa_id, p_tipo, 'caixa_movimento', v_id);

    insert into public.caixa_movimento (id, empresa_id, sessao_id, tipo, valor, autorizacao_id, observacao)
    values (v_id, v_ses.empresa_id, p_sessao_id, p_tipo, round(p_valor, 2), p_autorizacao_id,
            nullif(trim(p_observacao), ''));

    return v_id;
end;
$$;

create or replace function public.registrar_sangria(
    p_sessao_id uuid, p_valor numeric, p_autorizacao_id uuid, p_observacao text default null)
returns uuid
language sql
security definer
set search_path = public
as $$
    select public.registrar_movimento_caixa(p_sessao_id, 'sangria', p_valor, p_autorizacao_id, p_observacao);
$$;

create or replace function public.registrar_suprimento(
    p_sessao_id uuid, p_valor numeric, p_autorizacao_id uuid, p_observacao text default null)
returns uuid
language sql
security definer
set search_path = public
as $$
    select public.registrar_movimento_caixa(p_sessao_id, 'suprimento', p_valor, p_autorizacao_id, p_observacao);
$$;


-- 3.3 fechar_caixa (às cegas) ------------------------------------------------------
-- Retorna só o número da sessão. NÃO devolve esperado nem diferença.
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

    -- (etapa de venda) aqui entra: recusar se houver venda em andamento.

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


-- 3.4 reabrir_caixa (PIN) -----------------------------------------------------------
-- Só a última sessão do terminal, e só se ele não tiver outra aberta.
create or replace function public.reabrir_caixa(p_sessao_id uuid, p_autorizacao_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ses public.caixa_sessao%rowtype;
begin
    select * into v_ses from public.caixa_sessao where id = p_sessao_id for update;
    if not found then
        raise exception 'Sessão de caixa não encontrada.';
    end if;
    perform public.usuario_atual(v_ses.empresa_id);

    if v_ses.status <> 'fechada' then
        raise exception 'O caixa já está aberto.';
    end if;
    if exists (select 1 from public.caixa_sessao
                where caixa_id = v_ses.caixa_id and numero > v_ses.numero) then
        raise exception 'Só a última sessão do caixa pode ser reaberta.';
    end if;
    if exists (select 1 from public.caixa_sessao where caixa_id = v_ses.caixa_id and status = 'aberta') then
        raise exception 'Este caixa já tem outra sessão aberta.';
    end if;

    perform public.consumir_autorizacao(p_autorizacao_id, v_ses.empresa_id, 'reabrir_caixa', 'caixa_sessao', p_sessao_id);

    update public.caixa_fechamento
       set vigente = false, reaberto_em = now(), autorizacao_reabertura_id = p_autorizacao_id
     where sessao_id = p_sessao_id and vigente;

    update public.caixa_sessao
       set status = 'aberta', fechada_em = null, fechada_por = null, reaberturas = reaberturas + 1
     where id = p_sessao_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. RLS e permissões
-- -----------------------------------------------------------------------------
alter table public.caixa             enable row level security;
alter table public.caixa_sessao      enable row level security;
alter table public.caixa_movimento   enable row level security;
alter table public.caixa_fechamento  enable row level security;

revoke all on public.caixa, public.caixa_sessao, public.caixa_movimento, public.caixa_fechamento
  from anon, authenticated;

-- caixa: membros veem; gerente cadastra/altera direto.
grant select on public.caixa to authenticated;
grant insert (empresa_id, local_id, nome) on public.caixa to authenticated;
grant update (nome, ativo)                on public.caixa to authenticated;   -- local não muda

create policy caixa_select on public.caixa for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy caixa_insert on public.caixa for insert to authenticated with check (public.eh_gerente(empresa_id));
create policy caixa_update on public.caixa for update to authenticated using (public.eh_gerente(empresa_id)) with check (public.eh_gerente(empresa_id));

-- sessões: membros veem (sem esperado). Movimentos e fechamentos: só gerente.
grant select on public.caixa_sessao, public.caixa_movimento, public.caixa_fechamento to authenticated;

create policy caixa_sessao_select     on public.caixa_sessao     for select to authenticated using (empresa_id in (select public.empresas_do_usuario()));
create policy caixa_movimento_select  on public.caixa_movimento  for select to authenticated using (public.eh_gerente(empresa_id));
create policy caixa_fechamento_select on public.caixa_fechamento for select to authenticated using (public.eh_gerente(empresa_id));

-- Funções internas.
revoke execute on function public.usuario_atual(uuid)                                   from public, anon, authenticated;
revoke execute on function public.consumir_autorizacao(uuid, uuid, text, text, uuid)    from public, anon, authenticated;
revoke execute on function public.caixa_dinheiro_esperado(uuid)                         from public, anon, authenticated;
revoke execute on function public.registrar_movimento_caixa(uuid, text, numeric, uuid, text) from public, anon, authenticated;

-- RPCs do app (qualquer membro ativo; PIN onde a regra exige).
revoke execute on function public.abrir_caixa(uuid, numeric)                            from public, anon;
revoke execute on function public.registrar_sangria(uuid, numeric, uuid, text)          from public, anon;
revoke execute on function public.registrar_suprimento(uuid, numeric, uuid, text)       from public, anon;
revoke execute on function public.fechar_caixa(uuid, numeric)                           from public, anon;
revoke execute on function public.reabrir_caixa(uuid, uuid)                             from public, anon;

grant execute on function public.abrir_caixa(uuid, numeric)                             to authenticated;
grant execute on function public.registrar_sangria(uuid, numeric, uuid, text)           to authenticated;
grant execute on function public.registrar_suprimento(uuid, numeric, uuid, text)        to authenticated;
grant execute on function public.fechar_caixa(uuid, numeric)                            to authenticated;
grant execute on function public.reabrir_caixa(uuid, uuid)                              to authenticated;

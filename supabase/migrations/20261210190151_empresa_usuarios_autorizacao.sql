-- =============================================================================
-- Migration 2a — Empresa, local, usuários, PIN do gerente, autorizações e RLS
-- -----------------------------------------------------------------------------
-- Objetivo:
--   Base multi-empresa do sistema. Tudo o que vier depois (produto, estoque,
--   caixa, venda) se pendura em `empresa` e usa as funções de acesso daqui.
--
-- Conteúdo:
--   1. Tabelas: empresa, local, usuario_empresa, usuario_pin, autorizacao
--   2. Triggers de auditoria (criado_em/por, atualizado_em/por)
--   3. Funções auxiliares de acesso (usadas pelas políticas RLS)
--   4. RLS + permissões por coluna
--   5. Funções de negócio (RPC): criar_empresa, adicionar_usuario,
--      alterar_usuario, definir_meu_pin, autorizar_com_pin
--
-- Decisões confirmadas pelo Samuel em 2026-12-10 (ver CLAUDE.md).
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 0. Extensões
-- -----------------------------------------------------------------------------
-- pgcrypto: crypt()/gen_salt() para guardar o PIN só como hash bcrypt.
-- No Supabase ela fica no schema "extensions", por isso as chamadas são
-- qualificadas (extensions.crypt).
create extension if not exists pgcrypto with schema extensions;


-- -----------------------------------------------------------------------------
-- 1. Triggers de auditoria (genéricos, reaproveitados por todas as tabelas)
-- -----------------------------------------------------------------------------
-- Na inserção: carimba quem e quando, ignorando o que o cliente mandar.
create or replace function public.trg_auditoria_insercao()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    new.criado_em  := now();
    new.criado_por := auth.uid();   -- null quando roda pelo SQL Editor (admin)
    return new;
end;
$$;

-- Na alteração: carimba atualizado_em/por e impede mexer na criação.
create or replace function public.trg_auditoria_alteracao()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    new.criado_em      := old.criado_em;
    new.criado_por     := old.criado_por;
    new.atualizado_em  := now();
    new.atualizado_por := auth.uid();
    return new;
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. Tabelas
-- -----------------------------------------------------------------------------

-- 2.1 empresa ------------------------------------------------------------------
-- Código de 3 dígitos (001..999) usado no EAN interno. Sem reciclagem.
create sequence public.empresa_codigo_seq as integer minvalue 1 maxvalue 999 no cycle;

create table public.empresa (
    id                        uuid        primary key default gen_random_uuid(),
    codigo                    integer     not null unique
                                          default nextval('public.empresa_codigo_seq')
                                          check (codigo between 1 and 999),
    nome                      text        not null check (length(trim(nome)) > 0),
    -- Configurações por empresa (padrões definidos no CLAUDE.md)
    prazo_troca_dias          integer     not null default 30 check (prazo_troca_dias > 0),
    validade_vale_troca_dias  integer     not null default 90 check (validade_vale_troca_dias > 0),
    parcelas_max              integer     not null default 12 check (parcelas_max between 1 and 24),
    ativo                     boolean     not null default true,
    criado_em                 timestamptz not null default now(),
    criado_por                uuid        references auth.users(id),
    atualizado_em             timestamptz,
    atualizado_por            uuid        references auth.users(id)
);
alter sequence public.empresa_codigo_seq owned by public.empresa.codigo;

comment on table  public.empresa        is 'Cliente do SaaS (tenant). Todas as tabelas de negócio apontam para cá.';
comment on column public.empresa.codigo is 'Sequencial 1..999, exibido com 3 dígitos (001). Compõe o EAN-13 interno.';

create trigger empresa_auditoria_ins before insert on public.empresa
    for each row execute function public.trg_auditoria_insercao();
create trigger empresa_auditoria_upd before update on public.empresa
    for each row execute function public.trg_auditoria_alteracao();


-- 2.2 local --------------------------------------------------------------------
create table public.local (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    nome            text        not null check (length(trim(nome)) > 0),
    tipo            text        not null check (tipo in ('loja', 'deposito', 'site')),
    ativo           boolean     not null default true,
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    atualizado_em   timestamptz,
    atualizado_por  uuid        references auth.users(id),
    unique (empresa_id, nome)
);
create index local_empresa_idx on public.local (empresa_id);

comment on table public.local is 'Onde o estoque fica: loja, depósito ou site.';

create trigger local_auditoria_ins before insert on public.local
    for each row execute function public.trg_auditoria_insercao();
create trigger local_auditoria_upd before update on public.local
    for each row execute function public.trg_auditoria_alteracao();


-- 2.3 usuario_empresa ----------------------------------------------------------
-- Liga um login (auth.users) a uma empresa, com perfil e limite de desconto.
create table public.usuario_empresa (
    id                uuid          primary key default gen_random_uuid(),
    empresa_id        uuid          not null references public.empresa(id),
    user_id           uuid          not null references auth.users(id),
    nome              text          not null check (length(trim(nome)) > 0),  -- nome exibido na lista de gerentes
    perfil            text          not null check (perfil in ('gerente', 'vendedor')),
    desconto_max_pct  numeric(5,2)  not null default 0 check (desconto_max_pct between 0 and 100),
    ativo             boolean       not null default true,
    criado_em         timestamptz   not null default now(),
    criado_por        uuid          references auth.users(id),
    atualizado_em     timestamptz,
    atualizado_por    uuid          references auth.users(id),
    unique (empresa_id, user_id)
);
create index usuario_empresa_user_idx on public.usuario_empresa (user_id);

comment on table public.usuario_empresa is 'Quem acessa cada empresa e com qual perfil (gerente/vendedor).';

create trigger usuario_empresa_auditoria_ins before insert on public.usuario_empresa
    for each row execute function public.trg_auditoria_insercao();
create trigger usuario_empresa_auditoria_upd before update on public.usuario_empresa
    for each row execute function public.trg_auditoria_alteracao();


-- 2.4 usuario_pin --------------------------------------------------------------
-- Tabela separada de propósito: o app NUNCA lê esta tabela (sem política RLS e
-- sem permissão). Só as funções do banco acessam o hash e o contador de erros.
create table public.usuario_pin (
    usuario_empresa_id  uuid        primary key references public.usuario_empresa(id),
    pin_hash            text        not null,               -- bcrypt, nunca o PIN em texto
    erros_seguidos      smallint    not null default 0,
    bloqueado_ate       timestamptz,
    criado_em           timestamptz not null default now(),
    criado_por          uuid        references auth.users(id),
    atualizado_em       timestamptz,
    atualizado_por      uuid        references auth.users(id)
);

comment on table public.usuario_pin is 'Hash do PIN do gerente e controle de bloqueio (5 erros = 15 min). Inacessível ao app.';

create trigger usuario_pin_auditoria_ins before insert on public.usuario_pin
    for each row execute function public.trg_auditoria_insercao();
create trigger usuario_pin_auditoria_upd before update on public.usuario_pin
    for each row execute function public.trg_auditoria_alteracao();


-- 2.5 autorizacao --------------------------------------------------------------
-- Registro imutável de cada liberação feita com PIN de gerente.
-- documento_* pode ficar nulo quando o documento ainda não existe (ex.: a
-- sangria é autorizada antes do movimento de caixa ser gravado). A função que
-- usar a autorização (etapas futuras) preenche consumida_em e impede reuso.
create table public.autorizacao (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    solicitante_id  uuid        not null references public.usuario_empresa(id),
    gerente_id      uuid        not null references public.usuario_empresa(id),
    acao            text        not null check (acao in (
                                    'sangria',
                                    'devolucao',
                                    'troca',
                                    'cancelar_item',
                                    'cancelar_venda',
                                    'desconto_acima_limite',
                                    'venda_sem_saldo',
                                    'reabrir_caixa'
                                )),
    documento_tipo  text,
    documento_id    uuid,
    motivo          text        not null check (length(trim(motivo)) >= 3),
    consumida_em    timestamptz,
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id)
);
create index autorizacao_empresa_data_idx on public.autorizacao (empresa_id, criado_em desc);
create index autorizacao_documento_idx    on public.autorizacao (documento_tipo, documento_id);

comment on table public.autorizacao is 'Quem pediu, qual gerente autorizou, quando, o quê e por quê. Só é gravada via autorizar_com_pin().';

create trigger autorizacao_auditoria_ins before insert on public.autorizacao
    for each row execute function public.trg_auditoria_insercao();


-- -----------------------------------------------------------------------------
-- 3. Funções auxiliares de acesso (usadas nas políticas RLS)
-- -----------------------------------------------------------------------------
-- security definer: leem usuario_empresa sem passar pela RLS dela mesma
-- (evita recursão infinita nas políticas).

-- Empresas em que o usuário logado está ativo.
create or replace function public.empresas_do_usuario()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
    select ue.empresa_id
      from public.usuario_empresa ue
      join public.empresa e on e.id = ue.empresa_id and e.ativo
     where ue.user_id = auth.uid()
       and ue.ativo;
$$;

-- O usuário logado é gerente ativo desta empresa?
create or replace function public.eh_gerente(p_empresa_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
          from public.usuario_empresa ue
          join public.empresa e on e.id = ue.empresa_id and e.ativo
         where ue.user_id    = auth.uid()
           and ue.empresa_id = p_empresa_id
           and ue.perfil     = 'gerente'
           and ue.ativo
    );
$$;


-- -----------------------------------------------------------------------------
-- 4. RLS e permissões
-- -----------------------------------------------------------------------------
-- O Supabase dá ALL nas tabelas novas para anon/authenticated. Aqui tiramos
-- tudo e devolvemos só o necessário. "anon" (não logado) não acessa nada.

alter table public.empresa          enable row level security;
alter table public.local            enable row level security;
alter table public.usuario_empresa  enable row level security;
alter table public.usuario_pin      enable row level security;
alter table public.autorizacao      enable row level security;

revoke all on public.empresa, public.local, public.usuario_empresa,
              public.usuario_pin, public.autorizacao
  from anon, authenticated;
revoke all on sequence public.empresa_codigo_seq from anon, authenticated;

-- 4.1 empresa: membro vê; gerente altera só as configurações.
grant select on public.empresa to authenticated;
grant update (nome, prazo_troca_dias, validade_vale_troca_dias, parcelas_max)
    on public.empresa to authenticated;

create policy empresa_select on public.empresa
    for select to authenticated
    using (id in (select public.empresas_do_usuario()));

create policy empresa_update on public.empresa
    for update to authenticated
    using (public.eh_gerente(id))
    with check (public.eh_gerente(id));

-- 4.2 local: membro vê; gerente cria e altera (não apaga: desativa).
grant select on public.local to authenticated;
grant insert (empresa_id, nome, tipo, ativo) on public.local to authenticated;
grant update (nome, tipo, ativo)             on public.local to authenticated;

create policy local_select on public.local
    for select to authenticated
    using (empresa_id in (select public.empresas_do_usuario()));

create policy local_insert on public.local
    for insert to authenticated
    with check (public.eh_gerente(empresa_id));

create policy local_update on public.local
    for update to authenticated
    using (public.eh_gerente(empresa_id))
    with check (public.eh_gerente(empresa_id));

-- 4.3 usuario_empresa: membros da mesma empresa se veem (o PDV precisa da
-- lista de gerentes). Escrita só pelas funções adicionar/alterar_usuario.
grant select on public.usuario_empresa to authenticated;

create policy usuario_empresa_select on public.usuario_empresa
    for select to authenticated
    using (empresa_id in (select public.empresas_do_usuario()));

-- 4.4 usuario_pin: nenhuma permissão, nenhuma política. Só funções.

-- 4.5 autorizacao: gerente vê todas da empresa; quem pediu vê as suas.
-- Escrita só por autorizar_com_pin().
grant select on public.autorizacao to authenticated;

create policy autorizacao_select on public.autorizacao
    for select to authenticated
    using (
        public.eh_gerente(empresa_id)
        or solicitante_id in (
            select ue.id from public.usuario_empresa ue
             where ue.user_id = auth.uid() and ue.ativo
        )
    );


-- -----------------------------------------------------------------------------
-- 5. Funções de negócio (RPC)
-- -----------------------------------------------------------------------------

-- 5.1 criar_empresa -------------------------------------------------------------
-- Decisão: só o administrador (Samuel) cria empresa, pelo
-- SQL Editor do Supabase. O primeiro gerente precisa ter criado o login antes.
-- Cria: empresa + local "Loja" + vínculo do gerente (desconto 100%).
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

    return v_empresa_id;
end;
$$;

-- Ninguém do app chama; só o admin (postgres/service_role).
revoke execute on function public.criar_empresa(text, text, text) from public, anon, authenticated;


-- 5.2 adicionar_usuario --------------------------------------------------------
-- Gerente vincula à empresa alguém que já criou login (pelo e-mail).
-- O limite de desconto é obrigatório: o gerente decide na hora.
create or replace function public.adicionar_usuario(
    p_empresa_id        uuid,
    p_email             text,
    p_nome              text,
    p_perfil            text,
    p_desconto_max_pct  numeric
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_user_id uuid;
    v_id      uuid;
begin
    if not public.eh_gerente(p_empresa_id) then
        raise exception 'Somente gerente pode adicionar usuários.';
    end if;

    select u.id into v_user_id
      from auth.users u
     where lower(u.email) = lower(trim(p_email));

    if v_user_id is null then
        raise exception 'Nenhum login encontrado com o e-mail %. Peça para a pessoa criar a conta primeiro.', p_email;
    end if;

    if exists (select 1 from public.usuario_empresa
                where empresa_id = p_empresa_id and user_id = v_user_id) then
        raise exception 'Este usuário já está cadastrado na empresa. Use alterar_usuario para reativar ou mudar o perfil.';
    end if;

    insert into public.usuario_empresa (empresa_id, user_id, nome, perfil, desconto_max_pct)
    values (p_empresa_id, v_user_id, trim(p_nome), p_perfil,
            case when p_perfil = 'gerente' then 100 else p_desconto_max_pct end)
    returning id into v_id;

    return v_id;
end;
$$;


-- 5.3 alterar_usuario ----------------------------------------------------------
-- Gerente muda nome, perfil, limite de desconto ou desativa.
-- Trava: a empresa nunca fica sem pelo menos um gerente ativo.
create or replace function public.alterar_usuario(
    p_usuario_id        uuid,
    p_nome              text,
    p_perfil            text,
    p_desconto_max_pct  numeric,
    p_ativo             boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_empresa_id uuid;
begin
    select empresa_id into v_empresa_id
      from public.usuario_empresa
     where id = p_usuario_id
       for update;

    if v_empresa_id is null or not public.eh_gerente(v_empresa_id) then
        raise exception 'Somente gerente da empresa pode alterar usuários.';
    end if;

    update public.usuario_empresa
       set nome             = trim(p_nome),
           perfil           = p_perfil,
           desconto_max_pct = case when p_perfil = 'gerente' then 100 else p_desconto_max_pct end,
           ativo            = p_ativo
     where id = p_usuario_id;

    if not exists (select 1 from public.usuario_empresa
                    where empresa_id = v_empresa_id and perfil = 'gerente' and ativo) then
        raise exception 'A empresa precisa de pelo menos um gerente ativo.';
    end if;
end;
$$;


-- 5.4 definir_meu_pin ----------------------------------------------------------
-- O gerente logado cadastra ou troca o próprio PIN. Zera bloqueio e erros.
-- Decisão: PIN de 4 a 6 dígitos numéricos.
create or replace function public.definir_meu_pin(
    p_empresa_id uuid,
    p_pin        text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_usuario_id uuid;
begin
    select id into v_usuario_id
      from public.usuario_empresa
     where empresa_id = p_empresa_id
       and user_id    = auth.uid()
       and perfil     = 'gerente'
       and ativo;

    if v_usuario_id is null then
        raise exception 'Somente gerente ativo da empresa pode cadastrar PIN.';
    end if;

    if p_pin is null or p_pin !~ '^[0-9]{4,6}$' then
        raise exception 'O PIN deve ter de 4 a 6 números.';
    end if;

    insert into public.usuario_pin (usuario_empresa_id, pin_hash)
    values (v_usuario_id, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)))
    on conflict (usuario_empresa_id) do update
       set pin_hash       = excluded.pin_hash,
           erros_seguidos = 0,
           bloqueado_ate  = null;
end;
$$;


-- 5.5 autorizar_com_pin --------------------------------------------------------
-- Fluxo do PDV: operador escolhe o gerente na lista, gerente digita o PIN,
-- operador informa o motivo. Se o PIN confere, grava a autorização.
--
-- IMPORTANTE: PIN errado NÃO gera erro (raise). Ele devolve ok=false.
-- Motivo: um raise desfaria a transação, inclusive a contagem de erros,
-- e o bloqueio de 5 tentativas nunca funcionaria.
--
-- Retorno (jsonb):
--   { "ok": true,  "autorizacao_id": "..." }
--   { "ok": false, "mensagem": "PIN incorreto. Restam 3 tentativas." }
--
-- Decisão: gerente pode autorizar a própria ação (solicitante = gerente),
-- desde que digite o PIN e informe o motivo.
create or replace function public.autorizar_com_pin(
    p_gerente_id      uuid,      -- usuario_empresa.id do gerente escolhido na lista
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
    c_max_erros     constant smallint := 5;
    c_bloqueio      constant interval := interval '15 minutes';
    v_gerente       public.usuario_empresa%rowtype;
    v_solicitante   uuid;
    v_pin           public.usuario_pin%rowtype;
    v_autorizacao   uuid;
begin
    -- Validações de entrada (aqui raise é ok: nada foi gravado ainda)
    if p_motivo is null or length(trim(p_motivo)) < 3 then
        raise exception 'Informe o motivo da autorização.';
    end if;

    select * into v_gerente
      from public.usuario_empresa
     where id = p_gerente_id
       and perfil = 'gerente'
       and ativo;

    if not found then
        raise exception 'Gerente não encontrado ou inativo.';
    end if;

    select id into v_solicitante
      from public.usuario_empresa
     where user_id    = auth.uid()
       and empresa_id = v_gerente.empresa_id
       and ativo;

    if v_solicitante is null then
        raise exception 'Você não tem acesso a esta empresa.';
    end if;

    -- Trava a linha do PIN: duas tentativas simultâneas não furam o contador.
    select * into v_pin
      from public.usuario_pin
     where usuario_empresa_id = p_gerente_id
       for update;

    if not found then
        return jsonb_build_object('ok', false,
            'mensagem', 'Este gerente ainda não cadastrou PIN.');
    end if;

    if v_pin.bloqueado_ate is not null and v_pin.bloqueado_ate > now() then
        return jsonb_build_object('ok', false,
            'mensagem', format('PIN bloqueado por excesso de erros. Tente novamente às %s.',
                               to_char(v_pin.bloqueado_ate at time zone 'America/Sao_Paulo', 'HH24:MI')));
    end if;

    -- PIN errado: soma erro; no 5º, bloqueia por 15 min e zera o contador.
    if p_pin is null or v_pin.pin_hash <> extensions.crypt(p_pin, v_pin.pin_hash) then
        if v_pin.erros_seguidos + 1 >= c_max_erros then
            update public.usuario_pin
               set erros_seguidos = 0,
                   bloqueado_ate  = now() + c_bloqueio
             where usuario_empresa_id = p_gerente_id;

            return jsonb_build_object('ok', false,
                'mensagem', 'PIN incorreto. PIN bloqueado por 15 minutos.');
        end if;

        update public.usuario_pin
           set erros_seguidos = erros_seguidos + 1
         where usuario_empresa_id = p_gerente_id;

        return jsonb_build_object('ok', false,
            'mensagem', format('PIN incorreto. Restam %s tentativas.',
                               c_max_erros - (v_pin.erros_seguidos + 1)));
    end if;

    -- PIN certo: zera contador e grava a autorização.
    update public.usuario_pin
       set erros_seguidos = 0,
           bloqueado_ate  = null
     where usuario_empresa_id = p_gerente_id
       and (erros_seguidos <> 0 or bloqueado_ate is not null);

    insert into public.autorizacao
        (empresa_id, solicitante_id, gerente_id, acao, documento_tipo, documento_id, motivo)
    values
        (v_gerente.empresa_id, v_solicitante, p_gerente_id, p_acao,
         p_documento_tipo, p_documento_id, trim(p_motivo))
    returning id into v_autorizacao;

    return jsonb_build_object('ok', true, 'autorizacao_id', v_autorizacao);
end;
$$;


-- 5.6 Permissões de execução ---------------------------------------------------
-- Por padrão o Postgres libera EXECUTE para todos. Fechamos e liberamos só
-- para usuário logado. Funções de trigger não precisam de grant.
revoke execute on function public.empresas_do_usuario()                                         from public, anon;
revoke execute on function public.eh_gerente(uuid)                                              from public, anon;
revoke execute on function public.adicionar_usuario(uuid, text, text, text, numeric)            from public, anon;
revoke execute on function public.alterar_usuario(uuid, text, text, numeric, boolean)           from public, anon;
revoke execute on function public.definir_meu_pin(uuid, text)                                   from public, anon;
revoke execute on function public.autorizar_com_pin(uuid, text, text, text, text, uuid)         from public, anon;

grant execute on function public.empresas_do_usuario()                                          to authenticated;
grant execute on function public.eh_gerente(uuid)                                               to authenticated;
grant execute on function public.adicionar_usuario(uuid, text, text, text, numeric)             to authenticated;
grant execute on function public.alterar_usuario(uuid, text, text, numeric, boolean)            to authenticated;
grant execute on function public.definir_meu_pin(uuid, text)                                    to authenticated;
grant execute on function public.autorizar_com_pin(uuid, text, text, text, text, uuid)          to authenticated;

revoke execute on function public.trg_auditoria_insercao()  from public, anon, authenticated;
revoke execute on function public.trg_auditoria_alteracao() from public, anon, authenticated;

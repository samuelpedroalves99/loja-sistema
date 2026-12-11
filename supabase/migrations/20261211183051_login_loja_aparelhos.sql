-- =============================================================================
-- Migration 5b — Admin master, login da loja, aparelhos liberados e acessos
-- -----------------------------------------------------------------------------
-- Decisões do Samuel (2026-12-11):
--   * ADMIN MASTER: o e-mail do Samuel entra em qualquer loja com poderes de
--     gerente. Cada loja ganha uma linha de usuario_empresa com eh_admin = true
--     (registrada como "admin", fora da Equipe e da lista de gerentes do PIN).
--   * LOGIN DA LOJA: cada loja tem um usuário (ex.: shopbe) + senha. Por baixo é
--     um login do Supabase com e-mail <usuario>@lojas.selling.app, criado pelo
--     admin (painel do Supabase) e ligado à loja por definir_login_loja().
--   * APARELHO LIBERADO: o login da loja só enxerga dados num aparelho liberado
--     por um gerente (nome + PIN no próprio aparelho). O aparelho guarda um
--     token (só o hash fica aqui). Cada sessão de login fica presa ao aparelho
--     (aparelho_sessao, pela session_id do JWT).
--   * AMBIENTE: no aparelho escolhe-se Gestão (gerente + PIN de 6 dígitos;
--     tranca após 10 min parada) ou Caixa (vendedora pelo código).
--   * TRAVAS: tentativas erradas (PIN, código) ficam no registro de acessos;
--     10 erros em 15 min travam o aparelho/sessão por 15 min.
--   * TROCAR A SENHA DA LOJA (gerente com PIN): derruba todas as outras sessões
--     do login da loja na hora. Trocar a senha fora do sistema é bloqueado.
--   * O computador-caixa com login anônimo (3b/3d) acaba: caixa passa a ser um
--     APARELHO liberado ligado a um caixa (terminal.aparelho_id).
--   * PIN novo: 6 dígitos.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Admin master
-- -----------------------------------------------------------------------------
create table public.administrador (
    user_id    uuid        primary key references auth.users(id),
    criado_em  timestamptz not null default now()
);
alter table public.administrador enable row level security;   -- sem política: app não lê
comment on table public.administrador is 'Admin master da plataforma (Samuel). Só funções do banco leem.';

alter table public.usuario_empresa add column eh_admin boolean not null default false;
comment on column public.usuario_empresa.eh_admin is 'Linha do admin master nesta loja (não aparece na Equipe nem na lista de gerentes).';

create or replace function public.sou_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (select 1 from public.administrador where user_id = auth.uid());
$$;

-- Só pelo SQL Editor: torna um login (por e-mail) admin master.
create or replace function public.tornar_admin(p_email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_user uuid;
begin
    select id into v_user from auth.users where lower(email) = lower(trim(p_email));
    if v_user is null then
        raise exception 'Login % não existe.', p_email;
    end if;
    insert into public.administrador (user_id) values (v_user) on conflict do nothing;
    update public.usuario_empresa set eh_admin = true, perfil = 'gerente', desconto_max_pct = 100
     where user_id = v_user;
end;
$$;

-- O admin chama ao entrar: garante a linha dele em todas as lojas ativas.
create or replace function public.admin_sincronizar()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
    v_nome text;
    v_n    integer;
begin
    if not public.sou_admin() then
        return 0;
    end if;
    select coalesce(max(nome), 'Admin') into v_nome from public.usuario_empresa where user_id = auth.uid();

    insert into public.usuario_empresa (empresa_id, user_id, nome, perfil, desconto_max_pct, eh_admin)
    select e.id, auth.uid(), v_nome, 'gerente', 100, true
      from public.empresa e
     where e.ativo
       and not exists (select 1 from public.usuario_empresa ue where ue.empresa_id = e.id and ue.user_id = auth.uid());
    get diagnostics v_n = row_count;

    update public.usuario_empresa set ativo = true, eh_admin = true, perfil = 'gerente'
     where user_id = auth.uid() and (not ativo or not eh_admin);
    return v_n;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Login da loja
-- -----------------------------------------------------------------------------
alter table public.empresa
    add column login_usuario  text unique check (login_usuario ~ '^[a-z0-9]{3,20}$'),
    add column login_user_id  uuid unique references auth.users(id);
comment on column public.empresa.login_usuario is 'Usuário do login da loja (ex.: shopbe). E-mail técnico: <usuario>@lojas.selling.app';

create or replace function public.email_da_loja(p_usuario text)
returns text
language sql
immutable
as $$ select lower(trim(p_usuario)) || '@lojas.selling.app' $$;

-- Admin (ou SQL Editor): liga a loja ao login criado no painel do Supabase.
create or replace function public.definir_login_loja(p_empresa_id uuid, p_usuario text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_user uuid;
    v_u    text := lower(trim(p_usuario));
begin
    if auth.uid() is not null and not public.sou_admin() then
        raise exception 'Somente o administrador define o login da loja.';
    end if;
    if v_u !~ '^[a-z0-9]{3,20}$' then
        raise exception 'Usuário da loja: de 3 a 20 letras minúsculas ou números, sem espaço.';
    end if;
    select id into v_user from auth.users where lower(email) = public.email_da_loja(v_u);
    if v_user is null then
        raise exception 'Crie antes, no painel do Supabase, o login % (Authentication → Add user, com Auto Confirm).',
            public.email_da_loja(v_u);
    end if;
    if exists (select 1 from public.usuario_empresa where user_id = v_user) then
        raise exception 'Este login é de uma pessoa, não pode ser login de loja.';
    end if;
    update public.empresa set login_usuario = v_u, login_user_id = v_user where id = p_empresa_id;
    if not found then
        raise exception 'Loja não encontrada.';
    end if;
end;
$$;

-- Loja do login atual (quando é o login da loja).
create or replace function public.loja_do_login()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
    select id from public.empresa where login_user_id = auth.uid() and ativo;
$$;

-- -----------------------------------------------------------------------------
-- 3. Aparelhos, sessões presas ao aparelho e registro de acessos
-- -----------------------------------------------------------------------------
create table public.aparelho (
    id              uuid        primary key default gen_random_uuid(),
    empresa_id      uuid        not null references public.empresa(id),
    nome            text        not null check (length(trim(nome)) between 2 and 40),
    token_hash      text        not null unique,
    ativo           boolean     not null default true,
    liberado_por    uuid        not null references public.usuario_empresa(id),
    ultimo_uso      timestamptz,
    desligado_em    timestamptz,
    desligado_por   uuid        references public.usuario_empresa(id),
    criado_em       timestamptz not null default now(),
    criado_por      uuid        references auth.users(id),
    unique (empresa_id, id)
);
create index aparelho_empresa_idx on public.aparelho (empresa_id);
comment on table public.aparelho is 'Aparelho (PC/celular/tablet) liberado por gerente para usar o login da loja.';

create table public.aparelho_sessao (
    session_id    uuid        primary key,                    -- session_id do JWT (auth.sessions)
    user_id       uuid        not null references auth.users(id),
    empresa_id    uuid        not null references public.empresa(id),
    aparelho_id   uuid        not null references public.aparelho(id),
    modo          text        check (modo in ('gestao', 'caixa')),
    gerente_id    uuid        references public.usuario_empresa(id),
    gestao_ate    timestamptz,
    conectado_em  timestamptz not null default now()
);
create index aparelho_sessao_aparelho_idx on public.aparelho_sessao (aparelho_id);
alter table public.aparelho_sessao enable row level security;   -- sem política: só funções
comment on table public.aparelho_sessao is 'Cada sessão do login da loja presa a um aparelho, com o ambiente escolhido (Gestão/Caixa).';

create table public.acesso_registro (
    id           uuid        primary key default gen_random_uuid(),
    empresa_id   uuid        not null references public.empresa(id),
    aparelho_id  uuid        references public.aparelho(id),
    session_id   uuid,
    tipo         text        not null check (tipo in (
                                 'conectou', 'liberar_aparelho', 'gestao', 'caixa', 'codigo_vendedor',
                                 'desligar_aparelho', 'senha_loja', 'sessao_trancada')),
    ok           boolean     not null,
    usuario_id   uuid        references public.usuario_empresa(id),
    detalhe      text,
    criado_em    timestamptz not null default now()
);
create index acesso_registro_empresa_idx on public.acesso_registro (empresa_id, criado_em desc);
create index acesso_registro_erros_idx   on public.acesso_registro (session_id, criado_em) where not ok;
comment on table public.acesso_registro is 'Registro de acessos e tentativas (certas e erradas). Gerente lê; só funções gravam.';

alter table public.aparelho        enable row level security;
alter table public.acesso_registro enable row level security;
create policy aparelho_select on public.aparelho for select to authenticated
    using (public.eh_gerente(empresa_id));
create policy acesso_registro_select on public.acesso_registro for select to authenticated
    using (public.eh_gerente(empresa_id));
revoke all on public.aparelho, public.aparelho_sessao, public.acesso_registro, public.administrador from anon, authenticated;
grant select (id, empresa_id, nome, ativo, liberado_por, ultimo_uso, desligado_em, desligado_por, criado_em, criado_por)
    on public.aparelho to authenticated;
grant select on public.acesso_registro to authenticated;

-- session_id do JWT atual
create or replace function public.sessao_jwt()
returns uuid
language sql
stable
as $$ select nullif(auth.jwt() ->> 'session_id', '')::uuid $$;

-- Sessão do login da loja neste aparelho (linha vazia se não for o caso).
-- Exige: sessão ainda existe no Supabase (trocar senha/desligar derruba), aparelho e loja ativos.
create or replace function public.aparelho_sessao_atual()
returns public.aparelho_sessao
language sql
stable
security definer
set search_path = public
as $$
    select s.*
      from public.aparelho_sessao s
      join public.aparelho a on a.id = s.aparelho_id and a.ativo
      join public.empresa  e on e.id = s.empresa_id  and e.ativo and e.login_user_id = s.user_id
     where s.session_id = public.sessao_jwt()
       and s.user_id    = auth.uid()
       and exists (select 1 from auth.sessions x where x.id = s.session_id and x.user_id = s.user_id)
     limit 1;
$$;

create or replace function public.registrar_acesso(
    p_empresa_id uuid, p_aparelho_id uuid, p_tipo text, p_ok boolean,
    p_usuario_id uuid default null, p_detalhe text default null)
returns void
language sql
security definer
set search_path = public
as $$
    insert into public.acesso_registro (empresa_id, aparelho_id, session_id, tipo, ok, usuario_id, detalhe)
    values (p_empresa_id, p_aparelho_id, public.sessao_jwt(), p_tipo, p_ok, p_usuario_id, p_detalhe);
$$;

-- Trava contra chute: 10 erros em 15 min nesta sessão ou neste aparelho.
create or replace function public.acesso_travado(p_aparelho_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select count(*) >= 10
      from public.acesso_registro r
     where not r.ok
       and r.criado_em > now() - interval '15 minutes'
       and (r.session_id = public.sessao_jwt() or (p_aparelho_id is not null and r.aparelho_id = p_aparelho_id));
$$;

-- Confere o PIN de um gerente (conta erros e bloqueia como no caixa). Nunca dá raise
-- por PIN errado (o rollback apagaria a contagem).
create or replace function public.pin_confere(p_gerente_id uuid, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_max      smallint;
    v_bloqueio interval;
    v_pin      public.usuario_pin%rowtype;
    v_emp      uuid;
begin
    select empresa_id into v_emp from public.usuario_empresa
     where id = p_gerente_id and perfil = 'gerente' and ativo and not eh_admin;
    if v_emp is null then
        return jsonb_build_object('ok', false, 'mensagem', 'Gerente não encontrado.');
    end if;
    select pin_max_erros, make_interval(mins => pin_bloqueio_min) into v_max, v_bloqueio
      from public.empresa where id = v_emp;

    select * into v_pin from public.usuario_pin where usuario_empresa_id = p_gerente_id for update;
    if not found then
        return jsonb_build_object('ok', false, 'mensagem', 'Este gerente ainda não tem PIN.');
    end if;
    if v_pin.bloqueado_ate is not null and v_pin.bloqueado_ate > now() then
        return jsonb_build_object('ok', false,
            'mensagem', format('PIN bloqueado por excesso de erros. Tente novamente às %s.',
                               to_char(v_pin.bloqueado_ate at time zone 'America/Sao_Paulo', 'HH24:MI')));
    end if;
    if p_pin is null or v_pin.pin_hash <> extensions.crypt(p_pin, v_pin.pin_hash) then
        if v_pin.erros_seguidos + 1 >= v_max then
            update public.usuario_pin set erros_seguidos = 0, bloqueado_ate = now() + v_bloqueio
             where usuario_empresa_id = p_gerente_id;
            return jsonb_build_object('ok', false,
                'mensagem', format('PIN incorreto. PIN bloqueado por %s minutos.', extract(epoch from v_bloqueio)::int / 60));
        end if;
        update public.usuario_pin set erros_seguidos = erros_seguidos + 1 where usuario_empresa_id = p_gerente_id;
        return jsonb_build_object('ok', false,
            'mensagem', format('PIN incorreto. Restam %s tentativas.', v_max - (v_pin.erros_seguidos + 1)));
    end if;
    update public.usuario_pin set erros_seguidos = 0, bloqueado_ate = null
     where usuario_empresa_id = p_gerente_id and (erros_seguidos <> 0 or bloqueado_ate is not null);
    return jsonb_build_object('ok', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Caixa passa a ser um aparelho liberado (fim do login anônimo)
-- -----------------------------------------------------------------------------
alter table public.terminal alter column user_id drop not null;
alter table public.terminal add column aparelho_id uuid references public.aparelho(id);
drop index if exists public.terminal_user_ativo_idx;
create unique index terminal_aparelho_ativo_idx on public.terminal (aparelho_id) where ativo;

-- computadores-caixa antigos (login anônimo) deixam de valer
update public.terminal
   set ativo = false, desativado_em = now(), operador_id = null, operador_desde = null
 where ativo and aparelho_id is null;

drop function if exists public.preparar_terminal(uuid);
drop function if exists public.ativar_terminal(text);

create or replace function public.terminal_atual()
returns public.terminal
language sql
stable
security definer
set search_path = public
as $$
    select t.*
      from public.terminal t
      join public.aparelho_sessao_atual() s on s.aparelho_id = t.aparelho_id and s.modo = 'caixa'
     where t.ativo
     limit 1;
$$;

create or replace function public.sair_operador()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    update public.terminal set operador_id = null, operador_desde = null
     where id = (public.terminal_atual()).id;
end;
$$;

-- Gerente liga um aparelho liberado a um caixa ("este aparelho é o Caixa 1").
create or replace function public.vincular_caixa(p_caixa_id uuid, p_aparelho_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_cx public.caixa%rowtype;
    v_ap public.aparelho%rowtype;
    v_eu uuid;
begin
    select * into v_cx from public.caixa where id = p_caixa_id;
    if not found or not public.eh_gerente(v_cx.empresa_id) then
        raise exception 'Somente gerente da loja liga um aparelho ao caixa.';
    end if;
    select * into v_ap from public.aparelho where id = p_aparelho_id and empresa_id = v_cx.empresa_id and ativo;
    if not found then
        raise exception 'Aparelho não encontrado ou desligado.';
    end if;
    if not v_cx.ativo then
        raise exception 'O caixa % está inativo.', v_cx.nome;
    end if;
    v_eu := public.usuario_atual(v_cx.empresa_id);

    update public.terminal
       set ativo = false, desativado_em = now(), desativado_por = v_eu, operador_id = null, operador_desde = null
     where (caixa_id = p_caixa_id or aparelho_id = p_aparelho_id) and ativo;
    insert into public.terminal (empresa_id, caixa_id, aparelho_id, ativado_por)
    values (v_cx.empresa_id, p_caixa_id, p_aparelho_id, v_eu);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Identidade: empresas, gerente, usuário atual
-- -----------------------------------------------------------------------------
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
       and ue.ativo
    union
    select s.empresa_id from public.aparelho_sessao_atual() s where s.empresa_id is not null;
$$;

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
    ) or exists (
        select 1
          from public.aparelho_sessao_atual() s
          join public.usuario_empresa ue on ue.id = s.gerente_id and ue.ativo and ue.perfil = 'gerente'
         where s.empresa_id = p_empresa_id
           and s.modo       = 'gestao'
           and s.gestao_ate > now()
    );
$$;

create or replace function public.usuario_atual(p_empresa_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_s    public.aparelho_sessao;
    v_term public.terminal;
    v_id   uuid;
begin
    v_s := public.aparelho_sessao_atual();

    if v_s.session_id is not null then
        if v_s.empresa_id <> p_empresa_id then
            raise exception 'Este aparelho é de outra loja.';
        end if;
        if v_s.modo = 'gestao' then
            if v_s.gestao_ate is null or v_s.gestao_ate <= now() then
                raise exception 'A Gestão trancou por falta de uso. Entre de novo com o PIN.' using hint = 'gestao_trancada';
            end if;
            select id into v_id from public.usuario_empresa where id = v_s.gerente_id and ativo and perfil = 'gerente';
            if v_id is null then
                raise exception 'Gerente inativo.';
            end if;
            return v_id;
        end if;
        if v_s.modo = 'caixa' then
            v_term := public.terminal_atual();
            if v_term.id is null then
                raise exception 'Este aparelho não está ligado a um caixa.';
            end if;
            select ue.id into v_id from public.usuario_empresa ue where ue.id = v_term.operador_id and ue.ativo;
            if v_id is null then
                raise exception 'Entre com seu código de vendedor.' using hint = 'operador_obrigatorio';
            end if;
            return v_id;
        end if;
        raise exception 'Escolha Gestão ou Caixa neste aparelho.' using hint = 'ambiente_obrigatorio';
    end if;

    if public.loja_do_login() is not null then
        raise exception 'Aparelho não liberado.' using hint = 'aparelho_nao_liberado';
    end if;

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

-- -----------------------------------------------------------------------------
-- 6. RPCs do login da loja
-- -----------------------------------------------------------------------------
-- Estado da loja neste aparelho. Com token válido, prende a sessão ao aparelho.
create or replace function public.loja_estado(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_emp   public.empresa%rowtype;
    v_ap    public.aparelho%rowtype;
    v_sid   uuid := public.sessao_jwt();
    v_s     public.aparelho_sessao%rowtype;
    v_term  public.terminal%rowtype;
begin
    select * into v_emp from public.empresa where login_user_id = auth.uid() and ativo;
    if not found then
        raise exception 'Este login não é de uma loja.';
    end if;
    if v_sid is null or not exists (select 1 from auth.sessions where id = v_sid and user_id = auth.uid()) then
        raise exception 'Sessão inválida. Entre de novo.' using hint = 'sessao_invalida';
    end if;

    select * into v_ap from public.aparelho
     where empresa_id = v_emp.id and ativo
       and token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');

    if not found then
        delete from public.aparelho_sessao where session_id = v_sid;
        return jsonb_build_object(
            'liberado', false,
            'empresa_id', v_emp.id,
            'empresa_nome', v_emp.nome,
            'travado', public.acesso_travado(null),
            'gerentes', coalesce((select jsonb_agg(jsonb_build_object('id', ue.id, 'nome', ue.nome) order by ue.nome)
                                    from public.usuario_empresa ue
                                   where ue.empresa_id = v_emp.id and ue.perfil = 'gerente' and ue.ativo and not ue.eh_admin
                                     and exists (select 1 from public.usuario_pin p where p.usuario_empresa_id = ue.id)), '[]'::jsonb));
    end if;

    select * into v_s from public.aparelho_sessao where session_id = v_sid;
    if not found or v_s.aparelho_id <> v_ap.id then
        delete from public.aparelho_sessao where session_id = v_sid;
        insert into public.aparelho_sessao (session_id, user_id, empresa_id, aparelho_id)
        values (v_sid, auth.uid(), v_emp.id, v_ap.id)
        returning * into v_s;
        perform public.registrar_acesso(v_emp.id, v_ap.id, 'conectou', true);
    end if;
    update public.aparelho set ultimo_uso = now() where id = v_ap.id;

    select * into v_term from public.terminal where aparelho_id = v_ap.id and ativo;

    return jsonb_build_object(
        'liberado', true,
        'empresa_id', v_emp.id,
        'empresa_nome', v_emp.nome,
        'aparelho_id', v_ap.id,
        'aparelho_nome', v_ap.nome,
        'modo', v_s.modo,
        'gestao_ate', case when v_s.modo = 'gestao' then v_s.gestao_ate end,
        'gerente', (select jsonb_build_object('id', ue.id, 'nome', ue.nome) from public.usuario_empresa ue
                     where ue.id = v_s.gerente_id and v_s.modo = 'gestao'),
        'caixa', case when v_term.id is null then null
                      else (select jsonb_build_object('caixa_id', c.id, 'caixa_nome', c.nome) from public.caixa c where c.id = v_term.caixa_id) end,
        'travado', public.acesso_travado(v_ap.id),
        'gerentes', coalesce((select jsonb_agg(jsonb_build_object('id', ue.id, 'nome', ue.nome) order by ue.nome)
                                from public.usuario_empresa ue
                               where ue.empresa_id = v_emp.id and ue.perfil = 'gerente' and ue.ativo and not ue.eh_admin
                                 and exists (select 1 from public.usuario_pin p where p.usuario_empresa_id = ue.id)), '[]'::jsonb));
end;
$$;

-- Gerente libera ESTE aparelho com o PIN. Devolve o token (guardado só no aparelho).
create or replace function public.liberar_aparelho(p_nome text, p_gerente_id uuid, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_emp    uuid := public.loja_do_login();
    v_sid    uuid := public.sessao_jwt();
    v_res    jsonb;
    v_token  text := encode(extensions.gen_random_bytes(32), 'hex');
    v_ap     uuid;
begin
    if v_emp is null then
        raise exception 'Entre primeiro com o login da loja.';
    end if;
    if v_sid is null or not exists (select 1 from auth.sessions where id = v_sid and user_id = auth.uid()) then
        raise exception 'Sessão inválida. Entre de novo.' using hint = 'sessao_invalida';
    end if;
    if p_nome is null or length(trim(p_nome)) < 2 then
        raise exception 'Dê um nome ao aparelho (ex.: Caixa da frente, Celular da Ana).';
    end if;
    if public.acesso_travado(null) then
        return jsonb_build_object('ok', false, 'mensagem', 'Muitas tentativas erradas. Aguarde 15 minutos.');
    end if;
    if not exists (select 1 from public.usuario_empresa where id = p_gerente_id and empresa_id = v_emp) then
        return jsonb_build_object('ok', false, 'mensagem', 'Gerente não encontrado.');
    end if;

    v_res := public.pin_confere(p_gerente_id, p_pin);
    if not (v_res->>'ok')::boolean then
        perform public.registrar_acesso(v_emp, null, 'liberar_aparelho', false, p_gerente_id, trim(p_nome));
        return v_res;
    end if;

    insert into public.aparelho (empresa_id, nome, token_hash, liberado_por)
    values (v_emp, trim(p_nome), encode(extensions.digest(v_token, 'sha256'), 'hex'), p_gerente_id)
    returning id into v_ap;

    delete from public.aparelho_sessao where session_id = v_sid;
    insert into public.aparelho_sessao (session_id, user_id, empresa_id, aparelho_id)
    values (v_sid, auth.uid(), v_emp, v_ap);
    perform public.registrar_acesso(v_emp, v_ap, 'liberar_aparelho', true, p_gerente_id, trim(p_nome));

    return jsonb_build_object('ok', true, 'token', v_token, 'aparelho_id', v_ap);
end;
$$;

-- Entrar na Gestão neste aparelho: gerente + PIN. Vale 10 min sem uso.
create or replace function public.entrar_gestao(p_gerente_id uuid, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_s   public.aparelho_sessao;
    v_res jsonb;
begin
    v_s := public.aparelho_sessao_atual();
    if v_s.session_id is null then
        raise exception 'Aparelho não liberado.' using hint = 'aparelho_nao_liberado';
    end if;
    if public.acesso_travado(v_s.aparelho_id) then
        return jsonb_build_object('ok', false, 'mensagem', 'Muitas tentativas erradas neste aparelho. Aguarde 15 minutos.');
    end if;
    if not exists (select 1 from public.usuario_empresa where id = p_gerente_id and empresa_id = v_s.empresa_id) then
        return jsonb_build_object('ok', false, 'mensagem', 'Gerente não encontrado.');
    end if;

    v_res := public.pin_confere(p_gerente_id, p_pin);
    perform public.registrar_acesso(v_s.empresa_id, v_s.aparelho_id, 'gestao', (v_res->>'ok')::boolean, p_gerente_id);
    if not (v_res->>'ok')::boolean then
        return v_res;
    end if;

    update public.aparelho_sessao
       set modo = 'gestao', gerente_id = p_gerente_id, gestao_ate = now() + interval '10 minutes'
     where session_id = v_s.session_id;
    return jsonb_build_object('ok', true, 'gestao_ate', now() + interval '10 minutes');
end;
$$;

-- A tela chama enquanto a pessoa usa a Gestão: empurra o prazo de 10 min.
create or replace function public.manter_gestao()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_s public.aparelho_sessao;
begin
    v_s := public.aparelho_sessao_atual();
    if v_s.session_id is null or v_s.modo is distinct from 'gestao' then
        return jsonb_build_object('ok', false);
    end if;
    if v_s.gestao_ate <= now() then
        update public.aparelho_sessao set modo = null, gerente_id = null, gestao_ate = null where session_id = v_s.session_id;
        perform public.registrar_acesso(v_s.empresa_id, v_s.aparelho_id, 'sessao_trancada', true, v_s.gerente_id);
        return jsonb_build_object('ok', false, 'trancou', true);
    end if;
    update public.aparelho_sessao set gestao_ate = now() + interval '10 minutes' where session_id = v_s.session_id;
    return jsonb_build_object('ok', true, 'gestao_ate', now() + interval '10 minutes');
end;
$$;

-- Escolher o Caixa neste aparelho (ele precisa estar ligado a um caixa).
create or replace function public.entrar_caixa()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_s public.aparelho_sessao;
begin
    v_s := public.aparelho_sessao_atual();
    if v_s.session_id is null then
        raise exception 'Aparelho não liberado.' using hint = 'aparelho_nao_liberado';
    end if;
    if not exists (select 1 from public.terminal where aparelho_id = v_s.aparelho_id and ativo) then
        raise exception 'Este aparelho ainda não é um caixa. Na Gestão, em Caixas e aparelhos, ligue-o a um caixa.';
    end if;
    update public.aparelho_sessao set modo = 'caixa', gerente_id = null, gestao_ate = null where session_id = v_s.session_id;
    perform public.registrar_acesso(v_s.empresa_id, v_s.aparelho_id, 'caixa', true);
    return public.meu_terminal();
end;
$$;

-- Sair do ambiente (volta para a escolha Gestão/Caixa).
create or replace function public.sair_ambiente()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_s public.aparelho_sessao;
begin
    v_s := public.aparelho_sessao_atual();
    if v_s.session_id is not null then
        update public.aparelho_sessao set modo = null, gerente_id = null, gestao_ate = null where session_id = v_s.session_id;
    end if;
end;
$$;

-- Gerente desliga um aparelho: perde o acesso na hora e deixa de ser caixa.
create or replace function public.desligar_aparelho(p_aparelho_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ap public.aparelho%rowtype;
    v_eu uuid;
begin
    select * into v_ap from public.aparelho where id = p_aparelho_id;
    if not found or not public.eh_gerente(v_ap.empresa_id) then
        raise exception 'Somente gerente da loja desliga aparelhos.';
    end if;
    v_eu := public.usuario_atual(v_ap.empresa_id);
    if (public.aparelho_sessao_atual()).aparelho_id = p_aparelho_id then
        raise exception 'Você está usando este aparelho. Desligue-o a partir de outro.';
    end if;
    update public.aparelho set ativo = false, desligado_em = now(), desligado_por = v_eu where id = p_aparelho_id and ativo;
    delete from public.aparelho_sessao where aparelho_id = p_aparelho_id;
    update public.terminal
       set ativo = false, desativado_em = now(), desativado_por = v_eu, operador_id = null, operador_desde = null
     where aparelho_id = p_aparelho_id and ativo;
    perform public.registrar_acesso(v_ap.empresa_id, p_aparelho_id, 'desligar_aparelho', true, v_eu, v_ap.nome);
end;
$$;

create or replace function public.renomear_aparelho(p_aparelho_id uuid, p_nome text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_emp uuid;
begin
    select empresa_id into v_emp from public.aparelho where id = p_aparelho_id;
    if v_emp is null or not public.eh_gerente(v_emp) then
        raise exception 'Somente gerente da loja renomeia aparelhos.';
    end if;
    if p_nome is null or length(trim(p_nome)) < 2 then
        raise exception 'Nome do aparelho muito curto.';
    end if;
    update public.aparelho set nome = trim(p_nome) where id = p_aparelho_id;
end;
$$;

-- Trocar a senha da loja: gerente com PIN (admin sem PIN). Derruba as outras sessões.
create or replace function public.trocar_senha_loja(p_empresa_id uuid, p_pin text, p_nova_senha text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_emp public.empresa%rowtype;
    v_eu  uuid;
    v_res jsonb;
    v_ap  uuid := (public.aparelho_sessao_atual()).aparelho_id;
    v_n   integer;
begin
    select * into v_emp from public.empresa where id = p_empresa_id;
    if not found or not public.eh_gerente(p_empresa_id) then
        raise exception 'Somente gerente da loja troca a senha da loja.';
    end if;
    if v_emp.login_user_id is null then
        raise exception 'Esta loja ainda não tem login. Fale com o administrador.';
    end if;
    if p_nova_senha is null or length(p_nova_senha) < 8 or p_nova_senha !~ '[A-Za-z]' or p_nova_senha !~ '[0-9]' then
        raise exception 'A senha da loja precisa ter pelo menos 8 caracteres, com letras e números.';
    end if;
    v_eu := public.usuario_atual(p_empresa_id);

    if not public.sou_admin() then
        v_res := public.pin_confere(v_eu, p_pin);
        if not (v_res->>'ok')::boolean then
            perform public.registrar_acesso(p_empresa_id, v_ap, 'senha_loja', false, v_eu);
            return v_res;
        end if;
    end if;

    perform set_config('selling.troca_senha', '1', true);
    update auth.users
       set encrypted_password = extensions.crypt(p_nova_senha, extensions.gen_salt('bf', 10)),
           updated_at = now()
     where id = v_emp.login_user_id;
    perform set_config('selling.troca_senha', '', true);

    -- derruba todas as outras sessões do login da loja (aparelhos pedem a senha nova)
    delete from public.aparelho_sessao
     where user_id = v_emp.login_user_id and session_id is distinct from public.sessao_jwt();
    delete from auth.sessions
     where user_id = v_emp.login_user_id and id is distinct from public.sessao_jwt();
    get diagnostics v_n = row_count;

    perform public.registrar_acesso(p_empresa_id, v_ap, 'senha_loja', true, v_eu, format('%s sessão(ões) desconectada(s)', v_n));
    return jsonb_build_object('ok', true, 'desconectados', v_n);
end;
$$;

-- Ninguém troca a senha/e-mail do login da loja por fora (API do Supabase direto).
create or replace function public.trg_protege_login_loja()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if (new.encrypted_password is distinct from old.encrypted_password or new.email is distinct from old.email)
       and exists (select 1 from public.empresa where login_user_id = old.id)
       and coalesce(current_setting('selling.troca_senha', true), '') <> '1' then
        raise exception 'A senha da loja só pode ser trocada na Gestão, com o PIN do gerente.';
    end if;
    return new;
end;
$$;
create trigger protege_login_loja before update on auth.users
    for each row execute function public.trg_protege_login_loja();

-- -----------------------------------------------------------------------------
-- 7. Vendedora: trava contra chute de código
-- -----------------------------------------------------------------------------
create or replace function public.identificar_vendedor(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_term public.terminal;
    v_ue   public.usuario_empresa%rowtype;
begin
    v_term := public.terminal_atual();
    if v_term.id is null then
        raise exception 'Só no aparelho do caixa.';
    end if;
    if public.acesso_travado(v_term.aparelho_id) then
        return jsonb_build_object('ok', false, 'mensagem', 'Muitas tentativas erradas neste aparelho. Aguarde 15 minutos ou chame o gerente.');
    end if;

    select * into v_ue from public.usuario_empresa
     where empresa_id = v_term.empresa_id and codigo_vendedor = trim(p_codigo) and ativo;
    if not found then
        perform public.registrar_acesso(v_term.empresa_id, v_term.aparelho_id, 'codigo_vendedor', false, null,
                                        'código ' || left(coalesce(trim(p_codigo), ''), 4));
        return jsonb_build_object('ok', false, 'mensagem', 'Código não encontrado.');
    end if;

    update public.terminal set operador_id = v_ue.id, operador_desde = now() where id = v_term.id;
    return jsonb_build_object('ok', true, 'id', v_ue.id, 'nome', v_ue.nome, 'perfil', v_ue.perfil,
                              'desconto_max_pct', v_ue.desconto_max_pct);
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Gerente sem e-mail (entra pelo login da loja + PIN) e PIN de 6 dígitos
-- -----------------------------------------------------------------------------
create or replace function public.cadastrar_gerente(p_empresa_id uuid, p_nome text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_id     uuid;
    v_codigo text;
begin
    if not public.eh_gerente(p_empresa_id) then
        raise exception 'Somente gerente cadastra outro gerente.';
    end if;
    if p_nome is null or length(trim(p_nome)) < 2 then
        raise exception 'Informe o nome.';
    end if;
    if p_pin is null or p_pin !~ '^[0-9]{6}$' then
        raise exception 'O PIN inicial deve ter 6 números.';
    end if;
    v_codigo := public.novo_codigo_vendedor(p_empresa_id);
    insert into public.usuario_empresa (empresa_id, nome, perfil, desconto_max_pct, codigo_vendedor)
    values (p_empresa_id, trim(p_nome), 'gerente', 100, v_codigo)
    returning id into v_id;
    insert into public.usuario_pin (usuario_empresa_id, pin_hash)
    values (v_id, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)));
    return jsonb_build_object('id', v_id, 'codigo', v_codigo);
end;
$$;

-- Meu PIN: vale para o gerente do e-mail e para o da Gestão no aparelho.
create or replace function public.definir_meu_pin(
    p_empresa_id uuid,
    p_pin        text,
    p_pin_atual  text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_usuario_id uuid;
    v_res        jsonb;
begin
    if not public.eh_gerente(p_empresa_id) then
        raise exception 'Somente gerente ativo da empresa pode cadastrar PIN.';
    end if;
    v_usuario_id := public.usuario_atual(p_empresa_id);
    if not exists (select 1 from public.usuario_empresa where id = v_usuario_id and perfil = 'gerente' and ativo) then
        raise exception 'Somente gerente ativo da empresa pode cadastrar PIN.';
    end if;

    if p_pin is null or p_pin !~ '^[0-9]{6}$' then
        raise exception 'O PIN deve ter 6 números.';
    end if;

    if exists (select 1 from public.usuario_pin where usuario_empresa_id = v_usuario_id) then
        if exists (select 1 from public.usuario_empresa where id = v_usuario_id and eh_admin) then
            -- admin não está na lista de gerentes do PIN; confere direto
            if p_pin_atual is null or not exists (select 1 from public.usuario_pin
                                                   where usuario_empresa_id = v_usuario_id
                                                     and pin_hash = extensions.crypt(p_pin_atual, pin_hash)) then
                return jsonb_build_object('ok', false, 'mensagem', 'PIN atual incorreto.');
            end if;
        else
            v_res := public.pin_confere(v_usuario_id, p_pin_atual);
            if not (v_res->>'ok')::boolean then
                return jsonb_build_object('ok', false, 'mensagem', replace(v_res->>'mensagem', 'PIN incorreto', 'PIN atual incorreto'));
            end if;
        end if;
        if p_pin = p_pin_atual then
            raise exception 'O novo PIN precisa ser diferente do atual.';
        end if;
    end if;

    insert into public.usuario_pin (usuario_empresa_id, pin_hash)
    values (v_usuario_id, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)))
    on conflict (usuario_empresa_id) do update
       set pin_hash = excluded.pin_hash, erros_seguidos = 0, bloqueado_ate = null;
    return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.tenho_pin(p_empresa_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
    if not public.eh_gerente(p_empresa_id) then
        return false;
    end if;
    return exists (select 1 from public.usuario_pin where usuario_empresa_id = public.usuario_atual(p_empresa_id));
end;
$$;

-- alterar_usuario: admin fora; "pelo menos um gerente" não conta o admin; ninguém mexe no próprio acesso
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
    v_alvo public.usuario_empresa%rowtype;
begin
    select * into v_alvo from public.usuario_empresa where id = p_usuario_id for update;
    if v_alvo.empresa_id is null or not public.eh_gerente(v_alvo.empresa_id) then
        raise exception 'Somente gerente da empresa pode alterar usuários.';
    end if;
    if v_alvo.eh_admin then
        raise exception 'O acesso do administrador não é alterado por aqui.';
    end if;
    if v_alvo.id = public.usuario_atual(v_alvo.empresa_id) then
        if not p_ativo then
            raise exception 'Você não pode desativar o próprio acesso.';
        end if;
        if p_perfil <> v_alvo.perfil then
            raise exception 'Você não pode mudar o próprio perfil.';
        end if;
    end if;

    update public.usuario_empresa
       set nome             = trim(p_nome),
           perfil           = p_perfil,
           desconto_max_pct = case when p_perfil = 'gerente' then 100 else p_desconto_max_pct end,
           ativo            = p_ativo
     where id = p_usuario_id;

    -- quem sai: derruba a Gestão aberta em algum aparelho
    if not p_ativo or p_perfil <> 'gerente' then
        update public.aparelho_sessao set modo = null, gerente_id = null, gestao_ate = null where gerente_id = p_usuario_id;
    end if;

    -- quem era gerente ativo não pode deixar a loja sem nenhum gerente (o admin não conta)
    if v_alvo.perfil = 'gerente' and v_alvo.ativo and (not p_ativo or p_perfil <> 'gerente')
       and not exists (select 1 from public.usuario_empresa
                        where empresa_id = v_alvo.empresa_id and perfil = 'gerente' and ativo and not eh_admin) then
        raise exception 'A empresa precisa de pelo menos um gerente ativo.';
    end if;
end;
$$;

-- fechar_caixa: limpa a vendedora do aparelho do caixa (antes achava pelo login anônimo)
create or replace function public.fechar_caixa(
    p_sessao_id         uuid,
    p_dinheiro_contado  numeric,
    p_autorizacao_id    uuid default null
)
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
    perform public.validar_caixa_do_terminal(v_ses.caixa_id);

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

    perform public.consumir_autorizacao(p_autorizacao_id, v_ses.empresa_id, 'fechar_caixa', 'caixa_sessao', p_sessao_id);

    v_esperado := public.caixa_dinheiro_esperado(p_sessao_id);

    insert into public.caixa_fechamento (empresa_id, sessao_id, valor_contado, valor_esperado, diferenca)
    values (v_ses.empresa_id, p_sessao_id, round(p_dinheiro_contado, 2), v_esperado,
            round(p_dinheiro_contado, 2) - v_esperado);

    update public.caixa_sessao
       set status = 'fechada', fechada_em = now(), fechada_por = v_usuario
     where id = p_sessao_id;

    -- o aparelho deste caixa fica sem ninguém identificado
    update public.terminal set operador_id = null, operador_desde = null
     where caixa_id = v_ses.caixa_id and ativo;

    return v_ses.numero;
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. Permissões
-- -----------------------------------------------------------------------------
revoke execute on function public.tornar_admin(text)                         from public, anon, authenticated;
revoke execute on function public.registrar_acesso(uuid, uuid, text, boolean, uuid, text) from public, anon, authenticated;
revoke execute on function public.acesso_travado(uuid)                       from public, anon, authenticated;
revoke execute on function public.pin_confere(uuid, text)                    from public, anon, authenticated;
revoke execute on function public.aparelho_sessao_atual()                    from public, anon, authenticated;
revoke execute on function public.trg_protege_login_loja()                   from public, anon, authenticated;
revoke execute on function public.loja_do_login()                            from public, anon, authenticated;

revoke execute on function public.sou_admin()                                from public, anon;
revoke execute on function public.admin_sincronizar()                        from public, anon;
revoke execute on function public.definir_login_loja(uuid, text)             from public, anon;
revoke execute on function public.loja_estado(text)                          from public, anon;
revoke execute on function public.liberar_aparelho(text, uuid, text)         from public, anon;
revoke execute on function public.entrar_gestao(uuid, text)                  from public, anon;
revoke execute on function public.manter_gestao()                            from public, anon;
revoke execute on function public.entrar_caixa()                             from public, anon;
revoke execute on function public.sair_ambiente()                            from public, anon;
revoke execute on function public.desligar_aparelho(uuid)                    from public, anon;
revoke execute on function public.renomear_aparelho(uuid, text)              from public, anon;
revoke execute on function public.trocar_senha_loja(uuid, text, text)        from public, anon;
revoke execute on function public.vincular_caixa(uuid, uuid)                 from public, anon;
revoke execute on function public.cadastrar_gerente(uuid, text, text)        from public, anon;

grant execute on function public.sou_admin()                                 to authenticated;
grant execute on function public.admin_sincronizar()                         to authenticated;
grant execute on function public.definir_login_loja(uuid, text)              to authenticated;
grant execute on function public.loja_estado(text)                           to authenticated;
grant execute on function public.liberar_aparelho(text, uuid, text)          to authenticated;
grant execute on function public.entrar_gestao(uuid, text)                   to authenticated;
grant execute on function public.manter_gestao()                             to authenticated;
grant execute on function public.entrar_caixa()                              to authenticated;
grant execute on function public.sair_ambiente()                             to authenticated;
grant execute on function public.desligar_aparelho(uuid)                     to authenticated;
grant execute on function public.renomear_aparelho(uuid, text)               to authenticated;
grant execute on function public.trocar_senha_loja(uuid, text, text)         to authenticated;
grant execute on function public.vincular_caixa(uuid, uuid)                  to authenticated;
grant execute on function public.cadastrar_gerente(uuid, text, text)         to authenticated;

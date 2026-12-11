-- =============================================================================
-- Migration 3b — Computador-caixa (terminal), código de vendedor e PIN no caixa
-- -----------------------------------------------------------------------------
-- Objetivo: separar O COMPUTADOR de QUEM ESTÁ OPERANDO.
--
--   1. Terminal: o gerente, logado com e-mail no PC da loja, gera um convite
--      (preparar_terminal). O app troca para um login ANÔNIMO do Supabase e
--      chama ativar_terminal(convite): aquele login passa a ser "o Caixa 1".
--      O terminal só faz o que o PDV faz (vender, consultar estoque, abrir e
--      fechar caixa); nunca é gerente, então não mexe na retaguarda.
--
--   2. Vendedor: o gerente cadastra a pessoa e o sistema gera um CÓDIGO de
--      4 dígitos (único na empresa, nunca reaproveitado). No terminal ela digita
--      código + SENHA de 4 dígitos (criada por ela no 1º acesso). Enquanto ela
--      estiver "dentro", tudo o que o terminal faz é em nome dela.
--      Vendedor não precisa de e-mail (usuario_empresa.user_id fica vazio).
--      Gerente que vende gera um código para si (mesmo cadastro).
--
--   3. Abrir e fechar caixa passam a exigir PIN de gerente.
--
-- Como funciona por dentro: usuario_atual(empresa) é o ponto único que diz
-- "quem é o usuário". Para um terminal, devolve o vendedor que entrou nele.
-- Assim todas as funções de venda/caixa já gravam o vendedor certo.
--
-- Decisões (2026-12-10): login por loja via código gerado pelo gerente;
-- código + senha; PIN na abertura e no fechamento; gerente usa e-mail.
-- Pendente (registrado no CLAUDE.md): sangria/suprimento/reabertura feitas de
-- um terminal ainda não conferem se a sessão é do caixa daquele terminal.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Ações de autorização novas
-- -----------------------------------------------------------------------------
alter table public.autorizacao drop constraint autorizacao_acao_check;
alter table public.autorizacao add constraint autorizacao_acao_check
    check (acao in ('sangria', 'suprimento', 'devolucao', 'troca', 'cancelar_item', 'cancelar_venda',
                    'desconto_acima_limite', 'venda_sem_saldo', 'reabrir_caixa',
                    'abrir_caixa', 'fechar_caixa'));


-- -----------------------------------------------------------------------------
-- 2. Código de vendedor
-- -----------------------------------------------------------------------------
alter table public.usuario_empresa alter column user_id drop not null;
alter table public.usuario_empresa
    add column codigo_vendedor text check (codigo_vendedor ~ '^[0-9]{4}$'),
    add constraint usuario_empresa_codigo_key unique (empresa_id, codigo_vendedor),
    add constraint usuario_empresa_acesso_check check (user_id is not null or codigo_vendedor is not null);

comment on column public.usuario_empresa.user_id is 'Login por e-mail (gerente/retaguarda). Vazio para quem só entra por código.';
comment on column public.usuario_empresa.codigo_vendedor is 'Código de 4 dígitos para entrar no caixa. Gerado uma vez, nunca muda.';

-- Senha do vendedor: só hash, sem acesso do app (mesmo padrão do usuario_pin).
create table public.vendedor_senha (
    usuario_empresa_id  uuid        primary key references public.usuario_empresa(id),
    senha_hash          text        not null,
    erros_seguidos      smallint    not null default 0,
    bloqueado_ate       timestamptz,
    criado_em           timestamptz not null default now(),
    atualizado_em       timestamptz
);
alter table public.vendedor_senha enable row level security;
revoke all on public.vendedor_senha from anon, authenticated;


-- -----------------------------------------------------------------------------
-- 3. Terminal (computador ativado como caixa)
-- -----------------------------------------------------------------------------
create table public.terminal (
    id               uuid        primary key default gen_random_uuid(),
    empresa_id       uuid        not null references public.empresa(id),
    caixa_id         uuid        not null,
    user_id          uuid        not null references auth.users(id),   -- login anônimo do aparelho
    ativo            boolean     not null default true,
    operador_id      uuid,                                            -- vendedor que entrou
    operador_desde   timestamptz,
    ativado_por      uuid        not null references public.usuario_empresa(id),
    desativado_em    timestamptz,
    desativado_por   uuid        references public.usuario_empresa(id),
    criado_em        timestamptz not null default now(),
    criado_por       uuid        references auth.users(id),
    unique (empresa_id, id),
    foreign key (empresa_id, caixa_id)    references public.caixa           (empresa_id, id),
    foreign key (operador_id)             references public.usuario_empresa (id)
);
create unique index terminal_caixa_ativo_idx on public.terminal (caixa_id) where ativo;
create unique index terminal_user_ativo_idx  on public.terminal (user_id)  where ativo;
create trigger terminal_auditoria_ins before insert on public.terminal for each row execute function public.trg_auditoria_insercao();

-- Convite de ativação: vale 10 minutos, uma vez. Guardado só como hash.
create table public.terminal_convite (
    id            uuid        primary key default gen_random_uuid(),
    empresa_id    uuid        not null references public.empresa(id),
    caixa_id      uuid        not null,
    token_hash    text        not null unique,
    criado_por    uuid        not null references public.usuario_empresa(id),
    criado_em     timestamptz not null default now(),
    expira_em     timestamptz not null default now() + interval '10 minutes',
    usado_em      timestamptz,
    foreign key (empresa_id, caixa_id) references public.caixa (empresa_id, id)
);

alter table public.terminal         enable row level security;
alter table public.terminal_convite enable row level security;
revoke all on public.terminal, public.terminal_convite from anon, authenticated;
-- Gerente vê os terminais da empresa (tela de configurações). Convite: sem acesso.
grant select on public.terminal to authenticated;
create policy terminal_select on public.terminal for select to authenticated
    using (public.eh_gerente(empresa_id));


-- -----------------------------------------------------------------------------
-- 4. Identidade: quem é o usuário (pessoa logada ou terminal)
-- -----------------------------------------------------------------------------

-- Terminal ativo do login atual (null se não for terminal).
create or replace function public.terminal_atual()
returns public.terminal
language sql
stable
security definer
set search_path = public
as $$
    select t.* from public.terminal t
     where t.user_id = auth.uid() and t.ativo
     limit 1;
$$;

create or replace function public.usuario_atual(p_empresa_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_term public.terminal;
    v_id   uuid;
begin
    v_term := public.terminal_atual();

    if v_term.id is not null then
        if v_term.empresa_id <> p_empresa_id then
            raise exception 'Este caixa não é desta empresa.';
        end if;
        select ue.id into v_id
          from public.usuario_empresa ue
          join public.empresa e on e.id = ue.empresa_id and e.ativo
         where ue.id = v_term.operador_id and ue.ativo;
        if v_id is null then
            raise exception 'Entre com seu código de vendedor.' using hint = 'operador_obrigatorio';
        end if;
        return v_id;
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

-- Empresas visíveis: as do login + a do terminal (para o PDV ler estoque, preços etc.).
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
    select t.empresa_id
      from public.terminal t
      join public.empresa e on e.id = t.empresa_id and e.ativo
     where t.user_id = auth.uid()
       and t.ativo;
$$;

-- Terminal só mexe no próprio caixa.
create or replace function public.validar_caixa_do_terminal(p_caixa_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_term public.terminal;
begin
    v_term := public.terminal_atual();
    if v_term.id is not null and v_term.caixa_id <> p_caixa_id then
        raise exception 'Este computador é de outro caixa.';
    end if;
end;
$$;


-- 4.1 autorizar_com_pin: solicitante vem de usuario_atual (vale para terminal) --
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

    v_solicitante := public.usuario_atual(v_gerente.empresa_id);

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


-- -----------------------------------------------------------------------------
-- 5. Gerente: vendedores e códigos
-- -----------------------------------------------------------------------------

-- Gera um código de 4 dígitos que a empresa ainda não usa (interna).
create or replace function public.novo_codigo_vendedor(p_empresa_id uuid)
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
    v_codigo text;
    i        integer := 0;
begin
    -- trava por empresa para dois gerentes não gerarem o mesmo código ao mesmo tempo
    perform pg_advisory_xact_lock(hashtextextended('codigo_vendedor:' || p_empresa_id::text, 0));
    loop
        i := i + 1;
        v_codigo := (1000 + (('x' || encode(extensions.gen_random_bytes(2), 'hex'))::bit(16)::int % 9000))::text;
        exit when not exists (select 1 from public.usuario_empresa
                               where empresa_id = p_empresa_id and codigo_vendedor = v_codigo);
        if i > 200 then
            raise exception 'Não foi possível gerar um código livre. Fale com o suporte.';
        end if;
    end loop;
    return v_codigo;
end;
$$;

-- Cadastra uma pessoa que entra só por código (sem e-mail). Devolve id e código.
create or replace function public.cadastrar_vendedor(
    p_empresa_id        uuid,
    p_nome              text,
    p_desconto_max_pct  numeric default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_codigo text;
    v_id     uuid;
begin
    if not public.eh_gerente(p_empresa_id) then
        raise exception 'Somente gerente pode cadastrar vendedores.';
    end if;
    if p_nome is null or length(trim(p_nome)) = 0 then
        raise exception 'Informe o nome do vendedor.';
    end if;

    v_codigo := public.novo_codigo_vendedor(p_empresa_id);
    insert into public.usuario_empresa (empresa_id, nome, perfil, desconto_max_pct, codigo_vendedor)
    values (p_empresa_id, trim(p_nome), 'vendedor', coalesce(p_desconto_max_pct, 0), v_codigo)
    returning id into v_id;

    return jsonb_build_object('usuario_id', v_id, 'codigo', v_codigo);
end;
$$;

-- Gera o código para alguém já cadastrado (ex.: o gerente que também vende). Uma vez só.
create or replace function public.gerar_codigo_vendedor(p_usuario_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ue public.usuario_empresa%rowtype;
begin
    select * into v_ue from public.usuario_empresa where id = p_usuario_id for update;
    if not found or not public.eh_gerente(v_ue.empresa_id) then
        raise exception 'Somente gerente da empresa pode gerar código.';
    end if;
    if v_ue.codigo_vendedor is not null then
        raise exception '% já tem o código %.', v_ue.nome, v_ue.codigo_vendedor;
    end if;

    update public.usuario_empresa
       set codigo_vendedor = public.novo_codigo_vendedor(v_ue.empresa_id)
     where id = p_usuario_id
    returning codigo_vendedor into v_ue.codigo_vendedor;
    return v_ue.codigo_vendedor;
end;
$$;

-- Esqueceu a senha: o gerente apaga; no próximo acesso a pessoa cria outra.
create or replace function public.resetar_senha_vendedor(p_usuario_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_empresa uuid;
begin
    select empresa_id into v_empresa from public.usuario_empresa where id = p_usuario_id;
    if v_empresa is null or not public.eh_gerente(v_empresa) then
        raise exception 'Somente gerente da empresa pode resetar senha.';
    end if;
    delete from public.vendedor_senha where usuario_empresa_id = p_usuario_id;
    -- se estava dentro de algum terminal, sai
    update public.terminal set operador_id = null, operador_desde = null where operador_id = p_usuario_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Ativação do terminal
-- -----------------------------------------------------------------------------

-- Gerente (logado por e-mail) pede um convite para ativar um computador como caixa.
create or replace function public.preparar_terminal(p_caixa_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
    v_cx    public.caixa%rowtype;
    v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
    select * into v_cx from public.caixa where id = p_caixa_id;
    if not found or not public.eh_gerente(v_cx.empresa_id) then
        raise exception 'Somente gerente da empresa pode ativar um computador como caixa.';
    end if;
    if not v_cx.ativo then
        raise exception 'O caixa % está inativo.', v_cx.nome;
    end if;

    insert into public.terminal_convite (empresa_id, caixa_id, token_hash, criado_por)
    values (v_cx.empresa_id, p_caixa_id, encode(extensions.digest(v_token, 'sha256'), 'hex'),
            public.usuario_atual(v_cx.empresa_id));
    return v_token;
end;
$$;

-- O computador, já com login anônimo, usa o convite e vira o caixa.
-- Se o caixa já tinha outro computador ativo, o antigo é desativado.
create or replace function public.ativar_terminal(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_conv  public.terminal_convite%rowtype;
    v_id    uuid;
begin
    if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then
        raise exception 'A ativação precisa ser feita pelo app no computador do caixa.';
    end if;
    if exists (select 1 from public.usuario_empresa where user_id = auth.uid()) then
        raise exception 'Este login é de uma pessoa, não de um computador.';
    end if;

    select * into v_conv from public.terminal_convite
     where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
       for update;
    if not found or v_conv.usado_em is not null or v_conv.expira_em < now() then
        raise exception 'Convite inválido ou vencido. Peça ao gerente para ativar de novo.';
    end if;

    update public.terminal_convite set usado_em = now() where id = v_conv.id;
    update public.terminal
       set ativo = false, desativado_em = now(), desativado_por = v_conv.criado_por,
           operador_id = null, operador_desde = null
     where (caixa_id = v_conv.caixa_id or user_id = auth.uid()) and ativo;

    insert into public.terminal (empresa_id, caixa_id, user_id, ativado_por)
    values (v_conv.empresa_id, v_conv.caixa_id, auth.uid(), v_conv.criado_por)
    returning id into v_id;

    return public.meu_terminal();
end;
$$;

-- Gerente desliga o computador de um caixa (ex.: PC trocado ou perdido).
create or replace function public.desativar_terminal(p_caixa_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_empresa uuid;
begin
    select empresa_id into v_empresa from public.caixa where id = p_caixa_id;
    if v_empresa is null or not public.eh_gerente(v_empresa) then
        raise exception 'Somente gerente da empresa pode desativar o computador do caixa.';
    end if;
    update public.terminal
       set ativo = false, desativado_em = now(), desativado_por = public.usuario_atual(v_empresa),
           operador_id = null, operador_desde = null
     where caixa_id = p_caixa_id and ativo;
end;
$$;

-- O que o app do caixa precisa saber ao abrir: empresa, caixa, sessão aberta e quem está dentro.
-- Devolve null se este login não é um terminal ativo.
create or replace function public.meu_terminal()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_term public.terminal;
    v_res  jsonb;
begin
    v_term := public.terminal_atual();
    if v_term.id is null then
        return null;
    end if;

    select jsonb_build_object(
               'terminal_id',  v_term.id,
               'empresa_id',   e.id,
               'empresa_nome', e.nome,
               'caixa_id',     c.id,
               'caixa_nome',   c.nome,
               'local_id',     c.local_id,
               'sessao_id',    (select s.id from public.caixa_sessao s
                                 where s.caixa_id = c.id and s.status = 'aberta'),
               'operador',     (select jsonb_build_object('id', ue.id, 'nome', ue.nome, 'perfil', ue.perfil,
                                                          'desconto_max_pct', ue.desconto_max_pct)
                                  from public.usuario_empresa ue
                                 where ue.id = v_term.operador_id and ue.ativo))
      into v_res
      from public.empresa e
      join public.caixa c on c.id = v_term.caixa_id
     where e.id = v_term.empresa_id;
    return v_res;
end;
$$;


-- -----------------------------------------------------------------------------
-- 7. Vendedor entra e sai do terminal
-- -----------------------------------------------------------------------------

-- Código + senha. Senha errada NÃO dá erro (devolve ok=false), senão o rollback
-- apagaria a contagem de erros. Mesmas regras de bloqueio do PIN da empresa.
-- Sem senha cadastrada: devolve definir_senha=true (a tela pede para criar).
create or replace function public.entrar_operador(p_codigo text, p_senha text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_term      public.terminal;
    v_ue        public.usuario_empresa%rowtype;
    v_senha     public.vendedor_senha%rowtype;
    v_max       smallint;
    v_bloqueio  interval;
begin
    v_term := public.terminal_atual();
    if v_term.id is null then
        raise exception 'Só no computador do caixa.';
    end if;

    select * into v_ue from public.usuario_empresa
     where empresa_id = v_term.empresa_id and codigo_vendedor = trim(p_codigo) and ativo;
    if not found then
        return jsonb_build_object('ok', false, 'mensagem', 'Código ou senha incorretos.');
    end if;

    select * into v_senha from public.vendedor_senha where usuario_empresa_id = v_ue.id for update;
    if not found then
        return jsonb_build_object('ok', false, 'definir_senha', true,
                                  'mensagem', format('Olá, %s! Crie sua senha de 4 números.', v_ue.nome));
    end if;

    select pin_max_erros, make_interval(mins => pin_bloqueio_min) into v_max, v_bloqueio
      from public.empresa where id = v_term.empresa_id;

    if v_senha.bloqueado_ate is not null and v_senha.bloqueado_ate > now() then
        return jsonb_build_object('ok', false,
            'mensagem', format('Senha bloqueada por excesso de erros. Tente às %s ou peça ao gerente para resetar.',
                               to_char(v_senha.bloqueado_ate at time zone 'America/Sao_Paulo', 'HH24:MI')));
    end if;

    if p_senha is null or v_senha.senha_hash <> extensions.crypt(p_senha, v_senha.senha_hash) then
        if v_senha.erros_seguidos + 1 >= v_max then
            update public.vendedor_senha
               set erros_seguidos = 0, bloqueado_ate = now() + v_bloqueio
             where usuario_empresa_id = v_ue.id;
            return jsonb_build_object('ok', false,
                'mensagem', format('Senha incorreta. Bloqueada por %s minutos.', extract(epoch from v_bloqueio)::int / 60));
        end if;
        update public.vendedor_senha set erros_seguidos = erros_seguidos + 1 where usuario_empresa_id = v_ue.id;
        return jsonb_build_object('ok', false, 'mensagem', 'Código ou senha incorretos.');
    end if;

    update public.vendedor_senha
       set erros_seguidos = 0, bloqueado_ate = null
     where usuario_empresa_id = v_ue.id and (erros_seguidos <> 0 or bloqueado_ate is not null);

    update public.terminal set operador_id = v_ue.id, operador_desde = now() where id = v_term.id;
    return jsonb_build_object('ok', true, 'nome', v_ue.nome, 'perfil', v_ue.perfil);
end;
$$;

-- 1º acesso (ou depois de resetada): cria a senha e já entra.
create or replace function public.criar_senha_operador(p_codigo text, p_senha text)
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
        raise exception 'Só no computador do caixa.';
    end if;
    if p_senha is null or p_senha !~ '^[0-9]{4}$' then
        raise exception 'A senha deve ter 4 números.';
    end if;

    select * into v_ue from public.usuario_empresa
     where empresa_id = v_term.empresa_id and codigo_vendedor = trim(p_codigo) and ativo;
    if not found then
        raise exception 'Código não encontrado.';
    end if;

    insert into public.vendedor_senha (usuario_empresa_id, senha_hash)
    values (v_ue.id, extensions.crypt(p_senha, extensions.gen_salt('bf', 8)))
    on conflict (usuario_empresa_id) do nothing;
    if not found then
        raise exception 'Este código já tem senha. Se esqueceu, peça ao gerente para resetar.';
    end if;

    update public.terminal set operador_id = v_ue.id, operador_desde = now() where id = v_term.id;
    return jsonb_build_object('ok', true, 'nome', v_ue.nome, 'perfil', v_ue.perfil);
end;
$$;

create or replace function public.sair_operador()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    update public.terminal set operador_id = null, operador_desde = null
     where user_id = auth.uid() and ativo;
end;
$$;


-- -----------------------------------------------------------------------------
-- 8. Caixa: abrir e fechar com PIN; terminal só no próprio caixa
-- -----------------------------------------------------------------------------
drop function public.abrir_caixa(uuid, numeric);
drop function public.fechar_caixa(uuid, numeric);

create or replace function public.abrir_caixa(
    p_caixa_id        uuid,
    p_valor_abertura  numeric,
    p_autorizacao_id  uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_cx        public.caixa%rowtype;
    v_usuario   uuid;
    v_sessao_id uuid := gen_random_uuid();
begin
    select * into v_cx from public.caixa where id = p_caixa_id for update;
    if not found then
        raise exception 'Caixa não encontrado.';
    end if;

    v_usuario := public.usuario_atual(v_cx.empresa_id);
    perform public.validar_caixa_do_terminal(p_caixa_id);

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

    perform public.consumir_autorizacao(p_autorizacao_id, v_cx.empresa_id, 'abrir_caixa', 'caixa_sessao', v_sessao_id);

    insert into public.caixa_sessao (id, empresa_id, caixa_id, numero, valor_abertura, aberta_por)
    values (v_sessao_id, v_cx.empresa_id, p_caixa_id, public.proximo_numero(v_cx.empresa_id, 'caixa_sessao'),
            round(p_valor_abertura, 2), v_usuario);

    if p_valor_abertura > 0 then
        insert into public.caixa_movimento (empresa_id, sessao_id, tipo, valor)
        values (v_cx.empresa_id, v_sessao_id, 'abertura', round(p_valor_abertura, 2));
    end if;

    return v_sessao_id;
end;
$$;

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

    return v_ses.numero;
end;
$$;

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
    perform public.validar_caixa_do_terminal(v_ses.caixa_id);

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


-- -----------------------------------------------------------------------------
-- 9. Permissões
-- -----------------------------------------------------------------------------
-- Internas
revoke execute on function public.terminal_atual()                    from public, anon, authenticated;
revoke execute on function public.validar_caixa_do_terminal(uuid)     from public, anon, authenticated;
revoke execute on function public.novo_codigo_vendedor(uuid)          from public, anon, authenticated;
revoke execute on function public.usuario_atual(uuid)                 from public, anon, authenticated;

-- RPCs
revoke execute on function public.cadastrar_vendedor(uuid, text, numeric)   from public, anon;
revoke execute on function public.gerar_codigo_vendedor(uuid)               from public, anon;
revoke execute on function public.resetar_senha_vendedor(uuid)              from public, anon;
revoke execute on function public.preparar_terminal(uuid)                   from public, anon;
revoke execute on function public.ativar_terminal(text)                     from public, anon;
revoke execute on function public.desativar_terminal(uuid)                  from public, anon;
revoke execute on function public.meu_terminal()                            from public, anon;
revoke execute on function public.entrar_operador(text, text)               from public, anon;
revoke execute on function public.criar_senha_operador(text, text)          from public, anon;
revoke execute on function public.sair_operador()                           from public, anon;
revoke execute on function public.abrir_caixa(uuid, numeric, uuid)          from public, anon;
revoke execute on function public.fechar_caixa(uuid, numeric, uuid)         from public, anon;

grant execute on function public.cadastrar_vendedor(uuid, text, numeric)   to authenticated;
grant execute on function public.gerar_codigo_vendedor(uuid)               to authenticated;
grant execute on function public.resetar_senha_vendedor(uuid)              to authenticated;
grant execute on function public.preparar_terminal(uuid)                   to authenticated;
grant execute on function public.ativar_terminal(text)                     to authenticated;
grant execute on function public.desativar_terminal(uuid)                  to authenticated;
grant execute on function public.meu_terminal()                            to authenticated;
grant execute on function public.entrar_operador(text, text)               to authenticated;
grant execute on function public.criar_senha_operador(text, text)          to authenticated;
grant execute on function public.sair_operador()                           to authenticated;
grant execute on function public.abrir_caixa(uuid, numeric, uuid)          to authenticated;
grant execute on function public.fechar_caixa(uuid, numeric, uuid)         to authenticated;

-- =============================================================================
-- Migration 5a+ — Troca de PIN segura e proteção do próprio acesso
-- -----------------------------------------------------------------------------
-- Objetivo (feedback do Samuel em 2026-12-11):
--   1. Trocar o PIN exige o PIN ATUAL. Quem abrir a tela "Meu PIN" com o login
--      do gerente aberto não consegue trocar sem saber o PIN de hoje.
--      - PIN atual errado conta como erro (mesmo limite/bloqueio do caixa).
--      - Errar NÃO dá raise (senão o rollback apagaria a contagem): devolve
--        {ok:false, mensagem}.
--      - O novo PIN não pode ser igual ao atual.
--      - Primeiro cadastro (sem PIN ainda) continua sem pedir o atual.
--   2. Ninguém desativa nem rebaixa o próprio acesso (alterar_usuario).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. definir_meu_pin(empresa, pin novo, pin atual) → jsonb {ok, mensagem}
--    (antes devolvia void; troca o tipo de retorno, por isso drop + create)
-- -----------------------------------------------------------------------------
drop function if exists public.definir_meu_pin(uuid, text);

create function public.definir_meu_pin(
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
    v_max        smallint;
    v_bloqueio   interval;
    v_pin        public.usuario_pin%rowtype;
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

    select * into v_pin from public.usuario_pin where usuario_empresa_id = v_usuario_id for update;

    if found then
        -- já tem PIN: exige o atual, com a mesma trava de erros do caixa
        select pin_max_erros, make_interval(mins => pin_bloqueio_min) into v_max, v_bloqueio
          from public.empresa where id = p_empresa_id;

        if v_pin.bloqueado_ate is not null and v_pin.bloqueado_ate > now() then
            return jsonb_build_object('ok', false,
                'mensagem', format('PIN bloqueado por excesso de erros. Tente novamente às %s.',
                                   to_char(v_pin.bloqueado_ate at time zone 'America/Sao_Paulo', 'HH24:MI')));
        end if;

        if p_pin_atual is null or v_pin.pin_hash <> extensions.crypt(p_pin_atual, v_pin.pin_hash) then
            if v_pin.erros_seguidos + 1 >= v_max then
                update public.usuario_pin
                   set erros_seguidos = 0, bloqueado_ate = now() + v_bloqueio
                 where usuario_empresa_id = v_usuario_id;
                return jsonb_build_object('ok', false,
                    'mensagem', format('PIN atual incorreto. PIN bloqueado por %s minutos.', extract(epoch from v_bloqueio)::int / 60));
            end if;
            update public.usuario_pin set erros_seguidos = erros_seguidos + 1 where usuario_empresa_id = v_usuario_id;
            return jsonb_build_object('ok', false,
                'mensagem', format('PIN atual incorreto. Restam %s tentativas.', v_max - (v_pin.erros_seguidos + 1)));
        end if;

        if p_pin = p_pin_atual then
            raise exception 'O novo PIN precisa ser diferente do atual.';
        end if;
    end if;

    insert into public.usuario_pin (usuario_empresa_id, pin_hash)
    values (v_usuario_id, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)))
    on conflict (usuario_empresa_id) do update
       set pin_hash       = excluded.pin_hash,
           erros_seguidos = 0,
           bloqueado_ate  = null;

    return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.definir_meu_pin(uuid, text, text) from public, anon;
grant  execute on function public.definir_meu_pin(uuid, text, text) to authenticated;

-- Para a tela saber se pede o PIN atual (não revela nada do PIN).
create or replace function public.tenho_pin(p_empresa_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
          from public.usuario_pin p
          join public.usuario_empresa u on u.id = p.usuario_empresa_id
         where u.empresa_id = p_empresa_id
           and u.user_id    = auth.uid()
    );
$$;
revoke execute on function public.tenho_pin(uuid) from public, anon;
grant  execute on function public.tenho_pin(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. alterar_usuario: ninguém desativa nem muda o perfil de si mesmo
-- -----------------------------------------------------------------------------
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
    v_alvo       public.usuario_empresa%rowtype;
begin
    select * into v_alvo
      from public.usuario_empresa
     where id = p_usuario_id
       for update;
    v_empresa_id := v_alvo.empresa_id;

    if v_empresa_id is null or not public.eh_gerente(v_empresa_id) then
        raise exception 'Somente gerente da empresa pode alterar usuários.';
    end if;

    -- o próprio acesso: pode mudar nome/desconto, mas não se desativar nem trocar de perfil
    if v_alvo.user_id is not null and v_alvo.user_id = auth.uid() then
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

    if not exists (select 1 from public.usuario_empresa
                    where empresa_id = v_empresa_id and perfil = 'gerente' and ativo) then
        raise exception 'A empresa precisa de pelo menos um gerente ativo.';
    end if;
end;
$$;

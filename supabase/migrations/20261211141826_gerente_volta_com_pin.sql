-- =============================================================================
-- Etapa 3d (ajuste) — Gerente volta à área dele no computador do caixa com o PIN
-- -----------------------------------------------------------------------------
-- O login do gerente fica guardado no PC do caixa; para entrar na área do
-- gerente a tela pede só o PIN. conferir_meu_pin confere o PIN do PRÓPRIO
-- gerente logado (e-mail), com as mesmas regras de erro/bloqueio do PIN
-- (parâmetros da empresa). PIN errado não dá erro: devolve ok=false, senão o
-- rollback apagaria a contagem de erros. Não grava autorização (não é ação
-- de negócio, só destrava a tela).
-- =============================================================================

create or replace function public.conferir_meu_pin(p_empresa_id uuid, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_eu        uuid;
    v_max       smallint;
    v_bloqueio  interval;
    v_pin       public.usuario_pin%rowtype;
begin
    if (public.terminal_atual()).id is not null then
        raise exception 'Use o login do gerente, não o do computador do caixa.';
    end if;
    if not public.eh_gerente(p_empresa_id) then
        raise exception 'Somente gerente.';
    end if;
    v_eu := public.usuario_atual(p_empresa_id);

    select pin_max_erros, make_interval(mins => pin_bloqueio_min) into v_max, v_bloqueio
      from public.empresa where id = p_empresa_id;

    select * into v_pin from public.usuario_pin where usuario_empresa_id = v_eu for update;
    if not found then
        return jsonb_build_object('ok', false, 'sem_pin', true,
                                  'mensagem', 'Você ainda não cadastrou PIN. Entre com e-mail e senha e cadastre em "Meu PIN".');
    end if;

    if v_pin.bloqueado_ate is not null and v_pin.bloqueado_ate > now() then
        return jsonb_build_object('ok', false,
            'mensagem', format('PIN bloqueado por excesso de erros. Tente novamente às %s.',
                               to_char(v_pin.bloqueado_ate at time zone 'America/Sao_Paulo', 'HH24:MI')));
    end if;

    if p_pin is null or v_pin.pin_hash <> extensions.crypt(p_pin, v_pin.pin_hash) then
        if v_pin.erros_seguidos + 1 >= v_max then
            update public.usuario_pin
               set erros_seguidos = 0, bloqueado_ate = now() + v_bloqueio
             where usuario_empresa_id = v_eu;
            return jsonb_build_object('ok', false,
                'mensagem', format('PIN incorreto. PIN bloqueado por %s minutos.', extract(epoch from v_bloqueio)::int / 60));
        end if;
        update public.usuario_pin set erros_seguidos = erros_seguidos + 1 where usuario_empresa_id = v_eu;
        return jsonb_build_object('ok', false,
            'mensagem', format('PIN incorreto. Restam %s tentativas.', v_max - (v_pin.erros_seguidos + 1)));
    end if;

    update public.usuario_pin
       set erros_seguidos = 0, bloqueado_ate = null
     where usuario_empresa_id = v_eu and (erros_seguidos <> 0 or bloqueado_ate is not null);

    return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.conferir_meu_pin(uuid, text) from public, anon;
grant  execute on function public.conferir_meu_pin(uuid, text) to authenticated;

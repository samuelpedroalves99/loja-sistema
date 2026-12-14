-- =============================================================================
-- Etapa 6e (parte 2) — Reconectar um aparelho que "esqueceu" que estava liberado
-- -----------------------------------------------------------------------------
-- Problema visto pelo Samuel (2026-12-14): o celular pediu para liberar de novo e
-- ficaram 3 "Celular Samuel". O banco não perde a chave; quem perde é o navegador
-- (dados do site apagados, ícone da tela inicial x navegador, link aberto dentro
-- do WhatsApp/Instagram...). Agora:
--   * loja_estado (aparelho não liberado) devolve também a lista de aparelhos ativos;
--   * liberar_aparelho aceita p_aparelho_id: com o PIN do gerente, o aparelho volta
--     a ser o MESMO (nome, caixa ligado, histórico) com uma chave nova.
-- =============================================================================

-- 1. Lista de aparelhos na tela de liberar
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
            -- 6e: aparelhos já liberados, para "este aparelho já foi liberado antes" (reconectar)
            'aparelhos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'nome', a.nome, 'ultimo_uso', a.ultimo_uso)
                                                    order by a.ultimo_uso desc nulls last)
                                     from public.aparelho a where a.empresa_id = v_emp.id and a.ativo), '[]'::jsonb),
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

-- 2. Liberar como novo ou reconectar um aparelho existente
drop function if exists public.liberar_aparelho(text, uuid, text);

create function public.liberar_aparelho(p_nome text, p_gerente_id uuid, p_pin text, p_aparelho_id uuid default null)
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
    if p_aparelho_id is not null then
        select nome into p_nome from public.aparelho where id = p_aparelho_id and empresa_id = v_emp and ativo;
        if not found then
            raise exception 'Este aparelho não está mais liberado. Libere como aparelho novo.';
        end if;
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

    if p_aparelho_id is not null then
        -- reconectar: mesmo aparelho (nome, caixa ligado, histórico), chave nova
        update public.aparelho
           set token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex'), ultimo_uso = now()
         where id = p_aparelho_id
        returning id into v_ap;
    else
        insert into public.aparelho (empresa_id, nome, token_hash, liberado_por)
        values (v_emp, trim(p_nome), encode(extensions.digest(v_token, 'sha256'), 'hex'), p_gerente_id)
        returning id into v_ap;
    end if;

    delete from public.aparelho_sessao where session_id = v_sid;
    insert into public.aparelho_sessao (session_id, user_id, empresa_id, aparelho_id)
    values (v_sid, auth.uid(), v_emp, v_ap);
    perform public.registrar_acesso(v_emp, v_ap, 'liberar_aparelho', true, p_gerente_id,
                                    case when p_aparelho_id is null then trim(p_nome) else trim(p_nome) || ' (reconectado)' end);

    return jsonb_build_object('ok', true, 'token', v_token, 'aparelho_id', v_ap);
end;
$$;

revoke execute on function public.liberar_aparelho(text, uuid, text, uuid) from public, anon;
grant  execute on function public.liberar_aparelho(text, uuid, text, uuid) to authenticated;

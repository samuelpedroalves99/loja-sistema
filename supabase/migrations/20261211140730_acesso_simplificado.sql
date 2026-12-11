-- =============================================================================
-- Etapa 3d — Acesso simplificado
-- -----------------------------------------------------------------------------
-- Objetivo: menos senha no balcão (feedback do teste da 3c).
--   1. Vendedora não tem mais senha: no computador do caixa ela digita só o
--      código de 4 dígitos (identificar_vendedor). Sai: vendedor_senha,
--      entrar_operador, criar_senha_operador, resetar_senha_vendedor.
--   2. Caixa é do dia: abrir_caixa NÃO pede PIN (só o código de quem abre e o
--      troco). fechar_caixa continua com PIN e, ao fechar, o computador fica
--      sem ninguém identificado.
--   3. Gerente logado por e-mail (fora do computador do caixa) age sem PIN:
--      autorizar_como_gerente gera a autorização em nome dele, com motivo.
--      No computador do caixa continua valendo sempre o PIN.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Fim da senha de vendedor
-- -----------------------------------------------------------------------------
drop function public.entrar_operador(text, text);
drop function public.criar_senha_operador(text, text);
drop function public.resetar_senha_vendedor(uuid);
drop table public.vendedor_senha;   -- só guardava hash de senha (não é dado de negócio)

-- A vendedora digita o código; o computador passa a operar em nome dela até
-- outra pessoa digitar o código (ou o caixa ser fechado).
-- Código inexistente não dá erro: devolve ok=false (a tela mostra a mensagem).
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
        raise exception 'Só no computador do caixa.';
    end if;

    select * into v_ue from public.usuario_empresa
     where empresa_id = v_term.empresa_id and codigo_vendedor = trim(p_codigo) and ativo;
    if not found then
        return jsonb_build_object('ok', false, 'mensagem', 'Código não encontrado.');
    end if;

    update public.terminal set operador_id = v_ue.id, operador_desde = now() where id = v_term.id;
    return jsonb_build_object('ok', true, 'id', v_ue.id, 'nome', v_ue.nome, 'perfil', v_ue.perfil,
                              'desconto_max_pct', v_ue.desconto_max_pct);
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. Caixa do dia: abrir sem PIN, fechar com PIN
-- -----------------------------------------------------------------------------
drop function public.abrir_caixa(uuid, numeric, uuid);

create or replace function public.abrir_caixa(
    p_caixa_id        uuid,
    p_valor_abertura  numeric
)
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

    v_usuario := public.usuario_atual(v_cx.empresa_id);   -- no terminal: quem digitou o código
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

-- Igual à 3b + no fim tira a pessoa identificada do computador (o dia acabou).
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

    update public.terminal set operador_id = null, operador_desde = null
     where user_id = auth.uid() and ativo;

    return v_ses.numero;
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. Gerente logado (e-mail) autoriza a própria ação sem PIN
-- -----------------------------------------------------------------------------
-- Gera a mesma autorização que o PIN geraria (solicitante = gerente = ele),
-- com motivo obrigatório, para a tela passar à operação. Não vale no
-- computador do caixa (lá ninguém prova que é o gerente sem o PIN).
create or replace function public.autorizar_como_gerente(
    p_empresa_id      uuid,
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
    v_eu  uuid;
    v_id  uuid;
begin
    if (public.terminal_atual()).id is not null then
        raise exception 'No computador do caixa a autorização é sempre com PIN.';
    end if;
    if not public.eh_gerente(p_empresa_id) then
        raise exception 'Somente gerente pode autorizar.';
    end if;
    if p_motivo is null or length(trim(p_motivo)) < 3 then
        raise exception 'Informe o motivo da autorização.';
    end if;

    v_eu := public.usuario_atual(p_empresa_id);

    insert into public.autorizacao
        (empresa_id, solicitante_id, gerente_id, acao, documento_tipo, documento_id, motivo)
    values
        (p_empresa_id, v_eu, v_eu, p_acao, p_documento_tipo, p_documento_id, trim(p_motivo))
    returning id into v_id;

    return jsonb_build_object('ok', true, 'autorizacao_id', v_id);
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Permissões
-- -----------------------------------------------------------------------------
revoke execute on function public.identificar_vendedor(text)                          from public, anon;
revoke execute on function public.abrir_caixa(uuid, numeric)                          from public, anon;
revoke execute on function public.autorizar_como_gerente(uuid, text, text, text, uuid) from public, anon;

grant execute on function public.identificar_vendedor(text)                           to authenticated;
grant execute on function public.abrir_caixa(uuid, numeric)                           to authenticated;
grant execute on function public.autorizar_como_gerente(uuid, text, text, text, uuid) to authenticated;

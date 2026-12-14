-- =============================================================================
-- Etapa 6e — Vendas em aberto: sem venda vazia e "entrar na venda" de outro aparelho
-- -----------------------------------------------------------------------------
-- Problema visto pelo Samuel (2026-12-14): com dois aparelhos no mesmo caixa, ficou
-- uma venda vazia aberta num e uma venda com peça esquecida no outro; o fechamento
-- só dizia "há venda em andamento" e não havia como resolver dali.
-- Decisões:
--   * Venda sem peça não é venda: o app só cria a venda ao incluir a 1ª peça.
--     Rede de segurança no banco: descartar_vendas_vazias() cancela as abertas sem
--     peça ativa e sem pagamento (fechamento do caixa e esta migration).
--   * Venda com peça esquecida em outro aparelho aparece como "venda em aberto"
--     (vendas_em_aberto) e qualquer aparelho do mesmo caixa pode ENTRAR nela
--     (assumir_venda) para pagar ou cancelar. A vendedora da venda não muda.
--   * O aparelho que perdeu a venda recebe a dica 'venda_de_outro_aparelho'.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Descartar vendas vazias de uma sessão de caixa (uso interno)
-- -----------------------------------------------------------------------------
create or replace function public.descartar_vendas_vazias(p_sessao_id uuid, p_motivo text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
    v_qtd integer;
begin
    update public.venda v
       set status = 'cancelada', cancelada_em = now(), motivo_cancelamento = p_motivo
     where v.sessao_id = p_sessao_id
       and v.status = 'aberta'
       and not exists (select 1 from public.venda_item i where i.venda_id = v.id and i.status = 'ativo')
       and not exists (select 1 from public.venda_pagamento p where p.venda_id = v.id and p.status = 'ativo');
    get diagnostics v_qtd = row_count;
    return v_qtd;
end;
$$;

-- limpa as vendas vazias que já existem hoje
update public.venda v
   set status = 'cancelada', cancelada_em = now(), motivo_cancelamento = 'Venda sem peças (descartada na correção 6e)'
 where v.status = 'aberta'
   and not exists (select 1 from public.venda_item i where i.venda_id = v.id and i.status = 'ativo')
   and not exists (select 1 from public.venda_pagamento p where p.venda_id = v.id and p.status = 'ativo');

-- -----------------------------------------------------------------------------
-- 2. Dica para a tela quando a venda é de outro aparelho
-- -----------------------------------------------------------------------------
create or replace function public.conferir_venda_do_aparelho(p_terminal_id uuid)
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
    if v_term.id is not null
       and p_terminal_id is distinct from v_term.id
       and exists (select 1 from public.terminal where id = p_terminal_id and ativo) then
        raise exception 'Esta venda está sendo feita em outro aparelho.'
              using hint = 'venda_de_outro_aparelho';
    end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Vendas em aberto (com peça) no caixa deste aparelho
-- -----------------------------------------------------------------------------
create or replace function public.vendas_em_aberto()
returns table (
    venda_id       uuid,
    codigo         text,
    total          numeric,
    pecas          integer,
    vendedor       text,
    aparelho       text,
    criado_em      timestamptz,
    deste_aparelho boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_term public.terminal;
begin
    v_term := public.terminal_atual();
    if v_term.id is null then
        return;   -- só aparelho de caixa
    end if;
    perform public.usuario_atual(v_term.empresa_id);

    return query
    select v.id, v.codigo, v.total,
           (select coalesce(sum(i.quantidade), 0)::integer from public.venda_item i
             where i.venda_id = v.id and i.status = 'ativo'),
           u.nome, a.nome, v.criado_em,
           v.terminal_id is not distinct from v_term.id
      from public.venda v
      join public.caixa_sessao s on s.id = v.sessao_id and s.caixa_id = v_term.caixa_id and s.status = 'aberta'
      left join public.usuario_empresa u on u.id = v.vendedor_id
      left join public.terminal t on t.id = v.terminal_id
      left join public.aparelho a on a.id = t.aparelho_id
     where v.status = 'aberta'
       and exists (select 1 from public.venda_item i where i.venda_id = v.id and i.status = 'ativo')
     order by v.criado_em;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Entrar numa venda em aberto de outro aparelho do mesmo caixa
-- -----------------------------------------------------------------------------
create or replace function public.assumir_venda(p_venda_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_term   public.terminal;
    v_venda  public.venda%rowtype;
    v_minha  public.venda%rowtype;
begin
    v_term := public.terminal_atual();
    if v_term.id is null then
        raise exception 'Só um aparelho de caixa pode entrar numa venda em aberto.';
    end if;

    select * into v_venda from public.venda where id = p_venda_id for update;
    if not found then
        raise exception 'Venda não encontrada.';
    end if;
    perform public.usuario_atual(v_venda.empresa_id);

    if v_venda.status <> 'aberta' then
        raise exception 'A venda % já está %.', v_venda.codigo, v_venda.status;
    end if;
    if not exists (select 1 from public.caixa_sessao s
                    where s.id = v_venda.sessao_id and s.caixa_id = v_term.caixa_id and s.status = 'aberta') then
        raise exception 'A venda % é de outro caixa.', v_venda.codigo;
    end if;
    if v_venda.terminal_id is not distinct from v_term.id then
        return;   -- já é deste aparelho
    end if;

    -- este aparelho já tem venda em andamento?
    select * into v_minha from public.venda
     where terminal_id = v_term.id and status = 'aberta' for update;
    if found then
        if exists (select 1 from public.venda_item i where i.venda_id = v_minha.id and i.status = 'ativo')
           or exists (select 1 from public.venda_pagamento p where p.venda_id = v_minha.id and p.status = 'ativo') then
            raise exception 'Este aparelho já tem a venda % em andamento. Finalize ou cancele antes.', v_minha.codigo
                  using hint = 'venda_em_andamento';
        end if;
        update public.venda
           set status = 'cancelada', cancelada_em = now(), motivo_cancelamento = 'Venda sem peças (descartada)'
         where id = v_minha.id;
    end if;

    update public.venda set terminal_id = v_term.id where id = p_venda_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Fechar caixa: descarta as vendas vazias antes de conferir as pendentes
-- -----------------------------------------------------------------------------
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

    perform public.descartar_vendas_vazias(p_sessao_id, 'Venda sem peças (descartada no fechamento)');

    select string_agg(codigo, ', ' order by numero) into v_abertas
      from public.venda where sessao_id = p_sessao_id and status = 'aberta';
    if v_abertas is not null then
        raise exception 'Há venda em aberto neste caixa (%). Entre na venda para pagar ou cancelar antes de fechar.', v_abertas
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

    -- os aparelhos deste caixa ficam sem ninguém identificado
    update public.terminal set operador_id = null, operador_desde = null
     where caixa_id = v_ses.caixa_id and ativo;

    return v_ses.numero;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Permissões
-- -----------------------------------------------------------------------------
revoke execute on function public.descartar_vendas_vazias(uuid, text) from public, anon, authenticated;
revoke execute on function public.vendas_em_aberto()                  from public, anon;
revoke execute on function public.assumir_venda(uuid)                 from public, anon;
grant  execute on function public.vendas_em_aberto()                  to authenticated;
grant  execute on function public.assumir_venda(uuid)                 to authenticated;

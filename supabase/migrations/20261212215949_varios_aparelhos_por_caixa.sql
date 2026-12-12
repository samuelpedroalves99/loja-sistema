-- =============================================================================
-- Etapa 6c — Vários aparelhos (celulares) vendendo no mesmo caixa
-- -----------------------------------------------------------------------------
-- Decisão do Samuel (2026-12-12): as vendedoras vendem pelo celular, todos no
-- MESMO caixa da loja (uma gaveta, uma abertura, um fechamento).
--   * Um caixa passa a ter VÁRIOS aparelhos ligados (terminal = aparelho → caixa).
--     Cada aparelho continua com a própria vendedora identificada (operador).
--   * Venda única passa a ser POR APARELHO: cada aparelho tem no máximo uma venda
--     em andamento (antes era uma por caixa). venda.terminal_id guarda de qual
--     aparelho a venda é; um aparelho não mexe na venda aberta de outro.
--   * Venda "órfã" (o aparelho dela foi desligado/tirado do caixa) é assumida
--     pelo próximo aparelho do mesmo caixa que abrir a tela (minha_venda_aberta),
--     para o caixa nunca ficar preso sem poder fechar.
--   * Fechar o caixa continua recusando se houver venda em andamento em
--     QUALQUER aparelho, e tira a vendedora de todos os aparelhos do caixa.
--   * Pendência antiga resolvida: sangria, suprimento e reabertura agora conferem
--     se o aparelho é do caixa (validar_caixa_do_terminal).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Um caixa, vários aparelhos
-- -----------------------------------------------------------------------------
-- Antes: um terminal ativo por caixa. Agora só vale "um caixa por aparelho".
drop index if exists public.terminal_caixa_ativo_idx;
create index if not exists terminal_caixa_idx on public.terminal (caixa_id) where ativo;

-- -----------------------------------------------------------------------------
-- 2. Venda presa ao aparelho que a abriu
-- -----------------------------------------------------------------------------
alter table public.venda add column terminal_id uuid;
alter table public.venda
    add constraint venda_terminal_fk foreign key (empresa_id, terminal_id) references public.terminal (empresa_id, id);
comment on column public.venda.terminal_id is 'Aparelho (terminal) onde a venda foi aberta. Venda única = uma em andamento por aparelho.';

-- vendas em andamento de hoje ficam com o aparelho atual do caixa
update public.venda v
   set terminal_id = (select t.id
                        from public.caixa_sessao s
                        join public.terminal t on t.caixa_id = s.caixa_id and t.ativo
                       where s.id = v.sessao_id
                       order by t.criado_em
                       limit 1)
 where v.status = 'aberta';

drop index if exists public.venda_uma_aberta_por_sessao_uk;
-- uma venda em andamento por aparelho
create unique index venda_uma_aberta_por_terminal_uk
    on public.venda (terminal_id) where status = 'aberta' and terminal_id is not null;
-- venda aberta fora de aparelho (gerente pelo e-mail): continua uma por caixa
create unique index venda_uma_aberta_sem_terminal_uk
    on public.venda (sessao_id) where status = 'aberta' and terminal_id is null;

-- -----------------------------------------------------------------------------
-- 3. Abrir venda: a venda única agora é por aparelho
-- -----------------------------------------------------------------------------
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
    v_term     public.terminal;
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
    v_term := public.terminal_atual();

    if v_ses.status <> 'aberta' then
        raise exception 'O caixa está fechado. Abra o caixa para vender.';
    end if;
    -- venda única: cada aparelho só tem uma venda em andamento por vez
    if exists (select 1 from public.venda
                where status = 'aberta'
                  and ((v_term.id is not null and terminal_id = v_term.id)
                    or (v_term.id is null and sessao_id = p_sessao_id and terminal_id is null))) then
        raise exception 'Já existe uma venda em andamento neste aparelho. Finalize ou cancele antes de começar outra.'
              using hint = 'venda_em_andamento';
    end if;
    if p_canal not in ('loja', 'instagram', 'whatsapp') then
        raise exception 'Canal inválido.';
    end if;
    if p_cliente_id is not null and not exists (
           select 1 from public.cliente where id = p_cliente_id and empresa_id = v_ses.empresa_id and ativo) then
        raise exception 'Cliente não encontrado.';
    end if;

    select local_id into v_local from public.caixa where id = v_ses.caixa_id;

    insert into public.venda (empresa_id, numero, sessao_id, local_id, canal, vendedor_id, cliente_id, terminal_id)
    values (v_ses.empresa_id, public.proximo_numero(v_ses.empresa_id, 'venda'), p_sessao_id, v_local,
            p_canal, v_usuario, p_cliente_id, v_term.id)
    returning id into v_id;

    return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Um aparelho não mexe na venda em andamento de outro aparelho
-- -----------------------------------------------------------------------------
-- Recusa se quem chama é um aparelho de caixa e a venda em andamento é de OUTRO
-- aparelho ainda ativo. (Gerente pelo e-mail e venda órfã passam.)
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
        raise exception 'Esta venda está sendo feita em outro aparelho.';
    end if;
end;
$$;

create or replace function public.venda_para_alterar(p_venda_id uuid, p_status text default 'aberta')
returns public.venda
language plpgsql
security definer
set search_path = public
as $$
declare
    v_venda public.venda%rowtype;
begin
    select * into v_venda from public.venda where id = p_venda_id for update;
    if not found then
        raise exception 'Venda não encontrada.';
    end if;
    perform public.usuario_atual(v_venda.empresa_id);
    if v_venda.status <> p_status then
        raise exception 'A venda nº % está %.', v_venda.numero, v_venda.status;
    end if;
    if v_venda.status = 'aberta' then
        perform public.conferir_venda_do_aparelho(v_venda.terminal_id);
    end if;
    return v_venda;
end;
$$;

-- Igual à 2f + venda em andamento só é cancelada pelo próprio aparelho.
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
        perform public.conferir_venda_do_aparelho(v_venda.terminal_id);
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

-- A tela do caixa pergunta: "tenho venda em andamento neste aparelho?"
-- Sem venda própria, assume uma venda órfã deste caixa (aparelho desligado ou
-- tirado do caixa), para ela poder ser paga ou cancelada.
create or replace function public.minha_venda_aberta()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_term  public.terminal;
    v_venda public.venda%rowtype;
begin
    v_term := public.terminal_atual();
    if v_term.id is null then
        return null;   -- não é aparelho de caixa (ou não está no ambiente Caixa)
    end if;

    select * into v_venda from public.venda where terminal_id = v_term.id and status = 'aberta';
    if not found then
        select v.* into v_venda
          from public.venda v
          join public.caixa_sessao s on s.id = v.sessao_id and s.caixa_id = v_term.caixa_id and s.status = 'aberta'
         where v.status = 'aberta'
           and (v.terminal_id is null
                or not exists (select 1 from public.terminal t where t.id = v.terminal_id and t.ativo))
         order by v.criado_em
         limit 1
           for update of v skip locked;
        if not found then
            return null;
        end if;
        update public.venda set terminal_id = v_term.id where id = v_venda.id;
    end if;

    return jsonb_build_object('id', v_venda.id, 'vendedor_id', v_venda.vendedor_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Ligar e tirar aparelhos do caixa
-- -----------------------------------------------------------------------------
-- Liga mais um aparelho ao caixa (os que já estão ligados continuam).
-- Se o aparelho era de outro caixa, sai dele.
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
    if exists (select 1 from public.terminal where aparelho_id = p_aparelho_id and caixa_id = p_caixa_id and ativo) then
        return;   -- já está ligado a este caixa
    end if;
    v_eu := public.usuario_atual(v_cx.empresa_id);

    update public.terminal
       set ativo = false, desativado_em = now(), desativado_por = v_eu, operador_id = null, operador_desde = null
     where aparelho_id = p_aparelho_id and ativo;
    insert into public.terminal (empresa_id, caixa_id, aparelho_id, ativado_por)
    values (v_cx.empresa_id, p_caixa_id, p_aparelho_id, v_eu);
end;
$$;

-- Tira UM aparelho do caixa (ele continua liberado para a Gestão).
create or replace function public.desvincular_aparelho(p_aparelho_id uuid)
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
        raise exception 'Somente gerente da loja tira um aparelho do caixa.';
    end if;
    update public.terminal
       set ativo = false, desativado_em = now(), desativado_por = public.usuario_atual(v_emp),
           operador_id = null, operador_desde = null
     where aparelho_id = p_aparelho_id and ativo;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Sangria, suprimento e reabertura: só por aparelho do próprio caixa
-- -----------------------------------------------------------------------------
create or replace function public.registrar_movimento_caixa(
    p_sessao_id      uuid,
    p_tipo           text,
    p_valor          numeric,
    p_autorizacao_id uuid,
    p_observacao     text default null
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
    perform public.validar_caixa_do_terminal(v_ses.caixa_id);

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
    perform public.validar_caixa_do_terminal(v_ses.caixa_id);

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
-- 7. Permissões
-- -----------------------------------------------------------------------------
revoke execute on function public.conferir_venda_do_aparelho(uuid) from public, anon, authenticated;
revoke execute on function public.minha_venda_aberta()          from public, anon;
revoke execute on function public.desvincular_aparelho(uuid)    from public, anon;
grant  execute on function public.minha_venda_aberta()          to authenticated;
grant  execute on function public.desvincular_aparelho(uuid)    to authenticated;

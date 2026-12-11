-- =============================================================================
-- Etapa 5d — Venda única por caixa
-- Acaba a "venda em espera": cada caixa (sessão aberta) tem no máximo UMA venda
-- em andamento. Para começar outra, a atual precisa ser finalizada ou cancelada
-- (sem peça: cancela sem PIN; com peça: PIN do gerente, regra que já existia).
-- - índice único parcial garante a regra mesmo com dois cliques ao mesmo tempo;
-- - abrir_venda avisa antes, com hint 'venda_em_andamento' (a tela retoma a venda).
-- =============================================================================

create unique index venda_uma_aberta_por_sessao_uk
    on public.venda (sessao_id) where status = 'aberta';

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
    -- venda única: o caixa só tem uma venda em andamento por vez
    if exists (select 1 from public.venda where sessao_id = p_sessao_id and status = 'aberta') then
        raise exception 'Já existe uma venda em andamento neste caixa. Finalize ou cancele antes de começar outra.'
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

    insert into public.venda (empresa_id, numero, sessao_id, local_id, canal, vendedor_id, cliente_id)
    values (v_ses.empresa_id, public.proximo_numero(v_ses.empresa_id, 'venda'), p_sessao_id, v_local,
            p_canal, v_usuario, p_cliente_id)
    returning id into v_id;

    return v_id;
end;
$$;

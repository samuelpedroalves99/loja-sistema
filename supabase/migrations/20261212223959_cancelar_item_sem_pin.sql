-- =============================================================================
-- Etapa 6d+ — Tirar peça do cupom aberto sem PIN
-- -----------------------------------------------------------------------------
-- Decisão do Samuel (2026-12-12): bipe errado se corrige na hora, sem chamar o
-- gerente. O PIN continua para cancelar o CUPOM inteiro (com peças) e para todo o
-- resto (desconto acima do limite, venda sem saldo, troca...).
-- Rastro: a linha fica com status 'cancelado', cancelado_em e cancelado_por
-- (quem está operando o aparelho). Só vale para venda ABERTA (venda_para_alterar);
-- venda finalizada continua só pelo cancelamento com PIN.
-- Se a tela ainda mandar uma autorização (versão antiga), ela é consumida e gravada.
-- =============================================================================
drop function if exists public.cancelar_item(uuid, uuid);

create function public.cancelar_item(p_item_id uuid, p_autorizacao_id uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_item  public.venda_item%rowtype;
    v_venda public.venda%rowtype;
begin
    select * into v_item from public.venda_item where id = p_item_id;
    if not found then
        raise exception 'Item não encontrado.';
    end if;
    v_venda := public.venda_para_alterar(v_item.venda_id);   -- venda aberta, da loja e deste aparelho

    if v_item.status <> 'ativo' then
        raise exception 'O item já está cancelado.';
    end if;
    if p_autorizacao_id is not null then
        perform public.consumir_autorizacao(p_autorizacao_id, v_venda.empresa_id, 'cancelar_item', 'venda_item', p_item_id);
    end if;

    update public.venda_item
       set status = 'cancelado', cancelado_em = now(),
           cancelado_por = public.usuario_atual(v_venda.empresa_id),
           cancelamento_autorizacao_id = p_autorizacao_id
     where id = p_item_id;

    perform public.recalcular_venda(v_item.venda_id);
end;
$$;

revoke execute on function public.cancelar_item(uuid, uuid) from public, anon;
grant  execute on function public.cancelar_item(uuid, uuid) to authenticated;

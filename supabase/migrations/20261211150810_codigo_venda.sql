-- =============================================================================
-- Etapa 3i — Código da venda para a cliente
-- -----------------------------------------------------------------------------
-- O número sequencial da venda (1, 2, 3…) mostra para a cliente quantas vendas
-- a loja já fez. Para o comprovante, WhatsApp e troca passa a existir um
-- CÓDIGO aleatório de 6 caracteres, único por empresa, sem os símbolos que se
-- confundem (I, L, O, 0, 1). Ex.: K7MP2Q.
-- O número continua existindo por dentro (gerente, relatórios).
--
-- O código é gerado por gatilho (trigger) na criação da venda, então nenhuma
-- função existente (abrir_venda) precisa mudar. Vendas antigas ganham código
-- nesta migration.
-- =============================================================================

-- Gerador: 6 caracteres do mesmo alfabeto do crédito de troca (31 símbolos,
-- ~887 milhões de combinações por empresa).
create or replace function public.gerar_codigo_venda()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
    c_alfabeto constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    v_bytes    bytea := extensions.gen_random_bytes(6);
    v_codigo   text := '';
    i          integer;
begin
    for i in 0..5 loop
        v_codigo := v_codigo || substr(c_alfabeto, (get_byte(v_bytes, i) % 31) + 1, 1);
    end loop;
    return v_codigo;
end;
$$;
revoke execute on function public.gerar_codigo_venda() from public, anon, authenticated;

alter table public.venda add column codigo text;

-- Vendas que já existem ganham código (sem repetir dentro da empresa)
do $$
declare
    r        record;
    v_codigo text;
begin
    for r in select id, empresa_id from public.venda where codigo is null loop
        loop
            v_codigo := public.gerar_codigo_venda();
            exit when not exists (select 1 from public.venda
                                   where empresa_id = r.empresa_id and codigo = v_codigo);
        end loop;
        update public.venda set codigo = v_codigo where id = r.id;
    end loop;
end;
$$;

alter table public.venda alter column codigo set not null;
alter table public.venda add constraint venda_empresa_codigo_key unique (empresa_id, codigo);
alter table public.venda add constraint venda_codigo_formato
    check (codigo ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$');

-- Gatilho: toda venda nova recebe código (o app não informa; se informar, é ignorado)
create or replace function public.venda_definir_codigo()
returns trigger
language plpgsql
set search_path = public
as $$
declare
    v_codigo text;
begin
    loop
        v_codigo := public.gerar_codigo_venda();
        exit when not exists (select 1 from public.venda
                               where empresa_id = new.empresa_id and codigo = v_codigo);
    end loop;
    new.codigo := v_codigo;
    return new;
end;
$$;
revoke execute on function public.venda_definir_codigo() from public, anon, authenticated;

create trigger venda_codigo
    before insert on public.venda
    for each row execute function public.venda_definir_codigo();

-- O código nunca muda depois de criado
create or replace function public.venda_codigo_imutavel()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    if new.codigo is distinct from old.codigo then
        raise exception 'O código da venda não pode ser alterado.';
    end if;
    return new;
end;
$$;
revoke execute on function public.venda_codigo_imutavel() from public, anon, authenticated;

create trigger venda_codigo_fixo
    before update of codigo on public.venda
    for each row execute function public.venda_codigo_imutavel();

comment on column public.venda.codigo is
    'Código de 6 caracteres para a cliente (comprovante, WhatsApp, troca). Único por empresa; gerado pelo banco; não muda.';

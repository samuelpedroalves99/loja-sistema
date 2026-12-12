-- =============================================================================
-- Etapa 6d — Fotos dos produtos (uma por cor)
-- -----------------------------------------------------------------------------
-- Decisão do Samuel (2026-12-12): cada cor do produto tem a sua foto (o biquíni
-- preto e o vermelho aparecem diferentes na consulta de estoque e na venda).
--   * Arquivo no Supabase Storage, bucket público "produtos" (foto de vitrine não
--     é dado sigiloso; link público deixa a tela leve). Caminho obrigatório:
--     <empresa_id>/<produto_id>/<cor_id>-<qualquer coisa>.<ext>
--   * Só gerente envia arquivo e escolhe a foto. Nada se apaga: trocar a foto
--     desativa a anterior (fica o histórico); o arquivo antigo continua guardado.
--   * Todo mundo da loja (inclusive o caixa) vê as fotos.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Bucket (pasta de arquivos) das fotos
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('produtos', 'produtos', true, 2 * 1024 * 1024, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
   set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- O 1º pedaço do caminho é a empresa: só gerente dela escreve ali.
create or replace function public.pode_gravar_foto(p_caminho text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_emp uuid;
begin
    begin
        v_emp := split_part(p_caminho, '/', 1)::uuid;
    exception when others then
        return false;
    end;
    return public.eh_gerente(v_emp);
end;
$$;

create policy produtos_foto_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'produtos' and public.pode_gravar_foto(name));
create policy produtos_foto_update on storage.objects for update to authenticated
    using (bucket_id = 'produtos' and public.pode_gravar_foto(name))
    with check (bucket_id = 'produtos' and public.pode_gravar_foto(name));

-- -----------------------------------------------------------------------------
-- 2. Qual é a foto de cada produto × cor
-- -----------------------------------------------------------------------------
create table public.produto_foto (
    id             uuid        primary key default gen_random_uuid(),
    empresa_id     uuid        not null references public.empresa(id),
    produto_id     uuid        not null,
    cor_id         uuid        not null,
    caminho        text        not null,          -- caminho no bucket "produtos"
    ativo          boolean     not null default true,
    desativado_em  timestamptz,
    criado_em      timestamptz not null default now(),
    criado_por     uuid        references auth.users(id),
    unique (empresa_id, id),
    foreign key (empresa_id, produto_id) references public.produto (empresa_id, id),
    foreign key (empresa_id, cor_id)     references public.cor     (empresa_id, id)
);
create unique index produto_foto_ativa_uk on public.produto_foto (produto_id, cor_id) where ativo;
create trigger produto_foto_auditoria_ins before insert on public.produto_foto
    for each row execute function public.trg_auditoria_insercao();
comment on table public.produto_foto is 'Foto de vitrine de cada produto × cor (arquivo no bucket produtos). Trocar = desativar a anterior.';

alter table public.produto_foto enable row level security;
revoke all on public.produto_foto from anon, authenticated;
grant select on public.produto_foto to authenticated;
create policy produto_foto_select on public.produto_foto for select to authenticated
    using (empresa_id in (select public.empresas_do_usuario()));

-- -----------------------------------------------------------------------------
-- 3. Gerente define / tira a foto de uma cor
-- -----------------------------------------------------------------------------
-- A tela envia o arquivo para o Storage e depois chama esta função com o caminho.
create or replace function public.definir_foto_produto(p_produto_id uuid, p_cor_id uuid, p_caminho text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_prod public.produto%rowtype;
    v_id   uuid;
begin
    select * into v_prod from public.produto where id = p_produto_id;
    if not found or not public.eh_gerente(v_prod.empresa_id) then
        raise exception 'Somente gerente da loja muda a foto do produto.';
    end if;
    perform public.usuario_atual(v_prod.empresa_id);
    if not exists (select 1 from public.sku where produto_id = p_produto_id and cor_id = p_cor_id) then
        raise exception 'Este produto não tem esta cor.';
    end if;
    if p_caminho is null or p_caminho not like v_prod.empresa_id || '/' || p_produto_id || '/%' then
        raise exception 'Caminho da foto inválido.';
    end if;
    if not exists (select 1 from storage.objects where bucket_id = 'produtos' and name = p_caminho) then
        raise exception 'A foto não chegou ao servidor. Tente enviar de novo.';
    end if;

    update public.produto_foto set ativo = false, desativado_em = now()
     where produto_id = p_produto_id and cor_id = p_cor_id and ativo;
    insert into public.produto_foto (empresa_id, produto_id, cor_id, caminho)
    values (v_prod.empresa_id, p_produto_id, p_cor_id, p_caminho)
    returning id into v_id;
    return v_id;
end;
$$;

create or replace function public.remover_foto_produto(p_produto_id uuid, p_cor_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_emp uuid;
begin
    select empresa_id into v_emp from public.produto where id = p_produto_id;
    if v_emp is null or not public.eh_gerente(v_emp) then
        raise exception 'Somente gerente da loja muda a foto do produto.';
    end if;
    update public.produto_foto set ativo = false, desativado_em = now()
     where produto_id = p_produto_id and cor_id = p_cor_id and ativo;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Permissões
-- -----------------------------------------------------------------------------
revoke execute on function public.pode_gravar_foto(text)                     from public, anon;
grant  execute on function public.pode_gravar_foto(text)                     to authenticated;   -- usada pela política do Storage
revoke execute on function public.definir_foto_produto(uuid, uuid, text)     from public, anon;
revoke execute on function public.remover_foto_produto(uuid, uuid)           from public, anon;
grant  execute on function public.definir_foto_produto(uuid, uuid, text)     to authenticated;
grant  execute on function public.remover_foto_produto(uuid, uuid)           to authenticated;

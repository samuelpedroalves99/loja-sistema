-- =============================================================================
-- Etapa 4a — Painel do gerente
-- -----------------------------------------------------------------------------
-- Uma função de leitura, só para gerente, que devolve tudo o que o painel mostra
-- (o app não lê custo nem movimento de estoque direto; por isso o cálculo mora
-- aqui, com security definer e checagem de gerente).
--
--   painel_gerente(empresa, inicio, fim)  → jsonb
--     resumo / resumo_anterior : vendas, total, peças, ticket médio, descontos,
--                                custo, lucro bruto, margem (período anterior de
--                                mesmo tamanho, para comparar)
--     por_dia                  : total e nº de vendas por dia
--     mais_vendidos            : top 10 produtos (peças e valor)
--     por_vendedora / por_canal / por_pagamento / por_categoria
--     trocas / cancelamentos   : do período
--     pendencias               : situação AGORA (não depende do período)
--
-- Regras de cálculo:
--   - Venda conta no dia em que foi FINALIZADA (horário de São Paulo).
--   - Valor por item = (bruto − desconto do item) × fator do desconto do cupom.
--   - Custo = custo gravado na inclusão do item (não muda depois).
--   - Dinheiro por forma de pagamento já desconta o troco.
--   - Cancelada depois de finalizada sai das vendas e aparece em cancelamentos.
--
-- Novo parâmetro da loja: estoque_baixo_qtd (avisar quando a peça tiver até N
-- unidades; padrão 1; 0 = só quando zerar).
-- =============================================================================

alter table public.empresa
    add column estoque_baixo_qtd smallint not null default 1 check (estoque_baixo_qtd between 0 and 100);
comment on column public.empresa.estoque_baixo_qtd is
    'Pendência "estoque baixo": peça ativa (que já teve estoque) com saldo até esta quantidade.';
grant update (estoque_baixo_qtd) on public.empresa to authenticated;   -- política empresa_update: só gerente


-- -----------------------------------------------------------------------------
-- Resumo de um intervalo (uso interno)
-- -----------------------------------------------------------------------------
create or replace function public.painel_resumo(p_empresa_id uuid, p_ini timestamptz, p_fim timestamptz)
returns jsonb
language sql
stable
set search_path = public
as $$
    with v as (
        select id, total, desconto_itens + desconto_venda as desconto
          from public.venda
         where empresa_id = p_empresa_id and status = 'finalizada'
           and finalizada_em >= p_ini and finalizada_em < p_fim
    ), i as (
        select sum(vi.quantidade) as pecas, sum(vi.quantidade * vi.custo_unit) as custo
          from public.venda_item vi
          join v on v.id = vi.venda_id
         where vi.status = 'ativo'
    )
    select jsonb_build_object(
        'vendas',    (select count(*) from v),
        'total',     coalesce((select sum(total) from v), 0),
        'pecas',     coalesce((select pecas from i), 0),
        'ticket',    coalesce(round((select avg(total) from v), 2), 0),
        'descontos', coalesce((select sum(desconto) from v), 0),
        'custo',     coalesce((select custo from i), 0),
        'lucro',     coalesce((select sum(total) from v), 0) - coalesce((select custo from i), 0),
        'margem',    case when coalesce((select sum(total) from v), 0) > 0
                          then round(100 * (1 - coalesce((select custo from i), 0) / (select sum(total) from v)), 1)
                     end);
$$;
revoke execute on function public.painel_resumo(uuid, timestamptz, timestamptz) from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- Painel completo
-- -----------------------------------------------------------------------------
create or replace function public.painel_gerente(p_empresa_id uuid, p_inicio date, p_fim date)
returns jsonb
language plpgsql
volatile                     -- usa tabela temporária
security definer
set search_path = public
as $$
declare
    c_tz     constant text := 'America/Sao_Paulo';
    v_ini    timestamptz;
    v_fim    timestamptz;
    v_dias   integer;
    v_emp    public.empresa%rowtype;
    v_res    jsonb;
begin
    if not public.eh_gerente(p_empresa_id) then
        raise exception 'Somente gerente da empresa vê o painel.';
    end if;
    if p_inicio is null or p_fim is null or p_fim < p_inicio then
        raise exception 'Período inválido.';
    end if;
    if p_fim - p_inicio > 366 then
        raise exception 'Período máximo: 1 ano.';
    end if;
    select * into v_emp from public.empresa where id = p_empresa_id;

    v_ini  := p_inicio::timestamp at time zone c_tz;
    v_fim  := (p_fim + 1)::timestamp at time zone c_tz;
    v_dias := p_fim - p_inicio + 1;

    -- vendas finalizadas do período com o fator de rateio do desconto do cupom
    create temporary table if not exists painel_venda (
        id uuid, total numeric, fator numeric, canal text, vendedor_id uuid, troco numeric, dia date
    ) on commit drop;
    truncate painel_venda;
    insert into painel_venda
    select v.id, v.total,
           case when v.valor_bruto - v.desconto_itens > 0 then v.total / (v.valor_bruto - v.desconto_itens) else 0 end,
           v.canal, v.vendedor_id, v.troco, (v.finalizada_em at time zone c_tz)::date
      from public.venda v
     where v.empresa_id = p_empresa_id and v.status = 'finalizada'
       and v.finalizada_em >= v_ini and v.finalizada_em < v_fim;

    v_res := jsonb_build_object(
        'periodo', jsonb_build_object('inicio', p_inicio, 'fim', p_fim, 'dias', v_dias),
        'resumo',          public.painel_resumo(p_empresa_id, v_ini, v_fim),
        'resumo_anterior', public.painel_resumo(p_empresa_id, v_ini - make_interval(days => v_dias), v_ini),

        'por_dia', coalesce((
            select jsonb_agg(jsonb_build_object('dia', d.dia, 'total', coalesce(x.total, 0), 'vendas', coalesce(x.vendas, 0)) order by d.dia)
              from generate_series(p_inicio, p_fim, interval '1 day') as d0(d)
              cross join lateral (select d0.d::date as dia) d
              left join (select dia, sum(total) as total, count(*) as vendas from painel_venda group by dia) x on x.dia = d.dia
        ), '[]'),

        'mais_vendidos', coalesce((
            select jsonb_agg(t order by t.total desc)
              from (select p.referencia, p.descricao,
                           sum(vi.quantidade) as pecas,
                           round(sum((vi.valor_bruto - vi.desconto_valor) * pv.fator), 2) as total
                      from painel_venda pv
                      join public.venda_item vi on vi.venda_id = pv.id and vi.status = 'ativo'
                      join public.sku k on k.id = vi.sku_id
                      join public.produto p on p.id = k.produto_id
                     group by p.id, p.referencia, p.descricao
                     order by total desc
                     limit 10) t
        ), '[]'),

        'por_categoria', coalesce((
            select jsonb_agg(t order by t.total desc)
              from (select c.nome, sum(vi.quantidade) as pecas,
                           round(sum((vi.valor_bruto - vi.desconto_valor) * pv.fator), 2) as total
                      from painel_venda pv
                      join public.venda_item vi on vi.venda_id = pv.id and vi.status = 'ativo'
                      join public.sku k on k.id = vi.sku_id
                      join public.produto p on p.id = k.produto_id
                      join public.categoria c on c.id = p.categoria_id
                     group by c.nome) t
        ), '[]'),

        'por_vendedora', coalesce((
            select jsonb_agg(t order by t.total desc)
              from (select u.nome, count(*) as vendas, sum(pv.total) as total, round(avg(pv.total), 2) as ticket
                      from painel_venda pv
                      join public.usuario_empresa u on u.id = pv.vendedor_id
                     group by u.nome) t
        ), '[]'),

        'por_canal', coalesce((
            select jsonb_agg(t order by t.total desc)
              from (select canal, count(*) as vendas, sum(total) as total from painel_venda group by canal) t
        ), '[]'),

        'por_pagamento', coalesce((
            select jsonb_agg(t order by t.total desc)
              from (select vp.forma,
                           sum(vp.valor) - case when vp.forma = 'dinheiro'
                                                then (select coalesce(sum(troco), 0) from painel_venda) else 0 end as total
                      from painel_venda pv
                      join public.venda_pagamento vp on vp.venda_id = pv.id and vp.status = 'ativo'
                     group by vp.forma) t
        ), '[]'),

        'trocas', (
            select jsonb_build_object('qtd', count(*), 'valor', coalesce(sum(valor_total), 0))
              from public.devolucao
             where empresa_id = p_empresa_id and criado_em >= v_ini and criado_em < v_fim),

        'cancelamentos', (
            select jsonb_build_object('qtd', count(*), 'valor', coalesce(sum(total), 0))
              from public.venda
             where empresa_id = p_empresa_id and status = 'cancelada' and finalizada_em is not null
               and cancelada_em >= v_ini and cancelada_em < v_fim),

        -- Pendências: retrato de agora
        'pendencias', jsonb_build_object(
            'caixas_abertos', coalesce((
                select jsonb_agg(jsonb_build_object('caixa', c.nome, 'aberta_em', s.aberta_em, 'por', u.nome) order by s.aberta_em)
                  from public.caixa_sessao s
                  join public.caixa c on c.id = s.caixa_id
                  join public.usuario_empresa u on u.id = s.aberta_por
                 where s.empresa_id = p_empresa_id and s.status = 'aberta'), '[]'),
            'vendas_em_espera', (
                select count(*) from public.venda where empresa_id = p_empresa_id and status = 'aberta'),
            'sem_preco', coalesce((
                select jsonb_agg(jsonb_build_object('referencia', p.referencia, 'descricao', p.descricao) order by p.referencia)
                  from public.produto p
                 where p.empresa_id = p_empresa_id and p.ativo
                   and not exists (select 1 from public.preco pr where pr.produto_id = p.id and pr.fim is null)), '[]'),
            'entradas_rascunho', (
                select count(*) from public.entrada where empresa_id = p_empresa_id and status = 'rascunho'),
            'estoque_baixo_qtd', v_emp.estoque_baixo_qtd,
            'estoque_baixo', coalesce((
                select jsonb_agg(t order by t.saldo, t.codigo_sku)
                  from (select k.codigo_sku, p.descricao, c.nome as cor, tm.nome as tamanho,
                               sum(m.quantidade)::integer as saldo
                          from public.sku k
                          join public.produto p on p.id = k.produto_id and p.ativo
                          join public.cor c on c.id = k.cor_id
                          join public.tamanho tm on tm.id = k.tamanho_id
                          join public.movimento_estoque m on m.sku_id = k.id      -- só peça que já teve movimento
                         where k.empresa_id = p_empresa_id and k.ativo
                         group by k.id, k.codigo_sku, p.descricao, c.nome, tm.nome
                        having sum(m.quantidade) <= v_emp.estoque_baixo_qtd
                         order by sum(m.quantidade), k.codigo_sku
                         limit 50) t), '[]')
        )
    );

    return v_res;
end;
$$;
revoke execute on function public.painel_gerente(uuid, date, date) from public, anon;
grant  execute on function public.painel_gerente(uuid, date, date) to authenticated;

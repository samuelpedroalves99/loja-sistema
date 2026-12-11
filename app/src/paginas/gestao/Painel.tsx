// Painel de resultados do gerente. Dados de painel_gerente() (banco): período escolhido
// + o período anterior de mesmo tamanho, para as variações e a linha de comparação.
import { useCallback, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  CalendarRange,
  CircleDollarSign,
  ClipboardList,
  Layers,
  Minus,
  PackageX,
  PauseCircle,
  Percent,
  Receipt,
  RefreshCw,
  ShoppingBag,
  Tag,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { reais } from '@/lib/formato'
import { mensagemErro, supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import type { TelaGestao } from './Gestao'

// ---------------------------------------------------------------- tipos
type Resumo = { vendas: number; total: number; pecas: number; ticket: number; descontos: number; custo: number; lucro: number; margem: number | null }
type Dados = {
  periodo: { inicio: string; fim: string; dias: number }
  resumo: Resumo
  resumo_anterior: Resumo
  por_dia: { dia: string; total: number; vendas: number }[]
  mais_vendidos: { referencia: string; descricao: string; pecas: number; total: number }[]
  por_categoria: { nome: string; pecas: number; total: number }[]
  por_vendedora: { nome: string; vendas: number; total: number; ticket: number }[]
  por_canal: { canal: string; vendas: number; total: number }[]
  por_pagamento: { forma: string; total: number }[]
  trocas: { qtd: number; valor: number }
  cancelamentos: { qtd: number; valor: number }
  pendencias: {
    caixas_abertos: { caixa: string; aberta_em: string; por: string }[]
    vendas_em_espera: number
    sem_preco: { referencia: string; descricao: string }[]
    entradas_rascunho: number
    estoque_baixo_qtd: number
    estoque_baixo: { codigo_sku: string; descricao: string; cor: string; tamanho: string; saldo: number }[]
  }
}
type Periodo = 'hoje' | '7d' | 'mes' | 'ano' | 'datas'

// ---------------------------------------------------------------- utilitários
const CANAL: Record<string, string> = { loja: 'Loja', instagram: 'Instagram', whatsapp: 'WhatsApp' }
const FORMA: Record<string, string> = { dinheiro: 'Dinheiro', pix: 'Pix', debito: 'Débito', credito: 'Crédito', link: 'Link', credito_loja: 'Crédito de troca' }
const CORES = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)']
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const data = (s: string) => new Date(s + 'T12:00:00')
const somaDias = (s: string, n: number) => iso(new Date(data(s).getTime() + n * 86400000))
const diasEntre = (a: string, b: string) => Math.round((data(b).getTime() - data(a).getTime()) / 86400000) + 1
const num = (n: number) => Number(n).toLocaleString('pt-BR')
const compacto = (n: number) =>
  Number(n) >= 1000 ? `${(Number(n) / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 0 })

function intervalo(p: Exclude<Periodo, 'datas'>): [string, string] {
  const hoje = new Date()
  const h = iso(hoje)
  if (p === 'hoje') return [h, h]
  if (p === '7d') return [somaDias(h, -6), h]
  if (p === 'mes') return [iso(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), h]
  return [iso(new Date(hoje.getFullYear(), 0, 1)), h]
}

function descricaoPeriodo(ini: string, fim: string) {
  const f = (s: string) => data(s).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '')
  return ini === fim ? data(ini).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' }) : `${f(ini)} a ${f(fim)}`
}

// ---------------------------------------------------------------- tela
export default function Painel({ empresaId, onIr }: { empresaId: string; onIr: (t: TelaGestao) => void }) {
  const [periodo, setPeriodo] = useState<Periodo>('mes')
  const [[ini, fim], setIntervalo] = useState<[string, string]>(intervalo('mes'))
  const [metrica, setMetrica] = useState<'total' | 'vendas'>('total')
  const [d, setD] = useState<Dados | null>(null)
  const [ant, setAnt] = useState<Dados | null>(null)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)

  const carregar = useCallback(async () => {
    if (!ini || !fim || fim < ini) return
    setErro('')
    setCarregando(true)
    try {
      const n = diasEntre(ini, fim)
      const [a, b] = await Promise.all([
        supabase.rpc('painel_gerente', { p_empresa_id: empresaId, p_inicio: ini, p_fim: fim }),
        supabase.rpc('painel_gerente', { p_empresa_id: empresaId, p_inicio: somaDias(ini, -n), p_fim: somaDias(ini, -1) }),
      ])
      if (a.error) throw a.error
      if (b.error) throw b.error
      setD(a.data as unknown as Dados)
      setAnt(b.data as unknown as Dados)
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setCarregando(false)
    }
  }, [empresaId, ini, fim])

  useEffect(() => {
    carregar()
  }, [carregar])

  function escolher(p: Periodo) {
    setPeriodo(p)
    if (p !== 'datas') setIntervalo(intervalo(p))
  }

  // Série do gráfico: por dia, ou por mês quando o período passa de ~2 meses.
  const porMes = diasEntre(ini, fim) > 62
  const serie = useMemo(() => {
    if (!d) return []
    const agrupa = (lista: Dados['por_dia']) => {
      if (!porMes) return lista.map((x) => ({ chave: x.dia, total: Number(x.total), vendas: Number(x.vendas) }))
      const m = new Map<string, { chave: string; total: number; vendas: number }>()
      for (const x of lista) {
        const k = x.dia.slice(0, 7)
        const v = m.get(k) ?? { chave: k, total: 0, vendas: 0 }
        v.total += Number(x.total)
        v.vendas += Number(x.vendas)
        m.set(k, v)
      }
      return [...m.values()]
    }
    const atual = agrupa(d.por_dia)
    const anterior = ant ? agrupa(ant.por_dia) : []
    return atual.map((x, i) => ({
      ...x,
      rotulo: porMes ? `${MESES[Number(x.chave.slice(5, 7)) - 1]}/${x.chave.slice(2, 4)}` : data(x.chave).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
      anterior: anterior[i]?.[metrica] ?? null,
    }))
  }, [d, ant, porMes, metrica])

  const rotular = useMemo(() => {
    const comValor = serie.map((x, i) => ({ i, v: Number(x[metrica]) })).filter((x) => x.v > 0)
    if (comValor.length <= 16) return new Set(comValor.map((x) => x.i))
    const ord = [...comValor].sort((p, q) => q.v - p.v)
    return new Set([comValor[comValor.length - 1].i, ord[0].i, ord[ord.length - 1].i])
  }, [serie, metrica])

  const r = d?.resumo
  const a = d?.resumo_anterior

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-6 p-4 md:p-8">
      {/* cabeçalho */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Painel</h1>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground first-letter:uppercase">
            <CalendarRange className="size-4" />
            {descricaoPeriodo(ini, fim)}
            {carregando && <RefreshCw className="ml-1 size-3.5 animate-spin" />}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={periodo} onValueChange={(v) => escolher(v as Periodo)}>
            <TabsList>
              <TabsTrigger value="hoje">Hoje</TabsTrigger>
              <TabsTrigger value="7d">7 dias</TabsTrigger>
              <TabsTrigger value="mes">Mês</TabsTrigger>
              <TabsTrigger value="ano">Ano</TabsTrigger>
              <TabsTrigger value="datas">Datas</TabsTrigger>
            </TabsList>
          </Tabs>
          {periodo === 'datas' && (
            <div className="flex items-center gap-2">
              <Input type="date" className="h-9 w-auto" value={ini} max={fim} onChange={(e) => setIntervalo([e.target.value, fim])} />
              <span className="text-sm text-muted-foreground">até</span>
              <Input type="date" className="h-9 w-auto" value={fim} min={ini} onChange={(e) => setIntervalo([ini, e.target.value])} />
            </div>
          )}
        </div>
      </div>

      {erro && <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{erro}</p>}

      {/* indicadores */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Indicador titulo="Faturamento" icone={CircleDollarSign} valor={r && reais(r.total)} atual={r?.total} anterior={a?.total} />
        <Indicador titulo="Lucro bruto" icone={TrendingUp} valor={r && reais(r.lucro)} atual={r?.lucro} anterior={a?.lucro} />
        <Indicador titulo="Margem" icone={Percent} valor={r && (r.margem == null ? '—' : `${String(r.margem).replace('.', ',')}%`)} atual={r?.margem ?? undefined} anterior={a?.margem ?? undefined} pontos />
        <Indicador titulo="Vendas" icone={Receipt} valor={r && num(r.vendas)} atual={r?.vendas} anterior={a?.vendas} />
        <Indicador titulo="Ticket médio" icone={Wallet} valor={r && reais(r.ticket)} atual={r?.ticket} anterior={a?.ticket} />
        <Indicador titulo="Peças vendidas" icone={ShoppingBag} valor={r && num(r.pecas)} atual={r?.pecas} anterior={a?.pecas} />
      </div>

      {/* gráfico principal */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div>
            <CardTitle>{metrica === 'total' ? 'Faturamento' : 'Número de vendas'} {porMes ? 'por mês' : 'por dia'}</CardTitle>
            <CardDescription className="flex items-center gap-4 pt-1">
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-chart-1" /> Período atual
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-4 border-t-2 border-dashed border-chart-3" /> Período anterior
              </span>
            </CardDescription>
          </div>
          <Tabs value={metrica} onValueChange={(v) => setMetrica(v as 'total' | 'vendas')}>
            <TabsList>
              <TabsTrigger value="total">R$</TabsTrigger>
              <TabsTrigger value="vendas">Vendas</TabsTrigger>
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent className="h-[300px] pl-0">
          {!d ? (
            <Skeleton className="ml-6 h-full" />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={serie} margin={{ top: 24, right: 24, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="rotulo" tickLine={false} axisLine={false} tickMargin={8} fontSize={12} stroke="var(--muted-foreground)" minTickGap={16} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  fontSize={12}
                  width={56}
                  stroke="var(--muted-foreground)"
                  allowDecimals={metrica === 'total'}
                  tickFormatter={(v) => (metrica === 'total' ? compacto(v) : String(v))}
                />
                <Tooltip
                  cursor={{ stroke: 'var(--ring)', strokeWidth: 1 }}
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <div className="rounded-lg border bg-popover px-3 py-2 text-sm shadow-md">
                        <p className="mb-1 font-medium">{label}</p>
                        {payload.map((p) => (
                          <p key={String(p.dataKey)} className="flex justify-between gap-6 text-muted-foreground">
                            <span>{p.dataKey === 'anterior' ? 'Anterior' : 'Atual'}</span>
                            <span className="font-medium text-foreground tabular-nums">{metrica === 'total' ? reais(Number(p.value ?? 0)) : num(Number(p.value ?? 0))}</span>
                          </p>
                        ))}
                      </div>
                    ) : null
                  }
                />
                <Area type="monotone" dataKey={metrica} stroke="var(--chart-1)" strokeWidth={2.5} fill="url(#gradArea)" dot={{ r: 2.5, fill: 'var(--chart-1)', strokeWidth: 0 }} activeDot={{ r: 5 }}>
                  <LabelList
                    dataKey={metrica}
                    content={(props) => {
                      const { x, y, index, value } = props as { x?: number; y?: number; index?: number; value?: number }
                      if (x == null || y == null || index == null || !Number(value)) return null
                      if (!rotular.has(index)) return null
                      const texto = metrica === 'total' ? compacto(Number(value)) : String(value)
                      return (
                        <text x={x} y={y - 10} textAnchor={index === serie.length - 1 ? 'end' : 'middle'} fontSize={11} fontWeight={600} fill="var(--foreground)">
                          {texto}
                        </text>
                      )
                    }}
                  />
                </Area>
                <Line type="monotone" dataKey="anterior" stroke="var(--chart-3)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* distribuição */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Rosca titulo="Por canal" icone={Layers} itens={(d?.por_canal ?? []).map((x) => ({ nome: CANAL[x.canal] ?? x.canal, valor: Number(x.total), extra: `${x.vendas} venda(s)` }))} />
        <Rosca titulo="Formas de pagamento" icone={Banknote} itens={(d?.por_pagamento ?? []).map((x) => ({ nome: FORMA[x.forma] ?? x.forma, valor: Number(x.total) }))} />
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Tag className="size-4 text-muted-foreground" /> Por categoria
            </CardTitle>
          </CardHeader>
          <CardContent className="h-[220px] pl-0">
            {(d?.por_categoria ?? []).length === 0 ? (
              <Vazio />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d!.por_categoria.map((x) => ({ ...x, total: Number(x.total) }))} layout="vertical" margin={{ left: 8, right: 24 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="nome" width={110} tickLine={false} axisLine={false} fontSize={12} stroke="var(--muted-foreground)" />
                  <Tooltip cursor={{ fill: 'var(--muted)' }} formatter={(v) => reais(Number(v))} labelClassName="font-medium" />
                  <Bar dataKey="total" name="Faturamento" radius={[0, 6, 6, 0]} fill="var(--chart-2)" barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* rankings */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="text-base">Mais vendidos</CardTitle>
            <CardDescription>Top 10 produtos do período (valor já com descontos)</CardDescription>
          </CardHeader>
          <CardContent>
            {(d?.mais_vendidos ?? []).length === 0 ? (
              <Vazio />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8">#</TableHead>
                    <TableHead>Produto</TableHead>
                    <TableHead className="text-right">Peças</TableHead>
                    <TableHead className="text-right">Faturamento</TableHead>
                    <TableHead className="w-[22%]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d!.mais_vendidos.map((p, i) => (
                    <TableRow key={p.referencia}>
                      <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                      <TableCell>
                        <p className="font-medium">{p.descricao}</p>
                        <p className="font-mono text-xs text-muted-foreground">{p.referencia}</p>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{num(p.pecas)}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{reais(p.total)}</TableCell>
                      <TableCell>
                        <div className="h-1.5 rounded-full bg-muted">
                          <div className="h-1.5 rounded-full bg-chart-1" style={{ width: `${(Number(p.total) / Number(d!.mais_vendidos[0].total)) * 100}%` }} />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Vendedoras</CardTitle>
            <CardDescription>Faturamento e ticket médio</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {(d?.por_vendedora ?? []).length === 0 && <Vazio />}
            {d?.por_vendedora.map((v) => (
              <div key={v.nome} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium">{v.nome}</span>
                  <span className="font-medium tabular-nums">{reais(v.total)}</span>
                </div>
                <div className="h-2 rounded-full bg-muted">
                  <div className="h-2 rounded-full bg-chart-2" style={{ width: `${(Number(v.total) / Number(d.por_vendedora[0].total)) * 100}%` }} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {v.vendas} venda(s) · ticket {reais(v.ticket)}
                </p>
              </div>
            ))}
            <div className="grid grid-cols-2 gap-3 border-t pt-4 text-sm">
              <div>
                <p className="text-muted-foreground">Trocas</p>
                <p className="font-medium">
                  {d?.trocas.qtd ?? 0} · {reais(d?.trocas.valor ?? 0)}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Cancelamentos</p>
                <p className="font-medium">
                  {d?.cancelamentos.qtd ?? 0} · {reais(d?.cancelamentos.valor ?? 0)}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Descontos dados</p>
                <p className="font-medium">{reais(r?.descontos ?? 0)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Custo das peças</p>
                <p className="font-medium">{reais(r?.custo ?? 0)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {d && <Pendencias p={d.pendencias} empresaId={empresaId} onIr={onIr} onSalvou={carregar} />}
    </div>
  )
}

// ---------------------------------------------------------------- componentes
function Indicador({
  titulo,
  icone: Icone,
  valor,
  atual,
  anterior,
  pontos,
}: {
  titulo: string
  icone: ComponentType<{ className?: string }>
  valor?: string
  atual?: number
  anterior?: number
  pontos?: boolean
}) {
  let variacao: ReactNode = <span className="text-muted-foreground">sem base anterior</span>
  if (atual != null && anterior != null && Number(anterior) !== 0) {
    const dif = pontos ? Number(atual) - Number(anterior) : ((Number(atual) - Number(anterior)) / Math.abs(Number(anterior))) * 100
    const sobe = dif > 0.05
    const desce = dif < -0.05
    const Seta = sobe ? ArrowUpRight : desce ? ArrowDownRight : Minus
    variacao = (
      <Badge variant="secondary" className={cn('gap-0.5 px-1.5 font-medium', sobe && 'bg-positivo/10 text-positivo', desce && 'bg-negativo/10 text-negativo')}>
        <Seta className="size-3" />
        {Math.abs(dif).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}
        {pontos ? ' p.p.' : '%'}
      </Badge>
    )
  } else if (atual != null && Number(atual) > 0) {
    variacao = <Badge className="bg-positivo/10 px-1.5 text-positivo">novo</Badge>
  }
  return (
    <Card className="gap-2 py-4">
      <CardContent className="space-y-2 px-4">
        <div className="flex items-center justify-between text-muted-foreground">
          <span className="text-xs font-medium tracking-wide uppercase">{titulo}</span>
          <Icone className="size-4" />
        </div>
        {valor == null ? <Skeleton className="h-7 w-24" /> : <p className="text-xl font-semibold tracking-tight tabular-nums">{valor}</p>}
        <div className="flex items-center gap-1.5 text-xs">
          {variacao}
          <span className="text-muted-foreground">vs anterior</span>
        </div>
      </CardContent>
    </Card>
  )
}

function Rosca({ titulo, icone: Icone, itens }: { titulo: string; icone: ComponentType<{ className?: string }>; itens: { nome: string; valor: number; extra?: string }[] }) {
  const total = itens.reduce((s, i) => s + i.valor, 0)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Icone className="size-4 text-muted-foreground" /> {titulo}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {itens.length === 0 ? (
          <Vazio />
        ) : (
          <div className="flex items-center gap-4">
            <div className="relative size-[150px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={itens} dataKey="valor" nameKey="nome" innerRadius={48} outerRadius={70} paddingAngle={2} strokeWidth={0}>
                    {itens.map((_, i) => (
                      <Cell key={i} fill={CORES[i % CORES.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => reais(Number(v))} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase">Total</p>
                  <p className="text-sm font-semibold">{compacto(total)}</p>
                </div>
              </div>
            </div>
            <ul className="min-w-0 flex-1 space-y-2 text-sm">
              {itens.map((i, k) => (
                <li key={i.nome} className="flex items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: CORES[k % CORES.length] }} />
                  <span className="flex-1 truncate">{i.nome}</span>
                  <span className="text-muted-foreground tabular-nums">{total ? Math.round((i.valor / total) * 100) : 0}%</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function Vazio() {
  return <p className="py-8 text-center text-sm text-muted-foreground">Sem vendas no período.</p>
}

function Pendencias({ p, empresaId, onIr, onSalvou }: { p: Dados['pendencias']; empresaId: string; onIr: (t: TelaGestao) => void; onSalvou: () => void }) {
  const [limite, setLimite] = useState(String(p.estoque_baixo_qtd))
  const [erro, setErro] = useState('')
  const itens: { icone: ComponentType<{ className?: string }>; texto: string; acao?: { nome: string; tela: TelaGestao }; alerta?: boolean }[] = []
  for (const c of p.caixas_abertos) {
    const horas = (Date.now() - new Date(c.aberta_em).getTime()) / 3600000
    itens.push({
      icone: ClipboardList,
      texto: `${c.caixa} aberto desde ${new Date(c.aberta_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} por ${c.por}${horas > 16 ? ' — aberto há muito tempo' : ''}`,
      alerta: horas > 16,
    })
  }
  if (p.vendas_em_espera) itens.push({ icone: PauseCircle, texto: `${p.vendas_em_espera} venda(s) em andamento no caixa` })
  if (p.entradas_rascunho) itens.push({ icone: Receipt, texto: `${p.entradas_rascunho} entrada(s) de mercadoria em rascunho`, acao: { nome: 'Ver entradas', tela: 'entradas' } })
  if (p.sem_preco.length)
    itens.push({
      icone: PackageX,
      texto: `${p.sem_preco.length} produto(s) sem preço não podem ser vendidos: ${p.sem_preco.slice(0, 4).map((x) => x.descricao).join(', ')}${p.sem_preco.length > 4 ? '…' : ''}`,
      acao: { nome: 'Definir preço', tela: 'produtos' },
      alerta: true,
    })

  async function salvar() {
    const n = Number(limite)
    if (!Number.isInteger(n) || n < 0 || n > 100) return setErro('Use um número de 0 a 100.')
    const { error } = await supabase.from('empresa').update({ estoque_baixo_qtd: n }).eq('id', empresaId)
    if (error) return setErro(mensagemErro(error))
    setErro('')
    onSalvou()
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="size-4 text-muted-foreground" /> Pendências
            {itens.length > 0 && <Badge variant="secondary">{itens.length}</Badge>}
          </CardTitle>
          <CardDescription>Situação de agora</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {itens.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Nada pendente.</p>}
          {itens.map((i, k) => (
            <div key={k} className={cn('flex items-start gap-3 rounded-lg border p-3 text-sm', i.alerta && 'border-negativo/25 bg-negativo/5')}>
              <i.icone className={cn('mt-0.5 size-4 shrink-0', i.alerta ? 'text-negativo' : 'text-muted-foreground')} />
              <p className="flex-1">{i.texto}</p>
              {i.acao && (
                <Button variant="outline" size="sm" onClick={() => onIr(i.acao!.tela)}>
                  {i.acao.nome}
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <PackageX className="size-4 text-muted-foreground" /> Estoque baixo
            {p.estoque_baixo.length > 0 && <Badge variant="secondary">{p.estoque_baixo.length === 50 ? '50+' : p.estoque_baixo.length}</Badge>}
          </CardTitle>
          <CardDescription className="flex flex-wrap items-center gap-2 pt-1">
            Avisar com até
            <Input className="h-8 w-16 text-center" inputMode="numeric" value={limite} onChange={(e) => setLimite(e.target.value.replace(/\D/g, ''))} />
            unidade(s)
            {limite !== String(p.estoque_baixo_qtd) && (
              <Button size="sm" onClick={salvar}>
                Salvar
              </Button>
            )}
            {erro && <span className="text-destructive">{erro}</span>}
          </CardDescription>
        </CardHeader>
        <CardContent className="max-h-[320px] overflow-y-auto">
          {p.estoque_baixo.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nenhuma peça com estoque baixo.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Peça</TableHead>
                  <TableHead>Código</TableHead>
                  <TableHead className="text-right">Saldo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {p.estoque_baixo.map((e) => (
                  <TableRow key={e.codigo_sku}>
                    <TableCell>
                      <p className="font-medium">{e.descricao}</p>
                      <p className="text-xs text-muted-foreground">
                        {e.cor} · {e.tamanho}
                      </p>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{e.codigo_sku}</TableCell>
                    <TableCell className={cn('text-right font-semibold tabular-nums', e.saldo <= 0 && 'text-negativo')}>{e.saldo}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

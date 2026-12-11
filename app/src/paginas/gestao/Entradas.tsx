// Gestão › Entrada de mercadoria. Rascunho → escolhe o produto → digita a quantidade
// em cada cor × tamanho → finaliza (o estoque sobe e o custo médio é recalculado no banco).
// Cancelar entrada finalizada = estorno. Finalizada → imprimir etiquetas.
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, ChevronRight, Loader2, PackageOpen, Plus, Search, Tag, Trash2, Truck, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import Etiquetas from '@/componentes/Etiquetas'
import { carregarCatalogo, precosVigentes, type Cor, type Tamanho } from '@/lib/catalogo'
import { lerReais, reais, reaisCampo } from '@/lib/formato'
import { useSessao } from '@/lib/sessao'
import { mensagemErro, supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Mensagem, Pagina, useConfirmar } from './comum'

type Entrada = { id: string; numero: number; status: string; criado_em: string; observacao: string | null; local_id: string }
type Item = { sku_id: string; quantidade: number; custo_unit: number }
type Produto = { id: string; referencia: string; descricao: string }
type Sku = { id: string; produto_id: string; codigo_sku: string; cor_id: string; tamanho_id: string; ativo: boolean }

const STATUS: Record<string, string> = { rascunho: 'Em digitação', finalizada: 'Finalizada', cancelada: 'Cancelada' }

function SeloStatus({ status }: { status: string }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'font-normal',
        status === 'rascunho' && 'border-primary/40 bg-primary/10 text-primary',
        status === 'finalizada' && 'border-positivo/30 bg-positivo/10 text-positivo',
        status === 'cancelada' && 'text-muted-foreground',
      )}
    >
      {STATUS[status]}
    </Badge>
  )
}

export default function Entradas() {
  const { atual } = useSessao()
  const empresaId = atual!.empresa_id
  const [entradas, setEntradas] = useState<Entrada[]>([])
  const [locais, setLocais] = useState<{ id: string; nome: string }[]>([])
  const [aberta, setAberta] = useState<Entrada | null>(null)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(true)

  const carregar = useCallback(async () => {
    const [e, l] = await Promise.all([
      supabase.from('entrada').select('id, numero, status, criado_em, observacao, local_id').eq('empresa_id', empresaId).order('numero', { ascending: false }).limit(50),
      supabase.from('local').select('id, nome').eq('empresa_id', empresaId).eq('ativo', true).order('nome'),
    ])
    setCarregando(false)
    if (e.error) return setErro(mensagemErro(e.error))
    setEntradas(e.data as Entrada[])
    setLocais(l.data ?? [])
  }, [empresaId])

  useEffect(() => {
    carregar()
  }, [carregar])

  async function nova(localId: string) {
    setErro('')
    const { data, error } = await supabase.rpc('criar_entrada', { p_local_id: localId })
    if (error) return setErro(mensagemErro(error))
    const { data: ent } = await supabase.from('entrada').select('id, numero, status, criado_em, observacao, local_id').eq('id', data as string).single()
    setAberta(ent as Entrada)
  }

  if (aberta) {
    return (
      <EditorEntrada
        entrada={aberta}
        empresaId={empresaId}
        localNome={locais.find((l) => l.id === aberta.local_id)?.nome ?? ''}
        onVoltar={async () => {
          setAberta(null)
          await carregar()
        }}
      />
    )
  }

  const rascunhos = entradas.filter((e) => e.status === 'rascunho').length

  return (
    <Pagina
      titulo="Entrada de mercadoria"
      descricao="Registre as peças que chegaram. O estoque sobe quando a entrada é finalizada."
      acoes={locais.map((l) => (
        <Button key={l.id} onClick={() => nova(l.id)}>
          <Plus /> Nova entrada{locais.length > 1 ? ` · ${l.nome}` : ''}
        </Button>
      ))}
    >
      <Mensagem>{erro}</Mensagem>
      {rascunhos > 0 && (
        <Mensagem tipo="info">
          {rascunhos} {rascunhos === 1 ? 'entrada está' : 'entradas estão'} em digitação. As peças só entram no estoque depois de finalizar.
        </Mensagem>
      )}

      <Card className="overflow-hidden py-0">
        <div className="hidden grid-cols-[110px_1fr_140px_130px_24px] gap-4 border-b bg-muted/50 px-5 py-2.5 text-xs font-medium text-muted-foreground uppercase md:grid">
          <span>Entrada</span>
          <span>Data · local</span>
          <span />
          <span>Situação</span>
          <span />
        </div>
        {carregando && (
          <div className="grid place-items-center py-12">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        )}
        {!carregando && entradas.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-14 text-center">
            <Truck className="size-8 text-muted-foreground/60" />
            <p className="text-sm text-muted-foreground">Nenhuma entrada ainda. Clique em "Nova entrada" quando a mercadoria chegar.</p>
          </div>
        )}
        <div className="divide-y">
          {entradas.map((e) => (
            <button
              key={e.id}
              onClick={() => setAberta(e)}
              className={cn(
                'grid w-full grid-cols-[1fr_auto] items-center gap-4 px-5 py-3.5 text-left transition-colors hover:bg-secondary/60 md:grid-cols-[110px_1fr_140px_130px_24px]',
                e.status === 'cancelada' && 'opacity-60',
              )}
            >
              <span className="font-semibold">nº {e.numero}</span>
              <span className="hidden text-sm text-muted-foreground md:block">
                {new Date(e.criado_em).toLocaleDateString('pt-BR')} · {locais.find((l) => l.id === e.local_id)?.nome}
                {e.observacao ? ` · ${e.observacao}` : ''}
              </span>
              <span className="hidden md:block" />
              <SeloStatus status={e.status} />
              <ChevronRight className="hidden size-4 text-muted-foreground md:block" />
            </button>
          ))}
        </div>
      </Card>
    </Pagina>
  )
}

function EditorEntrada({ entrada, empresaId, localNome, onVoltar }: { entrada: Entrada; empresaId: string; localNome: string; onVoltar: () => void }) {
  const [status, setStatus] = useState(entrada.status)
  const [itens, setItens] = useState<Item[]>([])
  const [produtos, setProdutos] = useState<Produto[]>([])
  const [skus, setSkus] = useState<Sku[]>([])
  const [cores, setCores] = useState<Cor[]>([])
  const [tamanhos, setTamanhos] = useState<Tamanho[]>([])
  const [custos, setCustos] = useState<Map<string, { preco: number; custo: number }>>(new Map())
  const [busca, setBusca] = useState('')
  const [produto, setProduto] = useState<Produto | null>(null)
  const [qtds, setQtds] = useState<Record<string, string>>({})
  const [custo, setCusto] = useState('')
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [etiquetas, setEtiquetas] = useState(false)
  const [cancelando, setCancelando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const { confirmar, dialogo } = useConfirmar()
  const editavel = status === 'rascunho'

  const carregar = useCallback(async () => {
    const [i, p, s, cat, pr, e] = await Promise.all([
      supabase.from('entrada_item').select('sku_id, quantidade, custo_unit').eq('entrada_id', entrada.id),
      supabase.from('produto').select('id, referencia, descricao').eq('empresa_id', empresaId).eq('ativo', true).order('descricao'),
      supabase.from('sku').select('id, produto_id, codigo_sku, cor_id, tamanho_id, ativo').eq('empresa_id', empresaId),
      carregarCatalogo(empresaId),
      precosVigentes(empresaId),
      supabase.from('entrada').select('status').eq('id', entrada.id).single(),
    ])
    const er = i.error ?? p.error ?? s.error ?? e.error
    if (er) throw er
    setItens((i.data ?? []).map((x) => ({ ...x, quantidade: Number(x.quantidade), custo_unit: Number(x.custo_unit) })))
    setProdutos(p.data as Produto[])
    setSkus(s.data as Sku[])
    setCores(cat.cores)
    setTamanhos(cat.tamanhos)
    setCustos(pr)
    setStatus(e.data!.status)
  }, [entrada.id, empresaId])

  useEffect(() => {
    carregar().catch((e) => setErro(mensagemErro(e)))
  }, [carregar])

  async function executar(op: () => Promise<string | void>, ok = '') {
    setErro('')
    setAviso('')
    setOcupado(true)
    try {
      const msg = await op()
      await carregar()
      setAviso(msg || ok)
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  const sku = (id: string) => skus.find((s) => s.id === id)
  const nomeCor = (id: string) => cores.find((c) => c.id === id)?.nome ?? ''
  const nomeTam = (id: string) => tamanhos.find((t) => t.id === id)?.nome ?? ''
  const ordemTam = (id: string) => tamanhos.find((t) => t.id === id)?.ordem ?? 0
  const nomeProd = (id: string) => produtos.find((p) => p.id === id)?.descricao ?? ''

  function escolher(p: Produto) {
    setProduto(p)
    setQtds({})
    const c = custos.get(p.id)
    setCusto(c ? reaisCampo(c.custo) : '')
  }

  function adicionar() {
    if (!produto) return
    const c = lerReais(custo)
    if (!(c >= 0)) return setErro('Informe o custo de cada peça (o que você pagou).')
    const novos = Object.entries(qtds).filter(([, q]) => Number(q) > 0)
    if (novos.length === 0) return setErro('Digite a quantidade em pelo menos uma cor/tamanho.')
    executar(async () => {
      for (const [skuId, q] of novos) {
        const ja = itens.find((i) => i.sku_id === skuId)?.quantidade ?? 0
        const { error } = await supabase.rpc('salvar_item_entrada', { p_entrada_id: entrada.id, p_sku_id: skuId, p_quantidade: ja + Number(q), p_custo_unit: c })
        if (error) throw error
      }
      setProduto(null)
      setBusca('')
    }, `${produto.descricao} adicionado.`)
  }

  function remover(skuId: string) {
    executar(async () => {
      const { error } = await supabase.rpc('salvar_item_entrada', { p_entrada_id: entrada.id, p_sku_id: skuId, p_quantidade: 0, p_custo_unit: 0 })
      if (error) throw error
    })
  }

  function finalizar() {
    confirmar(
      'Finalizar a entrada?',
      <p>
        As {totalPecas} peças entram no estoque de {localNome} agora e o custo médio dos produtos é atualizado.
      </p>,
      'Finalizar entrada',
      () =>
        executar(async () => {
          const { data, error } = await supabase.rpc('finalizar_entrada', { p_entrada_id: entrada.id })
          if (error) throw error
          const semPreco = ((data as { produtos_sem_preco?: string[] })?.produtos_sem_preco ?? []).length
          return semPreco
            ? `Entrada finalizada. Atenção: ${semPreco} produto(s) sem preço — defina o preço em Produtos para poder vender.`
            : 'Entrada finalizada. As peças já estão no estoque.'
        }),
    )
  }

  function cancelar() {
    if (motivo.trim().length < 3) return
    setCancelando(false)
    executar(async () => {
      const { error } = await supabase.rpc('cancelar_entrada', { p_entrada_id: entrada.id, p_motivo: motivo.trim() })
      if (error) throw error
      setMotivo('')
    }, 'Entrada cancelada.')
  }

  const termo = busca.trim().toLowerCase()
  const encontrados = termo.length >= 2 ? produtos.filter((p) => p.descricao.toLowerCase().includes(termo) || p.referencia.includes(termo)).slice(0, 8) : []
  const skusProd = produto ? skus.filter((s) => s.produto_id === produto.id && s.ativo) : []
  const coresProd = [...new Set(skusProd.map((s) => s.cor_id))]
  const tamProd = [...new Set(skusProd.map((s) => s.tamanho_id))].sort((a, b) => ordemTam(a) - ordemTam(b))
  const totalPecas = itens.reduce((s, i) => s + i.quantidade, 0)
  const totalValor = itens.reduce((s, i) => s + i.quantidade * i.custo_unit, 0)
  const itensOrdenados = [...itens].sort((a, b) => (sku(a.sku_id)?.codigo_sku ?? '').localeCompare(sku(b.sku_id)?.codigo_sku ?? ''))
  const somaGrade = Object.values(qtds).reduce((s, q) => s + (Number(q) || 0), 0)

  if (etiquetas)
    return (
      <Etiquetas
        empresaId={empresaId}
        pecas={itens.map((x) => ({ sku_id: x.sku_id, quantidade: x.quantidade }))}
        titulo={`Entrada nº ${entrada.numero}`}
        onVoltar={() => setEtiquetas(false)}
      />
    )

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-8">
      {dialogo}
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={onVoltar}>
          <ArrowLeft /> Entradas
        </Button>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
              Entrada nº {entrada.numero} <SeloStatus status={status} />
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {localNome} · {new Date(entrada.criado_em).toLocaleDateString('pt-BR')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {status === 'finalizada' && (
              <Button onClick={() => setEtiquetas(true)}>
                <Tag /> Imprimir etiquetas
              </Button>
            )}
            {status !== 'cancelada' && (
              <Button variant="ghost" className="text-destructive hover:text-destructive" disabled={ocupado} onClick={() => setCancelando(true)}>
                <X /> {editavel ? 'Descartar' : 'Cancelar (estorno)'}
              </Button>
            )}
          </div>
        </div>
      </div>

      <Mensagem>{erro}</Mensagem>
      {aviso && <Mensagem tipo="ok">{aviso}</Mensagem>}

      <div className={cn('grid gap-6', editavel && 'lg:grid-cols-[1fr_380px]')}>
        {editavel && (
          <Card>
            {!produto ? (
              <>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <PackageOpen className="size-4 text-muted-foreground" /> Adicionar produto
                  </CardTitle>
                  <CardDescription>Busque o produto e depois digite as quantidades por cor e tamanho.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="relative">
                    <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input autoFocus className="h-11 pl-9" placeholder="Nome ou referência do produto" value={busca} onChange={(e) => setBusca(e.target.value)} />
                  </div>
                  <div className="divide-y rounded-lg border empty:hidden">
                    {encontrados.map((p) => (
                      <button key={p.id} className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-secondary/60" onClick={() => escolher(p)}>
                        <span className="font-medium">{p.descricao}</span>
                        <span className="font-mono text-xs text-muted-foreground">{p.referencia}</span>
                      </button>
                    ))}
                  </div>
                  {termo.length >= 2 && encontrados.length === 0 && <p className="py-2 text-sm text-muted-foreground">Nenhum produto. Cadastre em Produtos e preços.</p>}
                </CardContent>
              </>
            ) : (
              <>
                <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                  <div>
                    <CardTitle className="text-base">{produto.descricao}</CardTitle>
                    <CardDescription>Quantas peças chegaram de cada cor e tamanho?</CardDescription>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setProduto(null)}>
                    Trocar produto
                  </Button>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="overflow-x-auto">
                    <table className="border-separate border-spacing-1.5 text-sm">
                      <thead>
                        <tr>
                          <th />
                          {tamProd.map((t) => (
                            <th key={t} className="text-center text-xs font-medium text-muted-foreground">
                              {nomeTam(t)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {coresProd.map((c) => (
                          <tr key={c}>
                            <th className="pr-2 text-left font-medium whitespace-nowrap">{nomeCor(c)}</th>
                            {tamProd.map((t) => {
                              const s = skusProd.find((x) => x.cor_id === c && x.tamanho_id === t)
                              return (
                                <td key={t}>
                                  {s ? (
                                    <Input
                                      className="h-11 w-16 text-center text-base font-semibold"
                                      inputMode="numeric"
                                      placeholder="0"
                                      value={qtds[s.id] ?? ''}
                                      onChange={(e) => setQtds({ ...qtds, [s.id]: e.target.value.replace(/\D/g, '') })}
                                    />
                                  ) : (
                                    <span className="block w-16 text-center text-muted-foreground">—</span>
                                  )}
                                </td>
                              )
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="custo">Custo de cada peça (R$)</Label>
                      <Input id="custo" className="w-40" inputMode="decimal" value={custo} onChange={(e) => setCusto(e.target.value)} />
                    </div>
                    <Button disabled={ocupado || somaGrade === 0} onClick={adicionar}>
                      {ocupado ? <Loader2 className="animate-spin" /> : <Plus />} Adicionar {somaGrade > 0 ? `${somaGrade} peça(s)` : ''}
                    </Button>
                  </div>
                </CardContent>
              </>
            )}
          </Card>
        )}

        <Card className="py-0">
          <div className="flex items-center justify-between border-b px-5 py-3">
            <p className="text-sm font-medium">Peças nesta entrada</p>
            <p className="text-xs text-muted-foreground">
              {totalPecas} peças · {reais(totalValor)}
            </p>
          </div>
          <div className="max-h-[60vh] divide-y overflow-y-auto">
            {itensOrdenados.map((i) => {
              const s = sku(i.sku_id)
              return (
                <div key={i.sku_id} className="flex items-center gap-3 px-5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{nomeProd(s?.produto_id ?? '')}</p>
                    <p className="text-xs text-muted-foreground">
                      {nomeCor(s?.cor_id ?? '')} · {nomeTam(s?.tamanho_id ?? '')} · <span className="font-mono">{s?.codigo_sku}</span>
                    </p>
                  </div>
                  <span className="text-sm tabular-nums">
                    <strong>{i.quantidade}</strong> <span className="text-muted-foreground">× {reais(i.custo_unit)}</span>
                  </span>
                  {editavel && (
                    <Button variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-destructive" disabled={ocupado} onClick={() => remover(i.sku_id)}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
              )
            })}
            {itens.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">Nenhuma peça ainda.</p>}
          </div>
          {editavel && (
            <div className="border-t p-4">
              <Button size="lg" className="w-full" disabled={ocupado || itens.length === 0} onClick={finalizar}>
                <CheckCircle2 /> Finalizar entrada
              </Button>
            </div>
          )}
        </Card>
      </div>

      <Dialog open={cancelando} onOpenChange={setCancelando}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editavel ? 'Descartar esta entrada?' : 'Cancelar esta entrada?'}</DialogTitle>
            <DialogDescription>
              {editavel ? 'Nada entrou no estoque ainda.' : 'As peças saem do estoque (estorno). Só é possível se elas ainda estiverem no local.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="motivo">Motivo</Label>
            <Textarea id="motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: lançada em duplicidade" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelando(false)}>
              Voltar
            </Button>
            <Button variant="destructive" disabled={motivo.trim().length < 3} onClick={cancelar}>
              {editavel ? 'Descartar' : 'Cancelar entrada'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

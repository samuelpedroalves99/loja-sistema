// Gestão › um produto. Preço e custo (novo preço vale a partir de agora),
// grade cor × tamanho com saldo, código e EAN, novas combinações, descrição e fora de linha.
// 6d: foto de cada cor (câmera ou galeria do celular; reduzida antes de enviar).
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, Ban, CircleDollarSign, Grid3x3, ImageOff, ImagePlus, Images, Loader2, Pencil, Plus, RotateCcw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { precosVigentes, type Categoria, type Cor, type Tamanho } from '@/lib/catalogo'
import { lerReais, reais, reaisCampo } from '@/lib/formato'
import { chaveFoto, enviarFoto, fotosDosProdutos, tirarFoto } from '@/lib/fotos'
import { mensagemErro, supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Chip, Mensagem, useConfirmar } from './comum'

type Props = { produtoId: string; empresaId: string; tamanhos: Tamanho[]; cores: Cor[]; categorias: Categoria[]; onVoltar: () => void }
type Prod = { id: string; referencia: string; descricao: string; categoria_id: string; ativo: boolean }
type Sku = { id: string; codigo_sku: string; ean: string; cor_id: string; tamanho_id: string; ativo: boolean }

export default function ProdutoDetalhe({ produtoId, empresaId, tamanhos, cores, categorias, onVoltar }: Props) {
  const [prod, setProd] = useState<Prod | null>(null)
  const [skus, setSkus] = useState<Sku[]>([])
  const [saldos, setSaldos] = useState<Map<string, number>>(new Map())
  const [preco, setPreco] = useState('')
  const [custo, setCusto] = useState('')
  const [atual, setAtual] = useState<{ preco: number; custo: number } | null>(null)
  const [descricao, setDescricao] = useState('')
  const [novasCores, setNovasCores] = useState<string[]>([])
  const [novosTam, setNovosTam] = useState<string[]>([])
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [fotos, setFotos] = useState<Map<string, string>>(new Map())
  const [enviandoCor, setEnviandoCor] = useState<string | null>(null)
  const { confirmar, dialogo } = useConfirmar()

  const carregar = useCallback(async () => {
    const [p, s, pr, f] = await Promise.all([
      supabase.from('produto').select('id, referencia, descricao, categoria_id, ativo').eq('id', produtoId).single(),
      supabase.from('sku').select('id, codigo_sku, ean, cor_id, tamanho_id, ativo').eq('produto_id', produtoId).order('codigo_sku'),
      precosVigentes(empresaId),
      fotosDosProdutos(supabase, [produtoId]),
    ])
    if (p.error) throw p.error
    if (s.error) throw s.error
    setFotos(f)
    setProd(p.data as Prod)
    setDescricao(p.data.descricao)
    const lista = (s.data ?? []) as Sku[]
    setSkus(lista)
    const vig = pr.get(produtoId) ?? null
    setAtual(vig)
    setPreco(vig ? reaisCampo(vig.preco) : '')
    setCusto(vig ? reaisCampo(vig.custo) : '')
    if (lista.length) {
      const { data: sal } = await supabase.from('saldo_estoque').select('sku_id, saldo').in('sku_id', lista.map((x) => x.id))
      const m = new Map<string, number>()
      for (const r of sal ?? []) m.set(r.sku_id!, (m.get(r.sku_id!) ?? 0) + Number(r.saldo))
      setSaldos(m)
    }
  }, [produtoId, empresaId])

  useEffect(() => {
    carregar().catch((e) => setErro(mensagemErro(e)))
  }, [carregar])

  async function executar(op: () => Promise<void>, ok: string) {
    setErro('')
    setAviso('')
    setOcupado(true)
    try {
      await op()
      await carregar()
      setAviso(ok)
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  if (!prod)
    return (
      <div className="grid min-h-[50vh] place-items-center text-sm text-muted-foreground">
        {erro || <Loader2 className="size-5 animate-spin" />}
      </div>
    )

  const categoria = categorias.find((c) => c.id === prod.categoria_id)
  const nomeCor = (id: string) => cores.find((c) => c.id === id)?.nome ?? '?'
  const nomeTam = (id: string) => tamanhos.find((t) => t.id === id)?.nome ?? '?'
  const ordemTam = (id: string) => tamanhos.find((t) => t.id === id)?.ordem ?? 0
  const coresUsadas = [...new Set(skus.map((s) => s.cor_id))]
  const tamUsados = [...new Set(skus.map((s) => s.tamanho_id))].sort((a, b) => ordemTam(a) - ordemTam(b))
  const total = [...saldos.values()].reduce((a, b) => a + b, 0)
  const alternar = (lista: string[], id: string) => (lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id])
  const pv = lerReais(preco)
  const pc = lerReais(custo)

  function salvarPreco(e: FormEvent) {
    e.preventDefault()
    if (!(pv > 0) || !(pc >= 0)) return setErro('Preço maior que zero e custo zero ou mais.')
    executar(async () => {
      const { error } = await supabase.rpc('definir_preco', { p_produto_id: produtoId, p_preco_venda: pv, p_custo: pc })
      if (error) throw error
    }, 'Preço atualizado. Vale a partir de agora.')
  }

  async function escolherFoto(corId: string, arquivo: File | undefined) {
    if (!arquivo) return
    setEnviandoCor(corId)
    await executar(() => enviarFoto(supabase, empresaId, produtoId, corId, arquivo), `Foto da cor ${nomeCor(corId)} salva.`)
    setEnviandoCor(null)
  }

  function removerFoto(corId: string) {
    confirmar(
      `Tirar a foto da cor ${nomeCor(corId)}?`,
      <p>O produto fica sem foto nesta cor até você enviar outra.</p>,
      'Tirar foto',
      () => executar(() => tirarFoto(supabase, produtoId, corId), 'Foto retirada.'),
      true,
    )
  }

  function alternarLinha() {
    const tirar = prod!.ativo
    const fazer = () =>
      executar(async () => {
        const { error } = await supabase.from('produto').update({ ativo: !tirar }).eq('id', produtoId)
        if (error) throw error
      }, tirar ? 'Produto fora de linha.' : 'Produto de volta à linha.')
    if (!tirar) return fazer()
    confirmar('Tirar de linha?', <p>O produto deixa de ser vendido. Nada se apaga: o histórico continua e dá para voltar depois.</p>, 'Tirar de linha', fazer, true)
  }

  return (
    <TooltipProvider>
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-8">
      {dialogo}
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={onVoltar}>
          <ArrowLeft /> Produtos
        </Button>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
              {prod.descricao}
              {!prod.ativo && <Badge variant="outline">fora de linha</Badge>}
              {!atual && <Badge className="bg-primary/10 font-normal text-primary">sem preço</Badge>}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              <span className="font-mono">{prod.referencia}</span> · {categoria?.nome} · {total} {total === 1 ? 'peça' : 'peças'} em estoque
            </p>
          </div>
        </div>
      </div>

      <Mensagem>{erro}</Mensagem>
      {aviso && <Mensagem tipo="ok">{aviso}</Mensagem>}

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="space-y-6">
          <form onSubmit={salvarPreco}>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CircleDollarSign className="size-4 text-muted-foreground" /> Preço
                </CardTitle>
                <CardDescription>O preço novo vale a partir de agora. Promoção = trocar e depois voltar.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="pv">Venda (R$)</Label>
                    <Input id="pv" inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} className="text-base font-semibold" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pc">Custo (R$)</Label>
                    <Input id="pc" inputMode="decimal" value={custo} onChange={(e) => setCusto(e.target.value)} />
                  </div>
                </div>
                {pv > 0 && (
                  <div className="flex justify-between rounded-lg bg-secondary px-3 py-2 text-sm">
                    <span className="text-muted-foreground">Margem</span>
                    <span className="font-semibold">
                      {reais(pv - pc)} · {Math.round(((pv - pc) / pv) * 100)}%
                    </span>
                  </div>
                )}
                <Button type="submit" className="w-full" disabled={ocupado}>
                  Salvar preço
                </Button>
              </CardContent>
            </Card>
          </form>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Pencil className="size-4 text-muted-foreground" /> Dados do produto
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="desc">Descrição</Label>
                <Input id="desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={ocupado || !descricao.trim() || descricao.trim() === prod.descricao}
                  onClick={() =>
                    executar(async () => {
                      const { error } = await supabase.from('produto').update({ descricao: descricao.trim() }).eq('id', produtoId)
                      if (error) throw error
                    }, 'Descrição salva.')
                  }
                >
                  Salvar descrição
                </Button>
                <Button variant="ghost" size="sm" className={cn(prod.ativo && 'text-destructive hover:text-destructive')} disabled={ocupado} onClick={alternarLinha}>
                  {prod.ativo ? (
                    <>
                      <Ban /> Tirar de linha
                    </>
                  ) : (
                    <>
                      <RotateCcw /> Voltar para a linha
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Images className="size-4 text-muted-foreground" /> Fotos por cor
            </CardTitle>
            <CardDescription>Aparecem na consulta de estoque do caixa. No celular dá para tirar a foto na hora.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {coresUsadas.map((c) => {
                const url = fotos.get(chaveFoto(produtoId, c))
                const enviando = enviandoCor === c
                return (
                  <div key={c} className="overflow-hidden rounded-xl border bg-card">
                    <label className={cn('group relative grid aspect-square cursor-pointer place-items-center bg-muted/40', (ocupado || enviando) && 'pointer-events-none')}>
                      {url ? (
                        <img src={url} alt={`${prod.descricao} ${nomeCor(c)}`} className="size-full object-cover" loading="lazy" />
                      ) : (
                        <span className="flex flex-col items-center gap-1 text-xs text-muted-foreground">
                          <ImagePlus className="size-7" /> Enviar foto
                        </span>
                      )}
                      {enviando && (
                        <span className="absolute inset-0 grid place-items-center bg-background/70">
                          <Loader2 className="size-6 animate-spin text-primary" />
                        </span>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        disabled={ocupado}
                        onChange={(e) => {
                          void escolherFoto(c, e.target.files?.[0])
                          e.target.value = ''
                        }}
                      />
                    </label>
                    <div className="flex items-center gap-1 px-3 py-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{nomeCor(c)}</span>
                      {url && (
                        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-destructive" aria-label={`Tirar foto da cor ${nomeCor(c)}`} disabled={ocupado} onClick={() => removerFoto(c)}>
                          <ImageOff className="size-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Grid3x3 className="size-4 text-muted-foreground" /> Peças por cor e tamanho
            </CardTitle>
            <CardDescription>Número grande = peças em estoque. Clique numa peça para tirar de linha ou reativar.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-1.5 text-sm">
                <thead>
                  <tr>
                    <th />
                    {tamUsados.map((t) => (
                      <th key={t} className="pb-1 text-center text-xs font-medium text-muted-foreground">
                        {nomeTam(t)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {coresUsadas.map((c) => (
                    <tr key={c}>
                      <th className="pr-2 text-left text-sm font-medium whitespace-nowrap">{nomeCor(c)}</th>
                      {tamUsados.map((t) => {
                        const s = skus.find((x) => x.cor_id === c && x.tamanho_id === t)
                        if (!s) return <td key={t} className="rounded-lg bg-muted/40 text-center text-muted-foreground">—</td>
                        const saldo = saldos.get(s.id) ?? 0
                        return (
                          <td key={t} className="p-0">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  disabled={ocupado}
                                  onClick={() =>
                                    executar(async () => {
                                      const { error } = await supabase.from('sku').update({ ativo: !s.ativo }).eq('id', s.id)
                                      if (error) throw error
                                    }, s.ativo ? `${s.codigo_sku} fora de linha.` : `${s.codigo_sku} reativado.`)
                                  }
                                  className={cn(
                                    'w-full min-w-24 rounded-lg border px-2 py-2 text-center transition-colors hover:border-primary/50',
                                    s.ativo ? 'bg-card' : 'border-dashed bg-muted/40 opacity-60',
                                    s.ativo && saldo <= 0 && 'bg-destructive/5',
                                  )}
                                >
                                  <span className={cn('block text-xl font-semibold tabular-nums', saldo <= 0 && 'text-muted-foreground')}>{saldo}</span>
                                  <span className="block font-mono text-[10px] text-muted-foreground">{s.codigo_sku}</span>
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>
                                <p className="font-mono">EAN {s.ean}</p>
                                <p>{s.ativo ? 'Clique para tirar de linha' : 'Fora de linha · clique para reativar'}</p>
                              </TooltipContent>
                            </Tooltip>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 rounded-xl border border-dashed p-4">
              <p className="flex items-center gap-2 text-sm font-medium">
                <Plus className="size-4 text-muted-foreground" /> Adicionar cores ou tamanhos
              </p>
              <div className="flex flex-wrap gap-2">
                {cores
                  .filter((c) => c.ativo)
                  .map((c) => (
                    <Chip key={c.id} marcado={novasCores.includes(c.id)} onClick={() => setNovasCores(alternar(novasCores, c.id))}>
                      {c.nome}
                    </Chip>
                  ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {tamanhos
                  .filter((t) => categoria?.grade.includes(t.id))
                  .map((t) => (
                    <Chip key={t.id} marcado={novosTam.includes(t.id)} onClick={() => setNovosTam(alternar(novosTam, t.id))}>
                      {t.nome}
                    </Chip>
                  ))}
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={ocupado || novasCores.length === 0 || novosTam.length === 0}
                onClick={() =>
                  executar(async () => {
                    const { error } = await supabase.rpc('gerar_skus', { p_produto_id: produtoId, p_cor_ids: novasCores, p_tamanho_ids: novosTam })
                    if (error) throw error
                    setNovasCores([])
                    setNovosTam([])
                  }, 'Combinações criadas (as que já existiam foram mantidas).')
                }
              >
                Criar combinações
              </Button>
            </div>
          </CardContent>
        </Card>
        </div>
      </div>
    </div>
    </TooltipProvider>
  )
}

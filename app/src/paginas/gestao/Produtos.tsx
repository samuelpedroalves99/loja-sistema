// Gestão › Produtos e preços: lista, novo produto, categorias e cores.
// Novo produto: categoria → descrição → cores e tamanhos (grade) → preço e custo.
// O banco gera a referência (010012), os SKUs (010012-01-M) e o EAN de cada peça.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AlertTriangle, ChevronRight, Loader2, PackagePlus, Palette, Search, Shirt, Tags } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { carregarCatalogo, precosVigentes, type Categoria, type Cor, type Tamanho } from '@/lib/catalogo'
import { lerReais, reais } from '@/lib/formato'
import { useSessao } from '@/lib/sessao'
import { mensagemErro, supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import CategoriasCores from './CategoriasCores'
import { Chip, Mensagem, Pagina } from './comum'
import ProdutoDetalhe from './ProdutoDetalhe'

type Produto = { id: string; referencia: string; descricao: string; categoria_id: string; ativo: boolean }
type Aba = 'produtos' | 'novo' | 'categorias' | 'cores'

export default function Produtos() {
  const { atual } = useSessao()
  const empresaId = atual!.empresa_id
  const [aba, setAba] = useState<Aba>('produtos')
  const [tamanhos, setTamanhos] = useState<Tamanho[]>([])
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [cores, setCores] = useState<Cor[]>([])
  const [produtos, setProdutos] = useState<Produto[]>([])
  const [precos, setPrecos] = useState<Map<string, { preco: number; custo: number }>>(new Map())
  const [busca, setBusca] = useState('')
  const [filtroCat, setFiltroCat] = useState('')
  const [aberto, setAberto] = useState<string | null>(null)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(true)

  const carregar = useCallback(async () => {
    try {
      const cat = await carregarCatalogo(empresaId)
      setTamanhos(cat.tamanhos)
      setCategorias(cat.categorias)
      setCores(cat.cores)
      const { data, error } = await supabase.from('produto').select('id, referencia, descricao, categoria_id, ativo').eq('empresa_id', empresaId).order('descricao')
      if (error) throw error
      setProdutos(data as Produto[])
      setPrecos(await precosVigentes(empresaId))
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setCarregando(false)
    }
  }, [empresaId])

  useEffect(() => {
    carregar()
  }, [carregar])

  if (aberto) {
    return (
      <ProdutoDetalhe
        produtoId={aberto}
        empresaId={empresaId}
        tamanhos={tamanhos}
        cores={cores}
        categorias={categorias}
        onVoltar={async () => {
          setAberto(null)
          await carregar()
        }}
      />
    )
  }

  const termo = busca.trim().toLowerCase()
  const lista = produtos.filter(
    (p) => (!termo || p.descricao.toLowerCase().includes(termo) || p.referencia.includes(termo)) && (!filtroCat || p.categoria_id === filtroCat),
  )
  const nomeCat = (id: string) => categorias.find((c) => c.id === id)?.nome ?? ''
  const semPreco = produtos.filter((p) => p.ativo && !precos.has(p.id)).length

  return (
    <Pagina
      titulo="Produtos e preços"
      descricao={`${produtos.filter((p) => p.ativo).length} produtos na linha`}
      acoes={
        <Button onClick={() => setAba('novo')}>
          <PackagePlus /> Novo produto
        </Button>
      }
    >
      <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)}>
        <TabsList>
          <TabsTrigger value="produtos">
            <Shirt /> Produtos
          </TabsTrigger>
          <TabsTrigger value="novo">
            <PackagePlus /> Novo
          </TabsTrigger>
          <TabsTrigger value="categorias">
            <Tags /> Categorias
          </TabsTrigger>
          <TabsTrigger value="cores">
            <Palette /> Cores
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <Mensagem>{erro}</Mensagem>

      {aba === 'produtos' && (
        <>
          {semPreco > 0 && (
            <Mensagem tipo="info">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="size-4 text-primary" /> {semPreco} {semPreco === 1 ? 'produto está' : 'produtos estão'} sem preço e não {semPreco === 1 ? 'pode' : 'podem'} ser {semPreco === 1 ? 'vendido' : 'vendidos'}.
              </span>
            </Mensagem>
          )}
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="h-10 bg-card pl-9" placeholder="Buscar por nome ou referência" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Chip marcado={!filtroCat} onClick={() => setFiltroCat('')}>
                Todas
              </Chip>
              {categorias
                .filter((c) => c.ativo)
                .map((c) => (
                  <Chip key={c.id} marcado={filtroCat === c.id} onClick={() => setFiltroCat(filtroCat === c.id ? '' : c.id)}>
                    {c.nome}
                  </Chip>
                ))}
            </div>
          </div>

          <Card className="overflow-hidden py-0">
            <div className="hidden grid-cols-[1fr_140px_110px_110px_90px_24px] gap-4 border-b bg-muted/50 px-5 py-2.5 text-xs font-medium text-muted-foreground uppercase md:grid">
              <span>Produto</span>
              <span>Categoria</span>
              <span className="text-right">Preço</span>
              <span className="text-right">Custo</span>
              <span className="text-right">Margem</span>
              <span />
            </div>
            {carregando && (
              <div className="grid place-items-center py-12">
                <Loader2 className="size-5 animate-spin text-muted-foreground" />
              </div>
            )}
            {!carregando && lista.length === 0 && (
              <p className="py-12 text-center text-sm text-muted-foreground">{produtos.length === 0 ? 'Nenhum produto ainda. Clique em "Novo produto".' : 'Nada encontrado.'}</p>
            )}
            <div className="divide-y">
              {lista.map((p) => {
                const pr = precos.get(p.id)
                const margem = pr && pr.preco > 0 ? ((pr.preco - pr.custo) / pr.preco) * 100 : null
                return (
                  <button
                    key={p.id}
                    onClick={() => setAberto(p.id)}
                    className={cn(
                      'grid w-full grid-cols-[1fr_auto] items-center gap-4 px-5 py-3.5 text-left transition-colors hover:bg-secondary/60 md:grid-cols-[1fr_140px_110px_110px_90px_24px]',
                      !p.ativo && 'opacity-55',
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{p.descricao}</p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {p.referencia}
                        {!p.ativo && <span className="ml-2 font-sans">· fora de linha</span>}
                      </p>
                    </div>
                    <span className="hidden text-sm text-muted-foreground md:block">{nomeCat(p.categoria_id)}</span>
                    <span className="text-right font-semibold tabular-nums">
                      {pr ? (
                        reais(pr.preco)
                      ) : (
                        <Badge variant="outline" className="border-primary/40 font-normal text-primary">
                          sem preço
                        </Badge>
                      )}
                    </span>
                    <span className="hidden text-right text-sm text-muted-foreground tabular-nums md:block">{pr ? reais(pr.custo) : '—'}</span>
                    <span className="hidden text-right text-sm tabular-nums md:block">{margem != null ? `${margem.toFixed(0)}%` : '—'}</span>
                    <ChevronRight className="hidden size-4 text-muted-foreground md:block" />
                  </button>
                )
              })}
            </div>
          </Card>
        </>
      )}

      {aba === 'novo' && (
        <NovoProduto
          tamanhos={tamanhos}
          categorias={categorias.filter((c) => c.ativo)}
          cores={cores.filter((c) => c.ativo)}
          onCriado={async (id) => {
            await carregar()
            setAba('produtos')
            setAberto(id)
          }}
          irPara={setAba}
        />
      )}

      {(aba === 'categorias' || aba === 'cores') && (
        <CategoriasCores empresaId={empresaId} tipo={aba} tamanhos={tamanhos} categorias={categorias} cores={cores} onMudou={carregar} />
      )}
    </Pagina>
  )
}

function Passo({ n, titulo, children, dica }: { n: number; titulo: string; children: React.ReactNode; dica?: string }) {
  return (
    <div className="flex gap-4">
      <div className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold text-primary">{n}</div>
      <div className="flex-1 space-y-2.5 pb-2">
        <div>
          <p className="text-sm font-medium">{titulo}</p>
          {dica && <p className="text-xs text-muted-foreground">{dica}</p>}
        </div>
        {children}
      </div>
    </div>
  )
}

function NovoProduto({
  tamanhos,
  categorias,
  cores,
  onCriado,
  irPara,
}: {
  tamanhos: Tamanho[]
  categorias: Categoria[]
  cores: Cor[]
  onCriado: (id: string) => Promise<void>
  irPara: (a: Aba) => void
}) {
  const [categoriaId, setCategoriaId] = useState('')
  const [descricao, setDescricao] = useState('')
  const [corIds, setCorIds] = useState<string[]>([])
  const [tamIds, setTamIds] = useState<string[]>([])
  const [preco, setPreco] = useState('')
  const [custo, setCusto] = useState('')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  if (categorias.length === 0 || cores.length === 0) {
    return (
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>Antes do primeiro produto</CardTitle>
          <CardDescription>Cadastre pelo menos uma categoria (com a grade de tamanhos) e uma cor.</CardDescription>
        </CardHeader>
        <CardContent className="flex gap-2">
          <Button variant="outline" onClick={() => irPara('categorias')}>
            <Tags /> Cadastrar categoria
          </Button>
          <Button variant="outline" onClick={() => irPara('cores')}>
            <Palette /> Cadastrar cor
          </Button>
        </CardContent>
      </Card>
    )
  }

  const categoria = categorias.find((c) => c.id === categoriaId)
  const grade = categoria ? tamanhos.filter((t) => categoria.grade.includes(t.id)) : []
  const alternar = (lista: string[], id: string) => (lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id])
  const pv = lerReais(preco)
  const pc = lerReais(custo)

  async function criar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    if (!categoria) return setErro('Escolha a categoria.')
    if (!descricao.trim()) return setErro('Informe a descrição.')
    if (corIds.length === 0 || tamIds.length === 0) return setErro('Marque pelo menos uma cor e um tamanho.')
    if (preco || custo) {
      if (!(pv > 0) || !(pc >= 0)) return setErro('Preço maior que zero e custo zero ou mais (ou deixe os dois em branco).')
    }
    setOcupado(true)
    try {
      const { data: id, error } = await supabase.rpc('criar_produto', { p_categoria_id: categoria.id, p_descricao: descricao.trim() })
      if (error) throw error
      const { error: e2 } = await supabase.rpc('gerar_skus', { p_produto_id: id as string, p_cor_ids: corIds, p_tamanho_ids: tamIds })
      if (e2) throw e2
      if (preco) {
        const { error: e3 } = await supabase.rpc('definir_preco', { p_produto_id: id as string, p_preco_venda: pv, p_custo: pc })
        if (e3) throw e3
      }
      await onCriado(id as string)
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <form onSubmit={criar} className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <Card>
        <CardContent className="space-y-5 pt-6">
          <Passo n={1} titulo="Categoria" dica="Define a grade de tamanhos e o começo da referência.">
            <div className="flex flex-wrap gap-2">
              {categorias.map((c) => (
                <Chip
                  key={c.id}
                  marcado={categoriaId === c.id}
                  onClick={() => {
                    setCategoriaId(c.id)
                    setTamIds(c.grade)
                  }}
                >
                  {c.nome}
                </Chip>
              ))}
            </div>
          </Passo>
          <Passo n={2} titulo="Descrição">
            <Input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Biquíni cortininha" className="max-w-md" />
          </Passo>
          <Passo n={3} titulo="Cores">
            <div className="flex flex-wrap gap-2">
              {cores.map((c) => (
                <Chip key={c.id} marcado={corIds.includes(c.id)} onClick={() => setCorIds(alternar(corIds, c.id))}>
                  {c.nome}
                </Chip>
              ))}
            </div>
          </Passo>
          {categoria && (
            <Passo n={4} titulo="Tamanhos" dica="Já vêm marcados os da grade da categoria.">
              <div className="flex flex-wrap gap-2">
                {grade.map((t) => (
                  <Chip key={t.id} marcado={tamIds.includes(t.id)} onClick={() => setTamIds(alternar(tamIds, t.id))}>
                    {t.nome}
                  </Chip>
                ))}
              </div>
            </Passo>
          )}
          <Passo n={categoria ? 5 : 4} titulo="Preço e custo" dica="Pode deixar em branco e definir depois — sem preço o produto não é vendido.">
            <div className="grid max-w-md grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pv">Preço de venda (R$)</Label>
                <Input id="pv" inputMode="decimal" placeholder="129,90" value={preco} onChange={(e) => setPreco(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pc">Custo (R$)</Label>
                <Input id="pc" inputMode="decimal" placeholder="45,00" value={custo} onChange={(e) => setCusto(e.target.value)} />
              </div>
            </div>
          </Passo>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <Card className="bg-secondary/50">
          <CardHeader>
            <CardTitle className="text-base">Resumo</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Linha r="Categoria" v={categoria?.nome ?? '—'} />
            <Linha r="Descrição" v={descricao.trim() || '—'} />
            <Linha r="Combinações" v={corIds.length && tamIds.length ? `${corIds.length} cor(es) × ${tamIds.length} tam. = ${corIds.length * tamIds.length}` : '—'} />
            <Linha r="Preço" v={pv > 0 ? reais(pv) : 'sem preço'} />
            {pv > 0 && custo && <Linha r="Margem" v={`${(((pv - pc) / pv) * 100).toFixed(0)}%`} />}
          </CardContent>
        </Card>
        <Mensagem>{erro}</Mensagem>
        <Button type="submit" size="lg" className="w-full" disabled={ocupado}>
          {ocupado ? <Loader2 className="animate-spin" /> : <PackagePlus />} Criar produto
        </Button>
      </div>
    </form>
  )
}

const Linha = ({ r, v }: { r: string; v: string }) => (
  <div className="flex justify-between gap-3">
    <span className="text-muted-foreground">{r}</span>
    <span className="text-right font-medium">{v}</span>
  </div>
)

// Consulta de estoque no caixa.
// Ao abrir, carrega o catálogo ativo + o saldo desta loja e mostra os produtos com peças.
// A busca filtra enquanto digita (nome, referência, categoria, cor; código da peça ou EAN bipado
// mostra só aquele produto, com a peça destacada). Botões de categoria e "Só com peças".
// 6c: celular — busca presa no alto, cartões que não estouram na tela pequena,
// ler o código da etiqueta pela câmera.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Camera, Loader2, RefreshCw, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import LeitorCamera from '@/componentes/LeitorCamera'
import { bipOk } from '@/lib/bip'
import { useCaixa } from '@/lib/caixa'
import { reais } from '@/lib/formato'
import { mensagemErro, supabaseCaixa } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Aviso, Topo } from './ui'

type Peca = { sku_id: string; codigo: string; ean: string; tamanho: string; ordem: number; saldo: number }
type Produto = {
  id: string
  referencia: string
  descricao: string
  categoria_id: string
  categoria: string
  preco: number | null
  saldoLoja: number
  outrosLocais: number
  cores: { cor: string; pecas: Peca[] }[]
  texto: string // tudo o que a busca procura, sem acento e em minúsculas
}

const PAGINA = 1000 // o Supabase devolve no máximo 1000 linhas por vez
const MOSTRAR = 40 // produtos desenhados por vez (o resto com "Mostrar mais")

const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()

// Busca todas as linhas de uma consulta, de 1000 em 1000.
async function tudo<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const linhas: T[] = []
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await consulta(de, de + PAGINA - 1)
    if (error) throw error
    linhas.push(...(data ?? []))
    if (!data || data.length < PAGINA) return linhas
  }
}

export default function Estoque({ onVoltar }: { onVoltar: () => void }) {
  const { terminal } = useCaixa()
  const localId = terminal?.local_id
  const [produtos, setProdutos] = useState<Produto[] | null>(null)
  const [categorias, setCategorias] = useState<{ id: string; nome: string }[]>([])
  const [busca, setBusca] = useState('')
  const [categoria, setCategoria] = useState<string | null>(null)
  const [soComPecas, setSoComPecas] = useState(true)
  const [mostrar, setMostrar] = useState(MOSTRAR)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [camera, setCamera] = useState(false)
  const [toque] = useState(() => window.matchMedia('(pointer: coarse)').matches)

  const carregar = useCallback(async () => {
    setErro('')
    setOcupado(true)
    try {
      const db = supabaseCaixa
      const [cats, prods, skus, cores, tams, precos, saldos] = await Promise.all([
        tudo((a, b) => db.from('categoria').select('id, nome').eq('ativo', true).order('codigo').range(a, b)),
        tudo((a, b) => db.from('produto').select('id, referencia, descricao, categoria_id').eq('ativo', true).order('id').range(a, b)),
        tudo((a, b) => db.from('sku').select('id, produto_id, cor_id, tamanho_id, codigo_sku, ean').eq('ativo', true).order('id').range(a, b)),
        tudo((a, b) => db.from('cor').select('id, nome').order('id').range(a, b)),
        tudo((a, b) => db.from('tamanho').select('id, nome, ordem').order('id').range(a, b)),
        tudo((a, b) => db.from('preco_vigente').select('produto_id, preco_venda').order('produto_id').range(a, b)),
        tudo((a, b) => db.from('estoque_consulta').select('sku_id, local_id, saldo').neq('saldo', 0).order('sku_id').range(a, b)),
      ])

      const nomeCat = new Map(cats.map((c) => [c.id, c.nome]))
      const nomeCor = new Map(cores.map((c) => [c.id, c.nome]))
      const tam = new Map(tams.map((t) => [t.id, t]))
      const preco = new Map(precos.map((p) => [p.produto_id, Number(p.preco_venda)]))
      const saldoLoja = new Map<string, number>()
      const saldoFora = new Map<string, number>()
      for (const s of saldos) {
        const alvo = s.local_id === localId ? saldoLoja : saldoFora
        alvo.set(s.sku_id!, (alvo.get(s.sku_id!) ?? 0) + Number(s.saldo))
      }

      const porId = new Map<string, Produto>()
      for (const p of prods) {
        porId.set(p.id, {
          id: p.id,
          referencia: p.referencia,
          descricao: p.descricao,
          categoria_id: p.categoria_id,
          categoria: nomeCat.get(p.categoria_id) ?? '',
          preco: preco.get(p.id) ?? null,
          saldoLoja: 0,
          outrosLocais: 0,
          cores: [],
          texto: '',
        })
      }
      for (const k of skus) {
        const p = porId.get(k.produto_id)
        if (!p) continue
        const cor = nomeCor.get(k.cor_id) ?? ''
        const t = tam.get(k.tamanho_id)
        const saldo = saldoLoja.get(k.id) ?? 0
        p.saldoLoja += Math.max(saldo, 0)
        p.outrosLocais += Math.max(saldoFora.get(k.id) ?? 0, 0)
        let c = p.cores.find((x) => x.cor === cor)
        if (!c) p.cores.push((c = { cor, pecas: [] }))
        c.pecas.push({ sku_id: k.id, codigo: k.codigo_sku, ean: k.ean, tamanho: t?.nome ?? '', ordem: t?.ordem ?? 0, saldo })
      }
      const lista = [...porId.values()].filter((p) => p.cores.length > 0)
      for (const p of lista) {
        p.cores.sort((a, b) => a.cor.localeCompare(b.cor))
        for (const c of p.cores) c.pecas.sort((a, b) => a.ordem - b.ordem)
        p.texto = normalizar([p.descricao, p.referencia, p.categoria, ...p.cores.map((c) => c.cor)].join(' '))
      }
      lista.sort((a, b) => a.descricao.localeCompare(b.descricao))
      setProdutos(lista)
      setCategorias(cats.filter((c) => lista.some((p) => p.categoria_id === c.id)))
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setOcupado(false)
    }
  }, [localId])

  useEffect(() => {
    void carregar()
  }, [carregar])

  // Código bipado/digitado inteiro (peça ou EAN): mostra só aquele produto, com a peça destacada.
  const codigo = busca.trim().toUpperCase()
  const pecaExata = useMemo(() => {
    if (!produtos || codigo.length < 6) return null
    for (const p of produtos)
      for (const c of p.cores)
        for (const k of c.pecas) if (k.codigo.toUpperCase() === codigo || k.ean === codigo) return { produto: p, sku_id: k.sku_id }
    return null
  }, [produtos, codigo])

  const comPecas = useMemo(() => (produtos ?? []).filter((p) => !soComPecas || p.saldoLoja > 0), [produtos, soComPecas])

  const filtrados = useMemo(() => {
    if (pecaExata) return [pecaExata.produto]
    const termos = normalizar(busca).split(/\s+/).filter(Boolean)
    return comPecas.filter((p) => (!categoria || p.categoria_id === categoria) && termos.every((t) => p.texto.includes(t)))
  }, [pecaExata, comPecas, categoria, busca])

  const contagemCat = useMemo(() => {
    const termos = normalizar(busca).split(/\s+/).filter(Boolean)
    const m = new Map<string, number>()
    for (const p of comPecas) if (termos.every((t) => p.texto.includes(t))) m.set(p.categoria_id, (m.get(p.categoria_id) ?? 0) + 1)
    return m
  }, [comPecas, busca])

  // Filtro mudou: volta a mostrar só os primeiros.
  const [filtroAnterior, setFiltroAnterior] = useState('')
  const filtroAtual = `${busca}|${categoria}|${soComPecas}`
  if (filtroAtual !== filtroAnterior) {
    setFiltroAnterior(filtroAtual)
    setMostrar(MOSTRAR)
  }

  const pecasNaTela = filtrados.reduce((s, p) => s + p.saldoLoja, 0)

  return (
    <div className="min-h-dvh bg-background">
      <Topo titulo="Consultar estoque" subtitulo={`${terminal?.caixa_nome ?? ''} · saldo desta loja`} onVoltar={onVoltar} />

      {/* busca e filtros ficam presos no alto enquanto a lista rola */}
      <div className="sticky top-[var(--topo)] z-[5] border-b bg-background/95 backdrop-blur [--topo:3.6rem]">
        <div className="mx-auto w-full max-w-4xl space-y-3 px-3 py-3 sm:px-6">
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus={!toque}
                enterKeyHint="search"
                className="h-12 rounded-xl pr-10 pl-11 text-base sm:h-14 sm:text-lg"
                placeholder={toque ? 'Nome, cor ou código' : 'Nome, referência, cor ou código (pode bipar)'}
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && busca) {
                    e.stopPropagation()
                    setBusca('')
                  }
                }}
              />
              {busca && (
                <button
                  type="button"
                  aria-label="Limpar busca"
                  className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-muted"
                  onClick={() => setBusca('')}
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
            <Button variant={toque ? 'default' : 'outline'} className="size-12 shrink-0 rounded-xl sm:size-14" aria-label="Ler código com a câmera" title="Ler código com a câmera" onClick={() => setCamera(true)}>
              <Camera className="size-5" />
            </Button>
            <Button variant="outline" className="size-12 shrink-0 rounded-xl sm:size-14" aria-label="Atualizar saldos" title="Atualizar saldos" disabled={ocupado} onClick={() => void carregar()}>
              {ocupado ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            </Button>
          </div>

          {categorias.length > 0 && !pecaExata && (
            <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
              <Chip ativo={!categoria} onClick={() => setCategoria(null)}>
                Todas
              </Chip>
              {categorias.map((c) => (
                <Chip key={c.id} ativo={categoria === c.id} onClick={() => setCategoria(categoria === c.id ? null : c.id)}>
                  {c.nome} <span className="tabular-nums opacity-60">{contagemCat.get(c.id) ?? 0}</span>
                </Chip>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span>
              {produtos == null
                ? 'Carregando…'
                : `${filtrados.length} ${filtrados.length === 1 ? 'produto' : 'produtos'} · ${pecasNaTela} ${pecasNaTela === 1 ? 'peça' : 'peças'}`}
            </span>
            <label className="flex cursor-pointer items-center gap-2 select-none">
              <input type="checkbox" className="size-4 accent-primary" checked={soComPecas} onChange={(e) => setSoComPecas(e.target.checked)} />
              Só com peças
            </label>
          </div>
        </div>
      </div>

      <main className="mx-auto w-full max-w-4xl space-y-3 p-3 sm:p-6">
        <Aviso>{erro}</Aviso>
        {produtos != null && filtrados.length === 0 && (
          <Aviso tipo="info">{soComPecas ? 'Nada com peças nesta loja. Desmarque "Só com peças" para ver os zerados.' : 'Nada encontrado.'}</Aviso>
        )}

        {filtrados.slice(0, mostrar).map((p) => {
          const cores = p.cores.filter((c) => !soComPecas || pecaExata || c.pecas.some((k) => k.saldo > 0))
          return (
            <article key={p.id} className="overflow-hidden rounded-2xl border bg-card">
              <header className="flex items-start gap-3 p-4 pb-3">
                <div className="min-w-0 flex-1">
                  <h3 className="leading-snug font-semibold break-words">{p.descricao}</h3>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {p.categoria} · Ref. {p.referencia}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className={cn('text-lg leading-tight font-semibold tabular-nums sm:text-xl', p.preco == null && 'text-sm text-destructive')}>
                    {p.preco != null ? reais(p.preco) : 'sem preço'}
                  </p>
                  <p className={cn('text-xs font-medium tabular-nums', p.saldoLoja > 0 ? 'text-positivo' : 'text-muted-foreground')}>
                    {p.saldoLoja} {p.saldoLoja === 1 ? 'peça' : 'peças'}
                  </p>
                </div>
              </header>

              {cores.length > 0 && (
                <div className="divide-y border-t">
                  {cores.map((c) => (
                    <div key={c.cor} className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center">
                      <span className="truncate text-sm font-medium sm:w-28 sm:shrink-0">{c.cor}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {c.pecas.map((k) => (
                          <span
                            key={k.sku_id}
                            title={k.codigo}
                            className={cn(
                              'inline-flex h-8 min-w-14 items-center justify-between gap-2 rounded-lg border px-2.5 text-sm',
                              k.saldo > 0 ? 'bg-card' : 'border-dashed bg-muted/50 text-muted-foreground',
                              pecaExata?.sku_id === k.sku_id && 'border-primary ring-2 ring-primary/30',
                            )}
                          >
                            <span className="font-medium">{k.tamanho}</span>
                            <b className={cn('tabular-nums', k.saldo > 0 ? 'text-positivo' : k.saldo < 0 && 'text-destructive')}>{k.saldo}</b>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {(p.saldoLoja === 0 || p.outrosLocais > 0) && (
                <p className="border-t bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
                  {p.saldoLoja === 0 && 'Sem peças nesta loja.'}
                  {p.saldoLoja === 0 && p.outrosLocais > 0 && ' '}
                  {p.outrosLocais > 0 && `+ ${p.outrosLocais} em outros locais`}
                </p>
              )}
            </article>
          )
        })}

        {filtrados.length > mostrar && (
          <Button variant="outline" className="h-12 w-full" onClick={() => setMostrar((m) => m + MOSTRAR)}>
            Mostrar mais ({filtrados.length - mostrar})
          </Button>
        )}
      </main>

      {camera && (
        <LeitorCamera
          titulo="Consultar peça"
          onCodigo={(c) => {
            bipOk()
            setBusca(c)
          }}
          onFechar={() => setCamera(false)}
        />
      )}
    </div>
  )
}

function Chip({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap transition-colors',
        ativo ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted',
      )}
    >
      {children}
    </button>
  )
}

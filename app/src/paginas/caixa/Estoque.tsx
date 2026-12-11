// Consulta de estoque no caixa.
// Ao abrir, carrega o catálogo ativo + o saldo desta loja e mostra os produtos com peças.
// A busca filtra enquanto digita (nome, referência, categoria, cor; código da peça ou EAN bipado
// mostra só aquele produto, com a peça destacada). Botões de categoria e "Só com peças".
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Loader2, RefreshCw, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
    <div className="min-h-screen bg-background">
      <Topo titulo="Consultar estoque" subtitulo={`${terminal?.caixa_nome ?? ''} · saldo desta loja`} onVoltar={onVoltar} />
      <main className="mx-auto w-full max-w-4xl space-y-4 p-4 sm:p-6">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              className="h-14 rounded-xl px-12 text-lg"
              placeholder="Nome, referência, cor ou código (pode bipar)"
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
                className="absolute top-1/2 right-3 grid size-8 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-muted"
                onClick={() => setBusca('')}
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          <Button variant="outline" className="h-14 w-14 shrink-0" aria-label="Atualizar saldos" disabled={ocupado} onClick={() => void carregar()}>
            {ocupado ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          </Button>
        </div>

        {categorias.length > 0 && !pecaExata && (
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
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

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>
            {produtos == null
              ? 'Carregando…'
              : `${filtrados.length} ${filtrados.length === 1 ? 'produto' : 'produtos'} · ${pecasNaTela} ${pecasNaTela === 1 ? 'peça' : 'peças'} nesta loja`}
          </span>
          <label className="flex cursor-pointer items-center gap-2 select-none">
            <input type="checkbox" className="size-4 accent-primary" checked={soComPecas} onChange={(e) => setSoComPecas(e.target.checked)} />
            Só com peças nesta loja
          </label>
        </div>

        <Aviso>{erro}</Aviso>
        {produtos != null && filtrados.length === 0 && (
          <Aviso tipo="info">{soComPecas ? 'Nada com peças nesta loja. Desmarque "Só com peças" para ver os zerados.' : 'Nada encontrado.'}</Aviso>
        )}

        <div className="space-y-3">
          {filtrados.slice(0, mostrar).map((p) => (
            <div key={p.id} className="space-y-4 rounded-2xl border bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{p.descricao}</p>
                  <p className="text-sm text-muted-foreground">
                    {p.categoria} · Ref. {p.referencia}
                  </p>
                </div>
                <p className={cn('text-xl font-semibold tabular-nums', p.preco == null && 'text-base text-destructive')}>
                  {p.preco != null ? reais(p.preco) : 'sem preço'}
                </p>
              </div>
              {p.cores
                .filter((c) => !soComPecas || pecaExata || c.pecas.some((k) => k.saldo > 0))
                .map((c) => (
                  <div key={c.cor} className="flex flex-wrap items-center gap-2">
                    <span className="w-28 shrink-0 text-sm font-medium">{c.cor}</span>
                    {c.pecas.map((k) => (
                      <span
                        key={k.sku_id}
                        title={k.codigo}
                        className={cn(
                          'inline-flex min-w-16 items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-sm',
                          k.saldo > 0 ? 'bg-card' : 'bg-muted text-muted-foreground',
                          pecaExata?.sku_id === k.sku_id && 'border-primary ring-2 ring-primary/30',
                        )}
                      >
                        {k.tamanho}
                        <b className={cn('tabular-nums', k.saldo > 0 ? 'text-positivo' : k.saldo < 0 && 'text-destructive')}>{k.saldo}</b>
                      </span>
                    ))}
                  </div>
                ))}
              {p.saldoLoja === 0 && <p className="text-sm text-muted-foreground">Sem peças nesta loja.</p>}
              {p.outrosLocais > 0 && <p className="text-xs text-muted-foreground">+ {p.outrosLocais} em outros locais</p>}
            </div>
          ))}
        </div>
        {filtrados.length > mostrar && (
          <Button variant="outline" className="h-12 w-full" onClick={() => setMostrar((m) => m + MOSTRAR)}>
            Mostrar mais ({filtrados.length - mostrar})
          </Button>
        )}
      </main>
    </div>
  )
}

function Chip({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors',
        ativo ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted',
      )}
    >
      {children}
    </button>
  )
}

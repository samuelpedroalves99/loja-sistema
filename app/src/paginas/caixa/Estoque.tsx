// Consulta de estoque no caixa.
// Ao abrir, carrega o catálogo ativo + o saldo desta loja e mostra o que tem peças.
// A busca filtra enquanto digita (nome, referência, categoria, cor; código da peça ou EAN
// bipado mostra só aquela cor, com a peça destacada). Botões de categoria e "Só com peças".
// 6c: celular — busca presa no alto, cartões que não estouram, ler o código pela câmera.
// 6d: um cartão por PRODUTO × COR (com a foto da cor), tamanhos embaixo e o EAN de cada
//     tamanho com botão de copiar (peça sem etiqueta: copia o EAN e cola na venda).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Camera, Check, Copy, ImageOff, Loader2, RefreshCw, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import LeitorCamera from '@/componentes/LeitorCamera'
import { bipOk } from '@/lib/bip'
import { useCaixa } from '@/lib/caixa'
import { reais } from '@/lib/formato'
import { chaveFoto, fotosDosProdutos } from '@/lib/fotos'
import { mensagemErro, supabaseCaixa } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Aviso, Topo } from './ui'

type Peca = { sku_id: string; codigo: string; ean: string; tamanho: string; ordem: number; saldo: number }
// Um cartão = um produto numa cor.
type Linha = {
  chave: string
  produto_id: string
  referencia: string
  descricao: string
  categoria_id: string
  categoria: string
  cor: string
  foto: string | null
  preco: number | null
  saldoLoja: number
  outrosLocais: number
  pecas: Peca[]
  texto: string // tudo o que a busca procura, sem acento e em minúsculas
}

const PAGINA = 1000 // o Supabase devolve no máximo 1000 linhas por vez
const MOSTRAR = 40 // cartões desenhados por vez (o resto com "Mostrar mais")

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

// Copia texto (EAN). No https usa a área de transferência do navegador; senão o jeito antigo.
async function copiarTexto(texto: string) {
  try {
    await navigator.clipboard.writeText(texto)
    return true
  } catch {
    const campo = document.createElement('textarea')
    campo.value = texto
    campo.setAttribute('readonly', '')
    campo.style.position = 'fixed'
    campo.style.opacity = '0'
    document.body.appendChild(campo)
    campo.select()
    const ok = document.execCommand('copy')
    campo.remove()
    return ok
  }
}

export default function Estoque({ onVoltar }: { onVoltar: () => void }) {
  const { terminal } = useCaixa()
  const localId = terminal?.local_id
  const [linhas, setLinhas] = useState<Linha[] | null>(null)
  const [categorias, setCategorias] = useState<{ id: string; nome: string }[]>([])
  const [busca, setBusca] = useState('')
  const [categoria, setCategoria] = useState<string | null>(null)
  const [soComPecas, setSoComPecas] = useState(true)
  const [mostrar, setMostrar] = useState(MOSTRAR)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [camera, setCamera] = useState(false)
  const [copiado, setCopiado] = useState<string | null>(null)
  const [toque] = useState(() => window.matchMedia('(pointer: coarse)').matches)

  const carregar = useCallback(async () => {
    setErro('')
    setOcupado(true)
    try {
      const db = supabaseCaixa
      const [cats, prods, skus, cores, tams, precos, saldos, fotos] = await Promise.all([
        tudo((a, b) => db.from('categoria').select('id, nome').eq('ativo', true).order('codigo').range(a, b)),
        tudo((a, b) => db.from('produto').select('id, referencia, descricao, categoria_id').eq('ativo', true).order('id').range(a, b)),
        tudo((a, b) => db.from('sku').select('id, produto_id, cor_id, tamanho_id, codigo_sku, ean').eq('ativo', true).order('id').range(a, b)),
        tudo((a, b) => db.from('cor').select('id, nome').order('id').range(a, b)),
        tudo((a, b) => db.from('tamanho').select('id, nome, ordem').order('id').range(a, b)),
        tudo((a, b) => db.from('preco_vigente').select('produto_id, preco_venda').order('produto_id').range(a, b)),
        tudo((a, b) => db.from('estoque_consulta').select('sku_id, local_id, saldo').neq('saldo', 0).order('sku_id').range(a, b)),
        fotosDosProdutos(db),
      ])

      const nomeCat = new Map(cats.map((c) => [c.id, c.nome]))
      const nomeCor = new Map(cores.map((c) => [c.id, c.nome]))
      const tam = new Map(tams.map((t) => [t.id, t]))
      const preco = new Map(precos.map((p) => [p.produto_id, Number(p.preco_venda)]))
      const prod = new Map(prods.map((p) => [p.id, p]))
      const saldoLoja = new Map<string, number>()
      const saldoFora = new Map<string, number>()
      for (const s of saldos) {
        const alvo = s.local_id === localId ? saldoLoja : saldoFora
        alvo.set(s.sku_id!, (alvo.get(s.sku_id!) ?? 0) + Number(s.saldo))
      }

      const porChave = new Map<string, Linha>()
      for (const k of skus) {
        const p = prod.get(k.produto_id)
        if (!p) continue
        const chave = chaveFoto(k.produto_id, k.cor_id)
        let l = porChave.get(chave)
        if (!l) {
          l = {
            chave,
            produto_id: p.id,
            referencia: p.referencia,
            descricao: p.descricao,
            categoria_id: p.categoria_id,
            categoria: nomeCat.get(p.categoria_id) ?? '',
            cor: nomeCor.get(k.cor_id) ?? '',
            foto: fotos.get(chave) ?? null,
            preco: preco.get(p.id) ?? null,
            saldoLoja: 0,
            outrosLocais: 0,
            pecas: [],
            texto: '',
          }
          porChave.set(chave, l)
        }
        const t = tam.get(k.tamanho_id)
        const saldo = saldoLoja.get(k.id) ?? 0
        l.saldoLoja += Math.max(saldo, 0)
        l.outrosLocais += Math.max(saldoFora.get(k.id) ?? 0, 0)
        l.pecas.push({ sku_id: k.id, codigo: k.codigo_sku, ean: k.ean, tamanho: t?.nome ?? '', ordem: t?.ordem ?? 0, saldo })
      }
      const lista = [...porChave.values()]
      for (const l of lista) {
        l.pecas.sort((a, b) => a.ordem - b.ordem)
        l.texto = normalizar([l.descricao, l.referencia, l.categoria, l.cor].join(' '))
      }
      lista.sort((a, b) => a.descricao.localeCompare(b.descricao) || a.cor.localeCompare(b.cor))
      setLinhas(lista)
      setCategorias(cats.filter((c) => lista.some((l) => l.categoria_id === c.id)))
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setOcupado(false)
    }
  }, [localId])

  useEffect(() => {
    void carregar()
  }, [carregar])

  // Código bipado/digitado inteiro (peça ou EAN): mostra só aquela cor, com a peça destacada.
  const codigo = busca.trim().toUpperCase()
  const pecaExata = useMemo(() => {
    if (!linhas || codigo.length < 6) return null
    for (const l of linhas) for (const k of l.pecas) if (k.codigo.toUpperCase() === codigo || k.ean === codigo) return { linha: l, sku_id: k.sku_id }
    return null
  }, [linhas, codigo])

  const termos = useMemo(() => normalizar(busca).split(/\s+/).filter(Boolean), [busca])
  const comPecas = useMemo(() => (linhas ?? []).filter((l) => !soComPecas || l.saldoLoja > 0), [linhas, soComPecas])

  const filtrados = useMemo(() => {
    if (pecaExata) return [pecaExata.linha]
    return comPecas.filter((l) => (!categoria || l.categoria_id === categoria) && termos.every((t) => l.texto.includes(t)))
  }, [pecaExata, comPecas, categoria, termos])

  const contagemCat = useMemo(() => {
    const m = new Map<string, number>()
    for (const l of comPecas) if (termos.every((t) => l.texto.includes(t))) m.set(l.categoria_id, (m.get(l.categoria_id) ?? 0) + 1)
    return m
  }, [comPecas, termos])

  // Filtro mudou: volta a mostrar só os primeiros.
  const [filtroAnterior, setFiltroAnterior] = useState('')
  const filtroAtual = `${busca}|${categoria}|${soComPecas}`
  if (filtroAtual !== filtroAnterior) {
    setFiltroAnterior(filtroAtual)
    setMostrar(MOSTRAR)
  }

  async function copiarEan(ean: string) {
    if (await copiarTexto(ean)) {
      setCopiado(ean)
      window.setTimeout(() => setCopiado((c) => (c === ean ? null : c)), 2500)
    }
  }

  const pecasNaTela = filtrados.reduce((s, l) => s + l.saldoLoja, 0)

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
              {linhas == null
                ? 'Carregando…'
                : `${filtrados.length} ${filtrados.length === 1 ? 'produto/cor' : 'produtos/cores'} · ${pecasNaTela} ${pecasNaTela === 1 ? 'peça' : 'peças'}`}
            </span>
            <label className="flex cursor-pointer items-center gap-2 select-none">
              <input type="checkbox" className="size-4 accent-primary" checked={soComPecas} onChange={(e) => setSoComPecas(e.target.checked)} />
              Só com peças
            </label>
          </div>
        </div>
      </div>

      <main className="mx-auto grid w-full max-w-4xl gap-3 p-3 sm:p-6 md:grid-cols-2">
        <div className="md:col-span-2">
          <Aviso>{erro}</Aviso>
          {linhas != null && filtrados.length === 0 && (
            <Aviso tipo="info">{soComPecas ? 'Nada com peças nesta loja. Desmarque "Só com peças" para ver os zerados.' : 'Nada encontrado.'}</Aviso>
          )}
        </div>

        {filtrados.slice(0, mostrar).map((l) => (
          <article key={l.chave} className="flex flex-col overflow-hidden rounded-2xl border bg-card">
            <header className="flex gap-3 p-3">
              <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted/60 sm:size-24">
                {l.foto ? (
                  <img src={l.foto} alt={`${l.descricao} ${l.cor}`} className="size-full object-cover" loading="lazy" />
                ) : (
                  <ImageOff className="size-6 text-muted-foreground/50" aria-label="Sem foto" />
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <h3 className="leading-snug font-semibold break-words">{l.descricao}</h3>
                <p className="text-sm font-medium text-primary">{l.cor}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {l.categoria} · Ref. {l.referencia}
                </p>
                <div className="mt-auto flex items-end justify-between gap-2 pt-1">
                  <p className={cn('text-lg leading-tight font-semibold tabular-nums', l.preco == null && 'text-sm text-destructive')}>
                    {l.preco != null ? reais(l.preco) : 'sem preço'}
                  </p>
                  <p className={cn('text-xs font-medium tabular-nums', l.saldoLoja > 0 ? 'text-positivo' : 'text-muted-foreground')}>
                    {l.saldoLoja} {l.saldoLoja === 1 ? 'peça' : 'peças'}
                  </p>
                </div>
              </div>
            </header>

            {/* tamanhos: saldo + EAN com copiar */}
            <div className="grid grid-cols-3 gap-1.5 border-t bg-muted/20 p-2 sm:grid-cols-4 md:grid-cols-3">
              {l.pecas.map((k) => (
                <div
                  key={k.sku_id}
                  className={cn(
                    'flex min-w-0 flex-col rounded-lg border bg-card px-2 pt-1.5 pb-1',
                    k.saldo <= 0 && 'border-dashed bg-muted/40',
                    pecaExata?.sku_id === k.sku_id && 'border-primary ring-2 ring-primary/30',
                  )}
                >
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="text-sm font-semibold">{k.tamanho}</span>
                    <span className={cn('text-sm font-bold tabular-nums', k.saldo > 0 ? 'text-positivo' : k.saldo < 0 ? 'text-destructive' : 'text-muted-foreground')}>{k.saldo}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copiarEan(k.ean)}
                    title={`Copiar EAN ${k.ean}`}
                    aria-label={`Copiar EAN ${k.ean} (${l.descricao} ${l.cor} ${k.tamanho})`}
                    className="-mx-1 mt-0.5 flex items-center gap-1 rounded px-1 py-0.5 text-left text-muted-foreground hover:bg-secondary hover:text-foreground active:bg-secondary"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-[0.68rem] tracking-tight tabular-nums">{k.ean}</span>
                    {copiado === k.ean ? <Check className="size-3.5 shrink-0 text-positivo" /> : <Copy className="size-3.5 shrink-0" />}
                  </button>
                </div>
              ))}
            </div>
            {l.outrosLocais > 0 && <p className="border-t px-3 py-1.5 text-xs text-muted-foreground">+ {l.outrosLocais} em outros locais</p>}
          </article>
        ))}

        {filtrados.length > mostrar && (
          <Button variant="outline" className="h-12 w-full md:col-span-2" onClick={() => setMostrar((m) => m + MOSTRAR)}>
            Mostrar mais ({filtrados.length - mostrar})
          </Button>
        )}
      </main>

      {copiado && (
        <div role="status" className="fixed inset-x-0 bottom-[max(env(safe-area-inset-bottom),1rem)] z-30 mx-auto w-fit max-w-[90vw] rounded-full bg-foreground px-4 py-2 text-sm text-background shadow-lg">
          EAN {copiado} copiado. Cole na venda.
        </div>
      )}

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

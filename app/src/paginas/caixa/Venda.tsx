// PDV: a venda em andamento (visual novo, etapas 5d/5e).
// Bipar/digitar código, descontos, cancelar item, pagar e finalizar. Toda regra está no banco.
// Venda única (5d): não existe "deixar em espera".
//  - sem peça: Esc ou "Sair" descarta a venda (cancela sem PIN) e volta ao início;
//  - com peça: só sai pagando (finalizar) ou cancelando a venda (PIN do gerente).
// Quando o banco pede PIN (dica 'sem_saldo', 'desconto_acima_limite', ...), abre o PIN
// do gerente e repete a operação com a autorização.
// 6c: celular — câmera para bipar (várias peças seguidas), som de bip igual ao leitor
// (certo/errado), layout para tela pequena com total e Pagar fixos embaixo.
// 6e: venda sem peça não é venda — a venda só é criada no banco ao incluir a 1ª peça
// (até lá vendaId = null). Se outro aparelho do caixa entrar nesta venda, avisa e volta.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { BadgePercent, Camera, CheckCircle2, CreditCard, Loader2, Minus, Plus, ScanBarcode, ShoppingBag, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Desconto from '@/componentes/Desconto'
import LeitorCamera, { type ResultadoLeitura } from '@/componentes/LeitorCamera'
import Motivo from '@/componentes/Motivo'
import PinGerente from '@/componentes/PinGerente'
import { bipErro, bipOk, desbloquearSom } from '@/lib/bip'
import { useCaixa } from '@/lib/caixa'
import { reais } from '@/lib/formato'
import { descreverSkus, type SkuInfo } from '@/lib/skus'
import { hintErro, mensagemErro, supabaseCaixa } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { useVoltar } from '@/lib/voltar'
import Pagamento from './Pagamento'
import { Aviso, Topo } from './ui'

type VendaRow = {
  id: string
  numero: number
  codigo: string
  canal: string
  status: string
  vendedor_id: string
  valor_bruto: number
  desconto_itens: number
  desconto_venda: number
  total: number
}
type Item = {
  id: string
  sequencia: number
  sku_id: string
  quantidade: number
  preco_unit: number
  valor_bruto: number
  desconto_valor: number
  status: string
}

type Painel =
  | { tipo: 'nenhum' }
  | { tipo: 'desconto-item'; item: Item }
  | { tipo: 'desconto-venda' }
  | { tipo: 'motivo'; titulo: string; sugestoes: string[]; depois: (motivo: string) => void }
  | { tipo: 'pin'; acao: string; motivo: string; titulo: string; depois: (autorizacaoId: string) => Promise<void> }
  | { tipo: 'pagar' }
  | { tipo: 'pronta'; total: number; troco: number }

const CANAIS = [
  { valor: 'loja', nome: 'Loja' },
  { valor: 'instagram', nome: 'Instagram' },
  { valor: 'whatsapp', nome: 'WhatsApp' },
]

// Celular/tablet: não abre o teclado sozinho (atrapalha a câmera e esconde a tela).
const telaDeToque = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

const vendaVazia = (canal: string): VendaRow => ({
  id: '',
  numero: 0,
  codigo: '',
  canal,
  status: 'aberta',
  vendedor_id: '',
  valor_bruto: 0,
  desconto_itens: 0,
  desconto_venda: 0,
  total: 0,
})

export default function Venda({ vendaId, sessaoId, vendedorNome, onSair, onNovaVenda }: {
  vendaId: string | null
  sessaoId: string
  vendedorNome: string
  onSair: () => void
  onNovaVenda: () => void
}) {
  const { terminal } = useCaixa()
  const [venda, setVenda] = useState<VendaRow | null>(null)
  const [itens, setItens] = useState<Item[]>([])
  const [skus, setSkus] = useState<Map<string, SkuInfo>>(new Map())
  const [codigo, setCodigo] = useState('')
  const [qtd, setQtd] = useState(1)
  const [erro, setErro] = useState('')
  const [dica, setDica] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [painel, setPainel] = useState<Painel>({ tipo: 'nenhum' })
  const [camera, setCamera] = useState(false)
  const [perdida, setPerdida] = useState(false) // outro aparelho entrou nesta venda
  // id da venda no banco (null até a 1ª peça). O ref é lido pelas chamadas logo depois de criar.
  const idRef = useRef<string | null>(vendaId)
  const [id, setId] = useState<string | null>(vendaId)
  const canalRef = useRef('loja')
  const campo = useRef<HTMLInputElement>(null)
  const [toque] = useState(telaDeToque)
  const focarCampo = () => {
    if (!toque) campo.current?.focus()
  }

  const carregar = useCallback(async () => {
    const vendaId = idRef.current
    if (!vendaId) {
      setVenda(vendaVazia(canalRef.current))
      setItens([])
      return { lista: [] as Item[], mapa: new Map<string, SkuInfo>() }
    }
    const [v, i] = await Promise.all([
      supabaseCaixa
        .from('venda')
        .select('id, numero, codigo, canal, status, vendedor_id, valor_bruto, desconto_itens, desconto_venda, total')
        .eq('id', vendaId)
        .single(),
      supabaseCaixa
        .from('venda_item')
        .select('id, sequencia, sku_id, quantidade, preco_unit, valor_bruto, desconto_valor, status')
        .eq('venda_id', vendaId)
        .order('sequencia'),
    ])
    if (v.error) throw v.error
    if (i.error) throw i.error
    const lista = (i.data ?? []) as Item[]
    const mapa = await descreverSkus(lista.map((x) => x.sku_id))
    setSkus(mapa)
    setVenda(v.data as VendaRow)
    setItens(lista)
    return { lista, mapa }
  }, [])

  useEffect(() => {
    carregar().catch((e) => setErro(mensagemErro(e)))
  }, [carregar, id])

  // Outro aparelho do caixa entrou nesta venda: este aparelho para de mexer nela.
  function perdeuAVenda(err: unknown) {
    if (hintErro(err) !== 'venda_de_outro_aparelho') return false
    setPainel({ tipo: 'nenhum' })
    setCamera(false)
    setPerdida(true)
    return true
  }

  // Cria a venda no banco (na 1ª peça). Se o aparelho já tiver uma aberta, usa ela.
  async function garantirVenda() {
    if (idRef.current) return idRef.current
    let novo: string
    const { data, error } = await supabaseCaixa.rpc('abrir_venda', { p_sessao_id: sessaoId, p_canal: canalRef.current })
    if (error) {
      if (hintErro(error) !== 'venda_em_andamento') throw error
      const { data: m } = await supabaseCaixa.rpc('minha_venda_aberta')
      const aberta = m as { id: string } | null
      if (!aberta) throw error
      novo = aberta.id
    } else novo = data as string
    idRef.current = novo
    setId(novo)
    return novo
  }

  const ativos = itens.filter((i) => i.status === 'ativo')
  const temPecas = ativos.length > 0

  // Voltar do celular: com peça não sai (avisa); venda pronta volta ao início.
  // (Sem peça, o botão Sair da barra de cima já responde ao voltar.)
  useVoltar(
    perdida || painel.tipo === 'pronta'
      ? onSair
      : temPecas && painel.tipo === 'nenhum' && !camera
        ? () => setDica('Esta venda tem peças: para sair, pague ou cancele a venda.')
        : null,
  )

  // Esc: sem peça sai (descarta); com peça avisa que precisa pagar ou cancelar.
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.key !== 'Escape' || painel.tipo !== 'nenhum' || ocupado || camera) return
      if (temPecas) setDica('Esta venda tem peças: para sair, pague ou cancele a venda.')
      else descartar()
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  })

  const voltarAoCampo = () => {
    setPainel({ tipo: 'nenhum' })
    setTimeout(focarCampo, 0)
  }

  // Executa uma operação; recarrega e volta o foco ao campo do código.
  async function executar(op: () => Promise<void>) {
    setErro('')
    setOcupado(true)
    try {
      await op()
      await carregar()
      voltarAoCampo()
    } catch (e) {
      if (perdeuAVenda(e)) return
      setErro(mensagemErro(e))
      setPainel({ tipo: 'nenhum' })
      await carregar().catch(() => {})
    } finally {
      setOcupado(false)
    }
  }

  function pedirPin(acao: string, titulo: string, motivo: string, repetir: (aut: string) => Promise<void>) {
    setPainel({ tipo: 'pin', acao, titulo, motivo, depois: (aut) => executar(() => repetir(aut)) })
  }

  // Sem peças: cancela a venda vazia (não precisa de PIN) e volta ao início.
  async function descartar() {
    if (!idRef.current) return onSair() // nem chegou a virar venda
    setOcupado(true)
    try {
      const { error } = await supabaseCaixa.rpc('cancelar_venda', { p_venda_id: idRef.current, p_motivo: 'Venda sem peças (saiu da tela)' })
      if (error) throw error
      onSair()
    } catch (e) {
      if (perdeuAVenda(e)) return
      setErro(mensagemErro(e))
      setOcupado(false)
    }
  }

  // ---- incluir item -------------------------------------------------------
  async function incluir(cod: string, quantidade: number, autSemSaldo?: string) {
    const vendaId = await garantirVenda()
    const { error } = await supabaseCaixa.rpc('incluir_item', {
      p_venda_id: vendaId,
      p_codigo: cod,
      p_quantidade: quantidade,
      p_confirmar_quantidade: true, // a tela já mostrou a quantidade escolhida
      p_autorizacao_sem_saldo: autSemSaldo,
    })
    if (error) throw error
  }

  // Inclui a peça (leitor USB, teclado ou câmera) e toca o bip de certo/errado.
  // Sem saldo: fecha a câmera e segue o caminho do motivo + PIN do gerente.
  async function incluirCodigo(cod: string, quantidade: number): Promise<ResultadoLeitura | null> {
    setErro('')
    setDica('')
    setOcupado(true)
    try {
      await incluir(cod, quantidade)
      bipOk()
      setCodigo('')
      setQtd(1)
      const { lista, mapa } = await carregar()
      const s = mapa.get(lista.at(-1)?.sku_id ?? '')
      return { ok: true, mensagem: s ? `${quantidade > 1 ? `${quantidade} × ` : ''}${s.descricao} · ${s.cor} · ${s.tamanho}` : 'Peça incluída' }
    } catch (err) {
      bipErro()
      if (perdeuAVenda(err)) return null
      if (hintErro(err) === 'sem_saldo') {
        setCamera(false)
        const msg = mensagemErro(err)
        setPainel({
          tipo: 'motivo',
          titulo: `${msg} Vender assim mesmo?`,
          sugestoes: ['Peça está na loja (estoque desatualizado)', 'Peça de mostruário'],
          depois: (motivo) =>
            pedirPin('venda_sem_saldo', 'Vender sem saldo', motivo, async (aut) => {
              await incluir(cod, quantidade, aut)
              setCodigo('')
              setQtd(1)
            }),
        })
        return null
      }
      const msg = mensagemErro(err)
      setErro(msg)
      return { ok: false, mensagem: msg }
    } finally {
      setOcupado(false)
    }
  }

  async function bipar(e: FormEvent) {
    e.preventDefault()
    const cod = codigo.trim()
    if (!cod) return
    desbloquearSom()
    await incluirCodigo(cod, Math.max(1, qtd))
    focarCampo()
  }

  async function lerDaCamera(cod: string): Promise<ResultadoLeitura | void> {
    const r = await incluirCodigo(cod, 1)
    if (r) return r
  }

  // ---- desconto -------------------------------------------------------------
  function aplicarDesconto(item: Item | null, modo: 'valor' | 'percentual', valor: number) {
    const chamar = async (aut?: string) => {
      const { error } = item
        ? await supabaseCaixa.rpc('aplicar_desconto_item', { p_item_id: item.id, p_modo: modo, p_valor: valor, p_autorizacao_id: aut })
        : await supabaseCaixa.rpc('aplicar_desconto_venda', { p_venda_id: idRef.current!, p_modo: modo, p_valor: valor, p_autorizacao_id: aut })
      if (error) throw error
    }
    setErro('')
    setOcupado(true)
    chamar()
      .then(async () => {
        await carregar()
        voltarAoCampo()
      })
      .catch((err) => {
        if (perdeuAVenda(err)) return
        if (hintErro(err) === 'desconto_acima_limite') {
          const quanto = modo === 'percentual' ? `${valor}%` : reais(valor)
          pedirPin('desconto_acima_limite', 'Desconto acima do limite', `Desconto de ${quanto} ${item ? 'no item' : 'na venda'} ${venda?.codigo ?? ''}`, chamar)
        } else {
          setErro(mensagemErro(err))
          setPainel({ tipo: 'nenhum' })
        }
      })
      .finally(() => setOcupado(false))
  }

  // ---- cancelar ---------------------------------------------------------------
  // Tirar peça do cupom aberto: direto, sem motivo e sem PIN (decisão de 2026-12-12: bipe errado
  // se corrige na hora). A linha fica riscada no cupom e o banco guarda quem tirou e quando.
  function cancelarItem(item: Item) {
    void executar(async () => {
      const { error } = await supabaseCaixa.rpc('cancelar_item', { p_item_id: item.id })
      if (error) throw error
    })
  }

  function cancelarVenda() {
    const chamar = (motivo: string, aut?: string) => async () => {
      const { error } = await supabaseCaixa.rpc('cancelar_venda', { p_venda_id: idRef.current!, p_motivo: motivo, p_autorizacao_id: aut })
      if (error) throw error
      onSair()
    }
    setPainel({
      tipo: 'motivo',
      titulo: `Cancelar a venda ${venda?.codigo}?`,
      sugestoes: ['Cliente desistiu da compra', 'Venda aberta por engano'],
      depois: (motivo) => {
        if (!temPecas) executar(chamar(motivo))
        else pedirPin('cancelar_venda', 'Cancelar venda', motivo, (aut) => chamar(motivo, aut)())
      },
    })
  }

  async function mudarCanal(canal: string) {
    canalRef.current = canal
    if (!idRef.current) {
      setVenda((v) => (v ? { ...v, canal } : v)) // ainda não é venda: guarda para quando for
      return
    }
    await executar(async () => {
      const { error } = await supabaseCaixa.rpc('alterar_venda', { p_venda_id: idRef.current!, p_canal: canal, p_cliente_id: null as unknown as string })
      if (error) throw error
    })
  }

  if (perdida)
    return (
      <main className="grid min-h-screen place-items-center bg-background p-6">
        <div className="w-full max-w-md space-y-5 rounded-3xl border bg-card p-8 text-center shadow-sm">
          <p className="text-lg font-semibold">Esta venda foi assumida por outro aparelho</p>
          <p className="text-sm text-muted-foreground">Outro aparelho do caixa entrou na venda {venda?.codigo} para terminar. Daqui não dá mais para mexer nela.</p>
          <Button className="h-12 w-full text-base" autoFocus onClick={onSair}>
            Voltar ao início
          </Button>
        </div>
      </main>
    )

  if (!venda || !terminal)
    return (
      <main className="grid min-h-screen place-items-center text-sm text-muted-foreground">
        {erro || <Loader2 className="size-5 animate-spin" />}
      </main>
    )

  // ---- venda finalizada -------------------------------------------------------
  if (painel.tipo === 'pronta') {
    return (
      <main className="grid min-h-screen place-items-center bg-background p-6">
        <div className="w-full max-w-md space-y-6 rounded-3xl border bg-card p-8 text-center shadow-sm">
          <div className="mx-auto grid size-16 place-items-center rounded-full bg-positivo/10">
            <CheckCircle2 className="size-9 text-positivo" />
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Venda {venda.codigo} finalizada</p>
            <p className="text-3xl font-semibold tabular-nums">{reais(painel.total)}</p>
          </div>
          {painel.troco > 0 && (
            <div className="rounded-2xl bg-amber-50 p-5">
              <p className="text-sm font-medium text-amber-900">Troco para a cliente</p>
              <p className="text-5xl font-bold tracking-tight text-amber-900 tabular-nums">{reais(painel.troco)}</p>
            </div>
          )}
          <div className="grid gap-2">
            <Button className="h-12 text-base" autoFocus onClick={onNovaVenda}>
              <ShoppingBag /> Nova venda
            </Button>
            <Button variant="outline" className="h-11" onClick={onSair}>
              Voltar ao início
            </Button>
          </div>
        </div>
      </main>
    )
  }

  if (painel.tipo === 'pagar') {
    return (
      <Pagamento
        vendaId={id!}
        codigo={venda.codigo}
        total={Number(venda.total)}
        empresaId={terminal.empresa_id}
        onVoltar={voltarAoCampo}
        onFinalizada={(r) => setPainel({ tipo: 'pronta', total: r.total, troco: r.troco })}
      />
    )
  }

  const pecas = ativos.reduce((s, i) => s + i.quantidade, 0)
  const descontos = Number(venda.desconto_itens) + Number(venda.desconto_venda)

  const canais = (
    <div className="flex rounded-xl bg-secondary p-1">
      {CANAIS.map((c) => (
        <button
          key={c.valor}
          disabled={ocupado}
          onClick={() => mudarCanal(c.valor)}
          className={cn(
            'flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
            venda.canal === c.valor ? 'bg-card shadow-xs' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {c.nome}
        </button>
      ))}
    </div>
  )

  return (
    <div className="flex min-h-dvh flex-col bg-background pb-28 lg:pb-0">
      <Topo
        titulo={venda.codigo ? `Venda ${venda.codigo}` : 'Nova venda'}
        subtitulo={`${vendedorNome} · ${terminal.caixa_nome}`}
        onVoltar={temPecas ? undefined : descartar}
        voltarTexto="Sair"
        direita={<div className="hidden md:block">{canais}</div>}
      />

      <div className="grid flex-1 gap-4 p-3 sm:gap-6 sm:p-6 lg:grid-cols-[1fr_360px]">
        {/* itens */}
        <section className="flex min-w-0 flex-col gap-3 sm:gap-4">
          <div className="md:hidden">{canais}</div>

          <form onSubmit={bipar} className="flex flex-wrap gap-2">
            <div className="flex min-w-0 basis-full gap-2 sm:flex-1 sm:basis-0">
              <div className="relative min-w-0 flex-1">
                <ScanBarcode className="absolute top-1/2 left-4 size-6 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={campo}
                  autoFocus={!toque}
                  enterKeyHint="go"
                  className="h-14 rounded-xl pl-13 text-lg"
                  placeholder={toque ? 'Digite o código' : 'Bipe ou digite o código da peça'}
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value)}
                  disabled={ocupado}
                />
              </div>
              <Button
                type="button"
                variant={toque ? 'default' : 'outline'}
                className="h-14 w-14 shrink-0 rounded-xl"
                aria-label="Bipar com a câmera"
                title="Bipar com a câmera"
                disabled={ocupado}
                onClick={() => {
                  desbloquearSom()
                  setCamera(true)
                }}
              >
                <Camera className="size-6" />
              </Button>
            </div>
            <div className="flex items-center rounded-xl border bg-card">
              <button type="button" aria-label="Menos" className="grid h-14 w-11 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-40" disabled={qtd <= 1} onClick={() => setQtd(qtd - 1)}>
                <Minus className="size-4" />
              </button>
              <span className="w-8 text-center text-lg font-semibold tabular-nums" title="Quantidade">
                {qtd}
              </span>
              <button type="button" aria-label="Mais" className="grid h-14 w-11 place-items-center text-muted-foreground hover:text-foreground" onClick={() => setQtd(qtd + 1)}>
                <Plus className="size-4" />
              </button>
            </div>
            <Button className="h-14 flex-1 px-6 text-base sm:flex-none" disabled={ocupado || !codigo.trim()}>
              {ocupado ? <Loader2 className="animate-spin" /> : <Plus />} Incluir
            </Button>
          </form>

          <Aviso>{erro}</Aviso>
          <Aviso tipo="info">{dica}</Aviso>

          {itens.length === 0 ? (
            <div className="grid flex-1 place-items-center rounded-2xl border-2 border-dashed px-4 py-12 text-center sm:py-16">
              <div className="space-y-3">
                <ScanBarcode className="mx-auto size-10 text-muted-foreground/60" />
                <p className="font-medium">Nenhuma peça ainda</p>
                <p className="text-sm text-muted-foreground">
                  {toque ? 'Toque em "Bipar com a câmera" e aponte para a etiqueta.' : 'Bipe a etiqueta ou digite o código. Esc sai sem vender.'}
                </p>
                {toque && (
                  <Button
                    className="h-12 px-6 text-base"
                    disabled={ocupado}
                    onClick={() => {
                      desbloquearSom()
                      setCamera(true)
                    }}
                  >
                    <Camera className="size-5" /> Bipar com a câmera
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <ul className="space-y-2">
              {itens.map((i) => {
                const s = skus.get(i.sku_id)
                const cancelado = i.status !== 'ativo'
                return (
                  <li key={i.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card p-3 sm:flex-nowrap sm:gap-4 sm:p-4', cancelado && 'opacity-50')}>
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-sm font-semibold sm:size-9">{i.sequencia}</span>
                    <div className="min-w-0 flex-1">
                      <p className={cn('truncate font-medium', cancelado && 'line-through')}>{s?.descricao ?? '…'}</p>
                      <p className="truncate text-sm text-muted-foreground">
                        {s?.cor} · {s?.tamanho} · {s?.codigo_sku}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-xs text-muted-foreground tabular-nums sm:text-sm">
                        {i.quantidade} × {reais(i.preco_unit)}
                      </p>
                      {Number(i.desconto_valor) > 0 && <p className="text-xs text-destructive tabular-nums sm:text-sm">− {reais(i.desconto_valor)}</p>}
                      <p className="font-semibold tabular-nums">{cancelado ? 'cancelado' : reais(Number(i.valor_bruto) - Number(i.desconto_valor))}</p>
                    </div>
                    {!cancelado && (
                      <div className="flex basis-full justify-end gap-1 border-t pt-1 sm:basis-auto sm:border-0 sm:pt-0">
                        <Button variant="ghost" size="sm" title="Desconto no item" disabled={ocupado} onClick={() => setPainel({ tipo: 'desconto-item', item: i })}>
                          <BadgePercent /> <span className="sm:hidden">Desconto</span>
                        </Button>
                        <Button variant="ghost" size="sm" title="Tirar esta peça" className="text-destructive hover:text-destructive" disabled={ocupado} onClick={() => cancelarItem(i)}>
                          <Trash2 /> <span className="sm:hidden">Tirar</span>
                        </Button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {/* resumo (no celular: total e Pagar ficam na barra fixa embaixo) */}
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="space-y-3 rounded-3xl border bg-card p-4 shadow-xs sm:p-6 lg:space-y-5">
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  {pecas} {pecas === 1 ? 'peça' : 'peças'}
                </span>
                <span className="tabular-nums">{reais(venda.valor_bruto)}</span>
              </div>
              {descontos > 0 && (
                <div className="flex justify-between text-destructive">
                  <span>Descontos</span>
                  <span className="tabular-nums">− {reais(descontos)}</span>
                </div>
              )}
            </div>
            <div className="hidden border-t pt-4 lg:block">
              <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Total</p>
              <p className="text-5xl font-semibold tracking-tight tabular-nums">{reais(venda.total)}</p>
            </div>
            <Button className="hidden h-14 w-full text-lg lg:flex" disabled={ocupado || !temPecas} onClick={() => setPainel({ tipo: 'pagar' })}>
              <CreditCard className="size-5" /> Pagar
            </Button>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
              <Button variant="outline" className="h-11 w-full" disabled={ocupado || !temPecas} onClick={() => setPainel({ tipo: 'desconto-venda' })}>
                <BadgePercent /> <span className="truncate">Desconto no total</span>
              </Button>
              <Button variant="ghost" className="h-11 w-full text-destructive hover:text-destructive" disabled={ocupado} onClick={temPecas ? cancelarVenda : descartar}>
                <X /> <span className="truncate">Cancelar venda</span>
              </Button>
            </div>
          </div>
        </aside>
      </div>

      {/* barra fixa do celular */}
      <div className="fixed inset-x-0 bottom-0 z-20 flex items-center gap-3 border-t bg-card/95 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] backdrop-blur lg:hidden">
        <div className="min-w-0 flex-1 leading-tight">
          <p className="text-xs text-muted-foreground">
            Total · {pecas} {pecas === 1 ? 'peça' : 'peças'}
          </p>
          <p className="truncate text-2xl font-semibold tabular-nums">{reais(venda.total)}</p>
        </div>
        <Button className="h-12 px-6 text-base" disabled={ocupado || !temPecas} onClick={() => setPainel({ tipo: 'pagar' })}>
          <CreditCard className="size-5" /> Pagar
        </Button>
      </div>

      {camera && <LeitorCamera titulo={venda.codigo ? `Venda ${venda.codigo}` : 'Nova venda'} continuo onCodigo={lerDaCamera} onFechar={() => setCamera(false)} />}

      {painel.tipo === 'desconto-item' && (
        <Desconto titulo={`Desconto no item ${painel.item.sequencia}`} base={Number(painel.item.valor_bruto)} onAplicar={(m, v) => aplicarDesconto(painel.item, m, v)} onCancelar={voltarAoCampo} />
      )}
      {painel.tipo === 'desconto-venda' && (
        <Desconto titulo="Desconto no total" base={Number(venda.valor_bruto) - Number(venda.desconto_itens)} onAplicar={(m, v) => aplicarDesconto(null, m, v)} onCancelar={voltarAoCampo} />
      )}
      {painel.tipo === 'motivo' && <Motivo titulo={painel.titulo} sugestoes={painel.sugestoes} onConfirmar={painel.depois} onCancelar={voltarAoCampo} />}
      {painel.tipo === 'pin' && (
        <PinGerente cliente={supabaseCaixa} empresaId={terminal.empresa_id} acao={painel.acao} motivo={painel.motivo} titulo={painel.titulo} onAutorizado={painel.depois} onCancelar={voltarAoCampo} />
      )}
    </div>
  )
}

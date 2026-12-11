// PDV: a venda em andamento (visual novo, etapas 5d/5e).
// Bipar/digitar código, descontos, cancelar item, pagar e finalizar. Toda regra está no banco.
// Venda única (5d): não existe "deixar em espera".
//  - sem peça: Esc ou "Sair" descarta a venda (cancela sem PIN) e volta ao início;
//  - com peça: só sai pagando (finalizar) ou cancelando a venda (PIN do gerente).
// Quando o banco pede PIN (dica 'sem_saldo', 'desconto_acima_limite', ...), abre o PIN
// do gerente e repete a operação com a autorização.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { BadgePercent, CheckCircle2, CreditCard, Loader2, Minus, Plus, ScanBarcode, ShoppingBag, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Desconto from '@/componentes/Desconto'
import Motivo from '@/componentes/Motivo'
import PinGerente from '@/componentes/PinGerente'
import { useCaixa } from '@/lib/caixa'
import { reais } from '@/lib/formato'
import { descreverSkus, type SkuInfo } from '@/lib/skus'
import { hintErro, mensagemErro, supabaseCaixa } from '@/lib/supabase'
import { cn } from '@/lib/utils'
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

export default function Venda({ vendaId, vendedorNome, onSair, onNovaVenda }: {
  vendaId: string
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
  const campo = useRef<HTMLInputElement>(null)

  const carregar = useCallback(async () => {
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
    setSkus(await descreverSkus(lista.map((x) => x.sku_id)))
    setVenda(v.data as VendaRow)
    setItens(lista)
  }, [vendaId])

  useEffect(() => {
    carregar().catch((e) => setErro(mensagemErro(e)))
  }, [carregar])

  const ativos = itens.filter((i) => i.status === 'ativo')
  const temPecas = ativos.length > 0

  // Esc: sem peça sai (descarta); com peça avisa que precisa pagar ou cancelar.
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.key !== 'Escape' || painel.tipo !== 'nenhum' || ocupado) return
      if (temPecas) setDica('Esta venda tem peças: para sair, pague ou cancele a venda.')
      else descartar()
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  })

  const voltarAoCampo = () => {
    setPainel({ tipo: 'nenhum' })
    setTimeout(() => campo.current?.focus(), 0)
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
    setOcupado(true)
    try {
      const { error } = await supabaseCaixa.rpc('cancelar_venda', { p_venda_id: vendaId, p_motivo: 'Venda sem peças (saiu da tela)' })
      if (error) throw error
      onSair()
    } catch (e) {
      setErro(mensagemErro(e))
      setOcupado(false)
    }
  }

  // ---- incluir item -------------------------------------------------------
  async function incluir(cod: string, quantidade: number, autSemSaldo?: string) {
    const { error } = await supabaseCaixa.rpc('incluir_item', {
      p_venda_id: vendaId,
      p_codigo: cod,
      p_quantidade: quantidade,
      p_confirmar_quantidade: true, // a tela já mostrou a quantidade escolhida
      p_autorizacao_sem_saldo: autSemSaldo,
    })
    if (error) throw error
  }

  async function bipar(e: FormEvent) {
    e.preventDefault()
    const cod = codigo.trim()
    const quantidade = Math.max(1, qtd)
    if (!cod) return
    setErro('')
    setDica('')
    setOcupado(true)
    try {
      await incluir(cod, quantidade)
      setCodigo('')
      setQtd(1)
      await carregar()
    } catch (err) {
      if (hintErro(err) === 'sem_saldo') {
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
      } else {
        setErro(mensagemErro(err))
      }
    } finally {
      setOcupado(false)
      campo.current?.focus()
    }
  }

  // ---- desconto -------------------------------------------------------------
  function aplicarDesconto(item: Item | null, modo: 'valor' | 'percentual', valor: number) {
    const chamar = async (aut?: string) => {
      const { error } = item
        ? await supabaseCaixa.rpc('aplicar_desconto_item', { p_item_id: item.id, p_modo: modo, p_valor: valor, p_autorizacao_id: aut })
        : await supabaseCaixa.rpc('aplicar_desconto_venda', { p_venda_id: vendaId, p_modo: modo, p_valor: valor, p_autorizacao_id: aut })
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
        if (hintErro(err) === 'desconto_acima_limite') {
          const quanto = modo === 'percentual' ? `${valor}%` : reais(valor)
          pedirPin('desconto_acima_limite', 'Desconto acima do limite', `Desconto de ${quanto} ${item ? 'no item' : 'na venda'} ${venda?.codigo}`, chamar)
        } else {
          setErro(mensagemErro(err))
          setPainel({ tipo: 'nenhum' })
        }
      })
      .finally(() => setOcupado(false))
  }

  // ---- cancelar ---------------------------------------------------------------
  function cancelarItem(item: Item) {
    setPainel({
      tipo: 'motivo',
      titulo: `Cancelar o item ${item.sequencia}?`,
      sugestoes: ['Cliente desistiu da peça', 'Bipado errado', 'Bipado duas vezes'],
      depois: (motivo) =>
        pedirPin('cancelar_item', `Cancelar item ${item.sequencia}`, motivo, async (aut) => {
          const { error } = await supabaseCaixa.rpc('cancelar_item', { p_item_id: item.id, p_autorizacao_id: aut })
          if (error) throw error
        }),
    })
  }

  function cancelarVenda() {
    const chamar = (motivo: string, aut?: string) => async () => {
      const { error } = await supabaseCaixa.rpc('cancelar_venda', { p_venda_id: vendaId, p_motivo: motivo, p_autorizacao_id: aut })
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
    await executar(async () => {
      const { error } = await supabaseCaixa.rpc('alterar_venda', { p_venda_id: vendaId, p_canal: canal, p_cliente_id: null as unknown as string })
      if (error) throw error
    })
  }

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
        vendaId={vendaId}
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

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Topo
        titulo={`Venda ${venda.codigo}`}
        subtitulo={`${vendedorNome} · ${terminal.caixa_nome}`}
        onVoltar={temPecas ? undefined : descartar}
        voltarTexto="Sair"
        direita={
          <div className="flex rounded-xl bg-secondary p-1">
            {CANAIS.map((c) => (
              <button
                key={c.valor}
                disabled={ocupado}
                onClick={() => mudarCanal(c.valor)}
                className={cn('rounded-lg px-3 py-1.5 text-sm font-medium transition-colors', venda.canal === c.valor ? 'bg-card shadow-xs' : 'text-muted-foreground hover:text-foreground')}
              >
                {c.nome}
              </button>
            ))}
          </div>
        }
      />

      <div className="grid flex-1 gap-6 p-4 sm:p-6 lg:grid-cols-[1fr_360px]">
        {/* itens */}
        <section className="flex min-w-0 flex-col gap-4">
          <form onSubmit={bipar} className="flex gap-2">
            <div className="relative flex-1">
              <ScanBarcode className="absolute top-1/2 left-4 size-6 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={campo}
                autoFocus
                className="h-14 rounded-xl pl-13 text-lg"
                placeholder="Bipe ou digite o código da peça"
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                disabled={ocupado}
              />
            </div>
            <div className="flex items-center rounded-xl border bg-card">
              <button type="button" aria-label="Menos" className="grid h-14 w-10 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-40" disabled={qtd <= 1} onClick={() => setQtd(qtd - 1)}>
                <Minus className="size-4" />
              </button>
              <span className="w-8 text-center text-lg font-semibold tabular-nums" title="Quantidade">
                {qtd}
              </span>
              <button type="button" aria-label="Mais" className="grid h-14 w-10 place-items-center text-muted-foreground hover:text-foreground" onClick={() => setQtd(qtd + 1)}>
                <Plus className="size-4" />
              </button>
            </div>
            <Button className="h-14 px-6 text-base" disabled={ocupado || !codigo.trim()}>
              {ocupado ? <Loader2 className="animate-spin" /> : <Plus />} Incluir
            </Button>
          </form>

          <Aviso>{erro}</Aviso>
          <Aviso tipo="info">{dica}</Aviso>

          {itens.length === 0 ? (
            <div className="grid flex-1 place-items-center rounded-2xl border-2 border-dashed py-16 text-center">
              <div className="space-y-2">
                <ScanBarcode className="mx-auto size-10 text-muted-foreground/60" />
                <p className="font-medium">Nenhuma peça ainda</p>
                <p className="text-sm text-muted-foreground">Bipe a etiqueta ou digite o código. Esc sai sem vender.</p>
              </div>
            </div>
          ) : (
            <ul className="space-y-2">
              {itens.map((i) => {
                const s = skus.get(i.sku_id)
                const cancelado = i.status !== 'ativo'
                return (
                  <li key={i.id} className={cn('flex items-center gap-4 rounded-2xl border bg-card p-4', cancelado && 'opacity-50')}>
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-sm font-semibold">{i.sequencia}</span>
                    <div className="min-w-0 flex-1">
                      <p className={cn('truncate font-medium', cancelado && 'line-through')}>{s?.descricao ?? '…'}</p>
                      <p className="truncate text-sm text-muted-foreground">
                        {s?.cor} · {s?.tamanho} · {s?.codigo_sku}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm text-muted-foreground tabular-nums">
                        {i.quantidade} × {reais(i.preco_unit)}
                      </p>
                      {Number(i.desconto_valor) > 0 && <p className="text-sm text-destructive tabular-nums">− {reais(i.desconto_valor)}</p>}
                      <p className="font-semibold tabular-nums">{cancelado ? 'cancelado' : reais(Number(i.valor_bruto) - Number(i.desconto_valor))}</p>
                    </div>
                    {!cancelado && (
                      <div className="flex gap-1">
                        <Button variant="ghost" size="icon" title="Desconto no item" disabled={ocupado} onClick={() => setPainel({ tipo: 'desconto-item', item: i })}>
                          <BadgePercent />
                        </Button>
                        <Button variant="ghost" size="icon" title="Cancelar item" className="text-destructive hover:text-destructive" disabled={ocupado} onClick={() => cancelarItem(i)}>
                          <Trash2 />
                        </Button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {/* resumo */}
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="space-y-5 rounded-3xl border bg-card p-6 shadow-xs">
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
            <div className="border-t pt-4">
              <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Total</p>
              <p className="text-5xl font-semibold tracking-tight tabular-nums">{reais(venda.total)}</p>
            </div>
            <Button className="h-14 w-full text-lg" disabled={ocupado || !temPecas} onClick={() => setPainel({ tipo: 'pagar' })}>
              <CreditCard className="size-5" /> Pagar
            </Button>
            <Button variant="outline" className="h-11 w-full" disabled={ocupado || !temPecas} onClick={() => setPainel({ tipo: 'desconto-venda' })}>
              <BadgePercent /> Desconto no total
            </Button>
            <Button variant="ghost" className="w-full text-destructive hover:text-destructive" disabled={ocupado} onClick={temPecas ? cancelarVenda : descartar}>
              <X /> Cancelar venda
            </Button>
          </div>
        </aside>
      </div>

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

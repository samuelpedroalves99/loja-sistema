// Troca no caixa: número da venda → peças que voltaram (estoque ou avaria) →
// cliente (nome + telefone, se a venda não tinha) → motivo → PIN do gerente.
// A cliente recebe um CRÉDITO DE TROCA (código de 8 caracteres) para usar como
// pagamento nas próximas compras. Valor = o que ela pagou de fato pela peça.
import { useState, type FormEvent } from 'react'
import { Loader2, MessageCircle, Minus, Plus, Printer, Search, Ticket } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import IdentificarVendedor from '@/componentes/IdentificarVendedor'
import Motivo from '@/componentes/Motivo'
import PinGerente from '@/componentes/PinGerente'
import { useCaixa } from '@/lib/caixa'
import { reais } from '@/lib/formato'
import { descreverSkus, type SkuInfo } from '@/lib/skus'
import { hintErro, mensagemErro, supabaseCaixa } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Aviso, Janela, Topo } from './ui'

type VendaT = {
  id: string
  numero: number
  codigo: string
  finalizada_em: string
  cliente_id: string | null
  valor_bruto: number
  desconto_itens: number
  total: number
}
type ItemT = { id: string; sequencia: number; sku_id: string; quantidade: number; valor_bruto: number; desconto_valor: number; restante: number }
type Escolha = { qtd: number; destino: 'estoque' | 'avaria' }
type Passo = 'codigo' | 'venda' | 'pecas' | 'cliente' | 'motivo' | 'pin' | 'fora-prazo' | 'pronto'
type Resultado = { numero: number; valor: number; vale_codigo: string; validade: string; cliente: string; telefone: string }

export default function Troca({ onVoltar, codigoInicial }: { onVoltar: () => void; codigoInicial?: string }) {
  const { terminal } = useCaixa()
  const [passo, setPasso] = useState<Passo>('codigo')
  const [numero, setNumero] = useState(codigoInicial ?? '')
  const [venda, setVenda] = useState<VendaT | null>(null)
  const [itens, setItens] = useState<ItemT[]>([])
  const [skus, setSkus] = useState<Map<string, SkuInfo>>(new Map())
  const [escolhas, setEscolhas] = useState<Record<string, Escolha>>({})
  const [prazoDias, setPrazoDias] = useState(30)
  const [clienteNome, setClienteNome] = useState('')
  const [clienteTel, setClienteTel] = useState('')
  const [clienteId, setClienteId] = useState<string | null>(null)
  const [clienteAchado, setClienteAchado] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [autId, setAutId] = useState('')
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  if (!terminal) return null

  async function buscarVenda(e?: FormEvent, codigoDireto?: string) {
    e?.preventDefault()
    setErro('')
    // aceita "SBE-482913" ou só os 6 números
    const n = (codigoDireto ?? numero).replace(/\D/g, '')
    if (n.length !== 6) return setErro('Digite os 6 números do código da venda.')
    setOcupado(true)
    try {
      const { data: v, error } = await supabaseCaixa
        .from('venda')
        .select('id, numero, codigo, status, finalizada_em, cliente_id, valor_bruto, desconto_itens, total')
        .eq('empresa_id', terminal!.empresa_id)
        .like('codigo', `%-${n}`)
        .maybeSingle()
      if (error) throw error
      if (!v) throw new Error(`Venda ${n} não encontrada. Confira o código no comprovante.`)
      if (v.status !== 'finalizada') throw new Error(`A venda ${n} está ${v.status}; só venda finalizada aceita troca.`)
      const [it, emp] = await Promise.all([
        supabaseCaixa.from('venda_item').select('id, sequencia, sku_id, quantidade, valor_bruto, desconto_valor').eq('venda_id', v.id).eq('status', 'ativo').order('sequencia'),
        supabaseCaixa.from('empresa').select('prazo_troca_dias').eq('id', terminal!.empresa_id).single(),
      ])
      if (it.error) throw it.error
      const ids = (it.data ?? []).map((x) => x.id)
      const { data: ja } = ids.length
        ? await supabaseCaixa.from('devolucao_item').select('venda_item_id, quantidade').in('venda_item_id', ids)
        : { data: [] as { venda_item_id: string; quantidade: number }[] }
      const lista: ItemT[] = (it.data ?? []).map((x) => ({
        ...x,
        valor_bruto: Number(x.valor_bruto),
        desconto_valor: Number(x.desconto_valor),
        restante: x.quantidade - (ja ?? []).filter((d) => d.venda_item_id === x.id).reduce((s, d) => s + d.quantidade, 0),
      }))
      setSkus(await descreverSkus(lista.map((x) => x.sku_id)))
      setItens(lista)
      setEscolhas({})
      setPrazoDias(emp.data?.prazo_troca_dias ?? 30)
      setVenda({ ...v, finalizada_em: v.finalizada_em ?? '', valor_bruto: Number(v.valor_bruto), desconto_itens: Number(v.desconto_itens), total: Number(v.total) })
      if (v.cliente_id) {
        const { data: c } = await supabaseCaixa.from('cliente').select('nome, telefone').eq('id', v.cliente_id).single()
        setClienteNome(c?.nome ?? '')
        setClienteTel(c?.telefone ?? '')
      }
      setPasso('pecas')
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setOcupado(false)
    }
  }

  // Valor unitário que a cliente pagou (item − desconto do item − rateio do desconto do cupom)
  const fator = venda && venda.valor_bruto - venda.desconto_itens > 0 ? venda.total / (venda.valor_bruto - venda.desconto_itens) : 0
  const unit = (i: ItemT) => Math.round(((i.valor_bruto - i.desconto_valor) * fator * 100) / i.quantidade) / 100
  const escolhidos = itens.filter((i) => (escolhas[i.id]?.qtd ?? 0) > 0)
  const credito = escolhidos.reduce((s, i) => s + unit(i) * escolhas[i.id].qtd, 0)
  const dias = venda ? Math.floor((Date.now() - new Date(venda.finalizada_em).getTime()) / 86400000) : 0

  function mudarQtd(i: ItemT, delta: number) {
    const atual = escolhas[i.id] ?? { qtd: 0, destino: 'estoque' as const }
    const qtd = Math.min(i.restante, Math.max(0, atual.qtd + delta))
    setEscolhas({ ...escolhas, [i.id]: { ...atual, qtd } })
  }

  async function buscarCliente() {
    const tel = clienteTel.replace(/\D/g, '')
    if (tel.length < 10) return
    const { data } = await supabaseCaixa
      .from('cliente')
      .select('id, nome')
      .eq('empresa_id', terminal!.empresa_id)
      .eq('telefone', tel)
      .eq('ativo', true)
      .limit(1)
    if (data?.length) {
      setClienteId(data[0].id)
      setClienteNome(data[0].nome)
      setClienteAchado(true)
    } else {
      setClienteId(null)
      setClienteAchado(false)
    }
  }

  async function registrar(aut: string, liberarForaPrazo = false) {
    setErro('')
    setOcupado(true)
    try {
      const { data, error } = await supabaseCaixa.rpc('registrar_devolucao', {
        p_venda_id: venda!.id,
        p_itens: escolhidos.map((i) => ({ venda_item_id: i.id, quantidade: escolhas[i.id].qtd, destino: escolhas[i.id].destino })),
        p_motivo: motivo,
        p_autorizacao_id: aut,
        p_cliente_id: venda!.cliente_id ? undefined : (clienteId ?? undefined),
        p_cliente_nome: venda!.cliente_id || clienteId ? undefined : clienteNome.trim(),
        p_cliente_telefone: venda!.cliente_id || clienteId ? undefined : clienteTel.replace(/\D/g, ''),
        p_liberar_fora_prazo: liberarForaPrazo,
      })
      if (error) throw error
      const r = data as { numero: number; valor: number; vale_codigo: string; validade: string }
      setResultado({ ...r, valor: Number(r.valor), cliente: clienteNome, telefone: clienteTel.replace(/\D/g, '') })
      setPasso('pronto')
    } catch (err) {
      if (hintErro(err) === 'fora_do_prazo') {
        setPasso('fora-prazo')
      } else {
        setErro(mensagemErro(err))
        setPasso('pecas')
      }
    } finally {
      setOcupado(false)
    }
  }

  const topo = (
    <Topo
      titulo={`Troca${venda ? ` · venda ${venda.codigo}` : ''}`}
      subtitulo={terminal.caixa_nome}
      onVoltar={passo !== 'pronto' ? onVoltar : undefined}
      voltarTexto="Desistir"
    />
  )

  // 1. quem faz a troca
  if (passo === 'codigo') {
    return (
      <div className="min-h-screen bg-background">
        {topo}
        <IdentificarVendedor
          titulo="Quem está fazendo a troca?"
          onIdentificado={() => {
            setPasso('venda')
            if (codigoInicial) buscarVenda(undefined, codigoInicial)
          }}
          onCancelar={onVoltar}
        />
      </div>
    )
  }

  // 2. qual venda
  if (passo === 'venda') {
    return (
      <div className="min-h-screen bg-background">
        {topo}
        <main className="mx-auto grid w-full max-w-md gap-5 p-6 pt-16">
          <form className="space-y-5 rounded-3xl border bg-card p-6 shadow-xs" onSubmit={buscarVenda}>
            <div className="space-y-1">
              <h1 className="text-xl font-semibold">Qual o código da venda?</h1>
              <p className="text-sm text-muted-foreground">Está no comprovante (ex.: SBE-482913). Basta digitar os 6 números.</p>
            </div>
            <Input
              autoFocus
              inputMode="numeric"
              maxLength={10}
              placeholder="482913"
              className="h-14 text-center text-2xl font-semibold tracking-[0.2em]"
              value={numero}
              onChange={(e) => setNumero(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
            />
            <Aviso>{erro}</Aviso>
            <Button className="h-12 w-full text-base" disabled={ocupado}>
              {ocupado ? <Loader2 className="animate-spin" /> : <Search />} Buscar venda
            </Button>
          </form>
        </main>
      </div>
    )
  }

  // comprovante do crédito
  if (passo === 'pronto' && resultado) {
    return (
      <main className="grid min-h-screen place-items-center bg-background p-6 print:bg-white">
        <div className="w-full max-w-md space-y-5 rounded-3xl border bg-card p-8 text-center shadow-sm print:border-0 print:shadow-none">
          <p className="text-sm text-muted-foreground">{terminal.empresa_nome}</p>
          <div className="mx-auto grid size-14 place-items-center rounded-full bg-positivo/10 print:hidden">
            <Ticket className="size-7 text-positivo" />
          </div>
          <div>
            <p className="text-sm font-medium tracking-wider text-muted-foreground uppercase">Crédito de troca</p>
            <p className="font-mono text-4xl font-bold tracking-[0.15em] text-primary">{resultado.vale_codigo}</p>
          </div>
          <p className="text-4xl font-semibold tabular-nums">{reais(resultado.valor)}</p>
          <p>
            {resultado.cliente} · válido até {new Date(resultado.validade + 'T12:00:00').toLocaleDateString('pt-BR')}
          </p>
          <p className="text-sm text-muted-foreground">Troca da venda {venda?.codigo}. Use o código (ou o telefone) na próxima compra.</p>
          <div className="grid grid-cols-2 gap-2 print:hidden">
            <Button variant="outline" className="h-11" onClick={() => window.print()}>
              <Printer /> Imprimir
            </Button>
            <Button variant="outline" className="h-11" disabled={resultado.telefone.length < 10} onClick={() => enviarWhatsApp(resultado, terminal!.empresa_nome)}>
              <MessageCircle /> WhatsApp
            </Button>
          </div>
          <Button className="h-12 w-full text-base print:hidden" onClick={onVoltar}>
            Concluir
          </Button>
        </div>
      </main>
    )
  }

  // 3. peças (e janelas por cima: cliente, motivo, PIN, fora do prazo)
  const telOk = clienteTel.replace(/\D/g, '').length >= 10
  const qtdPecas = escolhidos.reduce((s, i) => s + escolhas[i.id].qtd, 0)
  const foraPrazo = dias > prazoDias

  return (
    <div className="min-h-screen bg-background">
      {topo}
      <main className="mx-auto grid w-full max-w-5xl gap-6 p-4 sm:p-6 lg:grid-cols-[1fr_320px]">
        <section className="space-y-4">
          <Aviso tipo={foraPrazo ? 'erro' : 'info'}>
            Venda de {new Date(venda!.finalizada_em).toLocaleDateString('pt-BR')} ({dias} {dias === 1 ? 'dia' : 'dias'} atrás)
            {foraPrazo && ` — fora do prazo de ${prazoDias} dias; precisa de liberação do gerente`}
            {venda!.cliente_id && ` · cliente ${clienteNome}`}
          </Aviso>
          {passo === 'pecas' && <Aviso>{erro}</Aviso>}
          <h2 className="font-semibold">Quais peças voltaram?</h2>
          <ul className="space-y-2">
            {itens.map((i) => {
              const s = skus.get(i.sku_id)
              const esc = escolhas[i.id] ?? { qtd: 0, destino: 'estoque' as const }
              const esgotado = i.restante === 0
              return (
                <li key={i.id} className={cn('space-y-3 rounded-2xl border bg-card p-4', esgotado && 'opacity-50', esc.qtd > 0 && 'border-primary/50')}>
                  <div className="flex items-center gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{s?.descricao}</p>
                      <p className="text-sm text-muted-foreground">
                        {s?.cor} · {s?.tamanho} · pagou {reais(unit(i))} cada
                        {i.restante < i.quantidade && ` · já trocou ${i.quantidade - i.restante}`}
                      </p>
                    </div>
                    <div className="flex items-center rounded-xl border">
                      <button className="grid size-10 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={esc.qtd === 0} onClick={() => mudarQtd(i, -1)} aria-label="Menos">
                        <Minus className="size-4" />
                      </button>
                      <span className="w-8 text-center text-lg font-semibold tabular-nums">{esc.qtd}</span>
                      <button className="grid size-10 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={esc.qtd >= i.restante} onClick={() => mudarQtd(i, 1)} aria-label="Mais">
                        <Plus className="size-4" />
                      </button>
                    </div>
                  </div>
                  {esc.qtd > 0 && (
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1">
                      {(['estoque', 'avaria'] as const).map((d) => (
                        <button
                          key={d}
                          onClick={() => setEscolhas({ ...escolhas, [i.id]: { ...esc, destino: d } })}
                          className={cn('rounded-lg py-2 text-sm font-medium transition-colors', esc.destino === d ? 'bg-card shadow-xs' : 'text-muted-foreground')}
                        >
                          {d === 'estoque' ? 'Volta ao estoque' : 'Avaria (com defeito)'}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="space-y-5 rounded-3xl border bg-card p-6 shadow-xs">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Peças</span>
              <span className="font-medium tabular-nums">{qtdPecas}</span>
            </div>
            <div className="border-t pt-4">
              <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Crédito para a cliente</p>
              <p className="text-4xl font-semibold tracking-tight text-positivo tabular-nums">{reais(credito)}</p>
            </div>
            <Button className="h-12 w-full text-base" disabled={escolhidos.length === 0} onClick={() => setPasso(venda!.cliente_id ? 'motivo' : 'cliente')}>
              Continuar
            </Button>
          </div>
        </aside>
      </main>

      {passo === 'cliente' && (
        <Janela titulo="De quem é o crédito?" descricao="O crédito fica no nome da cliente. Ela usa com o código ou pelo telefone." onFechar={() => setPasso('pecas')}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (telOk && clienteNome.trim()) setPasso('motivo')
            }}
          >
            <label className="block space-y-1.5 text-sm font-medium">
              Telefone com DDD
              <Input
                inputMode="tel"
                autoFocus
                className="h-11"
                placeholder="(11) 99999-9999"
                value={clienteTel}
                onChange={(e) => {
                  setClienteTel(e.target.value)
                  setClienteAchado(false)
                  setClienteId(null)
                }}
                onBlur={buscarCliente}
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              Nome
              <Input className="h-11" value={clienteNome} disabled={clienteAchado} onChange={(e) => setClienteNome(e.target.value)} />
            </label>
            {clienteAchado && <Aviso tipo="ok">Cliente já cadastrada.</Aviso>}
            <Button className="h-12 w-full text-base" disabled={!telOk || !clienteNome.trim()}>
              Continuar
            </Button>
          </form>
        </Janela>
      )}

      {passo === 'motivo' && (
        <Motivo
          titulo={`Troca de ${reais(credito)}`}
          sugestoes={['Tamanho não serviu', 'Não gostou do modelo', 'Defeito na peça', 'Presente']}
          onConfirmar={(m) => {
            setMotivo(m)
            setPasso('pin')
          }}
          onCancelar={() => setPasso('pecas')}
        />
      )}

      {passo === 'pin' && (
        <PinGerente
          cliente={supabaseCaixa}
          empresaId={terminal.empresa_id}
          acao="troca"
          motivo={motivo}
          titulo={`Autorizar troca de ${reais(credito)}`}
          onAutorizado={(aut) => {
            setAutId(aut)
            registrar(aut)
          }}
          onCancelar={() => setPasso('pecas')}
        />
      )}

      {passo === 'fora-prazo' && (
        <Janela titulo="Fora do prazo de troca" onFechar={onVoltar}>
          <p className="text-sm">
            A venda foi há {dias} dias e o prazo da loja é de {prazoDias} dias. O gerente que digitou o PIN libera mesmo assim?
          </p>
          <Aviso>{erro}</Aviso>
          <div className="grid gap-2">
            <Button className="h-12 text-base" disabled={ocupado} onClick={() => registrar(autId, true)}>
              Liberar troca fora do prazo
            </Button>
            <Button variant="outline" className="h-11" onClick={onVoltar}>
              Não liberar
            </Button>
          </div>
        </Janela>
      )}
    </div>
  )
}

// Abre o WhatsApp deste computador (o da loja) com a mensagem pronta para a cliente.
// Não usa API: quem envia é a pessoa, clicando em enviar no WhatsApp.
function enviarWhatsApp(r: Resultado, loja: string) {
  const validade = new Date(r.validade + 'T12:00:00').toLocaleDateString('pt-BR')
  const texto =
    `Olá, ${r.cliente.split(' ')[0]}! Aqui é da ${loja}.\n\n` +
    `Seu *crédito de troca* ficou registrado:\n` +
    `Código: *${r.vale_codigo}*\n` +
    `Valor: *${reais(r.valor)}*\n` +
    `Válido até: ${validade}\n\n` +
    `É só informar o código (ou seu telefone) na próxima compra. Obrigada!`
  const tel = r.telefone.length <= 11 ? `55${r.telefone}` : r.telefone
  window.open(`https://wa.me/${tel}?text=${encodeURIComponent(texto)}`, '_blank')
}

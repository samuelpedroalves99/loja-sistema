// PDV: a venda aberta. Bipar/digitar código, descontos, cancelar item, pagar e finalizar.
// Toda regra está no banco (RPC); a tela só chama e mostra.
// Quando o banco pede PIN (dica 'sem_saldo', 'desconto_acima_limite', ...), a tela
// abre o PIN do gerente e repete a operação com a autorização.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import Desconto from '../../componentes/Desconto'
import Motivo from '../../componentes/Motivo'
import PinGerente from '../../componentes/PinGerente'
import { useCaixa } from '../../lib/caixa'
import { reais } from '../../lib/formato'
import { descreverSkus, type SkuInfo } from '../../lib/skus'
import { hintErro, mensagemErro, supabaseCaixa } from '../../lib/supabase'
import Pagamento from './Pagamento'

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
  | { tipo: 'pronta'; numero: number; total: number; troco: number }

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
  const [qtd, setQtd] = useState('1')
  const [erro, setErro] = useState('')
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

  const voltarAoCampo = () => {
    setPainel({ tipo: 'nenhum' })
    setTimeout(() => campo.current?.focus(), 0)
  }

  // Executa uma operação; se o banco pedir PIN, abre motivo/PIN e repete com a autorização.
  async function executar(op: () => Promise<void>) {
    setErro('')
    setOcupado(true)
    try {
      await op()
      await carregar()
      voltarAoCampo()
    } catch (e) {
      setErro(mensagemErro(e))
      await carregar().catch(() => {})
    } finally {
      setOcupado(false)
    }
  }

  function pedirPin(acao: string, titulo: string, motivo: string, repetir: (aut: string) => Promise<void>) {
    setPainel({ tipo: 'pin', acao, titulo, motivo, depois: (aut) => executar(() => repetir(aut)) })
  }

  // ---- incluir item -------------------------------------------------------
  async function incluir(cod: string, quantidade: number, autSemSaldo?: string) {
    const { error } = await supabaseCaixa.rpc('incluir_item', {
      p_venda_id: vendaId,
      p_codigo: cod,
      p_quantidade: quantidade,
      p_confirmar_quantidade: true, // a tela já mostrou a quantidade digitada
      p_autorizacao_sem_saldo: autSemSaldo,
    })
    if (error) throw error
  }

  async function bipar(e: FormEvent) {
    e.preventDefault()
    const cod = codigo.trim()
    const quantidade = Math.max(1, parseInt(qtd) || 1)
    if (!cod) return
    setErro('')
    setOcupado(true)
    try {
      await incluir(cod, quantidade)
      setCodigo('')
      setQtd('1')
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
              setQtd('1')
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
    const temItens = itens.some((i) => i.status === 'ativo')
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
        if (!temItens) executar(chamar(motivo))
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

  if (!venda || !terminal) return <main className="centro">{erro || 'Carregando venda…'}</main>

  // ---- painéis em cima da venda ---------------------------------------------
  if (painel.tipo === 'pronta') {
    return (
      <main className="centro">
        <div className="cartao pop">
          <h1>Venda {venda?.codigo} finalizada!</h1>
          <p>Total {reais(painel.total)}</p>
          {painel.troco > 0 && (
            <>
              <p className="suave">Troco</p>
              <p className="nome-grande">{reais(painel.troco)}</p>
            </>
          )}
          <button className="primario" autoFocus onClick={onNovaVenda}>
            Nova venda
          </button>
          <button className="link" onClick={onSair}>
            Voltar ao início
          </button>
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
        onFinalizada={(r) => setPainel({ tipo: 'pronta', ...r })}
      />
    )
  }
  const sobreposto =
    painel.tipo === 'desconto-item' ? (
      <Desconto
        titulo={`Desconto no item ${painel.item.sequencia}`}
        base={Number(painel.item.valor_bruto)}
        onAplicar={(m, v) => aplicarDesconto(painel.item, m, v)}
        onCancelar={voltarAoCampo}
      />
    ) : painel.tipo === 'desconto-venda' ? (
      <Desconto
        titulo="Desconto no total"
        base={Number(venda.valor_bruto) - Number(venda.desconto_itens)}
        onAplicar={(m, v) => aplicarDesconto(null, m, v)}
        onCancelar={voltarAoCampo}
      />
    ) : painel.tipo === 'motivo' ? (
      <Motivo titulo={painel.titulo} sugestoes={painel.sugestoes} onConfirmar={painel.depois} onCancelar={voltarAoCampo} />
    ) : painel.tipo === 'pin' ? (
      <PinGerente
        cliente={supabaseCaixa}
        empresaId={terminal.empresa_id}
        acao={painel.acao}
        motivo={painel.motivo}
        titulo={painel.titulo}
        onAutorizado={painel.depois}
        onCancelar={voltarAoCampo}
      />
    ) : null

  const ativos = itens.filter((i) => i.status === 'ativo')
  const pecas = ativos.reduce((s, i) => s + i.quantidade, 0)

  return (
    <main className="pdv">
      <header className="topo">
        <div>
          <strong>Venda {venda.codigo}</strong>
          <span>
            {vendedorNome} · {terminal.caixa_nome}
          </span>
        </div>
        <div className="alternar">
          {CANAIS.map((c) => (
            <button key={c.valor} className={venda.canal === c.valor ? 'ativo' : ''} disabled={ocupado} onClick={() => mudarCanal(c.valor)}>
              {c.nome}
            </button>
          ))}
        </div>
      </header>

      {sobreposto ? (
        <div className="centro-baixo">{sobreposto}</div>
      ) : (
        <div className="pdv-corpo">
          <section className="pdv-itens">
            <form className="bipar" onSubmit={bipar}>
              <input
                ref={campo}
                autoFocus
                className="campo-codigo"
                placeholder="Bipe ou digite o código da peça"
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                disabled={ocupado}
              />
              <input className="campo-qtd" inputMode="numeric" aria-label="Quantidade" value={qtd} onChange={(e) => setQtd(e.target.value.replace(/\D/g, ''))} />
              <button className="primario" disabled={ocupado || !codigo.trim()}>
                Incluir
              </button>
            </form>
            {erro && <p className="erro">{erro}</p>}

            {itens.length === 0 && <p className="vazio">Nenhuma peça ainda. Bipe a etiqueta.</p>}
            <ol className="itens">
              {itens.map((i) => {
                const s = skus.get(i.sku_id)
                const cancelado = i.status !== 'ativo'
                return (
                  <li key={i.id} className={cancelado ? 'cancelado' : ''}>
                    <span className="seq">{i.sequencia}</span>
                    <div className="desc">
                      <strong>{s?.descricao ?? '…'}</strong>
                      <span>
                        {s?.cor} · {s?.tamanho} · {s?.codigo_sku}
                      </span>
                    </div>
                    <div className="valores">
                      <span>
                        {i.quantidade} × {reais(i.preco_unit)}
                      </span>
                      {Number(i.desconto_valor) > 0 && <span className="desc-valor">− {reais(i.desconto_valor)}</span>}
                      <strong>{cancelado ? 'cancelado' : reais(Number(i.valor_bruto) - Number(i.desconto_valor))}</strong>
                    </div>
                    {!cancelado && (
                      <div className="acoes-item">
                        <button className="mini" disabled={ocupado} onClick={() => setPainel({ tipo: 'desconto-item', item: i })}>
                          Desconto
                        </button>
                        <button className="mini perigo" disabled={ocupado} onClick={() => cancelarItem(i)}>
                          Cancelar
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ol>
          </section>

          <aside className="pdv-resumo">
            <div className="resumo-linhas">
              <p>
                <span>{pecas} {pecas === 1 ? 'peça' : 'peças'}</span>
                <span>{reais(venda.valor_bruto)}</span>
              </p>
              {Number(venda.desconto_itens) + Number(venda.desconto_venda) > 0 && (
                <p className="desc-valor">
                  <span>Descontos</span>
                  <span>− {reais(Number(venda.desconto_itens) + Number(venda.desconto_venda))}</span>
                </p>
              )}
            </div>
            <p className="total-rotulo">TOTAL</p>
            <p className="total">{reais(venda.total)}</p>
            <button className="primario pagar" disabled={ocupado || ativos.length === 0} onClick={() => setPainel({ tipo: 'pagar' })}>
              Pagar
            </button>
            <button className="secundario" disabled={ocupado || ativos.length === 0} onClick={() => setPainel({ tipo: 'desconto-venda' })}>
              Desconto no total
            </button>
            <button className="link perigo" disabled={ocupado} onClick={cancelarVenda}>
              Cancelar venda
            </button>
            <button className="link" disabled={ocupado} onClick={onSair}>
              Deixar em espera
            </button>
          </aside>
        </div>
      )}
    </main>
  )
}

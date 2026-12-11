// Troca no caixa: número da venda → peças que voltaram (estoque ou avaria) →
// cliente (nome + telefone, se a venda não tinha) → motivo → PIN do gerente.
// A cliente recebe um CRÉDITO DE TROCA (código de 8 caracteres) para usar como
// pagamento nas próximas compras. Valor = o que ela pagou de fato pela peça.
import { useState, type FormEvent } from 'react'
import IdentificarVendedor from '../../componentes/IdentificarVendedor'
import Motivo from '../../componentes/Motivo'
import PinGerente from '../../componentes/PinGerente'
import { useCaixa } from '../../lib/caixa'
import { reais } from '../../lib/formato'
import { descreverSkus, type SkuInfo } from '../../lib/skus'
import { hintErro, mensagemErro, supabaseCaixa } from '../../lib/supabase'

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

  const cabecalho = (
    <header className="topo">
      <div>
        <strong>Troca{venda ? ` · venda ${venda.codigo}` : ''}</strong>
        <span>{terminal.caixa_nome}</span>
      </div>
      {passo !== 'pronto' && (
        <button className="link" onClick={onVoltar}>
          Desistir
        </button>
      )}
    </header>
  )

  if (passo === 'codigo') {
    return (
      <main className="pagina">
        {cabecalho}
        <div className="centro-baixo">
          <IdentificarVendedor
            titulo="Quem está fazendo a troca?"
            onIdentificado={() => {
              setPasso('venda')
              if (codigoInicial) buscarVenda(undefined, codigoInicial)
            }}
            onCancelar={onVoltar}
          />
        </div>
      </main>
    )
  }

  if (passo === 'venda') {
    return (
      <main className="pagina">
        {cabecalho}
        <div className="centro-baixo">
          <form className="cartao" onSubmit={buscarVenda}>
            <h1>Qual o código da venda?</h1>
            <p className="suave">Está no comprovante da compra (ex.: SBE-482913). Basta digitar os 6 números.</p>
            <input autoFocus inputMode="numeric" maxLength={10} placeholder="482913" className="campo-codigo" value={numero} onChange={(e) => setNumero(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))} />
            {erro && <p className="erro">{erro}</p>}
            <button className="primario" disabled={ocupado}>
              Buscar venda
            </button>
          </form>
        </div>
      </main>
    )
  }

  if (passo === 'pronto' && resultado) {
    return (
      <main className="centro">
        <div className="cartao pop comprovante">
          <p className="suave">{terminal.empresa_nome}</p>
          <h1>Crédito de troca</h1>
          <p className="codigo-grande">{resultado.vale_codigo}</p>
          <p className="nome-grande">{reais(resultado.valor)}</p>
          <p>
            {resultado.cliente} · válido até {new Date(resultado.validade + 'T12:00:00').toLocaleDateString('pt-BR')}
          </p>
          <p className="suave">Troca da venda {venda?.codigo}. Use o código (ou o telefone) na próxima compra.</p>
          <div className="duas-colunas nao-imprimir">
            <button className="secundario" onClick={() => window.print()}>
              Imprimir
            </button>
            <button className="secundario" disabled={resultado.telefone.length < 10} onClick={() => enviarWhatsApp(resultado, terminal!.empresa_nome)}>
              Enviar no WhatsApp
            </button>
          </div>
          <button className="primario nao-imprimir" onClick={onVoltar}>
            Concluir
          </button>
        </div>
      </main>
    )
  }

  if (passo === 'fora-prazo') {
    return (
      <main className="pagina">
        {cabecalho}
        <div className="centro-baixo">
          <div className="cartao">
            <h1>Fora do prazo de troca</h1>
            <p>
              A venda foi há {dias} dias e o prazo da loja é de {prazoDias} dias. O gerente que digitou o PIN libera mesmo assim?
            </p>
            {erro && <p className="erro">{erro}</p>}
            <button className="primario" disabled={ocupado} onClick={() => registrar(autId, true)}>
              Liberar troca fora do prazo
            </button>
            <button className="link" onClick={onVoltar}>
              Não liberar
            </button>
          </div>
        </div>
      </main>
    )
  }

  if (passo === 'motivo') {
    return (
      <main className="pagina">
        {cabecalho}
        <div className="centro-baixo">
          <Motivo
            titulo={`Troca de ${reais(credito)}`}
            sugestoes={['Tamanho não serviu', 'Não gostou do modelo', 'Defeito na peça', 'Presente']}
            onConfirmar={(m) => {
              setMotivo(m)
              setPasso('pin')
            }}
            onCancelar={() => setPasso('pecas')}
          />
        </div>
      </main>
    )
  }

  if (passo === 'pin') {
    return (
      <main className="pagina">
        {cabecalho}
        <div className="centro-baixo">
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
        </div>
      </main>
    )
  }

  if (passo === 'cliente') {
    const telOk = clienteTel.replace(/\D/g, '').length >= 10
    return (
      <main className="pagina">
        {cabecalho}
        <div className="centro-baixo">
          <form
            className="cartao"
            onSubmit={(e) => {
              e.preventDefault()
              if (telOk && clienteNome.trim()) setPasso('motivo')
            }}
          >
            <h1>De quem é o crédito?</h1>
            <p className="suave">O crédito fica no nome da cliente. Ela pode usar com o código ou pelo telefone.</p>
            <label>
              Telefone com DDD
              <input inputMode="tel" autoFocus placeholder="(11) 99999-9999" value={clienteTel} onChange={(e) => { setClienteTel(e.target.value); setClienteAchado(false); setClienteId(null) }} onBlur={buscarCliente} />
            </label>
            <label>
              Nome
              <input value={clienteNome} disabled={clienteAchado} onChange={(e) => setClienteNome(e.target.value)} />
            </label>
            {clienteAchado && <p className="aviso">Cliente já cadastrada.</p>}
            <button className="primario" disabled={!telOk || !clienteNome.trim()}>
              Continuar
            </button>
            <button type="button" className="link" onClick={() => setPasso('pecas')}>
              Voltar
            </button>
          </form>
        </div>
      </main>
    )
  }

  // passo === 'pecas'
  return (
    <main className="pagina">
      {cabecalho}
      <p className={dias > prazoDias ? 'erro' : 'suave'}>
        Venda de {new Date(venda!.finalizada_em).toLocaleDateString('pt-BR')} ({dias} dias atrás
        {dias > prazoDias ? ` — fora do prazo de ${prazoDias} dias; precisa de liberação do gerente` : ''})
        {venda!.cliente_id && ` · cliente ${clienteNome}`}
      </p>
      {erro && <p className="erro">{erro}</p>}
      <p className="rotulo">Quais peças voltaram?</p>
      <ol className="itens">
        {itens.map((i) => {
          const s = skus.get(i.sku_id)
          const esc = escolhas[i.id] ?? { qtd: 0, destino: 'estoque' as const }
          return (
            <li key={i.id} className={i.restante === 0 ? 'cancelado' : ''}>
              <span className="seq">{i.sequencia}</span>
              <div className="desc">
                <strong>{s?.descricao}</strong>
                <span>
                  {s?.cor} · {s?.tamanho} · pagou {reais(unit(i))} cada
                  {i.restante < i.quantidade && ` · já trocou ${i.quantidade - i.restante}`}
                </span>
              </div>
              <div className="contador">
                <button className="mini" disabled={esc.qtd === 0} onClick={() => mudarQtd(i, -1)}>
                  −
                </button>
                <strong>{esc.qtd}</strong>
                <button className="mini" disabled={esc.qtd >= i.restante} onClick={() => mudarQtd(i, 1)}>
                  +
                </button>
              </div>
              {esc.qtd > 0 && (
                <div className="acoes-item">
                  <div className="alternar">
                    <button className={esc.destino === 'estoque' ? 'ativo' : ''} onClick={() => setEscolhas({ ...escolhas, [i.id]: { ...esc, destino: 'estoque' } })}>
                      Volta ao estoque
                    </button>
                    <button className={esc.destino === 'avaria' ? 'ativo' : ''} onClick={() => setEscolhas({ ...escolhas, [i.id]: { ...esc, destino: 'avaria' } })}>
                      Avaria
                    </button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ol>

      <div className="placar">
        <div>
          <span>Peças</span>
          <strong>{escolhidos.reduce((s, i) => s + escolhas[i.id].qtd, 0)}</strong>
        </div>
        <div className="destaque-ok">
          <span>Crédito para a cliente</span>
          <strong>{reais(credito)}</strong>
        </div>
        <div>
          <button className="primario" disabled={escolhidos.length === 0} onClick={() => setPasso(venda!.cliente_id ? 'motivo' : 'cliente')}>
            Continuar
          </button>
        </div>
      </div>
    </main>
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

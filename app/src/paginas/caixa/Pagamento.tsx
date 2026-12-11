// Pagamento da venda: botões grandes por forma, valor sugerido = o que falta.
// Pode misturar formas (ex.: parte no Pix, parte no dinheiro). Troco só em dinheiro.
// Quando o que foi pago fecha o total, "Finalizar venda" baixa o estoque (no banco).
// Crédito de troca: acha pelo código (8 letras/números) ou pelo telefone da cliente.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { lerReais, reais, reaisCampo } from '../../lib/formato'
import { mensagemErro, supabaseCaixa } from '../../lib/supabase'

type Pag = { id: string; forma: string; valor: number; parcelas: number }

const FORMAS = [
  { valor: 'dinheiro', nome: 'Dinheiro', icone: '💵' },
  { valor: 'pix', nome: 'Pix', icone: '⚡' },
  { valor: 'debito', nome: 'Débito', icone: '💳' },
  { valor: 'credito', nome: 'Crédito', icone: '💳' },
  { valor: 'link', nome: 'Link de pagamento', icone: '🔗' },
  { valor: 'credito_loja', nome: 'Crédito de troca', icone: '🎟️' },
]
type Vale = { vale_id: string; codigo: string; cliente: string; saldo: number; validade: string; vencido: boolean }
const nomeForma = (f: string) => FORMAS.find((x) => x.valor === f)?.nome ?? f

type Props = {
  vendaId: string
  numero: number
  total: number
  empresaId: string
  onVoltar: () => void
  onFinalizada: (r: { numero: number; total: number; troco: number }) => void
}

export default function Pagamento({ vendaId, numero, total, empresaId, onVoltar, onFinalizada }: Props) {
  const [pags, setPags] = useState<Pag[]>([])
  const [forma, setForma] = useState<string | null>(null)
  const [valorTexto, setValorTexto] = useState('')
  const [parcelas, setParcelas] = useState(1)
  const [maxParcelas, setMaxParcelas] = useState(12)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [buscaVale, setBuscaVale] = useState('')
  const [vales, setVales] = useState<Vale[] | null>(null)
  const [vale, setVale] = useState<Vale | null>(null)

  const carregar = useCallback(async () => {
    const { data, error } = await supabaseCaixa
      .from('venda_pagamento')
      .select('id, forma, valor, parcelas')
      .eq('venda_id', vendaId)
      .eq('status', 'ativo')
      .order('criado_em')
    if (error) throw error
    setPags((data ?? []) as Pag[])
  }, [vendaId])

  useEffect(() => {
    carregar().catch((e) => setErro(mensagemErro(e)))
    supabaseCaixa
      .from('empresa')
      .select('parcelas_max')
      .eq('id', empresaId)
      .single()
      .then(({ data }) => data && setMaxParcelas(data.parcelas_max))
  }, [carregar, empresaId])

  const pago = pags.reduce((s, p) => s + Number(p.valor), 0)
  const falta = Math.max(0, Math.round((total - pago) * 100) / 100)
  const troco = Math.max(0, Math.round((pago - total) * 100) / 100)

  function escolher(f: string) {
    setErro('')
    setForma(f)
    setParcelas(1)
    setVale(null)
    setVales(null)
    setBuscaVale('')
    setValorTexto(reaisCampo(falta))
  }

  async function procurarVale(e: FormEvent) {
    e.preventDefault()
    setErro('')
    const t = buscaVale.trim().toUpperCase()
    const tel = t.replace(/\D/g, '')
    const q = supabaseCaixa.from('vale_saldo').select('vale_id, codigo, cliente, saldo, validade, vencido').eq('empresa_id', empresaId)
    const { data, error } = tel.length >= 10 && tel.length === t.replace(/[\s()-]/g, '').length ? await q.eq('telefone', tel) : await q.eq('codigo', t)
    if (error) return setErro(mensagemErro(error))
    const lista = ((data ?? []) as Vale[]).map((v) => ({ ...v, saldo: Number(v.saldo) })).filter((v) => v.saldo > 0)
    setVales(lista)
  }

  function usarVale(v: Vale) {
    setVale(v)
    setValorTexto(reaisCampo(Math.min(v.saldo, falta)))
  }

  async function registrar(e: FormEvent) {
    e.preventDefault()
    const valor = lerReais(valorTexto)
    if (!(valor > 0)) return setErro('Informe o valor.')
    setErro('')
    setOcupado(true)
    try {
      const { error } = await supabaseCaixa.rpc('registrar_pagamento', {
        p_venda_id: vendaId,
        p_forma: forma!,
        p_valor: valor,
        p_parcelas: parcelas,
        p_vale_id: forma === 'credito_loja' ? vale?.vale_id : undefined,
      })
      if (error) throw error
      setForma(null)
      await carregar()
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setOcupado(false)
    }
  }

  async function remover(p: Pag) {
    setOcupado(true)
    setErro('')
    try {
      const { error } = await supabaseCaixa.rpc('cancelar_pagamento', { p_pagamento_id: p.id })
      if (error) throw error
      await carregar()
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setOcupado(false)
    }
  }

  async function finalizar() {
    setOcupado(true)
    setErro('')
    try {
      const { data, error } = await supabaseCaixa.rpc('finalizar_venda', { p_venda_id: vendaId })
      if (error) throw error
      const r = data as { numero: number; total: number; troco: number }
      onFinalizada({ numero: r.numero, total: Number(r.total), troco: Number(r.troco) })
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setOcupado(false)
    }
  }

  const parcelado = forma === 'credito' || forma === 'link'

  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <strong>Pagamento · venda nº {numero}</strong>
          <span>Total {reais(total)}</span>
        </div>
        <button className="link" onClick={onVoltar}>
          Voltar para os itens
        </button>
      </header>

      <div className="placar">
        <div>
          <span>Total</span>
          <strong>{reais(total)}</strong>
        </div>
        <div>
          <span>Pago</span>
          <strong>{reais(pago)}</strong>
        </div>
        <div className={falta > 0 ? 'destaque-falta' : 'destaque-ok'}>
          <span>{falta > 0 ? 'Falta' : troco > 0 ? 'Troco' : 'Tudo pago'}</span>
          <strong>{reais(falta > 0 ? falta : troco)}</strong>
        </div>
      </div>

      {erro && <p className="erro">{erro}</p>}

      {pags.length > 0 && (
        <section className="lista">
          {pags.map((p) => (
            <div key={p.id} className="linha">
              <div>
                <strong>{nomeForma(p.forma)}</strong>
                <span>{p.parcelas > 1 ? `${p.parcelas}x` : 'à vista'}</span>
              </div>
              <div className="acoes-linha">
                <strong>{reais(p.valor)}</strong>
                <button className="mini perigo" disabled={ocupado} onClick={() => remover(p)}>
                  Remover
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {falta > 0 && !forma && (
        <section className="formas">
          {FORMAS.map((f) => (
            <button key={f.valor} className="bloco" disabled={ocupado} onClick={() => escolher(f.valor)}>
              <span className="icone">{f.icone}</span>
              {f.nome}
            </button>
          ))}
        </section>
      )}

      {forma === 'credito_loja' && !vale && (
        <div className="centro-baixo">
          <form className="cartao" onSubmit={procurarVale}>
            <h1>Crédito de troca</h1>
            <label>
              Código do crédito ou telefone da cliente
              <input autoFocus value={buscaVale} onChange={(e) => setBuscaVale(e.target.value)} placeholder="Ex.: K7MP2QXA ou 11999999999" />
            </label>
            <button className="primario">Procurar</button>
            {vales?.length === 0 && <p className="erro">Nenhum crédito com saldo encontrado.</p>}
            {vales?.map((v) => (
              <button key={v.vale_id} type="button" className="opcao" disabled={v.vencido} onClick={() => usarVale(v)}>
                <div className="coluna">
                  <strong>{v.cliente} · {v.codigo}</strong>
                  <span>
                    {v.vencido ? 'VENCIDO em ' : 'válido até '}
                    {new Date(v.validade + 'T12:00:00').toLocaleDateString('pt-BR')}
                  </span>
                </div>
                <strong>{reais(v.saldo)}</strong>
              </button>
            ))}
            <button type="button" className="link" onClick={() => setForma(null)}>
              Escolher outra forma
            </button>
          </form>
        </div>
      )}

      {forma && (forma !== 'credito_loja' || vale) && (
        <div className="centro-baixo">
          <form className="cartao" onSubmit={registrar}>
            <h1>{nomeForma(forma)}</h1>
            {vale && (
              <p>
                {vale.cliente} · {vale.codigo} · saldo {reais(vale.saldo)}
              </p>
            )}
            <label>
              {forma === 'dinheiro' ? 'Quanto a cliente entregou?' : 'Valor'}
              <input inputMode="decimal" autoFocus value={valorTexto} onChange={(e) => setValorTexto(e.target.value)} onFocus={(e) => e.target.select()} />
            </label>
            {forma === 'dinheiro' && lerReais(valorTexto) > falta && (
              <p className="aviso">Troco: {reais(lerReais(valorTexto) - falta)}</p>
            )}
            {parcelado && (
              <label>
                Parcelas
                <select value={parcelas} onChange={(e) => setParcelas(Number(e.target.value))}>
                  {Array.from({ length: maxParcelas }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? 'À vista' : `${n}x de ${reais(lerReais(valorTexto) / n || 0)}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button className="primario" disabled={ocupado}>
              Confirmar {nomeForma(forma)}
            </button>
            <button type="button" className="link" onClick={() => setForma(null)}>
              Escolher outra forma
            </button>
          </form>
        </div>
      )}

      {falta === 0 && pags.length > 0 && (
        <div className="centro-baixo">
          <button className="primario finalizar" autoFocus disabled={ocupado} onClick={finalizar}>
            Finalizar venda
          </button>
        </div>
      )}
    </main>
  )
}

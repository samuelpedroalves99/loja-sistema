// Detalhe de uma venda no histórico: itens, descontos, pagamentos e trocas.
// Ações: imprimir comprovante, enviar no WhatsApp da cliente e fazer troca.
import { useEffect, useState } from 'react'
import { useCaixa } from '../../lib/caixa'
import { reais } from '../../lib/formato'
import { descreverSkus, type SkuInfo } from '../../lib/skus'
import { mensagemErro, supabaseCaixa } from '../../lib/supabase'
import { CANAL, STATUS_VENDA } from './Historico'

type Venda = {
  id: string
  numero: number
  codigo: string
  status: string
  canal: string
  valor_bruto: number
  desconto_itens: number
  desconto_venda: number
  total: number
  troco: number
  criado_em: string
  finalizada_em: string | null
  cancelada_em: string | null
  motivo_cancelamento: string | null
  vendedor_id: string
  cliente_id: string | null
}
type Item = { id: string; sequencia: number; sku_id: string; quantidade: number; preco_unit: number; valor_bruto: number; desconto_valor: number; status: string }
type Pag = { forma: string; valor: number; parcelas: number }
type Dev = { numero: number; valor_total: number; criado_em: string; motivo: string; itens: { venda_item_id: string; quantidade: number; destino: string }[] }

const FORMA: Record<string, string> = {
  dinheiro: 'Dinheiro',
  pix: 'Pix',
  debito: 'Débito',
  credito: 'Crédito',
  link: 'Link de pagamento',
  credito_loja: 'Crédito de troca',
}

export default function VendaDetalhe({ vendaId, pessoas, onVoltar, onTrocar }: {
  vendaId: string
  pessoas: { id: string; nome: string }[]
  onVoltar: () => void
  onTrocar: (codigo: string) => void
}) {
  const { terminal } = useCaixa()
  const [v, setV] = useState<Venda | null>(null)
  const [itens, setItens] = useState<Item[]>([])
  const [skus, setSkus] = useState<Map<string, SkuInfo>>(new Map())
  const [pags, setPags] = useState<Pag[]>([])
  const [devs, setDevs] = useState<Dev[]>([])
  const [cliente, setCliente] = useState<{ nome: string; telefone: string | null } | null>(null)
  const [telefone, setTelefone] = useState('')
  const [erro, setErro] = useState('')

  useEffect(() => {
    ;(async () => {
      const [a, b, c, d] = await Promise.all([
        supabaseCaixa
          .from('venda')
          .select('id, numero, codigo, status, canal, valor_bruto, desconto_itens, desconto_venda, total, troco, criado_em, finalizada_em, cancelada_em, motivo_cancelamento, vendedor_id, cliente_id')
          .eq('id', vendaId)
          .single(),
        supabaseCaixa.from('venda_item').select('id, sequencia, sku_id, quantidade, preco_unit, valor_bruto, desconto_valor, status').eq('venda_id', vendaId).order('sequencia'),
        supabaseCaixa.from('venda_pagamento').select('forma, valor, parcelas').eq('venda_id', vendaId).eq('status', 'ativo').order('criado_em'),
        supabaseCaixa.from('devolucao').select('id, numero, valor_total, criado_em, motivo').eq('venda_id', vendaId).order('numero'),
      ])
      const e = a.error ?? b.error ?? c.error ?? d.error
      if (e) throw e
      const lista = (b.data ?? []) as Item[]
      setSkus(await descreverSkus(lista.map((i) => i.sku_id)))
      setV(a.data as Venda)
      setItens(lista)
      setPags((c.data ?? []) as Pag[])
      const devIds = (d.data ?? []).map((x) => x.id)
      const { data: di } = devIds.length
        ? await supabaseCaixa.from('devolucao_item').select('devolucao_id, venda_item_id, quantidade, destino').in('devolucao_id', devIds)
        : { data: [] as { devolucao_id: string; venda_item_id: string; quantidade: number; destino: string }[] }
      setDevs((d.data ?? []).map((x) => ({ ...x, itens: (di ?? []).filter((i) => i.devolucao_id === x.id) })) as Dev[])
      if (a.data?.cliente_id) {
        const { data: cl } = await supabaseCaixa.from('cliente').select('nome, telefone').eq('id', a.data!.cliente_id!).single()
        setCliente(cl)
        setTelefone(cl?.telefone ?? '')
      }
    })().catch((e) => setErro(mensagemErro(e)))
  }, [vendaId])

  if (!v || !terminal) return <main className="centro">{erro || 'Carregando venda…'}</main>

  const vendedora = pessoas.find((p) => p.id === v.vendedor_id)?.nome ?? ''
  const ativos = itens.filter((i) => i.status === 'ativo')
  const descontos = Number(v.desconto_itens) + Number(v.desconto_venda)
  const data = new Date(v.finalizada_em ?? v.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
  const devolvido = (itemId: string) => devs.flatMap((d) => d.itens).filter((i) => i.venda_item_id === itemId).reduce((s, i) => s + i.quantidade, 0)
  const podeTrocar = v.status === 'finalizada' && ativos.some((i) => devolvido(i.id) < i.quantidade)

  function enviarWhatsApp() {
    const tel = telefone.replace(/\D/g, '')
    const linhas = ativos.map((i) => {
      const s = skus.get(i.sku_id)
      return `• ${i.quantidade}x ${s?.descricao} ${s?.cor} ${s?.tamanho} — ${reais(Number(i.valor_bruto) - Number(i.desconto_valor))}`
    })
    const texto =
      `Olá${cliente ? `, ${cliente.nome.split(' ')[0]}` : ''}! Aqui é da ${terminal!.empresa_nome}. Obrigada pela compra!\n\n` +
      `*Venda ${v!.codigo}* · ${data}\n` +
      linhas.join('\n') +
      (descontos > 0 ? `\nDescontos: − ${reais(descontos)}` : '') +
      `\n*Total: ${reais(v!.total)}*\n` +
      `Pagamento: ${pags.map((p) => `${FORMA[p.forma] ?? p.forma}${p.parcelas > 1 ? ` ${p.parcelas}x` : ''} ${reais(p.valor)}`).join(' + ')}\n\n` +
      `Para trocar, é só trazer a peça e informar o código da venda.`
    window.open(`https://wa.me/${tel.length <= 11 ? '55' + tel : tel}?text=${encodeURIComponent(texto)}`, '_blank')
  }

  return (
    <main className="pagina">
      <header className="topo nao-imprimir">
        <div>
          <strong>Venda {v.codigo}</strong>
          <span>{STATUS_VENDA[v.status]}</span>
        </div>
        <button className="link" onClick={onVoltar}>
          Voltar
        </button>
      </header>
      {erro && <p className="erro">{erro}</p>}

      <div className="cartao largo comprovante-venda">
        <p className="suave">{terminal.empresa_nome}</p>
        <h1>Venda {v.codigo}</h1>
        <p>
          {data} · {vendedora} · {CANAL[v.canal]}
          {cliente && ` · ${cliente.nome}`}
        </p>
        {v.status === 'cancelada' && (
          <p className="erro">
            CANCELADA em {new Date(v.cancelada_em!).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}: {v.motivo_cancelamento}
          </p>
        )}

        <table className="tabela-cupom">
          <tbody>
            {itens.map((i) => {
              const s = skus.get(i.sku_id)
              const dev = devolvido(i.id)
              return (
                <tr key={i.id} className={i.status !== 'ativo' ? 'cancelado' : ''}>
                  <td>
                    {i.quantidade}× {s?.descricao}
                    <small>
                      {s?.cor} · {s?.tamanho} · {s?.codigo_sku}
                      {i.status !== 'ativo' && ' · item cancelado'}
                      {dev > 0 && ` · ${dev} trocada(s)`}
                    </small>
                  </td>
                  <td className="num">
                    {Number(i.desconto_valor) > 0 && <small className="desc-valor">− {reais(i.desconto_valor)}</small>}
                    {reais(Number(i.valor_bruto) - Number(i.desconto_valor))}
                  </td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            {descontos > 0 && (
              <tr>
                <td>Descontos</td>
                <td className="num desc-valor">− {reais(descontos)}</td>
              </tr>
            )}
            <tr className="total-linha">
              <td>Total</td>
              <td className="num">{reais(v.total)}</td>
            </tr>
            {pags.map((p, k) => (
              <tr key={k}>
                <td>
                  {FORMA[p.forma] ?? p.forma}
                  {p.parcelas > 1 ? ` (${p.parcelas}x)` : ''}
                </td>
                <td className="num">{reais(p.valor)}</td>
              </tr>
            ))}
            {Number(v.troco) > 0 && (
              <tr>
                <td>Troco</td>
                <td className="num">{reais(v.troco)}</td>
              </tr>
            )}
          </tfoot>
        </table>

        {devs.map((d) => (
          <p key={d.numero} className="aviso">
            Troca nº {d.numero} em {new Date(d.criado_em).toLocaleDateString('pt-BR')}: {reais(d.valor_total)} em crédito ({d.motivo})
          </p>
        ))}
      </div>

      {v.status === 'finalizada' && (
        <div className="cartao largo nao-imprimir">
          <div className="acoes-linha">
            <button className="secundario" onClick={() => window.print()}>
              Imprimir comprovante
            </button>
            {podeTrocar && (
              <button className="primario" onClick={() => onTrocar(v.codigo)}>
                Fazer troca desta venda
              </button>
            )}
          </div>
          <div className="linha-form">
            <input inputMode="tel" placeholder="Telefone da cliente com DDD" value={telefone} onChange={(e) => setTelefone(e.target.value)} />
            <button className="secundario" disabled={telefone.replace(/\D/g, '').length < 10} onClick={enviarWhatsApp}>
              Enviar no WhatsApp
            </button>
          </div>
        </div>
      )}
    </main>
  )
}

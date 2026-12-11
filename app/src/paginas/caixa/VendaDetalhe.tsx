// Detalhe de uma venda no histórico: itens, descontos, pagamentos e trocas.
// Ações: imprimir comprovante, enviar no WhatsApp da cliente e fazer troca.
import { useEffect, useState } from 'react'
import { Loader2, MessageCircle, Printer, RefreshCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCaixa } from '@/lib/caixa'
import { reais } from '@/lib/formato'
import { descreverSkus, type SkuInfo } from '@/lib/skus'
import { mensagemErro, supabaseCaixa } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Aviso, Topo } from './ui'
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

  if (!v || !terminal)
    return <main className="grid min-h-screen place-items-center text-sm text-muted-foreground">{erro || <Loader2 className="size-5 animate-spin" />}</main>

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
    <div className="min-h-screen bg-background print:bg-white">
      <Topo titulo={`Venda ${v.codigo}`} subtitulo={STATUS_VENDA[v.status]} onVoltar={onVoltar} />
      <main className="mx-auto grid w-full max-w-5xl gap-6 p-4 sm:p-6 lg:grid-cols-[1fr_300px] print:block print:p-0">
        <Aviso>{erro}</Aviso>

        {/* cupom */}
        <div className="space-y-5 rounded-3xl border bg-card p-6 shadow-xs print:border-0 print:shadow-none">
          <div className="text-center">
            <p className="text-sm text-muted-foreground">{terminal.empresa_nome}</p>
            <p className="text-2xl font-semibold tracking-tight">Venda {v.codigo}</p>
            <p className="text-sm text-muted-foreground">
              {data} · {vendedora} · {CANAL[v.canal]}
              {cliente && ` · ${cliente.nome}`}
            </p>
          </div>
          {v.status === 'cancelada' && (
            <Aviso>
              CANCELADA em {new Date(v.cancelada_em!).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}: {v.motivo_cancelamento}
            </Aviso>
          )}

          <ul className="divide-y border-y border-dashed">
            {itens.map((i) => {
              const s = skus.get(i.sku_id)
              const dev = devolvido(i.id)
              return (
                <li key={i.id} className={cn('flex justify-between gap-4 py-3', i.status !== 'ativo' && 'opacity-50')}>
                  <div className="min-w-0">
                    <p className={cn('font-medium', i.status !== 'ativo' && 'line-through')}>
                      {i.quantidade}× {s?.descricao}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {s?.cor} · {s?.tamanho} · {s?.codigo_sku}
                      {i.status !== 'ativo' && ' · item cancelado'}
                      {dev > 0 && ` · ${dev} trocada(s)`}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    {Number(i.desconto_valor) > 0 && <p className="text-xs text-destructive">− {reais(i.desconto_valor)}</p>}
                    <p>{reais(Number(i.valor_bruto) - Number(i.desconto_valor))}</p>
                  </div>
                </li>
              )
            })}
          </ul>

          <div className="space-y-1.5 text-sm">
            {descontos > 0 && (
              <div className="flex justify-between text-destructive">
                <span>Descontos</span>
                <span className="tabular-nums">− {reais(descontos)}</span>
              </div>
            )}
            <div className="flex justify-between text-lg font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{reais(v.total)}</span>
            </div>
            {pags.map((p, k) => (
              <div key={k} className="flex justify-between text-muted-foreground">
                <span>
                  {FORMA[p.forma] ?? p.forma}
                  {p.parcelas > 1 ? ` (${p.parcelas}x)` : ''}
                </span>
                <span className="tabular-nums">{reais(p.valor)}</span>
              </div>
            ))}
            {Number(v.troco) > 0 && (
              <div className="flex justify-between text-muted-foreground">
                <span>Troco</span>
                <span className="tabular-nums">{reais(v.troco)}</span>
              </div>
            )}
          </div>

          {devs.map((d) => (
            <Aviso key={d.numero} tipo="info">
              Troca nº {d.numero} em {new Date(d.criado_em).toLocaleDateString('pt-BR')}: {reais(d.valor_total)} em crédito ({d.motivo})
            </Aviso>
          ))}
        </div>

        {/* ações */}
        {v.status === 'finalizada' && (
          <aside className="space-y-3 print:hidden">
            {podeTrocar && (
              <Button className="h-12 w-full text-base" onClick={() => onTrocar(v.codigo)}>
                <RefreshCcw /> Fazer troca desta venda
              </Button>
            )}
            <Button variant="outline" className="h-11 w-full" onClick={() => window.print()}>
              <Printer /> Imprimir comprovante
            </Button>
            <div className="space-y-2 rounded-2xl border bg-card p-4">
              <p className="text-sm font-medium">Enviar no WhatsApp</p>
              <Input inputMode="tel" className="h-11" placeholder="Telefone com DDD" value={telefone} onChange={(e) => setTelefone(e.target.value)} />
              <Button variant="outline" className="w-full" disabled={telefone.replace(/\D/g, '').length < 10} onClick={enviarWhatsApp}>
                <MessageCircle /> Enviar
              </Button>
            </div>
          </aside>
        )}
      </main>
    </div>
  )
}

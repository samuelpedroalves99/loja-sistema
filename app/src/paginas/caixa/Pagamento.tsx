// Pagamento da venda (visual novo): botões grandes por forma, valor sugerido = o que falta.
// Pode misturar formas (ex.: parte no Pix, parte no dinheiro). Troco só em dinheiro.
// Quando o que foi pago fecha o total, "Finalizar venda" baixa o estoque (no banco).
// Crédito de troca: acha pelo código (8 letras/números) ou pelo telefone da cliente.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Banknote, CheckCircle2, CreditCard, Link2, Loader2, QrCode, Search, Ticket, Trash2, Wallet, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { lerReais, reais, reaisCampo } from '@/lib/formato'
import { mensagemErro, supabaseCaixa } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Aviso, Janela, Placar, Topo } from './ui'

type Pag = { id: string; forma: string; valor: number; parcelas: number }

const FORMAS: { valor: string; nome: string; icone: LucideIcon }[] = [
  { valor: 'dinheiro', nome: 'Dinheiro', icone: Banknote },
  { valor: 'pix', nome: 'Pix', icone: QrCode },
  { valor: 'debito', nome: 'Débito', icone: Wallet },
  { valor: 'credito', nome: 'Crédito', icone: CreditCard },
  { valor: 'link', nome: 'Link de pagamento', icone: Link2 },
  { valor: 'credito_loja', nome: 'Crédito de troca', icone: Ticket },
]
type Vale = { vale_id: string; codigo: string; cliente: string; saldo: number; validade: string; vencido: boolean }
const formaDe = (f: string) => FORMAS.find((x) => x.valor === f)

type Props = {
  vendaId: string
  codigo: string
  total: number
  empresaId: string
  onVoltar: () => void
  onFinalizada: (r: { numero: number; total: number; troco: number }) => void
}

// notas para "a cliente entregou": valor exato e as próximas notas redondas
function sugestoesDinheiro(falta: number) {
  const s = new Set<number>([falta])
  for (const nota of [5, 10, 20, 50, 100, 200]) {
    const v = Math.ceil(falta / nota) * nota
    if (v > falta) s.add(v)
  }
  return [...s].sort((a, b) => a - b).slice(0, 4)
}

export default function Pagamento({ vendaId, codigo, total, empresaId, onVoltar, onFinalizada }: Props) {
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
    const { data, error } = await supabaseCaixa.from('venda_pagamento').select('id, forma, valor, parcelas').eq('venda_id', vendaId).eq('status', 'ativo').order('criado_em')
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
    setVales(((data ?? []) as Vale[]).map((v) => ({ ...v, saldo: Number(v.saldo) })).filter((v) => v.saldo > 0))
  }

  function usarVale(v: Vale) {
    setVale(v)
    setValorTexto(reaisCampo(Math.min(v.saldo, falta)))
  }

  async function registrar(valor: number) {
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
  const valorDigitado = lerReais(valorTexto)
  const fechou = falta === 0 && pags.length > 0
  const F = forma ? formaDe(forma) : null

  return (
    <div className="min-h-screen bg-background">
      <Topo titulo={`Pagamento · venda ${codigo}`} subtitulo="Escolha a forma. Dá para misturar formas." onVoltar={onVoltar} voltarTexto="Itens" />

      <main className="mx-auto w-full max-w-4xl space-y-4 p-3 sm:space-y-6 sm:p-6">
        <Placar
          itens={[
            { rotulo: 'Total', valor: reais(total) },
            { rotulo: 'Pago', valor: reais(pago) },
            { rotulo: falta > 0 ? 'Falta' : troco > 0 ? 'Troco' : 'Tudo pago', valor: reais(falta > 0 ? falta : troco), tom: falta > 0 ? 'falta' : 'ok' },
          ]}
        />

        <Aviso>{!forma && erro}</Aviso>

        {pags.length > 0 && (
          <ul className="divide-y rounded-2xl border bg-card">
            {pags.map((p) => {
              const f = formaDe(p.forma)
              const Icone = f?.icone ?? Wallet
              return (
                <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                  <Icone className="size-5 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{f?.nome ?? p.forma}</p>
                    <p className="text-xs text-muted-foreground">{p.parcelas > 1 ? `${p.parcelas}x` : 'à vista'}</p>
                  </div>
                  <p className="font-semibold tabular-nums">{reais(p.valor)}</p>
                  <Button variant="ghost" size="icon" title="Remover" className="text-destructive hover:text-destructive" disabled={ocupado} onClick={() => remover(p)}>
                    <Trash2 />
                  </Button>
                </li>
              )
            })}
          </ul>
        )}

        {falta > 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {FORMAS.map((f) => (
              <button
                key={f.valor}
                disabled={ocupado}
                onClick={() => escolher(f.valor)}
                className="flex min-w-0 items-center gap-2.5 rounded-2xl border bg-card p-3 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md active:scale-[0.98] disabled:opacity-50 sm:gap-3 sm:p-5"
              >
                <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary sm:size-11">
                  <f.icone className="size-5 text-primary sm:size-6" />
                </div>
                <span className="min-w-0 text-sm leading-tight font-semibold sm:text-base">{f.nome}</span>
              </button>
            ))}
          </div>
        )}

        {fechou && (
          <div className="space-y-3 rounded-3xl border border-positivo/30 bg-positivo/5 p-6 text-center">
            <CheckCircle2 className="mx-auto size-8 text-positivo" />
            <p className="font-medium">Pagamento completo{troco > 0 ? ` · troco de ${reais(troco)}` : ''}</p>
            <Aviso>{erro}</Aviso>
            <Button className="h-14 w-full max-w-sm text-lg" autoFocus disabled={ocupado} onClick={finalizar}>
              {ocupado ? <Loader2 className="animate-spin" /> : <CheckCircle2 className="size-5" />} Finalizar venda
            </Button>
          </div>
        )}
      </main>

      {/* crédito de troca: procurar o vale */}
      {forma === 'credito_loja' && !vale && (
        <Janela titulo="Crédito de troca" descricao="Código do crédito (8 letras e números) ou telefone da cliente." onFechar={() => setForma(null)}>
          <form className="flex gap-2" onSubmit={procurarVale}>
            <Input autoFocus className="h-11" value={buscaVale} onChange={(e) => setBuscaVale(e.target.value)} placeholder="K7MP2QXA ou 11999999999" />
            <Button className="h-11">
              <Search /> Procurar
            </Button>
          </form>
          {vales?.length === 0 && <Aviso>Nenhum crédito com saldo encontrado.</Aviso>}
          {vales?.map((v) => (
            <button key={v.vale_id} disabled={v.vencido} onClick={() => usarVale(v)} className="flex items-center justify-between rounded-xl border bg-card px-4 py-3 text-left hover:bg-secondary disabled:opacity-50">
              <div>
                <p className="font-medium">
                  {v.cliente} · {v.codigo}
                </p>
                <p className={cn('text-xs', v.vencido ? 'text-destructive' : 'text-muted-foreground')}>
                  {v.vencido ? 'VENCIDO em ' : 'válido até '}
                  {new Date(v.validade + 'T12:00:00').toLocaleDateString('pt-BR')}
                </p>
              </div>
              <span className="font-semibold tabular-nums">{reais(v.saldo)}</span>
            </button>
          ))}
          <Aviso>{erro}</Aviso>
        </Janela>
      )}

      {/* valor da forma escolhida */}
      {forma && F && (forma !== 'credito_loja' || vale) && (
        <Janela
          titulo={
            <span className="flex items-center gap-2">
              <F.icone className="size-5 text-primary" /> {F.nome}
            </span>
          }
          descricao={vale ? `${vale.cliente} · ${vale.codigo} · saldo ${reais(vale.saldo)}` : `Falta ${reais(falta)}`}
          onFechar={() => setForma(null)}
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              registrar(valorDigitado)
            }}
          >
            <label className="block space-y-2 text-sm font-medium">
              {forma === 'dinheiro' ? 'Quanto a cliente entregou?' : 'Valor'}
              <div className="relative">
                <span className="absolute top-1/2 left-4 -translate-y-1/2 text-lg text-muted-foreground">R$</span>
                <Input inputMode="decimal" autoFocus className="h-14 pl-12 text-2xl font-semibold" value={valorTexto} onChange={(e) => setValorTexto(e.target.value)} onFocus={(e) => e.target.select()} />
              </div>
            </label>
            {forma === 'dinheiro' && (
              <div className="flex flex-wrap gap-2">
                {sugestoesDinheiro(falta).map((v) => (
                  <button key={v} type="button" onClick={() => setValorTexto(reaisCampo(v))} className="rounded-full border bg-card px-4 py-2 text-sm font-medium tabular-nums hover:bg-secondary">
                    {v === falta ? 'Exato' : reais(v)}
                  </button>
                ))}
              </div>
            )}
            {forma === 'dinheiro' && valorDigitado > falta && (
              <div className="rounded-xl bg-amber-50 px-4 py-3 text-amber-900">
                Troco: <strong className="text-lg tabular-nums">{reais(valorDigitado - falta)}</strong>
              </div>
            )}
            {parcelado && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Parcelas</p>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {Array.from({ length: maxParcelas }, (_, i) => i + 1).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setParcelas(n)}
                      className={cn('rounded-lg border py-2 text-sm font-medium', parcelas === n ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-secondary')}
                    >
                      {n === 1 ? 'À vista' : `${n}x`}
                    </button>
                  ))}
                </div>
                {parcelas > 1 && valorDigitado > 0 && (
                  <p className="text-sm text-muted-foreground">
                    {parcelas}x de {reais(valorDigitado / parcelas)}
                  </p>
                )}
              </div>
            )}
            <Aviso>{erro}</Aviso>
            <Button className="h-12 w-full text-base" disabled={ocupado}>
              {ocupado && <Loader2 className="animate-spin" />} Confirmar {F.nome}
            </Button>
          </form>
        </Janela>
      )}
    </div>
  )
}

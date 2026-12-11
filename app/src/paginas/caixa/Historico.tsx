// Histórico de vendas no caixa: achar a venda sem saber o número.
// Filtros: dia, vendedora e uma busca livre (nº da venda, nome/telefone da
// cliente ou código da peça). Tocar na venda abre o detalhe.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useCaixa } from '../../lib/caixa'
import { reais } from '../../lib/formato'
import { mensagemErro, supabaseCaixa } from '../../lib/supabase'
import VendaDetalhe from './VendaDetalhe'

export type VendaLista = {
  id: string
  numero: number
  codigo: string
  status: string
  canal: string
  total: number
  criado_em: string
  finalizada_em: string | null
  vendedor_id: string
  cliente_id: string | null
}

const hoje = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const STATUS_VENDA: Record<string, string> = { aberta: 'em andamento', finalizada: 'finalizada', cancelada: 'cancelada' }
export const CANAL: Record<string, string> = { loja: 'Loja', instagram: 'Instagram', whatsapp: 'WhatsApp' }

export default function Historico({ onVoltar, onTrocar }: { onVoltar: () => void; onTrocar: (codigo: string) => void }) {
  const { terminal } = useCaixa()
  const empresaId = terminal!.empresa_id
  const [dia, setDia] = useState(hoje())
  const [vendedorId, setVendedorId] = useState('')
  const [busca, setBusca] = useState('')
  const [pessoas, setPessoas] = useState<{ id: string; nome: string }[]>([])
  const [clientes, setClientes] = useState<Map<string, string>>(new Map())
  const [vendas, setVendas] = useState<VendaLista[]>([])
  const [aberta, setAberta] = useState<string | null>(null)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  const pesquisar = useCallback(async () => {
    setErro('')
    setOcupado(true)
    try {
      let q = supabaseCaixa
        .from('venda')
        .select('id, numero, codigo, status, canal, total, criado_em, finalizada_em, vendedor_id, cliente_id')
        .eq('empresa_id', empresaId)
        .order('numero', { ascending: false })
        .limit(100)
      const termo = busca.trim()
      const soDigitos = termo.replace(/\D/g, '')

      if (termo && /^([A-Za-z]{3}-?)?\d{6}$/.test(termo)) {
        // código da venda: SBE-482913 ou só os 6 números (qualquer dia)
        q = q.like('codigo', `%-${termo.slice(-6)}`)
      } else if (termo && /^\d{1,5}$/.test(termo)) {
        // número interno da venda (gerente)
        q = q.eq('numero', Number(termo))
      } else {
        if (termo) {
          // cliente por telefone ou nome
          const cq = supabaseCaixa.from('cliente').select('id').eq('empresa_id', empresaId)
          const { data: cs } = soDigitos.length >= 8 ? await cq.like('telefone', `%${soDigitos}%`) : await cq.ilike('nome', `%${termo.replace(/[%,()]/g, '')}%`)
          const ids = (cs ?? []).map((c) => c.id)
          if (ids.length) {
            q = q.in('cliente_id', ids)
          } else {
            // não é cliente: tenta código da peça (SKU ou EAN)
            const { data: ks } = await supabaseCaixa
              .from('sku')
              .select('id')
              .eq('empresa_id', empresaId)
              .or(`codigo_sku.eq.${termo.toUpperCase().replace(/[,()]/g, '')},ean.eq.${soDigitos || '0'}`)
            let porPeca: string[] = []
            if (ks?.length) {
              const { data: its } = await supabaseCaixa.from('venda_item').select('venda_id').in('sku_id', ks.map((k) => k.id)).limit(500)
              porPeca = [...new Set((its ?? []).map((i) => i.venda_id))]
            }
            q = q.in('id', porPeca.length ? porPeca : ['00000000-0000-0000-0000-000000000000'])
          }
        } else if (dia) {
          const ini = new Date(`${dia}T00:00:00`)
          const fim = new Date(ini.getTime() + 86400000)
          q = q.gte('criado_em', ini.toISOString()).lt('criado_em', fim.toISOString())
        }
        if (vendedorId) q = q.eq('vendedor_id', vendedorId)
      }

      const { data, error } = await q
      if (error) throw error
      const lista = (data ?? []).map((v) => ({ ...v, total: Number(v.total) })) as VendaLista[]
      setVendas(lista)
      const cids = [...new Set(lista.map((v) => v.cliente_id).filter(Boolean))] as string[]
      if (cids.length) {
        const { data: cs } = await supabaseCaixa.from('cliente').select('id, nome').in('id', cids)
        setClientes(new Map((cs ?? []).map((c) => [c.id, c.nome])))
      }
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }, [empresaId, dia, vendedorId, busca])

  useEffect(() => {
    supabaseCaixa
      .from('usuario_empresa')
      .select('id, nome')
      .eq('empresa_id', empresaId)
      .order('nome')
      .then(({ data }) => setPessoas(data ?? []))
  }, [empresaId])

  // recarrega ao mudar dia/vendedora (a busca livre só com Enter/botão)
  useEffect(() => {
    pesquisar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dia, vendedorId])

  if (aberta) {
    return (
      <VendaDetalhe
        vendaId={aberta}
        pessoas={pessoas}
        onVoltar={() => {
          setAberta(null)
          pesquisar()
        }}
        onTrocar={onTrocar}
      />
    )
  }

  const nome = (id: string) => pessoas.find((p) => p.id === id)?.nome ?? ''
  const finalizadas = vendas.filter((v) => v.status === 'finalizada')
  const somaDia = finalizadas.reduce((s, v) => s + v.total, 0)

  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <strong>Vendas</strong>
          <span>{terminal!.empresa_nome}</span>
        </div>
        <button className="link" onClick={onVoltar}>
          Voltar
        </button>
      </header>

      <form
        className="filtros"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          pesquisar()
        }}
      >
        <label>
          Dia
          <input type="date" value={dia} onChange={(e) => setDia(e.target.value)} />
        </label>
        <label>
          Vendedora
          <select value={vendedorId} onChange={(e) => setVendedorId(e.target.value)}>
            <option value="">Todas</option>
            {pessoas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </label>
        <label className="cresce">
          Buscar
          <input placeholder="Código da venda, nome ou telefone da cliente, código da peça" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </label>
        <button className="primario" disabled={ocupado}>
          Buscar
        </button>
      </form>
      {busca.trim() && <p className="suave">Com busca preenchida, o dia é ignorado (procura em todas as datas). <button className="link" onClick={() => { setBusca(''); setTimeout(pesquisar, 0) }}>Limpar busca</button></p>}
      {erro && <p className="erro">{erro}</p>}

      {!busca.trim() && finalizadas.length > 0 && (
        <p className="suave">
          {finalizadas.length} {finalizadas.length === 1 ? 'venda finalizada' : 'vendas finalizadas'} · {reais(somaDia)}
        </p>
      )}
      {!ocupado && vendas.length === 0 && <p className="vazio">Nenhuma venda encontrada.</p>}

      <section className="lista">
        {vendas.map((v) => (
          <button key={v.id} className={`opcao ${v.status === 'cancelada' ? 'inativo' : ''}`} onClick={() => setAberta(v.id)}>
            <div className="coluna">
              <strong>
                Venda {v.codigo} · {new Date(v.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
              </strong>
              <span>
                {nome(v.vendedor_id)}
                {v.cliente_id ? ` · ${clientes.get(v.cliente_id) ?? ''}` : ''} · {CANAL[v.canal]}
              </span>
            </div>
            <div className="coluna direita">
              <strong>{reais(v.total)}</strong>
              <span className={v.status === 'cancelada' ? 'perigo' : ''}>{STATUS_VENDA[v.status]}</span>
            </div>
          </button>
        ))}
      </section>
    </main>
  )
}

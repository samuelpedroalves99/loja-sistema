// Consulta de estoque no caixa: busca por nome, referência, código ou EAN.
// Mostra cada produto com preço e a grade cor × tamanho com o saldo da loja.
import { useState, type FormEvent } from 'react'
import { useCaixa } from '../../lib/caixa'
import { reais } from '../../lib/formato'
import { mensagemErro, supabaseCaixa } from '../../lib/supabase'

type Linha = {
  sku_id: string
  referencia: string
  descricao: string
  cor: string
  tamanho: string
  saldo: number
  local_id: string
  local: string
}
type Produto = {
  referencia: string
  descricao: string
  preco: number | null
  outrosLocais: number
  cores: { cor: string; tamanhos: { tamanho: string; saldo: number }[] }[]
}

export default function Estoque({ onVoltar }: { onVoltar: () => void }) {
  const { terminal } = useCaixa()
  const [busca, setBusca] = useState('')
  const [produtos, setProdutos] = useState<Produto[] | null>(null)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function buscar(e: FormEvent) {
    e.preventDefault()
    const termo = busca.trim().replace(/[,()%*]/g, ' ').trim()
    if (termo.length < 2) return setErro('Digite pelo menos 2 letras ou números.')
    setErro('')
    setOcupado(true)
    try {
      const { data, error } = await supabaseCaixa
        .from('estoque_consulta')
        .select('sku_id, referencia, descricao, cor, tamanho, saldo, local_id, local')
        .or(`descricao.ilike.%${termo}%,referencia.ilike.%${termo}%,codigo_sku.ilike.%${termo}%,ean.eq.${termo}`)
        .limit(500)
      if (error) throw error
      const linhas = (data ?? []) as Linha[]

      // preço vigente por produto (sku → produto → preco_vigente)
      const skuIds = [...new Set(linhas.map((l) => l.sku_id))]
      const precoPorRef = new Map<string, number>()
      if (skuIds.length) {
        const { data: sk } = await supabaseCaixa.from('sku').select('id, produto_id').in('id', skuIds)
        const prodIds = [...new Set((sk ?? []).map((s) => s.produto_id))]
        const { data: pr } = await supabaseCaixa.from('preco_vigente').select('produto_id, preco_venda').in('produto_id', prodIds)
        for (const l of linhas) {
          const pid = sk?.find((s) => s.id === l.sku_id)?.produto_id
          const p = pr?.find((x) => x.produto_id === pid)
          if (p) precoPorRef.set(l.referencia, Number(p.preco_venda))
        }
      }

      const mapa = new Map<string, Produto>()
      for (const l of linhas) {
        let p = mapa.get(l.referencia)
        if (!p) {
          p = { referencia: l.referencia, descricao: l.descricao, preco: precoPorRef.get(l.referencia) ?? null, outrosLocais: 0, cores: [] }
          mapa.set(l.referencia, p)
        }
        if (l.local_id !== terminal?.local_id) {
          p.outrosLocais += Number(l.saldo)
          continue
        }
        let c = p.cores.find((x) => x.cor === l.cor)
        if (!c) p.cores.push((c = { cor: l.cor, tamanhos: [] }))
        c.tamanhos.push({ tamanho: l.tamanho, saldo: Number(l.saldo) })
      }
      setProdutos([...mapa.values()].sort((a, b) => a.descricao.localeCompare(b.descricao)))
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <strong>Consultar estoque</strong>
          <span>{terminal?.caixa_nome} · saldo desta loja</span>
        </div>
        <button className="link" onClick={onVoltar}>
          Voltar
        </button>
      </header>

      <form className="bipar" onSubmit={buscar}>
        <input
          autoFocus
          className="campo-codigo"
          placeholder="Nome, referência ou código (pode bipar)"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <button className="primario" disabled={ocupado}>
          Buscar
        </button>
      </form>
      {erro && <p className="erro">{erro}</p>}
      {produtos?.length === 0 && <p className="vazio">Nada encontrado.</p>}

      <section className="lista">
        {produtos?.map((p) => (
          <div key={p.referencia} className="cartao produto">
            <div className="produto-topo">
              <div>
                <strong>{p.descricao}</strong>
                <span className="suave"> · {p.referencia}</span>
              </div>
              <strong className="preco">{p.preco != null ? reais(p.preco) : 'sem preço'}</strong>
            </div>
            {p.cores.length === 0 && <p className="suave">Sem saldo nesta loja.</p>}
            {p.cores.map((c) => (
              <div key={c.cor} className="grade">
                <span className="grade-cor">{c.cor}</span>
                {c.tamanhos.map((t) => (
                  <span key={t.tamanho} className={`chip ${t.saldo > 0 ? '' : 'zerado'}`}>
                    {t.tamanho} <b>{t.saldo}</b>
                  </span>
                ))}
              </div>
            ))}
            {p.outrosLocais > 0 && <p className="suave">+ {p.outrosLocais} em outros locais</p>}
          </div>
        ))}
      </section>
    </main>
  )
}

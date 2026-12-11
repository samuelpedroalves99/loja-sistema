// Gerente: um produto. Preço e custo (novo preço vale a partir de agora),
// descrição, fora de linha, combinações cor × tamanho (SKU) com EAN e saldo.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { precosVigentes, type Categoria, type Cor, type Tamanho } from '../../lib/catalogo'
import { lerReais, reais, reaisCampo } from '../../lib/formato'
import { mensagemErro, supabase } from '../../lib/supabase'

type Props = {
  produtoId: string
  empresaId: string
  tamanhos: Tamanho[]
  cores: Cor[]
  categorias: Categoria[]
  onVoltar: () => void
}
type Prod = { id: string; referencia: string; descricao: string; categoria_id: string; ativo: boolean }
type Sku = { id: string; codigo_sku: string; ean: string; cor_id: string; tamanho_id: string; ativo: boolean }

export default function ProdutoDetalhe({ produtoId, empresaId, tamanhos, cores, categorias, onVoltar }: Props) {
  const [prod, setProd] = useState<Prod | null>(null)
  const [skus, setSkus] = useState<Sku[]>([])
  const [saldos, setSaldos] = useState<Map<string, number>>(new Map())
  const [preco, setPreco] = useState('')
  const [custo, setCusto] = useState('')
  const [atual, setAtual] = useState<{ preco: number; custo: number } | null>(null)
  const [descricao, setDescricao] = useState('')
  const [novasCores, setNovasCores] = useState<string[]>([])
  const [novosTam, setNovosTam] = useState<string[]>([])
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)

  const carregar = useCallback(async () => {
    const [p, s, pr] = await Promise.all([
      supabase.from('produto').select('id, referencia, descricao, categoria_id, ativo').eq('id', produtoId).single(),
      supabase.from('sku').select('id, codigo_sku, ean, cor_id, tamanho_id, ativo').eq('produto_id', produtoId).order('codigo_sku'),
      precosVigentes(empresaId),
    ])
    if (p.error) throw p.error
    if (s.error) throw s.error
    setProd(p.data as Prod)
    setDescricao(p.data.descricao)
    const lista = (s.data ?? []) as Sku[]
    setSkus(lista)
    const vig = pr.get(produtoId) ?? null
    setAtual(vig)
    setPreco(vig ? reaisCampo(vig.preco) : '')
    setCusto(vig ? reaisCampo(vig.custo) : '')
    if (lista.length) {
      const { data: sal } = await supabase.from('saldo_estoque').select('sku_id, saldo').in('sku_id', lista.map((x) => x.id))
      const m = new Map<string, number>()
      for (const r of sal ?? []) m.set(r.sku_id!, (m.get(r.sku_id!) ?? 0) + Number(r.saldo))
      setSaldos(m)
    }
  }, [produtoId, empresaId])

  useEffect(() => {
    carregar().catch((e) => setErro(mensagemErro(e)))
  }, [carregar])

  async function executar(op: () => Promise<void>, ok: string) {
    setErro('')
    setAviso('')
    setOcupado(true)
    try {
      await op()
      await carregar()
      setAviso(ok)
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  if (!prod) return <main className="centro">{erro || 'Carregando…'}</main>

  const categoria = categorias.find((c) => c.id === prod.categoria_id)
  const nomeCor = (id: string) => cores.find((c) => c.id === id)?.nome ?? '?'
  const nomeTam = (id: string) => tamanhos.find((t) => t.id === id)?.nome ?? '?'
  const ordemTam = (id: string) => tamanhos.find((t) => t.id === id)?.ordem ?? 0
  const coresUsadas = [...new Set(skus.map((s) => s.cor_id))]
  const tamUsados = [...new Set(skus.map((s) => s.tamanho_id))].sort((a, b) => ordemTam(a) - ordemTam(b))
  const total = [...saldos.values()].reduce((a, b) => a + b, 0)
  const alternar = (lista: string[], id: string) => (lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id])

  function salvarPreco(e: FormEvent) {
    e.preventDefault()
    const pv = lerReais(preco)
    const pc = lerReais(custo)
    if (!(pv > 0) || !(pc >= 0)) return setErro('Preço maior que zero e custo zero ou mais.')
    executar(async () => {
      const { error } = await supabase.rpc('definir_preco', { p_produto_id: produtoId, p_preco_venda: pv, p_custo: pc })
      if (error) throw error
    }, 'Preço atualizado. Vale a partir de agora.')
  }

  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <strong>{prod.descricao}</strong>
          <span>
            {prod.referencia} · {categoria?.nome} · {total} peças em estoque{!prod.ativo && ' · fora de linha'}
          </span>
        </div>
        <button className="link" onClick={onVoltar}>
          Voltar
        </button>
      </header>
      {erro && <p className="erro">{erro}</p>}
      {aviso && <p className="aviso">{aviso}</p>}

      <form className="cartao largo" onSubmit={salvarPreco}>
        <h1>Preço</h1>
        {!atual && <p className="erro">Sem preço: este produto não pode ser vendido.</p>}
        <div className="duas-colunas">
          <label>
            Preço de venda (R$)
            <input inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} />
          </label>
          <label>
            Custo (R$) — só o gerente vê
            <input inputMode="decimal" value={custo} onChange={(e) => setCusto(e.target.value)} />
          </label>
        </div>
        {atual && lerReais(preco) > 0 && (
          <p className="suave">
            Margem: {reais(lerReais(preco) - lerReais(custo))} ({Math.round(((lerReais(preco) - lerReais(custo)) / lerReais(preco)) * 100)}%)
          </p>
        )}
        <button className="primario" disabled={ocupado}>
          Salvar preço
        </button>
        <p className="suave">Promoção = trocar o preço agora e trocar de volta depois.</p>
      </form>

      <div className="cartao largo">
        <h1>Peças (cor × tamanho)</h1>
        <div className="tabela-grade">
          <table>
            <thead>
              <tr>
                <th></th>
                {tamUsados.map((t) => (
                  <th key={t}>{nomeTam(t)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {coresUsadas.map((c) => (
                <tr key={c}>
                  <th>{nomeCor(c)}</th>
                  {tamUsados.map((t) => {
                    const s = skus.find((x) => x.cor_id === c && x.tamanho_id === t)
                    if (!s) return <td key={t}>—</td>
                    return (
                      <td key={t} className={s.ativo ? '' : 'inativo'} title={`${s.codigo_sku}\nEAN ${s.ean}`}>
                        <b>{saldos.get(s.id) ?? 0}</b>
                        <small>{s.codigo_sku}</small>
                        <small>{s.ean}</small>
                        <button
                          className="mini"
                          disabled={ocupado}
                          onClick={() =>
                            executar(async () => {
                              const { error } = await supabase.from('sku').update({ ativo: !s.ativo }).eq('id', s.id)
                              if (error) throw error
                            }, s.ativo ? `${s.codigo_sku} fora de linha.` : `${s.codigo_sku} reativado.`)
                          }
                        >
                          {s.ativo ? 'Desativar' : 'Reativar'}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="suave">Número grande = peças em estoque. Embaixo: código da peça e EAN (código de barras).</p>

        <h2>Adicionar cores ou tamanhos</h2>
        <div className="acoes-linha">
          {cores.filter((c) => c.ativo).map((c) => (
            <button key={c.id} type="button" className={`chip-check ${novasCores.includes(c.id) ? 'marcado' : ''}`} onClick={() => setNovasCores(alternar(novasCores, c.id))}>
              {c.nome}
            </button>
          ))}
        </div>
        <div className="acoes-linha">
          {tamanhos.filter((t) => categoria?.grade.includes(t.id)).map((t) => (
            <button key={t.id} type="button" className={`chip-check ${novosTam.includes(t.id) ? 'marcado' : ''}`} onClick={() => setNovosTam(alternar(novosTam, t.id))}>
              {t.nome}
            </button>
          ))}
        </div>
        <button
          className="secundario"
          disabled={ocupado || novasCores.length === 0 || novosTam.length === 0}
          onClick={() =>
            executar(async () => {
              const { error } = await supabase.rpc('gerar_skus', { p_produto_id: produtoId, p_cor_ids: novasCores, p_tamanho_ids: novosTam })
              if (error) throw error
              setNovasCores([])
              setNovosTam([])
            }, 'Combinações criadas (as que já existiam foram mantidas).')
          }
        >
          Criar combinações
        </button>
      </div>

      <div className="cartao largo">
        <h1>Dados do produto</h1>
        <label>
          Descrição
          <input value={descricao} onChange={(e) => setDescricao(e.target.value)} />
        </label>
        <div className="acoes-linha">
          <button
            className="secundario"
            disabled={ocupado || !descricao.trim() || descricao.trim() === prod.descricao}
            onClick={() =>
              executar(async () => {
                const { error } = await supabase.from('produto').update({ descricao: descricao.trim() }).eq('id', produtoId)
                if (error) throw error
              }, 'Descrição salva.')
            }
          >
            Salvar descrição
          </button>
          <button
            className="secundario"
            disabled={ocupado}
            onClick={() =>
              executar(async () => {
                const { error } = await supabase.from('produto').update({ ativo: !prod.ativo }).eq('id', produtoId)
                if (error) throw error
              }, prod.ativo ? 'Produto fora de linha.' : 'Produto reativado.')
            }
          >
            {prod.ativo ? 'Tirar de linha' : 'Voltar para a linha'}
          </button>
        </div>
        <p className="suave">Nada se apaga: produto fora de linha não pode mais ser vendido, mas o histórico fica.</p>
      </div>
    </main>
  )
}

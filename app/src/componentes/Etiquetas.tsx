// Etiquetas de preço com código de barras, em folha A4 para recortar.
// Cada etiqueta: 40 × 25 mm, com loja, preço, descrição, cor/tamanho, código da peça e EAN.
// Para usar impressora térmica depois, basta trocar o FORMATO abaixo.
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { CodigoBarras } from '../lib/ean13'
import { reais } from '../lib/formato'
import { mensagemErro, supabase } from '../lib/supabase'

const FORMATO = {
  pagina: 'A4',
  larguraMm: 40,
  alturaMm: 25,
  colunas: 5, // 5 × 40 = 200 mm (sobram 5 mm de cada lado)
  linhas: 11, // 11 × 25 = 275 mm
  margemTopoMm: 11,
  margemLadoMm: 5,
}
const POR_FOLHA = FORMATO.colunas * FORMATO.linhas

type Peca = { sku_id: string; quantidade: number }
type Info = { codigo_sku: string; ean: string; descricao: string; cor: string; tamanho: string; preco: number | null }

export default function Etiquetas({ empresaId, pecas, titulo, onVoltar }: { empresaId: string; pecas: Peca[]; titulo: string; onVoltar: () => void }) {
  const [loja, setLoja] = useState('')
  const [info, setInfo] = useState<Map<string, Info>>(new Map())
  const [qtds, setQtds] = useState<Record<string, number>>(() => Object.fromEntries(pecas.map((p) => [p.sku_id, p.quantidade])))
  const [pular, setPular] = useState(0)
  const [erro, setErro] = useState('')

  useEffect(() => {
    ;(async () => {
      const ids = pecas.map((p) => p.sku_id)
      const [emp, sk] = await Promise.all([
        supabase.from('empresa').select('nome').eq('id', empresaId).single(),
        supabase.from('sku').select('id, codigo_sku, ean, produto_id, cor_id, tamanho_id').in('id', ids),
      ])
      if (emp.error ?? sk.error) throw emp.error ?? sk.error
      const s = sk.data ?? []
      const prodIds = [...new Set(s.map((x) => x.produto_id))]
      const [p, c, t, pr] = await Promise.all([
        supabase.from('produto').select('id, descricao').in('id', prodIds),
        supabase.from('cor').select('id, nome').in('id', [...new Set(s.map((x) => x.cor_id))]),
        supabase.from('tamanho').select('id, nome').in('id', [...new Set(s.map((x) => x.tamanho_id))]),
        supabase.from('preco_vigente').select('produto_id, preco_venda').in('produto_id', prodIds),
      ])
      const e = p.error ?? c.error ?? t.error ?? pr.error
      if (e) throw e
      setLoja(emp.data.nome)
      setInfo(
        new Map(
          s.map((x) => [
            x.id,
            {
              codigo_sku: x.codigo_sku,
              ean: x.ean,
              descricao: p.data!.find((y) => y.id === x.produto_id)?.descricao ?? '',
              cor: c.data!.find((y) => y.id === x.cor_id)?.nome ?? '',
              tamanho: t.data!.find((y) => y.id === x.tamanho_id)?.nome ?? '',
              preco: (() => {
                const v = pr.data!.find((y) => y.produto_id === x.produto_id)?.preco_venda
                return v == null ? null : Number(v)
              })(),
            },
          ]),
        ),
      )
    })().catch((e) => setErro(mensagemErro(e)))
  }, [empresaId, pecas])

  // lista de etiquetas na ordem: posições puladas (folha já usada) ficam em branco
  const lista = useMemo(() => {
    const l: (Info | null)[] = Array(pular).fill(null)
    for (const p of pecas) {
      const i = info.get(p.sku_id)
      if (i) for (let k = 0; k < (qtds[p.sku_id] ?? 0); k++) l.push(i)
    }
    return l
  }, [pecas, info, qtds, pular])
  const total = lista.length - pular
  const folhas: (Info | null)[][] = []
  for (let i = 0; i < lista.length; i += POR_FOLHA) folhas.push(lista.slice(i, i + POR_FOLHA))
  const semPreco = [...info.values()].filter((i) => i.preco == null)

  const desenho = folhas.map((f, n) => (
    <div key={n} className="folha-etiquetas">
      {f.map((e, k) =>
        e ? (
          <div key={k} className="etiqueta">
            <div className="et-topo">
              <span className="et-loja">{loja}</span>
              <strong className="et-preco">{e.preco == null ? 'SEM PREÇO' : reais(e.preco)}</strong>
            </div>
            <div className="et-desc">{e.descricao}</div>
            <div className="et-var">
              <strong>
                {e.cor} · {e.tamanho}
              </strong>
              <span>{e.codigo_sku}</span>
            </div>
            <CodigoBarras ean={e.ean} className="et-barras" />
            <div className="et-ean">{e.ean}</div>
          </div>
        ) : (
          <div key={k} className="etiqueta vazia" />
        ),
      )}
    </div>
  ))

  return (
    <main className="pagina">
      <style>{`
        .folha-etiquetas { width: 210mm; height: 297mm; padding: ${FORMATO.margemTopoMm}mm ${FORMATO.margemLadoMm}mm;
          grid-template-columns: repeat(${FORMATO.colunas}, ${FORMATO.larguraMm}mm); grid-auto-rows: ${FORMATO.alturaMm}mm; }
        @media print { @page { size: ${FORMATO.pagina}; margin: 0; } }
      `}</style>
      <header className="topo nao-imprimir">
        <div>
          <strong>Etiquetas</strong>
          <span>{titulo}</span>
        </div>
        <button className="link" onClick={onVoltar}>
          Voltar
        </button>
      </header>
      {erro && <p className="erro">{erro}</p>}
      {semPreco.length > 0 && <p className="erro">Sem preço: {semPreco.map((s) => s.codigo_sku).join(', ')}. Defina o preço antes de imprimir.</p>}

      <div className="cartao largo">
        <p className="rotulo">Quantas etiquetas de cada peça?</p>
        <section className="lista">
          {pecas.map((p) => {
            const i = info.get(p.sku_id)
            return (
              <div key={p.sku_id} className="linha">
                <div>
                  <strong>{i ? `${i.descricao} · ${i.cor} · ${i.tamanho}` : '…'}</strong>
                  <span>{i?.codigo_sku}</span>
                </div>
                <input
                  className="qtd"
                  inputMode="numeric"
                  value={qtds[p.sku_id] ?? 0}
                  onChange={(e) => setQtds({ ...qtds, [p.sku_id]: Math.min(999, Number(e.target.value.replace(/\D/g, '')) || 0) })}
                />
              </div>
            )
          })}
        </section>
        <label>
          Pular etiquetas no começo da folha (para aproveitar folha já usada)
          <input inputMode="numeric" value={pular} onChange={(e) => setPular(Math.min(POR_FOLHA - 1, Number(e.target.value.replace(/\D/g, '')) || 0))} />
        </label>
        <p className="suave">
          {total} etiqueta(s) em {folhas.length} folha(s) A4 ({POR_FOLHA} por folha, {FORMATO.larguraMm} × {FORMATO.alturaMm} mm). Na janela de impressão
          use <strong>Tamanho A4</strong>, <strong>Escala 100%</strong> e <strong>Margens: nenhuma</strong>.
        </p>
        <button className="primario" disabled={total === 0} onClick={() => window.print()}>
          Imprimir etiquetas
        </button>
      </div>

      <p className="rotulo">Prévia</p>
      <div className="previa-etiquetas">{desenho}</div>
      {createPortal(<div className="impressao-etiquetas">{desenho}</div>, document.body)}
    </main>
  )
}

// Etiquetas de preço com código de barras, em folha A4 para recortar.
// Cada etiqueta: 40 × 25 mm, com loja, preço, descrição, cor/tamanho, código da peça e EAN.
// Para usar impressora térmica depois, basta trocar o FORMATO abaixo.
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Mensagem } from '@/paginas/gestao/comum'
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
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-8">
      <style>{`
        .folha-etiquetas { width: 210mm; height: 297mm; padding: ${FORMATO.margemTopoMm}mm ${FORMATO.margemLadoMm}mm;
          grid-template-columns: repeat(${FORMATO.colunas}, ${FORMATO.larguraMm}mm); grid-auto-rows: ${FORMATO.alturaMm}mm; }
        @media print { @page { size: ${FORMATO.pagina}; margin: 0; } }
      `}</style>
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={onVoltar}>
          <ArrowLeft /> Voltar
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Etiquetas</h1>
          <p className="mt-1 text-sm text-muted-foreground">{titulo}</p>
        </div>
      </div>
      <Mensagem>{erro}</Mensagem>
      {semPreco.length > 0 && <Mensagem>Sem preço: {semPreco.map((s) => s.codigo_sku).join(', ')}. Defina o preço antes de imprimir.</Mensagem>}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card className="py-0">
          <div className="border-b bg-muted/50 px-5 py-2.5 text-xs font-medium text-muted-foreground uppercase">Quantas etiquetas de cada peça?</div>
          <div className="divide-y">
            {pecas.map((p) => {
              const i = info.get(p.sku_id)
              return (
                <div key={p.sku_id} className="flex items-center gap-3 px-5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{i ? `${i.descricao} · ${i.cor} · ${i.tamanho}` : '…'}</p>
                    <p className="font-mono text-xs text-muted-foreground">{i?.codigo_sku}</p>
                  </div>
                  <Input
                    className="w-20 text-center"
                    inputMode="numeric"
                    value={qtds[p.sku_id] ?? 0}
                    onChange={(e) => setQtds({ ...qtds, [p.sku_id]: Math.min(999, Number(e.target.value.replace(/\D/g, '')) || 0) })}
                  />
                </div>
              )
            })}
          </div>
        </Card>
        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="space-y-1.5">
              <Label htmlFor="pular">Pular etiquetas no começo da folha</Label>
              <Input id="pular" inputMode="numeric" value={pular} onChange={(e) => setPular(Math.min(POR_FOLHA - 1, Number(e.target.value.replace(/\D/g, '')) || 0))} />
              <p className="text-xs text-muted-foreground">Para aproveitar uma folha já usada.</p>
            </div>
            <div className="rounded-lg bg-secondary px-3 py-2.5 text-sm">
              <p className="font-semibold">
                {total} etiqueta(s) em {folhas.length} folha(s) A4
              </p>
              <p className="text-xs text-muted-foreground">
                {POR_FOLHA} por folha, {FORMATO.larguraMm} × {FORMATO.alturaMm} mm. Na impressão: <strong>A4</strong>, <strong>escala 100%</strong>, <strong>margens nenhuma</strong>.
              </p>
            </div>
            <Button className="w-full" size="lg" disabled={total === 0} onClick={() => window.print()}>
              <Printer /> Imprimir etiquetas
            </Button>
          </CardContent>
        </Card>
      </div>

      <p className="text-sm font-medium text-muted-foreground">Prévia</p>
      <div className="previa-etiquetas">{desenho}</div>
      {createPortal(<div className="impressao-etiquetas">{desenho}</div>, document.body)}
    </div>
  )
}

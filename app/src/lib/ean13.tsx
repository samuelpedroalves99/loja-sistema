// Código de barras EAN-13 desenhado em SVG (sem biblioteca externa).
// Estrutura: guarda 101 + 6 dígitos (L/G conforme o 1º dígito) + 01010 + 6 dígitos (R) + 101 = 95 módulos.

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111']
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100']
const PARIDADE = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']

/** Dígito verificador GS1 dos 12 primeiros dígitos. */
export function digitoEan13(base12: string) {
  const soma = [...base12].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0)
  return String((10 - (soma % 10)) % 10)
}

/** Sequência de 95 módulos ("1" = barra) ou null se o código não for um EAN-13 válido. */
export function modulosEan13(ean: string): string | null {
  if (!/^\d{13}$/.test(ean) || digitoEan13(ean.slice(0, 12)) !== ean[12]) return null
  const d = [...ean].map(Number)
  const par = PARIDADE[d[0]]
  let m = '101'
  for (let i = 1; i <= 6; i++) m += (par[i - 1] === 'L' ? L : G)[d[i]]
  m += '01010'
  for (let i = 7; i <= 12; i++) m += R[d[i]]
  return m + '101'
}

/** Desenha o EAN-13 com zona de silêncio (11 módulos à esquerda, 7 à direita). */
export function CodigoBarras({ ean, className }: { ean: string; className?: string }) {
  const m = modulosEan13(ean)
  if (!m) return <span className={className}>EAN inválido</span>
  const esq = 11
  const largura = esq + 95 + 7
  const barras: { x: number; w: number }[] = []
  for (let i = 0; i < m.length; i++) {
    if (m[i] !== '1') continue
    if (barras.length && barras[barras.length - 1].x + barras[barras.length - 1].w === esq + i) barras[barras.length - 1].w++
    else barras.push({ x: esq + i, w: 1 })
  }
  return (
    <svg className={className} viewBox={`0 0 ${largura} 40`} preserveAspectRatio="none" shapeRendering="crispEdges" aria-label={ean}>
      <rect width={largura} height="40" fill="#fff" />
      {barras.map((b) => (
        <rect key={b.x} x={b.x} y="0" width={b.w} height="40" fill="#000" />
      ))}
    </svg>
  )
}

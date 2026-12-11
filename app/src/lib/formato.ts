// Formatação de dinheiro em português.

// "150,50" ou "1.150,50" → 150.5 ; vazio/inválido → NaN
export function lerReais(texto: string) {
  const t = texto.trim().replace(/\./g, '').replace(',', '.')
  return t === '' ? NaN : Number(t)
}

export const reais = (v: number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// 150.5 → "150,50" (para preencher campos)
export const reaisCampo = (v: number) => Number(v).toFixed(2).replace('.', ',')

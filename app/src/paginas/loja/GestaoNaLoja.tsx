// Gestão aberta num aparelho da loja (login da loja + PIN do gerente).
// - Entrega às telas da Gestão o "usuário atual" = gerente que digitou o PIN.
// - Tranca sozinha após 10 minutos sem mexer (e o banco também vence em 10 min).
import { useEffect, useRef } from 'react'
import { SessaoContexto, type Vinculo } from '@/lib/sessao'
import { useLoja } from '@/lib/caixa'
import Gestao from '@/paginas/gestao/Gestao'

const LIMITE_MS = 10 * 60 * 1000
const RENOVAR_MS = 60 * 1000

export default function GestaoNaLoja() {
  const { estado, sairAmbiente, manterGestao } = useLoja()
  const ultimoUso = useRef(0)
  const ultimaRenovacao = useRef(0)

  useEffect(() => {
    ultimoUso.current = Date.now()
    ultimaRenovacao.current = Date.now()
    const marcar = () => {
      ultimoUso.current = Date.now()
    }
    const eventos = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const
    eventos.forEach((e) => window.addEventListener(e, marcar, { passive: true }))
    const relogio = window.setInterval(() => {
      const agora = Date.now()
      if (agora - ultimoUso.current >= LIMITE_MS) {
        sairAmbiente()
      } else if (ultimoUso.current > ultimaRenovacao.current && agora - ultimaRenovacao.current >= RENOVAR_MS) {
        ultimaRenovacao.current = agora
        manterGestao()
      }
    }, 15 * 1000)
    return () => {
      eventos.forEach((e) => window.removeEventListener(e, marcar))
      window.clearInterval(relogio)
    }
  }, [sairAmbiente, manterGestao])

  if (!estado?.gerente) return null
  const vinculo: Vinculo = {
    id: estado.gerente.id,
    empresa_id: estado.empresa_id,
    empresa_nome: estado.empresa_nome,
    nome: estado.gerente.nome,
    perfil: 'gerente',
    desconto_max_pct: 100,
  }

  return (
    <SessaoContexto.Provider
      value={{
        modoLoja: true,
        carregando: false,
        sessao: null,
        vinculos: [vinculo],
        atual: vinculo,
        escolherEmpresa: () => undefined,
        recarregarVinculos: async () => undefined,
        sair: sairAmbiente,
      }}
    >
      <Gestao />
    </SessaoContexto.Provider>
  )
}

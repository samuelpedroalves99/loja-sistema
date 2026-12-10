// Depois do login: escolhe a loja (só aparece se a pessoa estiver em mais de uma).
// Sem nenhuma loja: explica que o gerente precisa vincular o e-mail.
import { useState } from 'react'
import { useSessao } from '../lib/sessao'

export default function EscolherEmpresa() {
  const { sessao, vinculos, escolherEmpresa, recarregarVinculos, sair } = useSessao()
  const [conferindo, setConferindo] = useState(false)

  if (vinculos.length === 0) {
    return (
      <main className="centro">
        <div className="cartao">
          <h1>Quase lá</h1>
          <p>
            Seu login <strong>{sessao?.user.email}</strong> ainda não está ligado a nenhuma loja.
          </p>
          <p>Peça ao gerente para adicionar este e-mail no sistema. Depois toque em “Conferir de novo”.</p>
          <button
            className="primario"
            disabled={conferindo}
            onClick={async () => {
              setConferindo(true)
              try {
                await recarregarVinculos()
              } finally {
                setConferindo(false)
              }
            }}
          >
            {conferindo ? 'Conferindo…' : 'Conferir de novo'}
          </button>
          <button className="link" onClick={sair}>
            Sair
          </button>
        </div>
      </main>
    )
  }

  return (
    <main className="centro">
      <div className="cartao">
        <h1>Em qual loja?</h1>
        {vinculos.map((v) => (
          <button key={v.id} className="opcao" onClick={() => escolherEmpresa(v.empresa_id)}>
            <strong>{v.empresa_nome}</strong>
            <span>{v.perfil === 'gerente' ? 'Gerente' : 'Vendedor'}</span>
          </button>
        ))}
        <button className="link" onClick={sair}>
          Sair
        </button>
      </div>
    </main>
  )
}

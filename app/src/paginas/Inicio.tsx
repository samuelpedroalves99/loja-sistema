// Tela inicial (menu). Os botões ganham tela nas próximas etapas.
import { useSessao } from '../lib/sessao'

export default function Inicio() {
  const { atual, vinculos, escolherEmpresa, sair } = useSessao()
  if (!atual) return null
  const gerente = atual.perfil === 'gerente'

  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <strong>{atual.empresa_nome}</strong>
          <span>
            {atual.nome} · {gerente ? 'Gerente' : 'Vendedor'}
          </span>
        </div>
        <div className="acoes-topo">
          {vinculos.length > 1 && (
            <button className="link" onClick={() => escolherEmpresa(null)}>
              Trocar loja
            </button>
          )}
          <button className="link" onClick={sair}>
            Sair
          </button>
        </div>
      </header>

      <section className="menu">
        <button className="bloco" disabled>
          Vender
          <small>em breve</small>
        </button>
        <button className="bloco" disabled>
          Consultar estoque
          <small>em breve</small>
        </button>
        {gerente && (
          <>
            <button className="bloco" disabled>
              Produtos e preços
              <small>em breve</small>
            </button>
            <button className="bloco" disabled>
              Configurações
              <small>em breve</small>
            </button>
          </>
        )}
      </section>
    </main>
  )
}

// Tela inicial depois do login por e-mail.
// - Gerente: ambiente de Gestão (menu lateral + painel).
// - Vendedor: as vendas acontecem no computador do caixa (área própria na etapa 5b/5c).
import { useSessao } from '../lib/sessao'
import Gestao from './gestao/Gestao'

export default function Inicio() {
  const { atual, vinculos, escolherEmpresa, sair } = useSessao()
  if (!atual) return null
  if (atual.perfil === 'gerente') return <Gestao />

  return (
    <div className="legado">
      <main className="pagina">
        <header className="topo">
          <div>
            <strong>{atual.empresa_nome}</strong>
            <span>{atual.nome} · Vendedor</span>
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
        <p className="suave">As vendas são feitas no computador do caixa.</p>
      </main>
    </div>
  )
}

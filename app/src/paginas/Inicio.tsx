// Tela inicial (menu). Gerente: Equipe, Caixas e Meu PIN. Os demais ganham tela nas próximas etapas.
import { useState } from 'react'
import { useSessao } from '../lib/sessao'
import Caixas from './gerente/Caixas'
import Equipe from './gerente/Equipe'
import MeuPin from './gerente/MeuPin'
import Produtos from './gerente/Produtos'
import Entradas from './gerente/Entradas'

export default function Inicio() {
  const { atual, vinculos, escolherEmpresa, sair } = useSessao()
  const [tela, setTela] = useState<'menu' | 'equipe' | 'caixas' | 'pin' | 'produtos' | 'entradas'>('menu')
  if (!atual) return null
  const gerente = atual.perfil === 'gerente'
  const voltar = () => setTela('menu')
  if (gerente && tela === 'equipe') return <Equipe onVoltar={voltar} />
  if (gerente && tela === 'caixas') return <Caixas onVoltar={voltar} />
  if (gerente && tela === 'pin') return <MeuPin onVoltar={voltar} />
  if (gerente && tela === 'produtos') return <Produtos onVoltar={voltar} />
  if (gerente && tela === 'entradas') return <Entradas onVoltar={voltar} />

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
            <button className="bloco" onClick={() => setTela('produtos')}>
              Produtos e preços
              <small>categorias, cores, peças</small>
            </button>
            <button className="bloco" onClick={() => setTela('entradas')}>
              Entrada de mercadoria
              <small>o que chegou do fornecedor</small>
            </button>
            <button className="bloco" onClick={() => setTela('equipe')}>
              Equipe
              <small>vendedores e códigos</small>
            </button>
            <button className="bloco" onClick={() => setTela('caixas')}>
              Caixas
              <small>computadores do caixa</small>
            </button>
            <button className="bloco" onClick={() => setTela('pin')}>
              Meu PIN
              <small>para autorizar</small>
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

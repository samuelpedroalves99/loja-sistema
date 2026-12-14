import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { SessaoProvider } from './lib/sessao'
import { CaixaProvider } from './lib/caixa'
import { vigiarVersao } from './lib/versao'
import { instalarVoltar } from './lib/voltar'

vigiarVersao()
instalarVoltar()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessaoProvider>
      <CaixaProvider>
        <App />
      </CaixaProvider>
    </SessaoProvider>
  </StrictMode>,
)

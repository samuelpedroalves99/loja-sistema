// Botão "voltar" do celular (e do navegador) dentro do Bip.
// O app é uma página só: sem isto, o voltar sai do site. Aqui o voltar:
//   1. fecha a janela/câmera aberta ou volta para a tela anterior (quem estiver no topo da pilha);
//   2. na tela inicial, mostra "Toque de novo para sair" e só sai com um 2º toque em até 2 segundos.
// Como funciona: deixamos sempre uma entrada "guarda" a mais no histórico. Cada voltar consome a
// guarda (evento popstate); tratamos o voltar e colocamos a guarda de novo.
import { useEffect, useRef } from 'react'

type Acao = { id: number; executar: () => void }

const pilha: Acao[] = []
let proximoId = 1
let ultimoToque = 0
let instalado = false
let saindo = false

function colocarGuarda() {
  history.pushState({ bip: 'guarda' }, '')
}

function aviso(texto: string) {
  const el = document.createElement('div')
  el.textContent = texto
  el.setAttribute('role', 'status')
  el.style.cssText =
    'position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 96px);transform:translateX(-50%);z-index:9999;' +
    'background:rgba(40,34,28,.92);color:#fff;padding:10px 18px;border-radius:999px;font:500 14px Inter,system-ui,sans-serif;' +
    'box-shadow:0 4px 16px rgba(0,0,0,.2);pointer-events:none;transition:opacity .3s'
  document.body.appendChild(el)
  setTimeout(() => (el.style.opacity = '0'), 1600)
  setTimeout(() => el.remove(), 2000)
}

function aoVoltar() {
  if (saindo) return
  const topo = pilha.at(-1)
  if (topo) {
    colocarGuarda()
    topo.executar()
    return
  }
  const agora = Date.now()
  if (agora - ultimoToque < 2000) {
    // 2º toque: sai de verdade (volta para antes do Bip)
    saindo = true
    history.back()
    return
  }
  ultimoToque = agora
  colocarGuarda()
  aviso('Toque de novo para sair')
}

// Chamar uma vez ao iniciar o app.
export function instalarVoltar() {
  if (instalado || typeof window === 'undefined') return
  instalado = true
  if (history.state?.bip !== 'guarda') colocarGuarda()
  window.addEventListener('popstate', aoVoltar)
}

// Enquanto a tela/janela estiver aberta e `acao` existir, o voltar chama `acao`.
// A última registrada (a mais "de cima") é a que responde.
export function useVoltar(acao: (() => void) | null | undefined) {
  const ref = useRef(acao)
  useEffect(() => {
    ref.current = acao
  })
  const ativo = !!acao
  useEffect(() => {
    if (!ativo) return
    const item: Acao = { id: proximoId++, executar: () => ref.current?.() }
    pilha.push(item)
    return () => {
      const i = pilha.findIndex((x) => x.id === item.id)
      if (i >= 0) pilha.splice(i, 1)
    }
  }, [ativo])
}

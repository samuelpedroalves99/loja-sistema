// Atualização automática do app publicado.
// O app fica aberto o dia inteiro no PC e nos celulares e não recarrega sozinho; sem isto,
// cada publicação só chega quando alguém fecha e abre a aba. Aqui, a cada minuto (e ao voltar
// para a aba), o app confere se o site tem um arquivo principal diferente do que está rodando:
//  - aba em segundo plano / voltando para ela: recarrega na hora (venda, caixa e Gestão
//    ficam no banco; ao recarregar, a tela retoma onde estava);
//  - aba em uso: mostra uma faixa "Versão nova do Bip · Atualizar" para não interromper
//    quem está digitando um PIN ou passando uma venda.

const INTERVALO_MS = 60_000

function scriptAtual() {
  const s = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')
  return s ? new URL(s.src).pathname : null
}

async function scriptPublicado() {
  const r = await fetch('/', { cache: 'no-store' })
  if (!r.ok) return null
  return (await r.text()).match(/\/assets\/index-[^"']+\.js/)?.[0] ?? null
}

function mostrarFaixa() {
  if (document.getElementById('versao-nova')) return
  const faixa = document.createElement('div')
  faixa.id = 'versao-nova'
  faixa.setAttribute('role', 'status')
  faixa.style.cssText =
    'position:fixed;left:50%;top:max(env(safe-area-inset-top),.75rem);transform:translateX(-50%);z-index:100;' +
    'display:flex;align-items:center;gap:.75rem;max-width:calc(100% - 1.5rem);padding:.5rem .5rem .5rem 1rem;' +
    'border-radius:999px;background:#2b2520;color:#fff;font:500 .875rem Inter,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.2)'
  const texto = document.createElement('span')
  texto.textContent = 'Versão nova do Bip'
  const botao = document.createElement('button')
  botao.type = 'button'
  botao.textContent = 'Atualizar'
  botao.style.cssText = 'border:0;border-radius:999px;padding:.4rem .9rem;background:#fff;color:#2b2520;font:600 .875rem Inter,system-ui,sans-serif;cursor:pointer'
  botao.onclick = () => location.reload()
  faixa.append(texto, botao)
  document.body.appendChild(faixa)
}

export function vigiarVersao() {
  if (import.meta.env.DEV) return
  const atual = scriptAtual()
  if (!atual) return
  let nova = false

  async function conferir() {
    if (!nova) {
      try {
        const publicado = await scriptPublicado()
        nova = !!publicado && publicado !== atual
      } catch {
        return // sem internet: tenta de novo depois
      }
    }
    if (!nova) return
    if (document.visibilityState === 'hidden') return // recarrega quando voltar para a aba
    mostrarFaixa()
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    if (nova) location.reload()
    else void conferir().then(() => nova && location.reload())
  })
  setInterval(() => void conferir(), INTERVALO_MS)
}

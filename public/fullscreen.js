// Tela cheia do gamepad: o navegador só deixa entrar por um gesto do usuário,
// então o primeiro toque na página liga; o botão do cabeçalho alterna.
// shortcut: iPhone (Safari) não tem Fullscreen API em páginas — lá só "Adicionar à Tela de Início".
const root = document.documentElement
const supported = Boolean(root.requestFullscreen)

const isFull = () => Boolean(document.fullscreenElement)
const enter = () => root.requestFullscreen({ navigationUI: 'hide' })
  .then(() => screen.orientation?.lock?.('landscape').catch(() => {}))
  .catch(() => {})

const btn = document.getElementById('fs-btn')
if (!supported) {
  btn?.remove()
} else {
  document.addEventListener('pointerup', () => { if (!isFull()) enter() }, { once: true })
  btn?.addEventListener('click', (e) => {
    e.stopPropagation()
    if (isFull()) document.exitFullscreen(); else enter()
  })
}

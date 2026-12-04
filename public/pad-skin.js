// Visual personalizado do controle. Usado pelo celular (play.html) e pela prévia do
// editor no painel — a mesma função pinta os dois, então o que o operador vê é o que o
// jogador recebe.
//
// Posição (x, y) = centro do botão em % da área do controle; tamanho em `cqmin`
// (1% do menor lado da área). Exige `container-type: size` no contêiner.

/** key = chave da API; id = id do botão em play.html */
export const PAD_BUTTONS = [
  { key: 'up',    id: 'btn-up',    label: '▲', x: 17, y: 28, size: 22 },
  { key: 'down',  id: 'btn-down',  label: '▼', x: 17, y: 72, size: 22 },
  { key: 'left',  id: 'btn-left',  label: '◀', x: 7,  y: 50, size: 22 },
  { key: 'right', id: 'btn-right', label: '▶', x: 27, y: 50, size: 22 },
  { key: 'Y',     id: 'btn-Y',     label: 'Y', x: 83, y: 28, size: 22, color: '#ffb900' },
  { key: 'X',     id: 'btn-X',     label: 'X', x: 73, y: 50, size: 22, color: '#0078d4' },
  { key: 'B',     id: 'btn-B',     label: 'B', x: 93, y: 50, size: 22, color: '#e23c28' },
  { key: 'A',     id: 'btn-A',     label: 'A', x: 83, y: 72, size: 22, color: '#107c10' },
]

export const emptySkin = () => ({ bg: { color: null, image: null }, buttons: {} })

/** Config completa de um botão: o que o operador definiu por cima do padrão. */
export function buttonConfig(skin, key) {
  const def = PAD_BUTTONS.find((b) => b.key === key)
  return {
    x: def.x, y: def.y, size: def.size, color: def.color ?? null, image: null,
    ...(skin?.buttons?.[key] ?? {}),
  }
}

/** Posiciona e pinta um botão (do celular ou da prévia). */
export function paintButton(el, cfg) {
  const s = el.style
  s.position = 'absolute'
  s.left = `calc(${cfg.x}% - ${cfg.size / 2}cqmin)`
  s.top = `calc(${cfg.y}% - ${cfg.size / 2}cqmin)`
  s.width = s.height = `${cfg.size}cqmin`
  s.backgroundColor = cfg.color ?? ''
  s.backgroundImage = cfg.image ? `url("${cfg.image}")` : ''
  s.backgroundSize = 'contain'
  s.backgroundRepeat = 'no-repeat'
  s.backgroundPosition = 'center'
  el.classList.toggle('has-img', Boolean(cfg.image))
}

export function paintBackground(el, bg) {
  el.style.backgroundColor = bg?.color ?? ''
  el.style.backgroundImage = bg?.image ? `url("${bg.image}")` : ''
  el.style.backgroundSize = 'cover'
  el.style.backgroundPosition = 'center'
}

/** Aplica o skin salvo ao controle do celular. `skin` null = visual padrão. */
export function applySkin(skin) {
  if (!skin) return
  const screen = document.getElementById('play-screen')
  screen.classList.add('skin')
  paintBackground(screen, skin.bg)
  for (const b of PAD_BUTTONS) paintButton(document.getElementById(b.id), buttonConfig(skin, b.key))
}

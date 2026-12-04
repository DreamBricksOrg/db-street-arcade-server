// Visual personalizado do controle. Usado pelo celular (play.html) e pela prévia do
// editor no painel — a mesma função pinta os dois, então o que o operador vê é o que o
// jogador recebe.
//
// Posição (x, y) = centro do botão em % da área do controle; tamanho em `cqmin`
// (1% do menor lado da área). Exige `container-type: size` no contêiner.
// Dois controles: 'arcade' (8 botões, ids de play.html) e 'xbox' (totem Windows,
// elementos com data-skin criados por xbox-pad.js).

const arcade = (key, label, x, y, color) => ({ key, label, x, y, size: 22, color, sel: `#btn-${key}` })
const xbox = (key, label, x, y, size, color, round = false) => ({ key, label, x, y, size, color, round, sel: `[data-skin="${key}"]` })

export const PADS = {
  arcade: [
    arcade('up', '▲', 17, 28), arcade('down', '▼', 17, 72), arcade('left', '◀', 7, 50), arcade('right', '▶', 27, 50),
    arcade('Y', 'Y', 83, 28, '#ffb900'), arcade('X', 'X', 73, 50, '#0078d4'),
    arcade('B', 'B', 93, 50, '#e23c28'), arcade('A', 'A', 83, 72, '#107c10'),
  ],
  xbox: [
    xbox('LB', 'LB', 8, 12, 14), xbox('LT', 'LT', 22, 12, 14), xbox('RT', 'RT', 78, 12, 14), xbox('RB', 'RB', 92, 12, 14),
    xbox('stickL', 'L', 14, 45, 30, null, true), xbox('stickR', 'R', 66, 75, 30, null, true),
    xbox('up', '▲', 30, 60, 14), xbox('left', '◀', 23, 75, 14), xbox('right', '▶', 37, 75, 14), xbox('down', '▼', 30, 90, 14),
    xbox('back', 'Back', 44, 90, 12), xbox('start', 'Start', 56, 90, 12),
    xbox('Y', 'Y', 83, 28, 16, '#ffb900'), xbox('X', 'X', 75, 46, 16, '#0078d4'),
    xbox('B', 'B', 91, 46, 16, '#e23c28'), xbox('A', 'A', 83, 64, 16, '#107c10'),
  ],
}

export const emptySkin = () => ({ bg: { color: null, image: null }, buttons: {} })

/** Config completa de um botão: o que o operador definiu por cima do padrão. */
export function buttonConfig(skin, layout, key) {
  const def = PADS[layout].find((b) => b.key === key)
  return {
    x: def.x, y: def.y, size: def.size, color: def.color ?? null, image: null, hidden: false,
    ...(skin?.buttons?.[key] ?? {}),
  }
}

/** Posiciona e pinta um botão (do celular ou da prévia). */
export function paintButton(el, cfg) {
  const s = el.style
  s.display = cfg.hidden ? 'none' : ''   // botão removido: some e não recebe toque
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
export function applySkin(skin, layout = 'arcade') {
  if (!skin) return
  const screen = document.getElementById('play-screen')
  screen.classList.add(layout === 'xbox' ? 'skin-xbox' : 'skin')
  paintBackground(screen, skin.bg)
  for (const b of PADS[layout]) {
    const el = document.querySelector(b.sel)
    if (el) paintButton(el, buttonConfig(skin, layout, b.key))
  }
}

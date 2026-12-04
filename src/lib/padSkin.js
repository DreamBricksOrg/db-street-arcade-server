// Visual do controle (gamepad de 8 botões ou controle Xbox) por totem: posição, tamanho, cor e PNG de
// cada botão + fundo. Imagens ficam no próprio documento do totem como data URL
// (sem pasta de upload para manter no Docker); o painel reduz a imagem antes de enviar.
// shortcut: imagens em base64 no Mongo, limite pequeno por imagem — se virar um
// problema de tamanho, mover para armazenamento de arquivos.

// arcade (8 botões) + Xbox (totem Windows)
export const PAD_BUTTONS = ['up', 'down', 'left', 'right', 'A', 'B', 'X', 'Y', 'LB', 'LT', 'RB', 'RT', 'back', 'start', 'stickL', 'stickR']

const MAX_BUTTON_IMAGE = 300_000   // caracteres do data URL
const MAX_BG_IMAGE     = 900_000
const IMAGE_RE = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/
const COLOR_RE = /^#[0-9a-fA-F]{6}$/

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const inRange = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max

function color(v, what) {
  if (v === undefined || v === null || v === '') return { value: null }
  if (typeof v !== 'string' || !COLOR_RE.test(v)) return { error: `${what}: cor deve ser #rrggbb` }
  return { value: v.toLowerCase() }
}

function image(v, what, max) {
  if (v === undefined || v === null || v === '') return { value: null }
  if (typeof v !== 'string' || !IMAGE_RE.test(v)) return { error: `${what}: imagem deve ser PNG, WebP ou JPEG` }
  if (v.length > max) return { error: `${what}: imagem grande demais (máx. ${Math.round(max / 1000)} KB)` }
  return { value: v }
}

/**
 * @param {unknown} input  { bg?: {color,image}, buttons?: { up?: {x,y,size,color,image}, … } }
 * @returns {{ ok: true, skin: object } | { ok: false, error: string }}
 */
export function sanitizePadSkin(input) {
  if (!isObj(input)) return { ok: false, error: 'skin deve ser um objeto' }
  const skin = { bg: { color: null, image: null }, buttons: {} }

  if (input.bg !== undefined) {
    if (!isObj(input.bg)) return { ok: false, error: 'bg deve ser um objeto' }
    const c = color(input.bg.color, 'Fundo'); if (c.error) return { ok: false, error: c.error }
    const i = image(input.bg.image, 'Fundo', MAX_BG_IMAGE); if (i.error) return { ok: false, error: i.error }
    skin.bg = { color: c.value, image: i.value }
  }

  for (const [key, b] of Object.entries(input.buttons ?? {})) {
    if (!PAD_BUTTONS.includes(key)) return { ok: false, error: `Botão desconhecido: ${key}` }
    if (!isObj(b)) return { ok: false, error: `Botão ${key} inválido` }
    if (!inRange(b.x, 0, 100) || !inRange(b.y, 0, 100)) return { ok: false, error: `Botão ${key}: posição fora da tela` }
    if (!inRange(b.size, 6, 60)) return { ok: false, error: `Botão ${key}: tamanho deve ficar entre 6 e 60` }
    const c = color(b.color, `Botão ${key}`); if (c.error) return { ok: false, error: c.error }
    const i = image(b.image, `Botão ${key}`, MAX_BUTTON_IMAGE); if (i.error) return { ok: false, error: i.error }
    skin.buttons[key] = { x: b.x, y: b.y, size: b.size, color: c.value, image: i.value, hidden: b.hidden === true }
  }
  return { ok: true, skin }
}

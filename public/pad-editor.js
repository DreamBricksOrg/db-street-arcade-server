// Editor do controle do celular (diálogo #padDialog): arrastar botões, tamanho, cor,
// PNG por botão e fundo. Abre pelo evento 'pad-editor' disparado em dashboard.js.
// A prévia usa pad-skin.js — o mesmo código que pinta o controle no celular.

import { apiFetch, toast, confirmAction } from '/dashboard.js'
import { PAD_BUTTONS, buttonConfig, paintButton, paintBackground, emptySkin } from '/pad-skin.js'

const $ = (id) => document.getElementById(id)
const dialog = $('padDialog')
const stage  = $('pad-stage')
const form = {
  name: $('pad-btn-name'), size: $('pad-size'), sizeOut: $('pad-size-out'),
  color: $('pad-color'), noColor: $('pad-color-clear'),
  image: $('pad-image'), noImage: $('pad-image-clear'),
  bgColor: $('pad-bg-color'), bgNoColor: $('pad-bg-color-clear'),
  bgImage: $('pad-bg-image'), bgNoImage: $('pad-bg-image-clear'),
  save: $('pad-save'), reset: $('pad-reset'), error: $('pad-error'),
}

let totem = null
let skin = emptySkin()
let selected = 'A'
const els = new Map()   // key → botão da prévia

// Imagens são reduzidas no navegador (PNG com transparência; WebP se o PNG ainda ficar grande).
async function shrink(file, maxSide, maxLen) {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * k)
  canvas.height = Math.round(bmp.height * k)
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height)
  for (const [type, q] of [['image/png'], ['image/webp', 0.85], ['image/webp', 0.6]]) {
    const url = canvas.toDataURL(type, q)
    if (url.length <= maxLen) return url
  }
  throw new Error('Imagem pesada demais, use uma menor ou mais simples')
}

const cfgOf = (key) => buttonConfig(skin, key)
const patch = (key, change) => { skin.buttons[key] = { ...cfgOf(key), ...change }; render() }

function render() {
  paintBackground(stage, skin.bg)
  for (const b of PAD_BUTTONS) {
    const el = els.get(b.key)
    paintButton(el, cfgOf(b.key))
    el.classList.toggle('is-selected', b.key === selected)
  }
  const c = cfgOf(selected)
  form.name.textContent = PAD_BUTTONS.find((b) => b.key === selected).label
  form.size.value = c.size
  form.sizeOut.textContent = Math.round(c.size)
  form.color.value = c.color ?? '#cccccc'
  form.noImage.hidden = !c.image
  form.bgColor.value = skin.bg.color ?? '#ffffff'
  form.bgNoImage.hidden = !skin.bg.image
}

function buildStage() {
  stage.replaceChildren()
  for (const b of PAD_BUTTONS) {
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'pad-prev-btn'
    el.textContent = b.label
    el.setAttribute('aria-label', `Botão ${b.label} — arraste ou use as setas`)
    el.addEventListener('pointerdown', (e) => {
      selected = b.key
      el.setPointerCapture(e.pointerId)
      render()
    })
    el.addEventListener('pointermove', (e) => {
      if (!el.hasPointerCapture(e.pointerId)) return
      const r = stage.getBoundingClientRect()
      const pct = (v, size) => Math.min(100, Math.max(0, Math.round(((v / size) * 100) * 10) / 10))
      patch(b.key, { x: pct(e.clientX - r.left, r.width), y: pct(e.clientY - r.top, r.height) })
    })
    el.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
      if (!d) return
      e.preventDefault()
      const c = cfgOf(b.key)
      patch(b.key, { x: Math.min(100, Math.max(0, c.x + d[0])), y: Math.min(100, Math.max(0, c.y + d[1])) })
    })
    els.set(b.key, el)
    stage.appendChild(el)
  }
}

function fail(err) {
  form.error.textContent = err.message
  form.error.hidden = false
}

async function pickImage(input, maxSide, maxLen, apply) {
  const file = input.files[0]
  input.value = ''
  if (!file) return
  form.error.hidden = true
  try { apply(await shrink(file, maxSide, maxLen)) } catch (err) { fail(err) }
}

form.size.addEventListener('input', () => patch(selected, { size: Number(form.size.value) }))
form.color.addEventListener('input', () => patch(selected, { color: form.color.value }))
form.noColor.addEventListener('click', () => patch(selected, { color: null }))
form.image.addEventListener('change', () => pickImage(form.image, 256, 300_000, (image) => patch(selected, { image })))
form.noImage.addEventListener('click', () => patch(selected, { image: null }))
form.bgColor.addEventListener('input', () => { skin.bg.color = form.bgColor.value; render() })
form.bgNoColor.addEventListener('click', () => { skin.bg.color = null; render() })
form.bgImage.addEventListener('change', () => pickImage(form.bgImage, 1280, 900_000, (image) => { skin.bg.image = image; render() }))
form.bgNoImage.addEventListener('click', () => { skin.bg.image = null; render() })
document.querySelectorAll('input[name="pad-aspect"]').forEach((r) =>
  r.addEventListener('change', () => { stage.style.aspectRatio = r.value; stage.style.width = r.value === '2 / 1' ? '100%' : '34%' }))

form.save.addEventListener('click', async () => {
  form.error.hidden = true
  const buttons = Object.fromEntries(PAD_BUTTONS.map((b) => [b.key, cfgOf(b.key)]))
  try {
    await apiFetch(`/api/totems/${totem._id}/pad-skin`, { method: 'PUT', body: JSON.stringify({ skin: { bg: skin.bg, buttons } }) })
    toast('Controle salvo', { message: 'Vale para quem abrir o controle a partir de agora.' })
    dialog.close()
  } catch (err) { fail(err) }
})

form.reset.addEventListener('click', async () => {
  if (!await confirmAction({ title: 'Voltar ao controle padrão?', message: 'Posições, cores e imagens deste totem serão apagadas.', confirmLabel: 'Restaurar' })) return
  try {
    await apiFetch(`/api/totems/${totem._id}/pad-skin`, { method: 'PUT', body: JSON.stringify({ skin: null }) })
    toast('Controle restaurado')
    dialog.close()
  } catch (err) { fail(err) }
})

document.addEventListener('pad-editor', async (e) => {
  totem = e.detail
  $('pad-totem-name').textContent = totem.name
  form.error.hidden = true
  try {
    const saved = (await apiFetch(`/api/totems/${totem._id}/pad-skin`)).skin
    skin = { bg: { color: null, image: null, ...(saved?.bg ?? {}) }, buttons: { ...(saved?.buttons ?? {}) } }
  } catch (err) {
    return toast('Não deu para carregar o controle', { tone: 'danger', message: err.message })
  }
  selected = 'A'
  buildStage()
  render()
  dialog.showModal()
})

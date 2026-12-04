import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sanitizePadSkin } from '../../src/lib/padSkin.js'

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const btn = { x: 10, y: 20, size: 22, color: '#FF0000', image: null }

test('aceita skin válida e normaliza a cor', () => {
  const r = sanitizePadSkin({ bg: { color: '#000000', image: PNG }, buttons: { A: { ...btn, image: PNG } } })
  assert.equal(r.ok, true)
  assert.equal(r.skin.buttons.A.color, '#ff0000')
  assert.equal(r.skin.bg.image, PNG)
})

test('recusa botão desconhecido, posição, tamanho e cor inválidos', () => {
  for (const buttons of [
    { Z: btn }, { A: { ...btn, x: 101 } }, { A: { ...btn, size: 2 } }, { A: { ...btn, color: 'red' } },
  ]) assert.equal(sanitizePadSkin({ buttons }).ok, false)
})

test('recusa SVG, URL externa e imagem grande demais', () => {
  for (const image of ['data:image/svg+xml;base64,PHN2Zz4=', 'https://x.com/a.png', PNG + 'A'.repeat(300_001)]) {
    assert.equal(sanitizePadSkin({ buttons: { A: { ...btn, image } } }).ok, false)
  }
})

test('descarta campos extras', () => {
  const r = sanitizePadSkin({ buttons: { A: { ...btn, evil: '<script>' } }, other: 1 })
  assert.deepEqual(Object.keys(r.skin.buttons.A).sort(), ['color', 'hidden', 'image', 'size', 'x', 'y'])
  assert.equal(r.skin.other, undefined)
})

test('aceita as peças do controle Xbox', () => {
  const buttons = Object.fromEntries(['LB', 'LT', 'RB', 'RT', 'back', 'start', 'stickL', 'stickR'].map((k) => [k, btn]))
  assert.equal(sanitizePadSkin({ buttons }).ok, true)
})

test('guarda botão removido (hidden) e ignora valores que não são true', () => {
  const r = sanitizePadSkin({ buttons: { A: { ...btn, hidden: true }, B: { ...btn, hidden: 'sim' } } })
  assert.equal(r.skin.buttons.A.hidden, true)
  assert.equal(r.skin.buttons.B.hidden, false)
})

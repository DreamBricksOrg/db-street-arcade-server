// tests/ui/xbox.spec.mjs — controle de Xbox no celular (totem Windows), em paisagem.
// O "agente" é um cliente SSE feito aqui mesmo, com a chave do totem.
import { test, expect } from '@playwright/test'
import { createTotem, deleteTotem, uniq } from './helpers.mjs'

test.use({ viewport: { width: 915, height: 412 } })

let totem
const packets = []
let ctrl

test.beforeAll(async ({ request, baseURL }) => {
  totem = await createTotem(request, { name: uniq('UI Xbox'), agent: true, maxPlayers: 2 })
  ctrl = new AbortController()
  const res = await fetch(`${baseURL}/api/agent/events`, { headers: { 'X-Totem-Key': totem.gameKey }, signal: ctrl.signal })
  ;(async () => {
    const dec = new TextDecoder()
    let buf = ''
    try {
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true })
        let i
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const line = buf.slice(0, i).split('\n').find(l => l.startsWith('data: '))
          buf = buf.slice(i + 2)
          if (line) packets.push(JSON.parse(line.slice(6)))
        }
      }
    } catch { /* aborted */ }
  })()
})
test.afterAll(async ({ request }) => { ctrl.abort(); await deleteTotem(request, totem._id) })

const input = (a) => packets.filter(p => p.a === a)
const center = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, r: b.width / 2 } }

test('abre o controle de Xbox: sticks, gatilhos, bumpers, D-pad, ABXY, Back e Start', async ({ page }) => {
  await page.goto(`/play/totem?id=${totem._id}`)
  await expect(page.locator('#conn')).toHaveText('Conectado')
  await expect(page.locator('#gamepad')).toBeHidden()
  for (const name of ['LB', 'LT', 'RB', 'RT', 'A', 'B', 'X', 'Y', 'Back', 'Start']) {
    await expect(page.locator('#xbox-pad').getByRole('button', { name, exact: true })).toBeVisible()
  }
  await expect(page.locator('[data-stick]')).toHaveCount(2)
  await expect.poll(() => packets.some(p => p.type === 'player_join')).toBe(true)
})

test('arrastar o stick manda stick_L coerente e solta em 0,0; botões e gatilho chegam ao agente', async ({ page }) => {
  await page.goto(`/play/totem?id=${totem._id}`)
  await expect(page.locator('#conn')).toHaveText('Conectado')
  const pad = page.locator('#xbox-pad')

  const s = await center(pad.locator('[data-stick="stick_L"]'))
  await page.mouse.move(s.x, s.y)
  await page.mouse.down()
  await page.mouse.move(s.x + s.r, s.y, { steps: 4 })          // todo para a direita
  await expect.poll(() => input('stick_L').some(p => p.x === 1 && p.y === 0)).toBe(true)
  await page.mouse.move(s.x, s.y + s.r / 2, { steps: 4 })      // metade para baixo
  await expect.poll(() => input('stick_L').some(p => p.x === 0 && p.y === 0.5)).toBe(true)
  await page.mouse.up()
  await expect.poll(() => input('stick_L').at(-1)).toMatchObject({ x: 0, y: 0 })

  const a = await center(pad.getByRole('button', { name: 'A', exact: true }))
  await page.mouse.move(a.x, a.y); await page.mouse.down()
  await expect.poll(() => input('btn_A').at(-1)?.s).toBe(1)
  await page.mouse.up()
  await expect.poll(() => input('btn_A').at(-1)?.s).toBe(0)

  const lt = await center(pad.getByRole('button', { name: 'LT', exact: true }))
  await page.mouse.move(lt.x, lt.y); await page.mouse.down()
  await expect.poll(() => input('trig_L').at(-1)?.v).toBe(1)
  await page.mouse.up()
  await expect.poll(() => input('trig_L').at(-1)?.v).toBe(0)
})

test('totem comum continua com o controle de 8 botões', async ({ page, request }) => {
  const arcade = await createTotem(request, { name: uniq('UI Arcade'), ip: '127.0.0.1', udpPort: 19992, maxPlayers: 1 })
  try {
    await page.goto(`/play/totem?id=${arcade._id}`)
    await expect(page.locator('#conn')).toHaveText('Conectado')
    await expect(page.locator('#gamepad')).toBeVisible()
    await expect(page.locator('#xbox-pad')).toBeHidden()
  } finally { await deleteTotem(request, arcade._id) }
})

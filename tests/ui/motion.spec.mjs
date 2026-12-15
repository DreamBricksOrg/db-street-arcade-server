// tests/ui/motion.spec.mjs — controle por giroscópio no celular.
// O sensor é simulado com eventos do navegador; o servidor não precisa entender a sessão como
// 'motion' (o e2e cobre isso): aqui só se confere o que o celular ENVIA pelo WebSocket.
import { test, expect } from '@playwright/test'
import { createTotem, deleteTotem, uniq } from './helpers.mjs'

let totem
test.beforeAll(async ({ request }) => { totem = await createTotem(request, { name: uniq('UI Motion'), ip: '127.0.0.1', udpPort: 19993, maxPlayers: 4 }) })
test.afterAll(async ({ request }) => { await deleteTotem(request, totem._id) })

// O Chromium sem celular nega a permissão de sensores; o teste a concede como o iOS faria.
const grantSensors = (page) => page.addInitScript(() => {
  for (const T of [window.DeviceOrientationEvent, window.DeviceMotionEvent]) if (T) T.requestPermission = async () => 'granted'
})

test('Começar liga o ponteiro: aim relativo à calibração, batida e botão A saem pelo WebSocket', async ({ page }) => {
  await page.route(/\/api\/sessions\/[^/]+$/, async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, json: { ...(await res.json()), controller: 'motion' } })
  })
  await grantSensors(page)
  const sent = []
  page.on('websocket', (ws) => ws.on('framesent', (f) => { try { sent.push(JSON.parse(f.payload)) } catch { /* ping */ } }))

  await page.goto(`/play/totem?id=${totem._id}`)
  await expect(page.locator('#conn')).toHaveText('Conectado')
  await expect(page.locator('#gamepad')).toBeHidden()
  await expect(page.locator('#motion-pad')).toBeVisible()

  await page.getByRole('button', { name: 'Começar' }).click()
  await expect(page.locator('[data-mp="play"]')).toBeVisible()
  await expect(page.locator('[data-mp="hint"]')).toContainText('Faça o movimento de bater na direção que quer rebater')

  // 1ª leitura = centro; depois gira 10° para a direita → x = 0,4 (alcance de 25°)
  await page.evaluate(async () => {
    const ori = (alpha, beta) => window.dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha, beta, gamma: 0 }))
    ori(100, 0)
    for (let i = 0; i < 25; i++) { ori(90, 0); await new Promise(r => setTimeout(r, 10)) }
    // tranco para a direita em ~120 ms
    const mot = (x) => window.dispatchEvent(Object.assign(new Event('devicemotion'), { acceleration: { x, y: 0, z: 0 } }))
    for (const [x, wait] of [[0, 20], [20, 30], [30, 30], [18, 40], [5, 40], [0, 0]]) { mot(x); await new Promise(r => setTimeout(r, wait)) }
  })
  await expect.poll(() => sent.filter(m => m.action === 'aim').at(-1)).toMatchObject({ x: 0.4, y: 0, r: 0 })
  await expect.poll(() => sent.filter(m => m.action === 'swing')).toHaveLength(1)
  expect(sent.find(m => m.action === 'swing')).toMatchObject({ d: 1 })

  const a = page.locator('#motion-pad').getByRole('button', { name: 'A', exact: true })
  await a.dispatchEvent('pointerdown', { pointerId: 1 })
  await a.dispatchEvent('pointerup', { pointerId: 1 })
  await expect.poll(() => sent.filter(m => m.action === 'btn_A').map(m => m.state)).toEqual(['pressed', 'released'])
})

test('totem comum não mostra o controle de giroscópio', async ({ page }) => {
  await page.goto(`/play/totem?id=${totem._id}`)
  await expect(page.locator('#conn')).toHaveText('Conectado')
  await expect(page.locator('#gamepad')).toBeVisible()
  await expect(page.locator('#motion-pad')).toBeHidden()
})

test('/play/motion-test: raquete e medidor reagem ao sensor, sem sessão', async ({ page }) => {
  await grantSensors(page)
  await page.goto('/play/motion-test')
  await page.getByRole('button', { name: 'Começar' }).click()
  await page.evaluate(async () => {
    const ori = (alpha) => window.dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha, beta: 0, gamma: 0 }))
    ori(100)
    for (let i = 0; i < 25; i++) { ori(90); await new Promise(r => setTimeout(r, 10)) }
    const mot = (x) => window.dispatchEvent(Object.assign(new Event('devicemotion'), { acceleration: { x, y: 0, z: 0 } }))
    for (const [x, wait] of [[0, 20], [20, 30], [30, 30], [18, 40], [5, 40], [0, 0]]) { mot(x); await new Promise(r => setTimeout(r, wait)) }
  })
  await expect(page.locator('#info')).toContainText('aim x=0.4')
  await expect(page.locator('#info')).toContainText('força')
})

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

test('Começar liga o giroscópio: os ângulos reais saem 1:1 pelo WebSocket', async ({ page }) => {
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

  // sem calibração, sem corte: 300° de giro e 170° de inclinação chegam como estão
  await page.evaluate(() => {
    window.dispatchEvent(Object.assign(new Event('devicemotion'), { accelerationIncludingGravity: { x: 1, y: 9.8, z: -2 }, acceleration: { x: 0.5, y: 0, z: -3 } }))
    window.dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: 300, beta: -170, gamma: 40 }))
  })
  await expect.poll(() => sent.filter(m => m.action === 'orient').at(-1)).toMatchObject({ al: 300, be: -170, ga: 40, ax: 1, ay: 9.8, az: -2, lx: 0.5, ly: 0, lz: -3 })
  expect(sent.filter(m => m.action === 'orient').every(m => !('bt' in m)), 'sem botões no Giro').toBe(true)
  expect(sent.some(m => m.action === 'swing' || m.action === 'aim')).toBe(false)
})

test('jogo Mouse: Clique e Centralizar saem em bt, segurados', async ({ page }) => {
  await page.route(/\/api\/sessions\/[^/]+$/, async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, json: { ...(await res.json()), controller: 'motion', game: 'pointer' } })
  })
  await grantSensors(page)
  const sent = []
  page.on('websocket', (ws) => ws.on('framesent', (f) => { try { sent.push(JSON.parse(f.payload)) } catch { /* ping */ } }))
  await page.goto(`/play/totem?id=${totem._id}`)
  await expect(page.locator('#motion-pad')).toBeVisible()
  await page.getByRole('button', { name: 'Começar' }).click()
  await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: 10, beta: 20, gamma: 0 })))
  const click = page.getByRole('button', { name: 'Clique' })
  await click.dispatchEvent('pointerdown', { pointerId: 1 })
  await expect.poll(() => sent.filter(m => m.action === 'orient').at(-1)?.bt).toBe(1)
  await page.getByRole('button', { name: 'Centralizar' }).dispatchEvent('pointerdown', { pointerId: 2 })
  await expect.poll(() => sent.filter(m => m.action === 'orient').at(-1)?.bt).toBe(3)
  await click.dispatchEvent('pointerup', { pointerId: 1 })
  await page.getByRole('button', { name: 'Centralizar' }).dispatchEvent('pointerup', { pointerId: 2 })
  await expect.poll(() => sent.filter(m => m.action === 'orient').at(-1)?.bt).toBe(0)
})

test('totem comum não mostra o controle de giroscópio', async ({ page }) => {
  await page.goto(`/play/totem?id=${totem._id}`)
  await expect(page.locator('#conn')).toHaveText('Conectado')
  await expect(page.locator('#gamepad')).toBeVisible()
  await expect(page.locator('#motion-pad')).toBeHidden()
})

test('/play/motion-test: mostra os ângulos que o celular manda, sem sessão', async ({ page }) => {
  await grantSensors(page)
  await page.goto('/play/motion-test')
  await page.getByRole('button', { name: 'Começar' }).click()
  await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: 123, beta: 45, gamma: -10 })))
  await expect(page.locator('#info')).toContainText('al=123 be=45 ga=-10')
})

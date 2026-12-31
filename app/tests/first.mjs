// 창을 열 때 처음 보이는 모습을 본다. 덜 그린 화면이나 기본 색, 옛 그림이 먼저 비치지 않아야 한다. 가짜 헤르메스를
// 쓰므로 AI 사용량은 들지 않는다. 창을 띄우므로 npm test에는 넣지 않는다: node app/tests/first.mjs
import {_electron as electron} from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const fake = fileURLToPath(new URL('fake-acp.cjs', import.meta.url))
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'first-'))
const put = (name, value) => {
  fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true})
  fs.writeFileSync(path.join(home, name), typeof value === 'string' ? value : JSON.stringify(value))
}
const at = new Date().toISOString()
put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n')
put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}})
// 사용 기록을 보내지 않는다
put('home/설정.json', {share: false, told: true, theme: 'oxblood', font: 'maruburi', mode: 'dark'})
put('home/works/00000001/work.json', {
  id: '00000001',
  session: null,
  ai: 'chatgpt',
  project: '',
  link: 'acp',
  protect: true,
  desk: {files: {}, sources: {}},
  sent: 0,
  state: 'done',
  status: '',
  messages: [{who: 'teacher', text: '첫째 일', at}],
  documents: [],
  created: at,
  updated: at,
  title: '첫째 일'
})
const start = (home, engine) =>
  electron.launch({
    args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'app/main.cjs'],
    env: {
      ...process.env,
      SCHOOL_AGENT_HOME: home,
      SCHOOL_ENGINE_HOME: engine,
      FAKE_COUNT: `${home}-count`,
      SCHOOL_AGENT_HERMES: JSON.stringify([process.execPath, fake])
    }
  })
const app = await start(path.join(home, 'home'), path.join(home, 'engine'))
let fresh
// 그림이 바뀔 때마다 보고, 화면이 처음 보인 때의 모습을 남긴다
const watch = () => {
  if (window !== top) return
  const look = () => {
    const root = document.documentElement
    if (!document.body?.childElementCount || getComputedStyle(document.body).opacity === '0')
      return requestAnimationFrame(look)
    const seen = at => Boolean(document.querySelector(at)?.checkVisibility())
    window.firstSeen = {
      mode: root.dataset.mode,
      theme: root.dataset.theme,
      font: root.dataset.font,
      today: seen('#board') && Boolean(document.querySelector('#board h1').textContent),
      works: seen('#works button[data-id]'),
      face: seen('#athena .look canvas')
    }
  }
  requestAnimationFrame(look)
}
const whole = {mode: 'dark', theme: 'oxblood', font: 'maruburi', today: true, works: true, face: true}
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(15_000)
  await page.waitForSelector('#works [data-id]')
  await page.addInitScript(watch)
  await page.reload()
  await page.waitForFunction(() => window.firstSeen)
  assert.deepEqual(await page.evaluate(() => window.firstSeen), whole)
  console.log('처음부터 다 그린 화면이 보인다')
  // 화면 코드가 멎어도 빈 창으로 남지 않는다
  const now = () => page.evaluate(() => getComputedStyle(document.body).opacity)
  await page.evaluate(() => {
    document.documentElement.dataset.wait = ''
  })
  assert.equal(await now(), '0')
  await page.locator('#input').focus()
  await page.keyboard.type('hidden')
  assert.equal(await page.inputValue('#input'), '')
  await page.waitForFunction(() => getComputedStyle(document.body).opacity === '1', null, {timeout: 6000})
  await page.keyboard.type('abc')
  assert.equal(await page.inputValue('#input'), 'abc')
  console.log('화면 코드가 멎어도 창이 비지 않고, 보이기 전에 누른 것은 받지 않는다')
  await app.close()
  // 처음 켰으면 AI를 연결하기 전에 먹과 금, 청색 가운데 고르고, 다시 켜도 묻지 않는다
  put('새 엔진/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n')
  fresh = await start(path.join(home, '새 집'), path.join(home, '새 엔진'))
  const first = await fresh.firstWindow()
  first.setDefaultTimeout(15_000)
  const asks = said => first.waitForFunction(s => document.querySelector('#connect h1')?.textContent.includes(s), said)
  await asks('화면 색')
  assert.deepEqual(await first.locator('#connect .looks button').allTextContents(), ['아테나', '에게해'])
  await first.click('#connect .looks button:has-text("에게해")')
  await asks('어느 AI')
  assert.equal(await first.evaluate(() => document.documentElement.dataset.theme), 'blue')
  assert.equal(JSON.parse(fs.readFileSync(path.join(home, '새 집/설정.json'), 'utf8')).theme, 'blue')
  await first.reload()
  await asks('어느 AI')
  console.log('처음 켤 때 화면 색을 한 번 고른다')
} finally {
  await app.close().catch(() => {})
  await fresh?.close()
  fs.rmSync(home, {recursive: true, force: true, maxRetries: 5, retryDelay: 300})
}

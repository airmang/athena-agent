const {test, mock} = require('node:test')
const assert = require('node:assert/strict')
const {updates, latest} = require('../update.cjs')

test('앱보다 새 버전만 알리고, 세 시간에 한 번만 묻되 눌러서 확인하면 다시 묻는다', async () => {
  let time = 0
  let asked = 0
  let out = '0.3.9'
  const look = updates(() => '0.3.9', {clock: () => time, ask: async () => (asked++, out)})
  assert.equal(await look(), false)
  out = '0.3.10'
  assert.equal(await look(), false)
  assert.equal(asked, 1)
  assert.equal(await look(true), true)
  time += 3 * 3600_000
  out = '0.3.8' // 스토어에 먼저 올라온 판을 받았으면 릴리스가 앱보다 낮을 수 있다
  assert.equal(await look(), false)
  assert.equal(asked, 3)
})

test('묻지 못하면 답을 적어 두지 않아 다음에 다시 묻는다', async () => {
  let broken = true
  const look = updates(() => '0.3.7', {
    ask: async () => {
      if (broken) throw new Error('막힘')
      return '0.3.8'
    }
  })
  await assert.rejects(look())
  broken = false
  assert.equal(await look(), true)
})

test('릴리스로 돌려보내는 주소에서 번호를 읽고, 다른 답이면 실패로 본다', async t => {
  let headers = {location: 'https://github.com/airmang/athena-agent/releases/tag/v0.3.7'}
  mock.method(globalThis, 'fetch', async () => ({headers: new Headers(headers)}))
  t.after(() => mock.restoreAll())
  assert.equal(await latest(), '0.3.7')
  headers = {} // 학교 망의 막음 화면
  await assert.rejects(latest())
})

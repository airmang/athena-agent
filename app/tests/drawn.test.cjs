const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const engine = require('../document.cjs')
// 문서 엔진 자리에 부른 횟수를 세는 것을 둔다. drawn.cjs가 부르기 전에 바꾼다
let asked = 0
let during = () => {}
const real = engine.document
engine.document = async ask => {
  asked++
  const text = fs.readFileSync(ask.path, 'utf8')
  during()
  return {html: text}
}
const {drawn, settled, DRAWN} = require('../drawn.cjs')
engine.document = real

function folder(t, name = '문서.hwpx') {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'drawn-'))
  t.after(async () => {
    await settled() // 아직 적는 중이면 폴더를 지우지 못한다
    fs.rmSync(work, {recursive: true, force: true})
  })
  asked = 0
  during = () => {}
  const file = path.join(work, name)
  fs.writeFileSync(file, '가')
  return {work, file, open: () => drawn(work, {do: 'open', path: file}, ['path'])}
}

test('한 번 그린 문서는 다시 그리지 않고, 글이 바뀌면 다시 그린다', async t => {
  const {file, open} = folder(t)
  assert.deepEqual(await open(), {html: '가'})
  await settled()
  assert.deepEqual(await open(), {html: '가'})
  assert.equal(asked, 1)
  fs.writeFileSync(file, '나')
  assert.deepEqual(await open(), {html: '나'})
  assert.equal(asked, 2)
})

test('오늘을 셈하는 엑셀은 날이 바뀌면 다시 본다', async t => {
  t.mock.timers.enable({apis: ['Date'], now: new Date(2026, 11, 29, 12)})
  const {open} = folder(t, '마감.xlsx')
  await open()
  await settled()
  await open()
  assert.equal(asked, 1)
  t.mock.timers.setTime(new Date(2026, 11, 30, 12).getTime())
  await open()
  assert.equal(asked, 2)
})

test('그리는 사이 문서가 바뀌었으면 두지 않는다', async t => {
  const {work, file, open} = folder(t)
  during = () => fs.writeFileSync(file, '나')
  await open()
  await settled()
  assert.deepEqual(fs.existsSync(path.join(work, DRAWN)) ? fs.readdirSync(path.join(work, DRAWN)) : [], [])
})

test('그리는 사이 일을 지웠으면 그 폴더를 되살리지 않는다', async t => {
  const {work, open} = folder(t)
  during = () => fs.rmSync(work, {recursive: true})
  await open()
  await settled()
  assert.equal(fs.existsSync(work), false)
})

test('둔 것이 깨졌으면 다시 그리고, 오래된 것부터 지워 쌓이지 않는다', async t => {
  const {work, file, open} = folder(t)
  await open()
  await settled()
  const room = path.join(work, DRAWN)
  fs.writeFileSync(path.join(room, fs.readdirSync(room)[0]), '깨짐')
  assert.deepEqual(await open(), {html: '가'})
  assert.equal(asked, 2)
  for (let n = 0; n < 25; n++) {
    fs.writeFileSync(file, String(n))
    await open()
    await settled()
  }
  assert.equal(fs.readdirSync(room).length, 20)
})

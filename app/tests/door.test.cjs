// 개발자 모드의 교무수첩 문(dev/door.cjs). 지어낸 자료로 진짜 셸 파일을 부르는 회귀 시험이다.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {spawn} = require('node:child_process')
const {Works} = require('../work.cjs')
const {Door, LOG} = require('../dev/door.cjs')
const memos = require('../memos.cjs')
const lessons = require('../lessons.cjs')

const text = value => (typeof value === 'string' ? value : JSON.stringify(value))
async function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'door-'))
  t.after(() => fs.rmSync(home, {recursive: true, force: true}))
  const works = new Works(path.join(home, 'works'))
  const door = new Door(works, path.join(home, '셸', 'athena'))
  await door.open()
  const run = (ask, ...args) =>
    new Promise((resolve, reject) => {
      const child = spawn('sh', [door.file, ...args])
      let out = ''
      child.stdout.on('data', data => (out += data))
      child.on('error', reject)
      child.on('close', code => resolve({code, out}))
      child.stdin.on('error', () => {})
      child.stdin.end(ask === undefined ? '' : text(ask))
    })
  const ask = async (...args) => JSON.parse((await run(...args)).out)
  return {works, door, run, ask, data: works.school.data}
}
const change = (what, change) => ({do: 'change', what, change})
const read = (what, more) => ({do: 'read', what, ...more})

test('할 일을 묻지 않고 적고, 고치고, 지우고, 지운 글은 기록에 남는다', async t => {
  const {works, ask, data} = await setup(t)
  let told = 0
  works.on('settings', () => told++)
  assert.match((await ask(change('할 일', {text: "체험학습 '정산' $HOME", due: '2027-03-19'}))).ok, /적었다/)
  const [duty] = works.school.duties()
  assert.deepEqual([duty.text, duty.due, duty.from], ["체험학습 '정산' $HOME", '2027-03-19', undefined])
  assert.match((await ask(read('할 일'))).ok, /2027-03-19 \| 남음 \| 체험학습/)
  assert.match((await ask(change('할 일', {id: duty.id, done: true}))).ok, /고쳤다/)
  assert.match((await ask(change('할 일', {id: duty.id, delete: true}))).ok, /지웠다/)
  assert.equal(works.school.duties().length, 0)
  assert.equal(told, 3)
  const last = JSON.parse(fs.readFileSync(path.join(data, LOG), 'utf8').trim().split('\n').at(-1))
  assert.deepEqual([last.was[0].text, last.was[0].due, last.now], ["체험학습 '정산' $HOME", '2027-03-19', []])
  assert.match((await ask({do: 'log'})).ok, /정산/)
})

test('보호를 켠 일에서 적은 글도 이 문에서는 보이고, 고쳐도 끈 대화에는 그대로 숨는다', async t => {
  const {works, ask, data} = await setup(t)
  const day = new Date().toLocaleDateString('sv')
  memos.keep(data, {text: '가온이 보호자와 통화', from: 'main'})
  lessons.keep(data, {class: '3-2', subject: '과학', day, period: 2, text: '가온이 발표', from: 'main'})
  works.school.keepCharge('정보부 가온 담당', 'main')
  assert.match((await ask(read('메모', {find: '보호자'}))).ok, /가온이 보호자와 통화/)
  assert.match((await ask(read('수업 메모'))).ok, /가온이 발표/)
  assert.match((await ask(read('업무분장'))).ok, /정보부 가온 담당/)
  assert.match((await ask(change('수업 메모', {class: '3-2', text: '가온이 다시 발표'}))).ok, /적었다/)
  assert.match((await ask(change('업무분장', {text: '정보부 가온 총괄'}))).ok, /적었다/)
  const bare = {id: 'main', protect: false}
  assert.ok(works.shut(bare, lessons.read(data)[0].notes[0].from))
  assert.ok(works.school.chargeRows().every(row => works.shut(bare, row.from)))
})

test('수업에 이은 자료의 이름과, 문에 없는 것은 주지 않는다', async t => {
  const {ask, data} = await setup(t)
  const day = new Date().toLocaleDateString('sv')
  lessons.link(data, {class: '3-2', subject: '과학', day}, [{file: 'C:\\숨은 자료.hwpx'}])
  assert.doesNotMatch((await ask(read('수업 메모'))).ok, /숨은 자료/)
  for (const what of ['학생 명단', 'AI', '맡은 일', '화면', '__proto__', undefined])
    assert.match((await ask(read(what))).error, /가운데 하나다/)
})

test('delete가 참, 거짓이 아니면 아무것도 바꾸지 않는다', async t => {
  const {works, ask} = await setup(t)
  await ask(change('할 일', {text: '정산'}))
  const [{id}] = works.school.duties()
  assert.match((await ask(change('할 일', {id, text: '정산하기', delete: 'false'}))).error, /true나 false/)
  assert.equal(works.school.duties()[0].text, '정산')
})

test('시간표와 학사일정을 읽는다', async t => {
  const {works, ask, data} = await setup(t)
  assert.match((await ask(read('학사일정', {start: '2027-03-01', end: '2027-03-31'}))).ok, /아직 받지 못했다/)
  works.school.timetable = async () => ({
    found: true,
    teacher: '가선생',
    teachers: ['가선생'],
    weeks: [
      {
        monday: '2027-03-15',
        known: true,
        hours: [3, 0, 0, 0, 0],
        lessons: [
          {day: 1, period: 1, subject: '과학', class: '2-1'},
          {day: 1, period: 3, subject: '과학', class: '2-2', gone: true}
        ]
      }
    ]
  })
  fs.writeFileSync(
    path.join(data, '학사일정.json'),
    JSON.stringify({
      school: {name: '가나중'},
      at: '2027-03-01T00:00:00Z',
      events: [{day: '2027-03-19', name: '개교기념일', off: true, grades: []}]
    })
  )
  const week = (await ask(read('시간표', {day: '2027-03-17'}))).ok
  assert.match(
    week,
    /2027-03-15\(월\) 3교시까지 \| 1교시 과학 2-1 \| 빈 교시 2, 3\n {2}이번 주에는 빠짐: 3교시 과학 2-2/
  )
  assert.match((await ask(read('시간표', {day: '2027-03-14'}))).ok, /2027-03-15\(월\)/) // 일요일은 다음 주
  assert.match((await ask(read('시간표', {day: '2027-05-03'}))).ok, /아직 받지 못했다/)
  assert.match(
    (await ask(read('학사일정', {start: '2027-03-01', end: '2027-03-31'}))).ok,
    /2027-03-19\(금\) 개교기념일 \(쉬는 날\)/
  )
})

test('깨진 한글과 JSON이 아닌 물음은 거절하고 아무것도 바꾸지 않는다', async t => {
  const {works, ask, run} = await setup(t)
  assert.match((await ask(change('할 일', {text: '정\ufffd산'}))).error, /깨져서/)
  assert.match((await ask('{잘못')).error, /JSON이 아닙니다/)
  assert.equal(works.school.duties().length, 0)
  const help = await ask(undefined, 'help')
  assert.match(help.ok, /\[할 일\]/)
  assert.doesNotMatch(help.ok, /app_read|app_change/)
})

test('닫으면 셸 파일이 없어지고 옛 열쇠로는 아무것도 되지 않는다', async t => {
  const {works, door, run} = await setup(t)
  const old = fs.readFileSync(door.file, 'utf8')
  door.shut()
  assert.equal(fs.existsSync(door.file), false)
  fs.writeFileSync(door.file, old)
  assert.match((await run(change('할 일', {text: '몰래'}))).out, /허용되지 않은 요청/)
  assert.equal(works.school.duties().length, 0)
})

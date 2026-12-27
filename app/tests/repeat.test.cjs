// 되풀이하는 할 일과 알림(school.cjs keepDuty, bell.cjs). 정해진 답을 넣은 회귀 시험이다.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const Module = require('node:module')
const os = require('node:os')
const path = require('node:path')
const {School} = require('../school.cjs')
const {WorkError} = require('../document.cjs')

function school(t, now) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'repeat-'))
  t.after(() => fs.rmSync(data, {recursive: true, force: true}))
  t.mock.timers.enable({apis: ['Date', 'setInterval'], now: new Date(now)})
  return new School(data)
}
const seen = list => list.map(d => [d.text, d.due, Boolean(d.done)])

test('미뤘다가 되돌린 할 일의 지난 알림은 다시 울리지 않는다', t => {
  const one = school(t, '2027-03-05T16:00')
  one.addDuties([{text: '회신', due: '2027-03-05', alarm: '15:00'}])
  const [{id}] = one.duties()
  assert.equal(one.ringing().length, 1)
  one.keepDuty({id, due: '2027-03-08', once: true})
  one.keepDuty({id, due: '2027-03-05', once: true})
  assert.deepEqual(one.ringing(), [])
  one.keepDuty({id, due: '2027-03-08', once: true})
  assert.equal(one.ringing(new Date('2027-03-08T15:00')).length, 1)
})
test('되풀이로 생긴 다음 것을 미뤘어도 앞의 끝냄을 취소하면 하나만 남는다', t => {
  const one = school(t, '2027-03-05T16:00')
  one.addDuties([{text: '주간 계획', due: '2027-03-05', repeat: 'weekly'}])
  const [{id}] = one.duties()
  one.keepDuty({id, done: true})
  const next = one.duties()[1]
  one.keepDuty({id: next.id, due: '2027-03-15', once: true})
  one.keepDuty({id: next.id, due: next.due, once: true})
  one.keepDuty({id, done: false})
  assert.deepEqual(
    one.duties().map(d => [d.due, d.repeat]),
    [['2027-03-05', 'weekly']]
  )
  // 미뤄 둔 채면 그것이 남아 이어 간다
  one.keepDuty({id, done: true})
  one.keepDuty({id: one.duties()[1].id, due: '2027-03-15', once: true})
  one.keepDuty({id, done: false})
  assert.deepEqual(
    one.duties().map(d => [d.due, d.repeat]),
    [
      ['2027-03-05', ''],
      ['2027-03-15', 'weekly']
    ]
  )
})
test('되풀이하는 할 일을 끝내면 다음 것이 하나 생기고, 되돌리면 손대지 않은 것만 거둔다', t => {
  const one = school(t, '2027-03-05T16:00') // 금요일
  one.addDuties([{text: '주간 계획 내기', due: '2027-03-05', repeat: 'weekly', alarm: '15:00'}])
  const [{id}] = one.duties()
  one.keepDuty({id, done: true})
  one.keepDuty({id, done: true}) // 두 번 눌러도 하나다
  assert.deepEqual(seen(one.duties()), [
    ['주간 계획 내기', '2027-03-05', true],
    ['주간 계획 내기', '2027-03-12', false]
  ])
  one.keepDuty({id, done: false})
  assert.deepEqual(seen(one.duties()), [['주간 계획 내기', '2027-03-05', false]])
  // 다음 것을 고친 뒤에 되돌리면 고친 것이 남아 이어 가고, 되돌린 것은 더 만들지 않는다
  one.keepDuty({id, done: true})
  one.keepDuty({id: one.duties()[1].id, text: '주간 계획과 안내장 내기'})
  one.keepDuty({id, done: false})
  one.keepDuty({id, done: true})
  assert.deepEqual(seen(one.duties()), [
    ['주간 계획 내기', '2027-03-05', true],
    ['주간 계획과 안내장 내기', '2027-03-12', false]
  ])
  // 이번만 미루면 되풀이하는 요일은 그대로다
  const next = one.duties()[1].id
  one.keepDuty({id: next, due: '2027-03-15', once: true})
  one.keepDuty({id: next, done: true})
  assert.equal(one.duties()[2].due, '2027-03-19')
  // 마감을 비우면 되풀이도 없어진다
  one.keepDuty({id: one.duties()[2].id, due: ''})
  assert.deepEqual([one.duties()[2].repeat, one.duties()[2].alarm], ['', ''])
  for (const bad of [{repeat: 'weekly'}, {due: '2027-03-05', repeat: 'yearly'}, {due: '2027-03-05', alarm: '25:00'}])
    assert.throws(() => one.addDuties([{text: '틀린 것', ...bad}]), WorkError)
})

test('다음 것을 고치지 않고 저장하거나 지웠다 되돌려도 되풀이가 겹치지 않는다', t => {
  const one = school(t, '2027-03-05T14:00')
  one.addDuties([{text: '주간 계획', due: '2027-03-05', repeat: 'weekly', alarm: '16:00'}])
  const [{id}] = one.duties()
  one.keepDuty({id, done: true})
  one.keepDuty({id: one.duties()[1].id}) // 바꾼 것이 없다
  // 16시가 끝낸 채로 지났으면 되돌려도 울리지 않는다
  t.mock.timers.setTime(new Date('2027-03-05T19:00').getTime())
  one.keepDuty({id, done: false})
  assert.deepEqual([one.duties().length, one.duties()[0].repeat, one.ringing().length], [1, 'weekly', 0])
  // 다음 것을 지운 사이에 앞의 것을 되돌리고, 지운 것도 되돌린다
  one.keepDuty({id, done: true})
  const next = one.duties()[1]
  one.dropDuty(next.id)
  one.keepDuty({id, done: false})
  one.backDuty(next)
  one.keepDuty({id, done: true})
  assert.deepEqual(
    one.duties().map(d => d.due),
    ['2027-03-05', '2027-03-12']
  )
})

test('알림은 정한 시각에 한 번만, 할 일의 글 없이 뜨고, 꺼져 있던 동안의 것은 하나로 모은다', t => {
  const one = school(t, '2027-03-05T14:59:50')
  const told = []
  class Notification {
    constructor(what) {
      told.push(what)
    }
    on() {}
    show() {}
  }
  const load = Module._load
  t.mock.method(Module, '_load', (name, ...rest) => (name === 'electron' ? {Notification} : load(name, ...rest)))
  const bell = require('../bell.cjs')
  one.addDuties([
    {text: '김민준 상담', due: '2027-03-05', alarm: '15:00'},
    {text: '알림 없는 일', due: '2027-03-05'},
    {text: '내일 일', due: '2027-03-06', alarm: '09:00'},
    {text: '모레 일', due: '2027-03-07', alarm: '09:00'}
  ])
  bell.start({works: {school: one}, show() {}})
  assert.equal(told.length, 0)
  t.mock.timers.tick(60_000)
  assert.equal(told.length, 1)
  assert.doesNotMatch(JSON.stringify(told), /민준|상담|꺼져/)
  // 사흘 꺼 두었다 켰다
  t.mock.timers.setTime(new Date('2027-03-08T08:30').getTime())
  told.length = 0
  bell.start({works: {school: one}, show() {}})
  assert.equal(told.length, 1)
  assert.match(told[0].title, /2개/)
  assert.match(told[0].body, /꺼져 있던 동안/)
  // 시각을 바꾸면 다시 알린다
  one.keepDuty({id: one.duties()[0].id, due: '2027-03-08', alarm: '08:31'})
  told.length = 0
  t.mock.timers.tick(90_000)
  assert.equal(told.length, 1)
})

// 교사가 사용법을 물으면 설명서에서 맞는 대목을 찾아 준다
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {look} = require('../manual.cjs')
const {ITEMS} = require('../change.cjs')

test('사용법은 차례를 주고, 낱말이 제목에 있는 대목을 앞에 둔다', () => {
  const list = look('')
  assert.ok(list.some(line => /시작하기/.test(line)))
  assert.ok(!list.some(line => /RPP|로드맵|README/.test(line)), '만드는 사람이 보는 글이 섞임')
  const [first] = look('계획 먼저')
  assert.match(first, /^## .*계획 먼저/)
  assert.ok(look('문서 저장').join('').length < 8000)
  for (const name of ['기억한 것', '다른 예 보기', '자료 넣기', '진행 방식'])
    assert.ok(look(name)[0].includes(name), `${name}이 첫 대목에 없음`)
  assert.match(look('쀍뚧')[0], /다른 낱말로/)
})
test('사용법은 읽기만 한다', async () => {
  assert.match(ITEMS.사용법.read(null, null, null, '학생 명단').join('\n'), /명단/)
  await assert.rejects(ITEMS.사용법.plan(), /바꿀 것이 없다/)
})
test('연습용 자료가 저장소에 들어 있다', () => {
  const [, name] = fs.readFileSync(path.join(__dirname, '../commands.cjs'), 'utf8').match(/'samples', '([^']+)'/)
  assert.equal(fs.readFileSync(path.join(__dirname, '../samples', name)).toString('latin1', 0, 2), 'PK')
})

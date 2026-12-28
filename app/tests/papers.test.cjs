// 원격 대화의 문서(dev/papers.cjs). 서버와 대화는 흉내 내고 일은 진짜로 둔다
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {execFileSync} = require('node:child_process')
delete process.env.SCHOOL_ENGINE_HOME
const {Works, document} = require('../work.cjs')
const {RESULTS, VERSIONS} = require('../document.cjs')
const {Papers, split} = require('../dev/papers.cjs')
const {Door} = require('../dev/door.cjs')
const python = path.join(
  __dirname,
  '../engine/.venv',
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'
)
test.after(() => document.rest())

const me = (n, text) => ({n, at: `때${n}`, who: 'me', text})
const said = (n, text) => ({n, at: `때${n}`, who: 'remote', text})
function setup(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'papers-')))
  const works = new Works(path.join(root, 'works'), {desk: path.join(root, 'desk'), command: '부르지-않는-헤르메스'})
  t.after(async () => {
    await works.guard.close()
    fs.rmSync(root, {recursive: true, force: true, maxRetries: 5})
  })
  const far = {} // 에이전트가 있는 컴퓨터의 파일
  const chat = {
    place: 'https://gate.test 이쪽',
    state: 'on',
    roots: {},
    notes: [],
    rootOf: view => chat.roots[view.key] || view.key,
    viewOf: session => (session === view.id ? view : undefined),
    note: (_, text) => chat.notes.push(text),
    file: async (where, to) => fs.writeFileSync(to, far[where])
  }
  const view = {
    place: chat.place,
    key: '대화1',
    id: '지금1',
    title: '현장학습',
    rows: [],
    running: false,
    gave: new Set()
  }
  const papers = new Papers(works, chat)
  const all = () =>
    [...works.works.values()]
      .filter(w => w.remote)
      .flatMap(w => w.documents.map(d => [d.name, d.versions.map(v => read(w, v))]))
  const read = (w, v) => fs.readFileSync(works.folder(w, VERSIONS, v.file), 'utf8')
  return {root, works, far, chat, view, papers, all}
}

test('답에 붙여 준 문서는 새 버전이 되고, 이미 본 답의 것은 다시 받지 않는다', async t => {
  const {works, far, chat, view, papers, all} = setup(t)
  await papers.settle(view)
  assert.equal(papers.find(view), undefined) // 문서가 없으면 일을 만들지 않는다
  far['/a/안내.hwp'] = '하나'
  view.rows = [me(1, '써 줘'), said(2, '여기 있습니다.\nMEDIA:/a/안내.hwp\nMEDIA:/a/그림.png')]
  await papers.settle(view)
  assert.deepEqual(all(), [['안내.hwp', ['하나']]])
  const work = papers.find(view)
  assert.deepEqual([work.title, work.protect, work.state], ['현장학습', false, 'done'])
  // 선생님이 고친 뒤, 말 없이 온 알림에 이어 답이 또 끝나도 앞의 답에 든 옛 문서로 덮지 않는다
  fs.writeFileSync(works.folder(work, RESULTS, '안내.hwp'), '선생님')
  view.rows.push(said(3, '덧붙입니다.'))
  await papers.settle(view)
  assert.deepEqual(all(), [['안내.hwp', ['하나', '선생님']]])
  // 다음 말에는 고친 것을 에이전트의 자리에 두고 알린다
  const packed = await papers.pack(view, '이어서')
  const mine = works.desk(work, RESULTS, '안내.hwp')
  assert.equal(fs.readFileSync(mine, 'utf8'), '선생님')
  assert.ok(packed.includes(`선생님이 고친 문서: ${mine}`))
  assert.deepEqual(split(packed), {text: '이어서', given: []})
  papers.told(view)
  assert.equal(await papers.pack(view, '또'), '또')
  // 이 PC의 폴더에서 고친 것
  fs.writeFileSync(mine, '에이전트')
  await papers.settle(view)
  assert.deepEqual(all(), [['안내.hwp', ['하나', '선생님', '에이전트']]])
  // 받지 못하면 까닭을 알리고, 함께 준 다른 문서는 넣는다
  far['/a/표.hwp'] = '표'
  view.rows.push(me(4, '또'), said(5, 'MEDIA:/a/없음.hwp\nMEDIA:/a/표.hwp'))
  await papers.settle(view)
  assert.match(chat.notes.join(), /"없음\.hwp" 문서를 받지 못해/)
  assert.deepEqual(all().at(-1), ['표.hwp', ['표']])
})

test('다시 연 대화의 지난 답은 저절로 받지 않고, 정리되어 번호가 바뀐 대화는 같은 일로 잇는다', async t => {
  const {far, chat, view, papers, all} = setup(t)
  far['/a/안내.hwp'] = '하나'
  view.gave = null
  view.rows = [me(1, '써 줘'), said(2, 'MEDIA:/a/안내.hwp')]
  await papers.settle(view)
  assert.deepEqual(all(), [])
  await papers.gather(view, ['/a/안내.hwp'])
  const work = papers.find(view)
  chat.roots.대화2 = '대화1'
  assert.equal(papers.find({...view, key: '대화2'}), work)
  assert.equal(papers.find({...view, key: '대화3'}), undefined)
  assert.equal(papers.find({...view, place: 'https://gate.test 저쪽'}), undefined)
})

test('넣은 자료는 사본의 자리로 알리고, 같은 파일은 다시 베끼지 않는다', async t => {
  const {root, works, view, papers} = setup(t)
  const file = path.join(root, '명단.hwp')
  fs.writeFileSync(file, '가')
  const at = said => said.match(/자료: (.*)/)[1]
  const first = await papers.pack(view, '봐 줘', [file])
  assert.deepEqual(split(first), {text: '봐 줘', given: ['명단.hwp']})
  assert.equal(fs.readFileSync(at(first), 'utf8'), '가')
  assert.equal(at(await papers.pack(view, '다시', [file])), at(first))
  fs.writeFileSync(file, '나')
  const next = at(await papers.pack(view, '바꿨어', [file]))
  assert.notEqual(next, at(first))
  assert.equal(fs.readFileSync(next, 'utf8'), '나')
  assert.equal(fs.readFileSync(at(first), 'utf8'), '가')
  // 폴더는 그 자리를 알린다
  assert.equal(at(await papers.pack(view, '폴더', [root])), root)
  // 아테나의 AI는 이 일에서 말하지 않는다
  assert.throws(() => works.say(papers.find(view).id, '해 줘'), /원격 에이전트/)
})

test('에이전트는 자기 대화의 폴더만 안다', async t => {
  const {root, works, view, papers} = setup(t)
  const door = new Door(works, path.join(root, 'athena'))
  door.papers = papers
  const told = await door.answer({ask: {do: 'work'}, talk: view.id})
  assert.ok(told.includes(works.desk(papers.find(view), RESULTS)))
  await assert.rejects(door.answer({ask: {do: 'work'}, talk: '남의 대화'}), /어느 대화인지/)
})

test('적용을 기다리는 문서가 있으면 새 문서를 거두지 않고 말도 보내지 않는다', async t => {
  const {works, far, chat, view, papers, all} = setup(t)
  far['/a/안내.hwp'] = '하나'
  await papers.gather(view, ['/a/안내.hwp'])
  const work = papers.find(view)
  works.confirming = () => true
  far['/a/안내.hwp'] = '둘'
  await papers.gather(view, ['/a/안내.hwp'])
  const [doc] = work.documents
  assert.equal(doc.pending.n, 2)
  far['/a/안내.hwp'] = '셋'
  await papers.gather(view, ['/a/안내.hwp'])
  assert.equal(doc.pending.n, 2)
  assert.match(chat.notes.join(), /적용을 기다리는/)
  await assert.rejects(papers.pack(view, '이어서'), /먼저 적용하거나 버려/)
  works.confirming = () => false
  works.accept(work.id, '안내.hwp')
  assert.deepEqual(all(), [['안내.hwp', ['하나', '둘']]])
  await papers.pack(view, '이어서')
  assert.deepEqual(all(), [['안내.hwp', ['하나', '둘', '셋']]])
})

test('문서를 거두는 동안은 그 일을 고치거나 되돌리지 못하고, 끝나면 풀린다', async t => {
  const {works, far, view, papers} = setup(t)
  far['/a/안내.hwp'] = '하나'
  await papers.gather(view, ['/a/안내.hwp'])
  far['/a/안내.hwp'] = '둘'
  await papers.gather(view, ['/a/안내.hwp'])
  const work = papers.find(view)
  const collect = works._collect.bind(works)
  let tried
  works._collect = async (...given) => {
    tried = works.restore(work.id, '안내.hwp', 1).catch(error => error.message)
    await tried
    return collect(...given)
  }
  await papers.gather(view)
  assert.match(await tried, /끝나면 되돌려/)
  assert.equal(works.running.size, 0)
  await works.restore(work.id, '안내.hwp', 1)
  assert.equal(work.documents[0].versions.length, 3)
})

test('받는 사이 다른 에이전트로 바꾸면 그쪽 파일을 이 일에 넣지 않는다', async t => {
  const {far, chat, view, papers, all} = setup(t)
  far['/a/하나.hwp'] = far['/a/con.hwp'] = far['/a/둘.hwp'] = '글'
  await papers.gather(view, ['/a/하나.hwp', '/a/con.hwp'])
  assert.deepEqual(
    all()
      .map(([name]) => name)
      .sort(),
    ['con_.hwp', '하나.hwp']
  )
  const going = papers.gather(view, ['/a/둘.hwp'])
  chat.place = '저쪽'
  await going
  assert.equal(all().length, 2)
  assert.match(chat.notes.join(), /그새 다른 서버나 에이전트/)
})

test('세특 초안은 통째로 받지 않고, 다른 엑셀은 그대로 받는다', async t => {
  const {root, far, view, papers} = setup(t)
  const sheet = (name, rows) => {
    const file = path.join(root, name)
    const code =
      'import sys, json; from openpyxl import Workbook; b=Workbook(); [b.active.append(r) for r in json.loads(sys.argv[2])]; b.save(sys.argv[1])'
    execFileSync(python, ['-X', 'utf8', '-c', code, file, JSON.stringify(rows)])
    far[`/a/${name}`] = fs.readFileSync(file)
  }
  sheet('세특.xlsx', [
    ['학번', '이름', '세특', '근거 수준', '근거', '검토할 점'],
    ['20101', '김가상', '발표를 잘함.', '충분', '발표를 잘함', '']
  ])
  sheet('예산.xlsx', [
    ['항목', '금액'],
    ['버스', 100]
  ])
  const to = path.join(root, '받음.xlsx')
  // 한 번 세특이던 문서는 머리글을 바꿔 다시 만들어도 통째로 받지 않는다
  await papers.gather(view, ['/a/세특.xlsx'])
  far['/a/옛/세특.xlsx'] = far['/a/예산.xlsx']
  await assert.rejects(papers.save(view, '/a/옛/세특.xlsx', to), /통째로 받지 않습니다/)
  await assert.rejects(papers.save(view, '/a/세특.xlsx', to), /통째로 받지 않습니다/)
  assert.ok(!fs.existsSync(to))
  await papers.save(view, '/a/예산.xlsx', to)
  assert.deepEqual(fs.readFileSync(to), far['/a/예산.xlsx'])
})

test('받은 문서는 폴더에 있던 것을 거둔 뒤에 놓아, 앞의 것이 버전으로 남는다', async t => {
  const {works, far, view, papers, all} = setup(t)
  far['/a/안내.hwp'] = '하나'
  await papers.gather(view, ['/a/안내.hwp'])
  fs.writeFileSync(works.desk(papers.find(view), RESULTS, '안내.hwp'), '고치던 것')
  await papers.gather(view, ['/a/안내.hwp'])
  assert.deepEqual(all(), [['안내.hwp', ['하나', '고치던 것', '하나']]])
})

test('바꿀 내용을 버린 뒤 에이전트가 다시 저장한 것은 그 문서의 다음 버전이다', async t => {
  const {works, far, view, papers, all} = setup(t)
  far['/a/안내.hwp'] = '하나'
  await papers.gather(view, ['/a/안내.hwp'])
  const work = papers.find(view)
  works.confirming = () => true
  far['/a/안내.hwp'] = '둘'
  await papers.gather(view, ['/a/안내.hwp'])
  works.confirming = () => false
  fs.writeFileSync(works.desk(work, RESULTS, '안내.hwp'), '셋')
  works.reject(work.id, '안내.hwp')
  await papers.gather(view)
  assert.deepEqual(all(), [['안내.hwp', ['하나', '셋']]])
})

test('다음 말이 이미 적혀 있어도 앞 답의 문서를 받고, 일하는 중이거나 다른 에이전트로 바꾼 뒤에는 거두지 않는다', async t => {
  const {far, chat, view, papers, all} = setup(t)
  far['/a/하나.hwp'] = far['/a/둘.hwp'] = '글'
  view.rows = [me(1, '해 줘'), said(2, '네')]
  await papers.settle(view)
  view.rows.push(me(3, '또'), said(4, 'MEDIA:/a/하나.hwp'), me(5, '다음'))
  view.running = true
  await papers.settle(view)
  assert.deepEqual(all(), [])
  view.running = false
  chat.place = '저쪽'
  await papers.settle(view)
  assert.deepEqual(all(), [])
  chat.place = view.place
  await papers.settle(view)
  assert.deepEqual(
    all().map(([name]) => name),
    ['하나.hwp']
  )
})

test('고친 문서는 서버가 말을 받을 때까지 다시 알리고, 바뀐 사본은 다시 놓는다', async t => {
  const {root, works, far, view, papers} = setup(t)
  far['/a/안내.hwp'] = '하나'
  await papers.gather(view, ['/a/안내.hwp'])
  far['/a/안내.hwp'] = '둘'
  await papers.gather(view, ['/a/안내.hwp'])
  const work = papers.find(view)
  await works.restore(work.id, '안내.hwp', 1)
  assert.match(await papers.pack(view, '이어서'), /선생님이 고친 문서/)
  assert.match(await papers.pack(view, '이어서'), /선생님이 고친 문서/)
  works.untold() // 창을 열 때 띄우지 못한 경고를 꺼내는 것과 섞이지 않는다
  assert.match(await papers.pack(view, '이어서'), /선생님이 고친 문서/)
  papers.told(view)
  assert.equal(await papers.pack(view, '이어서'), '이어서')
  const file = path.join(root, '명단.hwp')
  fs.writeFileSync(file, '가')
  const at = text => text.match(/자료: (.*)/)[1]
  const first = at(await papers.pack(view, '봐 줘', [file]))
  fs.writeFileSync(first, '에이전트가 바꿈')
  const next = at(await papers.pack(view, '다시', [file]))
  assert.equal(fs.readFileSync(next, 'utf8'), '가')
  assert.equal(fs.readFileSync(first, 'utf8'), '에이전트가 바꿈')
})

test('적용을 기다리느라 미룬 문서는 대화를 떠났다 와도 이어 받고, 폴더의 것이 기다리게 되면 받은 것을 미룬다', async t => {
  const {works, far, view, papers, all} = setup(t)
  far['/a/안내.hwp'] = '하나'
  await papers.gather(view, ['/a/안내.hwp'])
  const work = papers.find(view)
  works.confirming = () => true
  fs.writeFileSync(works.desk(work, RESULTS, '안내.hwp'), '고치던 것')
  far['/a/안내.hwp'] = '둘'
  await papers.gather(view, ['/a/안내.hwp'])
  far['/a/표.hwp'] = '표'
  await papers.gather(view, ['/a/표.hwp'])
  works.confirming = () => false
  works.accept(work.id, '안내.hwp')
  await papers.pack({place: view.place, key: view.key, rows: [], title: ''}, '이어서')
  assert.deepEqual(Object.fromEntries(all()), {'안내.hwp': ['하나', '고치던 것', '둘'], '표.hwp': ['표']})
  assert.deepEqual(work.remote.late, [])
})

test('바꿀 내용을 버린 뒤 답에 붙여 준 것도 다음 버전이 된다', async t => {
  const {works, far, view, papers, all} = setup(t)
  far['/a/안내.hwp'] = '하나'
  await papers.gather(view, ['/a/안내.hwp'])
  works.confirming = () => true
  far['/a/안내.hwp'] = '둘'
  await papers.gather(view, ['/a/안내.hwp'])
  works.confirming = () => false
  works.reject(papers.find(view).id, '안내.hwp')
  far['/a/안내.hwp'] = '셋'
  await papers.gather(view, ['/a/안내.hwp'])
  assert.deepEqual(all(), [['안내.hwp', ['하나', '셋']]])
})

test('새 대화의 첫 답이 준 문서는 다음 말이 이미 적혀 있어도 받고, 하던 중에 연 대화의 지난 답은 다시 받지 않는다', async t => {
  const {far, view, papers, all} = setup(t)
  far['/a/하나.hwp'] = far['/a/둘.hwp'] = '글'
  view.rows = [me(1, '해 줘'), said(2, 'MEDIA:/a/하나.hwp'), me(3, '다음')]
  await papers.settle(view)
  assert.equal(all().length, 1)
  const other = {...view, gave: null, seen: undefined, running: true, rows: [me(4, '또'), said(5, 'MEDIA:/a/하나.hwp')]}
  await papers.settle(other)
  other.running = false
  other.rows.push(said(6, 'MEDIA:/a/둘.hwp'))
  await papers.settle(other)
  assert.deepEqual(
    all().map(([name, versions]) => [name, versions.length]),
    [
      ['하나.hwp', 1],
      ['둘.hwp', 1]
    ]
  )
})

test('버린 뒤 선생님이 고친 문서 위에는 올리지 않고, 끊겨서 못 받은 것은 다음에 받는다', async t => {
  const {works, far, chat, view, papers, all} = setup(t)
  far['/a/안내.hwp'] = '하나'
  await papers.gather(view, ['/a/안내.hwp'])
  const work = papers.find(view)
  works.confirming = () => true
  far['/a/안내.hwp'] = '둘'
  await papers.gather(view, ['/a/안내.hwp'])
  works.confirming = () => false
  works.reject(work.id, '안내.hwp')
  fs.writeFileSync(works.folder(work, RESULTS, '안내.hwp'), '선생님')
  far['/a/안내.hwp'] = '셋'
  await papers.gather(view, ['/a/안내.hwp'])
  assert.deepEqual(Object.fromEntries(all()), {'안내.hwp': ['하나', '선생님'], '안내 (아테나 1).hwp': ['셋']})
  chat.state = 'again'
  await papers.gather(view, ['/a/표.hwp'])
  assert.deepEqual(work.remote.late, ['/a/표.hwp'])
  chat.state = 'on'
  far['/a/표.hwp'] = '표'
  await papers.gather(view)
  assert.deepEqual(all().at(-1), ['표.hwp', ['표']])
  assert.deepEqual(work.remote.late, [])
})

// 개발자 모드의 대화(dev/chat.cjs)와 켜고 끄기(dev.cjs). 서버와 연결은 흉내 낸다. 진짜 서버로는 remote.mjs
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {Chat, rowsOf} = require('../dev/chat.cjs')
const {Dev, KEPT} = require('../dev.cjs')

const row = (id, role, content, more = {}) => ({id, role, content, timestamp: 1800000000 + id, ...more})
const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms))
// kept: 서버에 적힌 말, answers: 부름의 답
function pair({canonical = true, kept = [], answers = {}} = {}) {
  const calls = []
  let client
  class Client {
    constructor() {
      client = this
    }
    onAny(f) {
      this.hear = f
    }
    onRequest(f) {
      this.asked = f
    }
    onState(f) {
      this.state = f
    }
    async connect() {
      this.hear({type: 'gateway.ready', payload: {session_authority: canonical}})
    }
    close() {}
    async request(method, params) {
      calls.push([method, params])
      const answer = answers[method]
      return typeof answer === 'function'
        ? answer(params)
        : (answer ?? {session_id: 's1', stored_session_id: 's1', running: false, prompts: []})
    }
  }
  const gate = {
    door: async () => 'ws://x',
    read: async url =>
      url.startsWith('/api/sessions/') ? {messages: kept, pagination: {has_more: false}} : {sessions: [], total: 0}
  }
  return {chat: new Chat(gate, Client), calls, kept, client: () => client}
}

test('서버의 기록에서 숨긴 것은 빼고, 도구의 답과 생각과 알림은 함께 준다', () => {
  const call = (id, name, args) => ({id, function: {name, arguments: JSON.stringify(args)}})
  const long = '[끝났다\n' + '긴 줄 '.repeat(100) + ']'
  const rows = rowsOf([
    row(1, 'user', '안녕', {display_metadata: '{"submission_id":"a"}'}),
    row(2, 'assistant', '', {tool_calls: [call('t1', 'terminal', {command: 'dir'})], reasoning: '먼저 본다'}),
    row(3, 'tool', '{"output":"가.hwpx"}', {tool_call_id: 't1'}),
    row(4, 'assistant', '다 했습니다', {
      tool_calls: JSON.stringify([call('t2', 'tool_call', {calls: [{name: 'web_search', arguments: {query: '날씨'}}]})])
    }),
    row(5, 'user', '속말', {display_kind: 'hidden'}),
    row(6, 'user', long, {display_kind: 'internal_notification'}),
    row(7, 'assistant', '답하지 못했다', {display_kind: 'failed_turn', display_metadata: {error: '한도'}}),
    row(8, 'user', '스킬 전체 글', {display_content: '/회의'}),
    row(9, 'user', '이 그림 봐\n\n[Image attached at: /tmp/a b.png]\n[screenshot]\n\n--- Attached Context ---\n긴 글')
  ])
  assert.deepEqual(
    rows.map(r => [r.who, r.text, r.subs?.[0], r.tools, r.think]),
    [
      ['me', '안녕', 'a', undefined, undefined],
      ['remote', '', undefined, [{name: 'terminal', about: 'dir', result: '가.hwpx'}], '먼저 본다'],
      ['remote', '다 했습니다', undefined, [{name: 'web_search', about: '날씨'}], ''],
      ['note', '뒤에서 하던 일의 알림', undefined, undefined, undefined],
      ['note', '답하지 못했다 한도', undefined, undefined, undefined],
      ['me', '/회의', undefined, undefined, undefined],
      ['me', '이 그림 봐', undefined, undefined, undefined]
    ]
  )
  assert.equal(rows[3].more, long)
  assert.deepEqual(rows.at(-1).files, ['/tmp/a b.png'])
})

test('도구를 부른 줄과 답이 쪽 경계에서 갈려도 앞의 말을 부르면 붙는다', async () => {
  const {chat} = pair()
  await chat.join('remote')
  const pages = [
    [row(3, 'tool', '답', {tool_call_id: 't', tool_name: 'terminal'}), row(4, 'assistant', '끝')],
    [row(1, 'user', '가'), row(2, 'assistant', '', {tool_calls: [{id: 't', function: {name: 'terminal'}}]})]
  ]
  chat.gate.read = async url => {
    const older = url.includes('before_cursor')
    return {messages: pages[older ? 1 : 0], pagination: {has_more: !older, next_cursor: older ? null : 'c'}}
  }
  await chat.open('s1')
  assert.equal(chat.shown().rows.length, 2)
  await chat.older()
  const {rows, more, kept} = chat.shown()
  assert.deepEqual([rows.map(r => r.n), rows[1].tools[0].result, more, kept], [[1, 2, 4], '답', null, undefined])
  chat.leave()
})

test('메인 대화는 제목으로 찾아 목록과 따로 준다. 제목으로 찾을 줄 모르는 서버의 다른 대화는 메인이 아니다', async () => {
  let sessions = [{id: 'x', title: '다른 대화'}]
  const {chat, calls} = pair({answers: {'session.list': () => ({sessions})}})
  await chat.join('remote')
  assert.equal((await chat.list()).main, null)
  sessions = [{id: 'old', resolved_id: 'now', root_title: 'Bot Chat', title: ''}]
  const {main} = await chat.list()
  assert.deepEqual([main.key, main.title], ['now', '메인 대화'])
  assert.deepEqual(calls.find(([m]) => m === 'session.list')[1], {
    profile: 'remote',
    title: 'Bot Chat',
    limit: 200,
    include_hidden: true
  })
  chat.leave()
})

test('기록에 남지 않는 알림은 그 답 뒤에 끼우고, 하는 동안의 진행을 보인다', async () => {
  const kept = [row(1, 'user', '가'), row(2, 'assistant', '나')]
  const {chat, client} = pair({kept})
  await chat.join('remote')
  await chat.open('s1')
  const hear = (type, payload) => client().hear({type, session_id: 's1', payload})
  hear('message.start', {user_text: '다'})
  hear('reasoning.delta', {text: '생'})
  hear('reasoning.delta', {text: '각'})
  hear('tool.start', {tool_id: 't', name: 'terminal', context: 'dir'})
  hear('tool.complete', {tool_id: 't', result: {output: '가.hwpx'}})
  hear('todo.updated', {todos: [{content: '표', status: 'in_progress'}]})
  hear('status.update', {kind: 'compacting', text: '...'})
  hear('background.complete', {text: '뒤의 답'})
  const {live, doing, todos} = chat.shown()
  assert.deepEqual([live[0].think, live[1].result, live[2].more, todos.length], ['생각', '가.hwpx', '뒤의 답', 1])
  assert.match(doing, /정리/)
  kept.push(row(3, 'user', '다'), row(4, 'assistant', '라'))
  hear('message.complete', {text: '라'})
  await tick(5)
  hear('review.summary', {text: '기억했다'})
  assert.deepEqual(
    chat.shown().rows.map(r => r.more || r.text),
    ['가', '나', '다', '라', '뒤의 답', '기억했다']
  )
  assert.deepEqual([chat.shown().live, chat.shown().doing], [[], ''])
  chat.leave()
})

test('보내는 도중에 다른 대화를 열어도 말은 처음의 대화로 간다', async () => {
  for (const [text, from] of [
    ['첫 말', null],
    ['/plan 회의', 's1']
  ]) {
    let go
    const wait = new Promise(resolve => (go = resolve))
    const answers = {
      'session.resume': ({session_id: id}) => ({session_id: id, running: false, prompts: []}),
      'session.create': () => wait.then(() => ({session_id: 's1', stored_session_id: 's1'})),
      'slash.exec': () => wait.then(() => ({type: 'send', message: '계획 세워'}))
    }
    const {chat, calls} = pair({answers})
    await chat.join('remote')
    if (from) await chat.open(from)
    const sending = chat.send(chat.view.n, text)
    await tick()
    await chat.open('s2')
    go()
    await sending
    const [method, params] = calls.at(-1)
    assert.deepEqual([method, params.session_id], ['prompt.submit', 's1'])
    assert.equal(calls.find(c => c[0] === 'slash.exec')?.[1].profile, from ? 'remote' : undefined)
    assert.equal(chat.shown().key, 's2')
    chat.leave()
  }
})

test('답하는 중에 다른 대화를 보고 와도 글이 빠지거나 두 번 보이지 않는다', async () => {
  const kept = [row(1, 'user', '가')]
  let running = false
  const {chat, client} = pair({
    kept,
    answers: {'session.resume': ({session_id: id}) => ({session_id: id, running: running && id === 's1', prompts: []})}
  })
  const hear = (type, payload) => client().hear({type, session_id: 's1', payload})
  await chat.join('remote')
  await chat.open('s1')
  running = true
  hear('message.start', {user_text: '나'})
  hear('message.delta', {text: '먼저 '})
  await chat.open('s2')
  hear('message.delta', {text: '봅니다'})
  hear('tool.start', {name: 'terminal', tool_id: 't1'})
  assert.deepEqual([chat.shown().busy, chat.shown().live], [['s1'], []])
  // 서버는 도구를 돌리기 전에 여기까지를 적어 둔다
  kept.push(
    row(2, 'user', '나'),
    row(3, 'assistant', '먼저 봅니다', {tool_calls: [{id: 't1', function: {name: 'terminal'}}]})
  )
  await chat.open('s1')
  assert.deepEqual([chat.shown().now?.text, chat.shown().rows.length], ['나', 1])
  assert.deepEqual(
    chat.shown().live.map(b => b.text || b.tool),
    ['먼저 봅니다', 'terminal']
  )
  running = false
  hear('message.complete', {text: '먼저 봅니다'})
  await tick(5)
  assert.deepEqual([chat.shown().rows.length, chat.shown().live.length, chat.shown().busy.length], [3, 0, 0])
  chat.leave()
})

test('되돌린 말은 다시 보내지 않고, 저장하지 못한 답과 끝나자마자 온 알림은 그 답 뒤에 남는다', async () => {
  const kept = [row(1, 'user', '가')]
  const {chat, calls, client} = pair({
    kept,
    answers: {'slash.exec': {type: 'prefill', message: '옛말', notice: '되돌림'}}
  })
  await chat.join('remote')
  await chat.open('s1')
  await chat.send(chat.view.n, '/undo')
  assert.equal(calls.at(-1)[0], 'slash.exec')
  assert.equal(chat.shown().rows.at(-1).more, '되돌림\n\n옛말')
  const hear = (type, payload) => client().hear({type, session_id: 's1', payload})
  hear('message.start', {user_text: '나'})
  kept.push(row(2, 'user', '나'))
  hear('message.complete', {text: '잃을 뻔한 답', unsaved: 'disk'})
  hear('review.summary', {text: '기억했다'})
  await tick(5)
  assert.deepEqual(
    chat.shown().rows.map(r => r.more || r.text),
    ['가', '되돌림\n\n옛말', '나', '기억했다', '잃을 뻔한 답']
  )
  chat.leave()
})

test('빗금 명령의 답은 알림으로 보이고, 에이전트에게 할 말이 되면 그 말을 보낸다', async () => {
  const {chat, calls} = pair({
    answers: {
      'slash.exec': ({command}) => (command === 'status' ? {output: '좋음'} : {type: 'send', message: '계획 세워'})
    }
  })
  await chat.join('remote')
  await chat.open('s1')
  await chat.send(chat.view.n, '/status')
  assert.deepEqual([chat.shown().rows[0].text, chat.shown().rows[0].more], ['/status', '좋음'])
  assert.equal(calls.at(-1)[0], 'slash.exec')
  await chat.send(chat.view.n, '/plan 회의')
  assert.equal(calls.at(-1)[1].text, '계획 세워')
  await chat.send(chat.view.n, '/Users/a/b.hwpx 봐 줘') // 경로는 명령이 아니다
  assert.match(calls.at(-1)[1].text, /^\/Users/)
  chat.leave()
})

test('보낸 말은 한 번만 보이고, 끝나면 서버의 기록으로 바뀐다', async () => {
  const {chat, calls, kept, client} = pair()
  await chat.join('remote')
  await chat.send(chat.view.n, '안녕')
  assert.deepEqual(
    calls.map(c => c[0]),
    ['session.create', 'prompt.submit']
  )
  const sub = calls[1][1].submission_id
  assert.ok(sub)
  const hear = (type, payload, session_id = 's1') => client().hear({type, session_id, payload, execution_generation: 3})
  hear('message.start', {user_submission_id: sub, user_text: '안녕'})
  hear('message.delta', {text: '반', segment: 0})
  hear('message.delta', {text: '갑', segment: 0})
  hear('message.delta', {text: '남의 말'}, 's2') // 다른 대화의 것
  assert.deepEqual(
    [chat.shown().now.text, chat.shown().live.map(b => b.text), chat.shown().running],
    ['안녕', ['반갑'], true]
  )
  kept.push(row(1, 'user', '안녕', {display_metadata: {submission_id: sub}}), row(2, 'assistant', '반갑습니다'))
  hear('message.complete', {text: '반갑습니다', status: 'complete'})
  await tick(5)
  const {rows, now, live, running} = chat.shown()
  assert.deepEqual([rows.length, now, live, running], [2, null, [], false])
  await chat.stop()
  assert.equal(calls.at(-1)[1].execution_generation, 3)
  chat.leave()
})

test('갔는지 모르는 말은 다시 보내지 않고, 서버의 기록에서 찾으면 지운다', async () => {
  for (const arrived of [false, true]) {
    const answers = {
      'prompt.submit': () => {
        throw new Error('gateway disconnected')
      }
    }
    const {chat, calls, kept, client} = pair({answers})
    await chat.join('remote')
    await chat.send(chat.view.n, '중요한 말', ['/표.xlsx'])
    assert.equal(chat.shown().doubt.sought, false)
    await assert.rejects(chat.send(chat.view.n, '다음 말'), /먼저 정해/)
    if (arrived) kept.push(row(1, 'user', '중요한 말', {display_metadata: {submission_id: chat.shown().doubt.sub}}))
    client().state('closed')
    assert.equal(chat.state, 'again')
    await chat.again()
    assert.equal(calls.filter(c => c[0] === 'prompt.submit').length, 1)
    if (arrived) assert.equal(chat.shown().doubt, null)
    else assert.deepEqual(chat.settle(), {text: '중요한 말', files: ['/표.xlsx']})
    chat.leave()
  }
})

test('서버가 분명히 거절한 말은 까닭을 알린다', async () => {
  const {chat} = pair({
    answers: {
      'prompt.submit': () => {
        throw Object.assign(new Error('session busy'), {code: 4009})
      }
    }
  })
  await chat.join('remote')
  await assert.rejects(chat.send(chat.view.n, '안녕'), /받지 않았습니다.*session busy/)
  assert.equal(chat.shown().doubt, null)
  chat.leave()
})

test('새 방식의 허락과 물음은 온 차례의 번호로 답한다', async () => {
  const {chat, calls, client} = pair()
  await chat.join('remote')
  await chat.open('s1')
  const ask = {prompt_id: 'p', execution_generation: 7, command: 'dir', choices: ['once', 'deny']}
  client().hear({type: 'approval.request', session_id: 's1', payload: ask})
  await assert.rejects(chat.answer('p', 'always'), /고를 수 없는/)
  await chat.answer('p', 'deny')
  assert.deepEqual(calls.at(-1), [
    'approval.respond',
    {session_id: 's1', profile: 'remote', execution_generation: 7, prompt_id: 'p', choice: 'deny'}
  ])
  client().hear({
    type: 'clarify.request',
    session_id: 's1',
    payload: {prompt_id: 'q', question: '언제', multi_select: true, choices: ['가', '나']}
  })
  await chat.answer('q', ['가', '나'])
  assert.equal(calls.at(-1)[1].answer, '["가","나"]')
  // 데스크톱에서 먼저 답했다
  client().hear({type: 'clarify.request', session_id: 's1', payload: {prompt_id: 'r', question: '어디'}})
  client().hear({type: 'clarify.settled', session_id: 's1', payload: {prompt_id: 'r'}})
  assert.deepEqual(chat.shown().asks, [])
  chat.leave()
})

test('옛 방식의 물음은 모두 답한 뒤 한 번에 돌려주고, 보이지 않는 대화의 물음에는 답하지 않는다', async () => {
  const {chat, client} = pair({canonical: false})
  await chat.join('remote')
  await chat.open('s1')
  const got = []
  const ask = (session_id, method, params) =>
    client().asked({
      id: 'r1',
      method,
      params: {session_id, ...params},
      respond: a => void got.push(a),
      fail: () => got.push('fail'),
      decline: () => got.push('넘김')
    })
  const questions = [
    {qid: '1', question: '언제'},
    {qid: '2', question: '어디'}
  ]
  ask('s9', 'clarify', {questions})
  assert.deepEqual(got, []) // 넘긴다고 답해도 아테나뿐이면 거절로 끝난다
  ask('s1', 'clarify', {questions})
  const [one, two] = chat.shown().asks
  await chat.answer(one.id, '내일')
  assert.deepEqual(got, [])
  await chat.answer(two.id, '교실')
  assert.deepEqual(got, [{answers: {1: '내일', 2: '교실'}}])
  chat.leave()
})

test('번호를 모르는 옛 서버에는 받기 전 거절일 때만 번호 없이 다시 보낸다', async () => {
  let n = 0
  const {chat, calls} = pair({
    canonical: false,
    answers: {
      'prompt.submit': params => {
        n++
        if (params.submission_id) throw Object.assign(new Error('unknown field: submission_id'), {code: 4000})
        return {}
      }
    }
  })
  await chat.join('remote')
  await chat.send(chat.view.n, '안녕')
  assert.equal(n, 2)
  assert.equal('profile' in calls.at(-1)[1], false)
  chat.leave()
})

test('보던 대화가 바뀌었거나 열지 못했으면 다른 대화로 보내지 않는다', async () => {
  const answers = {
    'session.resume': () => {
      throw Object.assign(new Error('gone'), {code: 4004})
    }
  }
  const {chat, calls} = pair({answers})
  await chat.join('remote')
  await assert.rejects(chat.open('s1'))
  await assert.rejects(chat.send(chat.view.n, '이어서'), /열지 못해/)
  const {n} = chat.shown()
  await chat.join('other')
  await assert.rejects(chat.send(n, '이어서'), /다른 대화로 바뀌어/)
  assert.equal(calls.filter(c => c[0] !== 'session.resume').length, 0)
  chat.leave()
})

test('갔는지 모르는 말은 다른 대화를 보고 와도 남고, 서버의 목록에 없는 새 대화도 찾아갈 수 있다', async () => {
  const {chat, kept} = pair({
    canonical: false,
    kept: [row(1, 'user', '계속')],
    answers: {
      'prompt.submit': () => {
        throw Object.assign(new Error('unconfirmed'), {code: 4090, data: {reason: 'SESSION_OWNER_UNCONFIRMED'}})
      }
    }
  })
  await chat.join('remote')
  await chat.send(chat.view.n, '계속')
  await chat.open('s2')
  assert.equal(chat.shown().doubt, null)
  const [{key, title}] = (await chat.list()).lost
  assert.deepEqual([key, title], ['s1', '계속'])
  chat.profile = 'other' // 다른 에이전트의 목록에는 섞이지 않는다
  assert.deepEqual((await chat.list()).lost, [])
  chat.profile = 'remote'
  await chat.open(key)
  // 번호가 없는 같은 말이 있어도 이 말이라고 단정하지 않는다
  assert.deepEqual([chat.shown().doubt.text, chat.shown().doubt.sought], ['계속', true])
  kept.push(row(2, 'user', '계속', {display_metadata: {submission_id: chat.shown().doubt.sub}}))
  await chat.open(key)
  assert.equal(chat.shown().doubt, null)
  assert.deepEqual((await chat.list()).lost, [])
  chat.leave()
})

test('한 번에 처리한 여러 말은 기록과 기다리는 줄에서 모두 찾는다', async () => {
  assert.deepEqual(
    rowsOf([row(1, 'user', '가\n나', {display_metadata: {submission_id: 'a', submission_ids: ['a', 'b']}})])[0].subs,
    ['a', 'b']
  )
  const {chat, client} = pair({
    canonical: false,
    answers: {'prompt.submit': ({text}) => ({status: text === '보탬' ? 'steered' : 'queued'})}
  })
  await chat.join('remote')
  for (const text of ['가', '나', '보탬']) await chat.send(chat.view.n, text)
  const hear = (type, payload) => client().hear({type, session_id: 's1', payload})
  hear('message.start', {user_text: '가\n나'})
  assert.deepEqual(
    chat.shown().waits.map(w => w.text),
    ['보탬']
  )
  hear('message.complete', {text: '네'})
  assert.deepEqual(chat.shown().waits, [])
  await tick(5)
  chat.leave()
})

test('예약 여러 개를 골라 허락하는 물음은 여기서 허락하지 못한다', async () => {
  const {chat, client} = pair()
  await chat.join('remote')
  await chat.open('s1')
  const payload = {prompt_id: 'p', description: '예약 둘', choices: ['once', 'deny'], jobs: [{index: 1}, {index: 2}]}
  client().hear({type: 'approval.request', session_id: 's1', payload})
  assert.match(chat.shown().asks[0].about, /데스크톱/)
  await assert.rejects(chat.answer('p', 'once'), /고를 수 없는/)
  chat.leave()
})

test('게이트웨이가 준비되기 전에 닫히면 연결되었다고 하지 않는다', async () => {
  const {chat, client} = pair()
  const joining = chat.join('remote')
  client().connect = async () => setTimeout(() => client().state('closed'))
  await joining
  assert.deepEqual([chat.state, /답하지 않습니다/.test(chat.why)], ['again', true])
  chat.leave()
})

test('개발자 모드가 꺼져 있으면 문도 통로도 열리지 않는다', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-'))
  const door = {open: async () => door.did.push('open'), shut: () => door.did.push('shut'), did: []}
  const dev = new Dev({works: {}, home, win: () => null, tell: () => {}, door})
  await dev.start()
  assert.deepEqual(door.did, [])
  assert.equal(fs.existsSync(path.join(home, KEPT)), false)
  const {dev: state, devTurn: _, ...rest} = dev.commands()
  assert.deepEqual(state(), {on: false})
  for (const [name, run] of Object.entries(rest))
    await assert.rejects(async () => run({url: 'https://x.test'}), /꺼져 있습니다/, name)
  fs.rmSync(home, {recursive: true})
})

// 이 PC에서 일하기. 진짜 bash로 돌린다. 윈도에서는 Git Bash
function hands(allowed) {
  const {Device} = require('../dev/device.cjs')
  const device = new Device({
    id: 'this-pc-1',
    version: '1',
    shell: {bash: '', get: async () => false},
    allowed: () => allowed.now,
    ask: async () => {
      allowed.asked = (allowed.asked || 0) + 1
      return (allowed.now = allowed.say)
    }
  })
  const ask = (name, params, session = 's1', agent = '에이전트') =>
    new Promise(resolve =>
      device.answer(agent, {
        method: `device.${name}`,
        params: {device_id: 'this-pc-1', session_id: session, ...params},
        respond: resolve,
        fail: code => resolve(code)
      })
    )
  return {device, ask}
}
test('이 PC는 처음 한 번만 묻고, 허락받은 대화의 표로만 명령을 돌린다', async () => {
  const allowed = {say: true}
  const {device, ask} = hands(allowed)
  assert.equal(await ask('authorize', {device_id: 'other-pc'}), 4404)
  const {grant, scope} = await ask('authorize')
  assert.equal(scope, 'session')
  await ask('authorize', {}, 's2')
  assert.equal(allowed.asked, 1)
  const exec = (command, more, ...who) =>
    ask('exec', {exec_id: command, grant, command, timeout_s: 30, ...more}, ...who)
  assert.deepEqual(await exec('cat; echo 끝 >&2; exit 3', {stdin: '한글\n'}), {
    output: '한글\n끝\n',
    exit_code: 3,
    truncated: false
  })
  assert.equal(await exec('echo 1', {}, 's2'), 4403)
  assert.equal(await exec('echo 1', {}, 's1', '다른 이'), 4403)
  assert.equal(await exec('echo 1', {grant: 'x'}), 4403)
  assert.equal((await exec('pwd', {cwd: '/없는 곳'})).exit_code, 126)
  process.env.HERMES_X = process.env.MY_TOKEN = '비밀'
  assert.equal((await exec('echo "[$HERMES_X$MY_TOKEN]"')).output, '[]\n')
  const long = await exec('yes 가나 | head -c 1500000')
  assert.equal(long.truncated, true)
  assert.match(long.output.slice(0, 10), /^[가나\n]+$/)
  assert.ok(Buffer.byteLength(long.output) <= 1 << 20)
  // 뒤에 띄워 둔 일은 기다리지 않는다
  const from = Date.now()
  assert.equal((await exec('sleep 20 & echo 띄움')).output, '띄움\n')
  assert.ok(Date.now() - from < 10000)
  // 막으면 준 표도 못 쓴다
  allowed.now = false
  device.drop()
  assert.equal(device.tell('에이전트'), null)
  assert.equal(await exec('echo 1'), 4403)
  assert.deepEqual(await ask('authorize'), {denied: true, reason: 'off'})
})
test('명령을 멈추면 딸린 프로그램까지 끝난다', async () => {
  const {ask} = hands({now: true})
  const {grant} = await ask('authorize')
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hands-')), 'beat')
  const command = `(while true; do date +%s%N > '${file.replaceAll('\\', '/')}'; sleep 0.2; done) | cat`
  for (const how of ['그만', '시간']) {
    const done = ask('exec', {exec_id: how, grant, command, timeout_s: how === '시간' ? 2 : 60})
    while (!fs.existsSync(file)) await tick(50)
    if (how === '그만') {
      assert.deepEqual(await ask('cancel', {exec_id: how}, 's2'), {cancelled: false})
      assert.deepEqual(await ask('cancel', {exec_id: how}), {cancelled: true})
    }
    const {exit_code: code} = await done
    assert.equal(code, how === '그만' ? 130 : 124)
    await tick(1500)
    const last = fs.readFileSync(file, 'utf8')
    await tick(1500)
    assert.equal(fs.readFileSync(file, 'utf8'), last, `${how}: 아직 돈다`)
    fs.rmSync(file)
  }
})
test('부모가 먼저 끝난 프로그램도 멈춘다', async () => {
  const {ask} = hands({now: true})
  const {grant} = await ask('authorize')
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hands-')), 'a').replaceAll('\\', '/')
  const command = `( (echo > '${file}.ready'; sleep 4; echo > '${file}') & ); sleep 30`
  const done = ask('exec', {exec_id: 'a', grant, command, timeout_s: 60})
  while (!fs.existsSync(`${file}.ready`)) await tick(50)
  await ask('cancel', {exec_id: 'a'})
  await done
  await tick(5500)
  assert.equal(fs.existsSync(file), false)
})
test('다시 켠 뒤 대화를 열기 전에 꺼도 그 에이전트의 허락이 꺼진다', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-'))
  const url = 'https://x.test'
  const kept = {on: true, way: 'remote', url, profile: 'remote', hands: {[`${url} remote`]: true}}
  fs.writeFileSync(path.join(home, KEPT), JSON.stringify(kept))
  const dev = new Dev({works: {}, home, win: () => null, tell: () => {}, crypt: {}, door: {}})
  dev.chat = {place: `${url} `, allow() {}, device: {drop() {}}} // 아직 붙지 않았다
  assert.equal(dev.state().hands, true)
  assert.equal(dev.commands().devHands({on: false}).hands, false)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, KEPT))).hands, {[`${url} remote`]: false})
  fs.rmSync(home, {recursive: true})
})
test('이 PC를 쓰려 하면 어느 대화에서 왔든 화면에 한 번 묻고, 답을 기다린 것에 모두 답한다', async () => {
  const {chat, client} = pair()
  const {device} = hands({})
  device.ask = (_, id) => chat.consent(id)
  device.allowed = () => device.yes
  chat.device = device
  await chat.join('remote')
  const got = []
  const come = (session, profile = 'remote') =>
    client().asked({
      id: `r-${session}`,
      method: 'device.authorize',
      params: {device_id: 'this-pc-1', session_id: session, profile},
      respond: answer => got.push(answer),
      fail: code => got.push(code)
    })
  come('s7', 'other')
  assert.deepEqual(got.splice(0), [4403])
  // 멈추어 거두어진 물음은 접힌다
  come('s6')
  client().hear({type: 'request.cancel', session_id: 's6', payload: {id: 'r-s6'}})
  assert.deepEqual(chat.shown().asks, [])
  await tick()
  assert.equal(got.splice(0)[0].denied, true)
  come('s8')
  come('s9')
  assert.deepEqual(chat.shown().asks, [{id: 'device', kind: 'device'}])
  device.yes = true
  chat.allow(true)
  await tick(5)
  assert.equal(got.filter(a => a.grant).length, 2)
  assert.deepEqual(chat.shown().asks, [])
})

const INFO = {model: 'a', provider: 'x', reasoning_effort: 'medium'}
test('고른 모델과 깊이는 그 대화에만 바꾸고, 판 번호가 어긋나면 서버가 준 번호로 다시 한다', async () => {
  let rev = 3
  const {chat, calls, client} = pair({
    answers: {
      'session.resume': {session_id: 's1', running: false, prompts: [], execution_generation: 1, info: INFO},
      'session.mutate': p => {
        if (p.expected_revision !== rev)
          throw Object.assign(new Error('revision_conflict'), {
            code: 4001,
            data: {reason: 'revision_conflict', revision: rev, execution_generation: 2}
          })
        rev++
        if (p.payload.model === '비싼' && !p.payload.confirm)
          return {status: 'confirmation_required', confirm_required: true, confirm: 'tok', confirm_message: '비쌉니다'}
        return {operation: p.operation, status: p.payload.effort === 'high' ? 'deferred' : 'applied'}
      }
    }
  })
  await chat.join('a')
  await chat.open('s1')
  const {n} = chat.view
  assert.deepEqual(chat.shown().brain, {model: 'a', provider: 'x', effort: 'medium'})
  await chat.pick(n, {model: 'b', provider: 'x'})
  const sent = () => calls.filter(([m]) => m === 'session.mutate').map(([, p]) => p)
  assert.equal(sent().length, 2)
  assert.deepEqual(sent()[1].payload, {model: 'b', provider: 'x'})
  assert.deepEqual([sent()[1].expected_revision, sent()[1].expected_generation], [3, 2])
  const hear = (type, payload) => client().hear({type, session_id: 's1', payload})
  hear('session.info', {running: true}) // 짧은 소식은 모델을 지우지 않는다
  hear('session.info', {...INFO, model: 'b'})
  assert.equal(chat.shown().brain.model, 'b')
  await chat.pick(n, {effort: 'high'})
  assert.deepEqual(chat.shown().next, {effort: 'high'})
  hear('session.info', {...INFO, model: 'b', reasoning_effort: 'high'})
  assert.deepEqual(chat.shown().next, {})
  // 비싼 모델은 묻고, 허락한 표와 함께 다시 보낸다
  await chat.pick(n, {model: '비싼', provider: 'x'})
  const [ask] = chat.shown().asks
  assert.deepEqual({...ask, id: ''}, {id: '', kind: 'model', text: '비싼', about: '비쌉니다'})
  await chat.pick(n, {model: '비싼', provider: 'y'})
  await assert.rejects(chat.answer(ask.id, true), /지난 물음/) // 새 물음을 앞 물음의 단추로 허락하지 않는다
  await chat.pick(n, {model: '비싼', provider: 'x'})
  await chat.answer(chat.shown().asks[0].id, true)
  assert.deepEqual(sent().at(-1).payload, {model: '비싼', provider: 'x', confirm: 'tok'})
  assert.equal(chat.shown().asks.length, 0)
  // 미뤄 둔 것이 막히면 알린다
  await chat.pick(n, {effort: 'high'})
  hear('session.updated', {operation: 'reasoning', status: 'refused', reason: 'x'})
  assert.deepEqual(chat.shown().next, {})
  assert.match(chat.shown().live.at(-1).text, /바꾸지 못했습니다/)
  await assert.rejects(chat.pick(n + 1, {effort: 'low'}), /다른 대화/)
  assert.equal(
    calls.some(([m, p]) => m === 'config.set' || p.scope === 'global'),
    false
  )
})

test('앞의 말을 지운 뒤에 고친 말을 보내고, 지우지 못하면 보내지 않는다', async () => {
  let no = false
  const {chat, calls, client} = pair({
    kept: [row(1, 'user', '가'), row(2, 'assistant', '나')],
    answers: {
      'session.mutate': p => {
        if (no) throw Object.assign(new Error('target is gone'), {code: 4001})
        return {revision: 2, operation: p.operation, branched_session_id: 's9'}
      }
    }
  })
  const names = () => calls.map(([m, p]) => p?.operation || m).filter(m => !/sessions|list|tree/.test(m))
  await chat.join('a')
  await chat.open('s1')
  let {n} = chat.view
  assert.equal(chat.shown().edits, true)
  await chat.send(n, '다', [], null, {n: 1, end: 2})
  assert.deepEqual(names().slice(-2), ['rewind', 'prompt.submit'])
  assert.deepEqual(calls.findLast(([, p]) => p?.operation === 'rewind')[1].payload, {target_message_id: 1})
  await chat.open('s1')
  n = chat.view.n
  no = true
  await assert.rejects(chat.send(n, '라', [], null, {n: 1, end: 2}), /지우지 못해/)
  assert.equal(names().at(-1), 'rewind')
  no = false
  client().hear({type: 'session.info', session_id: 's1', payload: {running: true}})
  await assert.rejects(chat.send(n, '마', [], null, {n: 1, end: 2}), /일하는 중/)
  await assert.rejects(chat.archive('s1'), /일하는 중/)
  // 목록의 다른 대화를 고쳐도 보던 대화는 그대로다
  await chat.move('s2', 'p1')
  assert.deepEqual(calls.at(-1)[1].payload, {project_membership: {state: 'assigned', project_id: 'p1'}})
  await chat.move('s2')
  assert.deepEqual(calls.at(-1)[1].payload, {project_membership: {state: 'detached'}})
  await chat.archive('s2')
  assert.equal(chat.view.key, 's1')
  await chat.branch(n, 2)
  assert.equal(calls.findLast(([, p]) => p?.operation === 'branch')[1].payload.through_message_id, 2)
  assert.equal(calls.findLast(([m]) => m === 'session.resume')[1].session_id, 's9')
})

test('그새 말이 더해졌으면 지우지 않고, 지운 뒤 보내기에 실패하면 지운 것을 화면이 안다', async () => {
  let conflict = false
  let refuse = false
  const {chat, calls, kept} = pair({
    kept: [row(1, 'user', '가'), row(2, 'assistant', '나'), row(3, 'user', '다'), row(4, 'assistant', '라')],
    answers: {
      'session.mutate': () => {
        if (!conflict) return {revision: 9}
        conflict = false
        kept.push(row(5, 'user', '다른 곳에서 한 말'))
        throw Object.assign(new Error('conflict'), {code: 4001, data: {reason: 'revision_conflict', revision: 8}})
      },
      'prompt.submit': () => {
        if (refuse) throw Object.assign(new Error('no'), {code: 4009})
        return {}
      }
    }
  })
  const names = () => calls.map(([m]) => m).filter(m => /mutate|submit/.test(m))
  await chat.join('a')
  await chat.open('s1')
  const {n} = chat.view
  conflict = true
  await assert.rejects(chat.send(n, '고침', [], null, {n: 3, end: 4}), {end: 5, message: /새 말이 더해져/})
  assert.deepEqual(names(), ['session.mutate']) // 다시 지우지도 보내지도 않는다
  assert.equal(chat.shown().rows.at(-1).text, '다른 곳에서 한 말')
  // 고치기 시작한 뒤에 다시 이어 기록을 새로 읽었어도 지우지 않는다
  await assert.rejects(chat.send(n, '고침', [], null, {n: 3, end: 4}), {end: 5, message: /새 말이 더해져/})
  assert.equal(names().length, 1)
  // 지운 뒤에 보내지 못한 것은 표가 난다
  refuse = true
  await assert.rejects(chat.send(n, '고침', [], null, {n: 3, end: 5}), {cut: true})
  assert.deepEqual(
    chat.shown().rows.map(r => r.n),
    [1, 2]
  )
})

test('보내는 중이거나 기다리는 말이 있으면 보관하지 않고, 갈라 여는 사이 옮겼으면 그 대화를 둔다', async () => {
  const waits = {}
  const slow = name => () => new Promise(resolve => (waits[name] = resolve))
  const {chat, calls} = pair({answers: {'prompt.submit': slow('submit'), 'session.mutate': slow('mutate')}})
  await chat.join('a')
  await chat.open('s1')
  const {n} = chat.view
  const sent = chat.send(n, '안녕')
  await tick()
  await assert.rejects(chat.archive('s1'), /일하는 중/)
  waits.submit({})
  await sent
  chat.view.waits = []
  const gone = chat.archive('s1')
  await tick()
  await assert.rejects(chat.send(n, '더'), /보관하는 중/)
  waits.mutate({revision: 1})
  await gone
  await chat.open('s2')
  const split = chat.branch(chat.view.n, 2)
  await tick()
  await chat.open('s3')
  waits.mutate({revision: 1, branched_session_id: 's9'})
  await split
  assert.equal(
    calls.some(([m, p]) => m === 'session.resume' && p.session_id === 's9'),
    false
  )
})

test('옛 방식은 이 대화만 바꾸라고 적어 보내고, 새 대화는 고른 것으로 만든다', async () => {
  const {chat, calls, client} = pair({
    canonical: false,
    answers: {
      'config.set': {deferred: true},
      'model.options': {
        providers: [
          {
            slug: 'x',
            name: '엑스',
            models: ['b', '막힘'],
            unavailable_models: ['막힘'],
            capabilities: {b: {reasoning: false}}
          },
          {slug: 'y', name: '안 됨', models: ['c'], authenticated: false}
        ]
      }
    }
  })
  await chat.join('a')
  assert.deepEqual(await chat.models(), [{id: 'x', name: '엑스', models: [{id: 'b', efforts: []}]}])
  await chat.pick(chat.view.n, {effort: 'low'})
  await chat.pick(chat.view.n, {model: 'b', provider: 'x'})
  await chat.send(chat.view.n, '안녕')
  const made = calls.find(([m]) => m === 'session.create')[1]
  assert.deepEqual([made.model, made.provider, made.reasoning_effort], ['b', 'x', undefined]) // b는 깊이를 받지 않는다
  await chat.pick(chat.view.n, {model: 'c', provider: 'y'})
  assert.equal(calls.at(-1)[1].value, 'c --provider y --session')
  assert.deepEqual(chat.shown().next, {model: 'c', provider: 'y'})
  client().hear({type: 'session.info', session_id: 's1', payload: {model: 'c', provider: 'y'}})
  assert.deepEqual([chat.shown().next, chat.shown().brain.model], [{}, 'c'])
})

test('대화를 만들거나 다시 잇거나 모델을 바꾸는 동안 고르고 보낸 것은 차례를 지킨다', async () => {
  const waits = {}
  const slow = (name, got) => () => new Promise(resolve => (waits[name] = () => resolve(got)))
  const {chat, calls, client} = pair({
    answers: {
      'session.create': slow('create', {session_id: 's1', stored_session_id: 's1', info: INFO}),
      'session.mutate': slow('mutate', {revision: 7, status: 'applied'}),
      'session.resume': slow('resume', {session_id: 's2', running: false, prompts: [], info: INFO})
    }
  })
  await chat.join('a')
  const {n} = chat.view
  const names = () => calls.map(([m]) => m).filter(m => /create|mutate|submit|resume/.test(m))
  const first = chat.send(n, '처음')
  const picked = chat.pick(n, {model: 'b', provider: 'x'})
  await tick()
  assert.deepEqual(names(), ['session.create'])
  waits.create()
  await first
  await tick()
  waits.mutate()
  await picked
  assert.deepEqual(names().sort(), ['prompt.submit', 'session.create', 'session.mutate'])
  // 고르고 바로 보내면 바꾼 뒤에 나간다
  const again = chat.pick(n, {effort: 'high'})
  const second = chat.send(n, '다음')
  await tick()
  assert.equal(calls.at(-1)[0], 'session.mutate')
  assert.equal(calls.at(-1)[1].expected_revision, 7)
  waits.mutate()
  await Promise.all([again, second])
  assert.equal(calls.at(-1)[0], 'prompt.submit')
  // 다시 붙은 뒤에는 새 번호로 바꾼다
  client().state('closed')
  const back = chat.again()
  await tick()
  const third = chat.pick(n, {effort: 'low'})
  await tick()
  assert.equal(calls.at(-1)[0], 'session.resume')
  waits.resume()
  await back
  await tick()
  assert.equal(calls.at(-1)[1].session_id, 's2')
  waits.mutate()
  await third
})

test('헤르메스의 프로젝트에 든 대화는 프로젝트로 묶고, 다른 대화의 목록에서는 뺀다', async () => {
  const {chat, calls} = pair({
    answers: {
      'projects.tree': {
        projects: [
          {
            id: '__no_project__',
            label: 'Home',
            isNoProject: true,
            sessionCount: 1,
            sessionIds: ['d'],
            previewSessions: []
          },
          {
            id: 'p1',
            label: '체험학습',
            sessionCount: 2,
            sessionIds: ['a', 'b'],
            previewSessions: [
              {id: 'a', title: null, preview: '버스 알아봐 줘', last_active: 1800000000, source: 'telegram'}
            ]
          },
          {id: 'p2', label: '빈 것', sessionCount: 0, sessionIds: [], previewSessions: []}
        ]
      },
      'session.list': {sessions: []}
    }
  })
  chat.gate.read = async () => ({sessions: ['a', 'd', 'b'].map(id => ({id, title: id})), total: 5})
  await chat.join('x')
  const got = await chat.list()
  assert.equal(calls.find(([m]) => m === 'projects.tree')[1].preview_limit, 2000) // 찾기가 모두 본다
  assert.deepEqual(got.projects, [
    {
      id: 'p1',
      name: '체험학습',
      count: 2,
      rows: [{key: 'a', title: '버스 알아봐 줘', at: new Date(1800000000000).toISOString(), from: '텔레그램'}]
    }
  ])
  assert.deepEqual(
    got.rows.map(row => row.key),
    ['d']
  )
  assert.equal(got.next, 3) // 걸러 낸 것까지 센 자리부터 이어 읽는다
  // 다음 쪽을 받는 사이 묶음이 바뀌면 새것을 따른다
  const more = chat.list(3)
  chat.projects = []
  assert.deepEqual([(await more).next, (await more).projects, chat.projects], [0, [], []])
})

test('프로젝트를 모르는 서버에서는 대화를 묶지 않고 모두 보인다', async () => {
  const {chat} = pair({
    answers: {
      'projects.tree': () => {
        throw new Error('unknown method')
      },
      'session.list': {sessions: []}
    }
  })
  chat.gate.read = async () => ({sessions: [{id: 'a', title: '가'}], total: 1})
  await chat.join('x')
  const {projects, rows, next} = await chat.list()
  assert.deepEqual([projects, rows.length, next], [[], 1, 0])
})

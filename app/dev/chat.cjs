// 개발자 모드의 대화. 고른 에이전트의 세션을 읽고, 헤르메스 데스크톱의 연결 코드(gateway/client.cjs)로 이어서 말한다.
// 화면(screen/remote.mjs)은 view를 그리기만 한다. 끝난 말은 늘 서버의 기록을 다시 읽어 보이고, 여기에는 적어 두지 않는다.
const {EventEmitter} = require('node:events')
const {randomUUID} = require('node:crypto')
const {WorkError} = require('../document.cjs')
const {JsonRpcGatewayClient} = require('./gateway/client.cjs')
const {split} = require('./papers.cjs')

const PAGE = 80
const MOST = 2000 // 서버가 프로젝트로 묶는 대화의 수
const LONG = 1_800_000 // 데스크톱과 같다. 옛 방식의 서버는 말을 받은 뒤 늦게 답할 수 있다
const MAIN = 'Bot Chat' // 에이전트마다 하나인 메인 대화의 제목. 헤르메스가 숨김으로 두어 목록에는 나오지 않는다
const LOOK = 4000 // 도구의 답과 알림을 화면에 넘기는 길이
const STOPPED = '여기서 멈췄습니다.'
const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent']
const AGAIN = [1000, 2000, 5000, 10000, 30000]
const NAMES = {
  telegram: '텔레그램',
  discord: '디스코드',
  slack: '슬랙',
  whatsapp: '왓츠앱',
  cli: '터미널',
  tui: '터미널',
  api: 'API',
  api_server: 'API',
  webhook: '웹훅'
}

const titled = title => (title === MAIN ? '메인 대화' : title)
const parsed = value => {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}
const textOf = content =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map(p => (typeof p === 'string' ? p : (p?.text ?? (/image/.test(p?.type) ? '[그림]' : '')))).join('\n')
      : ''
const cut = text => (text.length > LOOK ? `${text.slice(0, LOOK)}\n(뒤는 줄였습니다)` : text)
const oneLine = text =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
// 도구에 준 것 가운데 사람이 알아볼 한 가지
const about = args => {
  const given = parsed(args) || {}
  return oneLine(
    ['command', 'path', 'query', 'url', 'question', 'pattern', 'goal', 'name']
      .map(k => given[k])
      .find(v => typeof v === 'string')
  )
}
// 부른 도구. tool_call은 다른 도구를 대신 부르는 껍데기라 속에 든 도구를 보인다
function toolsOf(name, args) {
  const given = parsed(args) || {}
  const inner = name === 'tool_call' ? (parsed(given.calls) ?? (given.name ? given : null)) : null
  return inner
    ? [inner].flat().map(call => ({name: call?.name || name, about: about(call?.arguments)}))
    : [{name: name || '', about: about(args)}]
}
// 도구가 돌려준 것. 명령처럼 {output}으로 싸인 것은 풀어 보인다
function resultOf(content, short) {
  const text = textOf(content)
  const given = parsed(text)
  const said =
    (typeof given?.output === 'string' && given.output) || (typeof given?.error === 'string' && given.error) || text
  return cut(said) + (short && said.length <= LOOK ? '\n(뒤는 줄였습니다)' : '')
}
const NOTICES = {
  model_switch: '모델을 바꿨습니다.',
  personality_switch: '성격을 바꿨습니다.',
  auto_continue: '끊긴 일을 이어서 합니다.',
  internal_notification: '뒤에서 하던 일의 알림',
  async_delegation_complete: '맡긴 일이 끝났습니다.',
  process_complete: '뒤에서 돌던 명령이 끝났습니다.'
}
// 알림 한 줄. 전체 글(more)은 눌러서 편다
function noteOf(kind, title, body) {
  const text = oneLine(title || NOTICES[kind] || body)
  return {who: 'note', text, more: body.trim() && body.trim() !== text ? cut(body.trim()) : ''}
}
// 데스크톱과 아테나가 말에 덧붙여 저장한 것을 떼고, 붙인 그림은 파일로 따로 준다
function meOf(said) {
  const files = []
  const {text: bare, given, spots} = split(said)
  const text = bare
    .replace(/(^|\n)--- (Attached Context|Context Warnings) ---\s*\n[^]*$/, '')
    .replace(
      /^\[Image attached(?: at)?: ([^\n]+)\]$|@image:(?:"([^"\n]+)"|'([^'\n]+)'|`([^`\n]+)`|(\S+))/gm,
      (_, ...paths) => {
        files.push(paths.slice(0, 5).find(Boolean))
        return ''
      }
    )
    .replace(/^\[screenshot\]$/gm, files.length ? '' : '[그림]')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return {text, files, given, spots}
}
// 서버의 기록을 화면의 줄로. who: me 선생님, remote, note 앱이나 서버가 남긴 알림
function rowsOf(messages) {
  const rows = []
  const calls = new Map() // 도구를 부른 번호: 그 번호의 도구들
  for (const m of messages) {
    const meta = parsed(m.display_metadata) || {}
    if (m.display_kind === 'hidden' || meta.model_only === true) continue
    const said = textOf(m.display_content ?? m.content)
    const at = m.timestamp ? new Date(m.timestamp * 1000).toISOString() : ''
    const n = m.id ?? m.row_id
    if (m.role === 'tool') {
      const all = calls.get(m.tool_call_id)
      if (all) all.at(-1).result = resultOf(m.content, m.content_truncated)
      // 부른 줄이 앞 쪽에 있어 아직 읽지 않았다
      else
        rows.push({
          n,
          at,
          who: 'remote',
          text: '',
          tools: [{name: m.tool_name || '', about: '', result: resultOf(m.content)}]
        })
    } else if (m.role === 'user') {
      const notice = meta.presentation
        ? meta.presentation === 'notice'
        : Boolean(m.display_kind) && m.display_kind !== 'steer'
      const row = notice ? noteOf(m.display_kind, meta.display_text, said) : {who: 'me', ...meOf(said)}
      if (row.text || row.files?.length)
        rows.push({n, at, ...row, subs: meta.submission_ids || [].concat(meta.submission_id ?? [])})
    } else if (m.role === 'assistant' && m.display_kind) {
      const row = noteOf(m.display_kind, '', [said.trim(), oneLine(meta.error)].filter(Boolean).join('\n'))
      if (row.text) rows.push({n, at, ...row})
    } else if (m.role === 'assistant') {
      const tools = []
      for (const call of parsed(m.tool_calls) || []) {
        const all = toolsOf(call.function?.name, call.function?.arguments)
        calls.set(call.id, all)
        tools.push(...all)
      }
      const aside = []
        .concat(m.display_commentary ?? [])
        .filter(part => typeof part === 'string' && !said.includes(part))
      const text = [...aside, said].filter(part => part.trim()).join('\n\n')
      const think = cut(textOf(m.display_reasoning ?? (m.reasoning || m.reasoning_content)).trim())
      if (text || tools.length || think || meta.interrupted)
        rows.push({n, at, who: 'remote', text, tools, think, stopped: meta.interrupted === true})
    }
  }
  return rows
}
const shape = value => (typeof value === 'string' || Array.isArray(value) ? value : JSON.stringify(value ?? ''))
let views = 0
// 서버의 세션을 목록의 한 줄로
const lineOf = s => ({
  key: s.id,
  title: s.title || oneLine(s.preview) || '제목 없음',
  at: new Date((s.last_activity_at || s.last_active || s.started_at || 0) * 1000).toISOString(),
  from: NAMES[s.source] || ''
})
const blank = (key, place) => ({
  place, // 이 대화가 있는 서버와 에이전트
  n: ++views, // 화면이 보던 대화에 보내는지 견주는 번호
  key, // 저장된 세션의 번호. 새 대화면 null
  id: null, // 지금 이 연결에서 부르는 번호
  title: '',
  kept: [], // 서버가 준 기록 그대로
  rows: [],
  more: null,
  now: null, // 지금 하고 있는 말 {text, sub}
  live: [], // 쓰고 있는 답 [{text}, {think} 또는 {tool, about, id, done, failed, result}]
  heard: [], // 서버의 기록에는 남지 않는 알림. after: 그때 마지막이던 기록의 번호. 다른 대화를 열면 사라진다
  doing: '', // 지금 하는 것 한 마디
  todos: [],
  running: false,
  waits: [], // 차례를 기다리는 말
  asks: [],
  brain: null, // 이 대화의 {model, provider, effort}. 새 대화에서 고르지 않았으면 null
  line: Promise.resolve(), // 대화를 만들고 다시 잇고 모델을 바꾸는 것은 이 차례대로 한다. 말은 그 뒤에 보낸다
  next: {}, // 답하는 중에 골라 다음 말부터 쓸 것 {model, provider, effort}
  note: '',
  loading: Boolean(key),
  read: !key, // 서버의 기록을 읽었다. 새 대화는 읽을 것이 없다
  gave: key ? null : new Set() // 문서 칸에 넣을지 이미 본 파일(papers.cjs)
})

class Chat extends EventEmitter {
  // Client: 시험에서 바꿔 끼운다
  constructor(gate, Client = JsonRpcGatewayClient) {
    super()
    this.device = null // 이 PC에서 일하기(device.cjs). dev.cjs가 넣는다
    Object.assign(this, {gate, Client, state: 'off', why: '', profile: '', view: blank(null, ''), tries: 0})
    this.roots = new Map() // 정리되어 번호가 바뀐 대화의 번호: 뿌리의 번호
    this.parting = new Set() // 보관하는 중인 대화. 그사이 열어도 말을 보내지 않는다
    this.projects = [] // 마지막으로 받은 프로젝트
    this.targets = [] // 대화를 옮겨 넣을 수 있는 프로젝트. 폴더로 저절로 묶인 것은 아니다
    this.offers = [] // 마지막으로 받은 모델 목록
    this.away = new Map() // 답이 나오는 동안 떠나 둔 대화. 세션의 번호: view. 그 답을 계속 받아 둔다
    this.doubts = new Map() // 갔는지 모르는 말. 세션의 번호: {text, files, sub, sought, place}
  }
  // 이 프로필로 붙어 둔다. 끊기면 저절로 다시 붙는다
  join(profile) {
    this.leave()
    this.profile = profile
    this.main = null
    this.projects = []
    this.targets = []
    this.roots.clear()
    this.away.clear()
    this.view = blank(null, this.place)
    this.#show()
    const client = (this.client = new this.Client({
      requestTimeoutMs: 30000,
      connectTimeoutMs: 20000,
      workingSessionCount: () => this.#busy().length
    }))
    client.userDevice = () => this.device?.tell(this.place)
    client.onAny(event => this.client === client && this.#hear(event))
    client.onRequest(request => {
      if (this.client === client) this.#asked(request)
    })
    client.onState(state => {
      if (this.client !== client || !['closed', 'error'].includes(state)) return
      if (this.state === 'on') this.#lost()
      else this.ready?.(false)
    })
    return this.#dial()
  }
  leave() {
    clearTimeout(this.timer)
    const {client} = this
    this.client = null
    client?.close()
    this.device?.drop()
    this.allow(null)
    this.tries = 0
    this.#turn('off')
  }
  #turn(state, why = '') {
    Object.assign(this, {state, why})
    this.emit('state')
  }
  #lost() {
    this.allow(null)
    this.away.clear() // 끊긴 사이의 글이 빠진다. 다시 열 때 서버의 기록으로 보인다
    this.#turn('again')
    this.timer = setTimeout(() => this.#dial(), AGAIN[Math.min(this.tries++, AGAIN.length - 1)])
  }
  async #dial() {
    const {client} = this
    clearTimeout(this.timer)
    this.#turn(this.tries ? 'again' : 'joining')
    try {
      const url = await this.gate.door(this.profile)
      if (this.client !== client) return
      this.canonical = false
      const ready = new Promise(resolve => {
        this.ready = resolve
        setTimeout(resolve, 20000, false).unref?.()
      })
      await client.connect(url)
      const went = await ready
      if (this.client !== client) return
      if (!went) {
        client.close()
        throw new WorkError('서버에는 닿았지만 이 에이전트의 게이트웨이가 답하지 않습니다.')
      }
      this.tries = 0
      this.#turn('on')
      this.emit('list')
      if (this.view.key)
        await this.#inLine(this.view, () => this.#enter(this.view)).catch(error => this.#say(error.message))
    } catch (error) {
      if (this.client !== client) return
      if (error.name === 'Locked') return this.#turn('locked')
      this.#lost()
      this.why = error instanceof WorkError ? error.message : ''
      this.emit('state')
    }
  }
  // 기다리지 않고 지금 다시 붙는다
  again() {
    if (['again', 'locked'].includes(this.state)) return this.#dial()
  }
  // view: 이 일을 시작한 대화. 기다리는 사이 화면이 다른 대화로 옮겨 가도 바뀌지 않는다
  #params(view, more = {}) {
    return {session_id: view.id, ...(this.canonical && {profile: this.profile}), ...more}
  }

  // 이 서버의 이 에이전트
  get place() {
    return `${this.gate.base} ${this.profile}`
  }

  // 대화의 뿌리. 헤르메스가 긴 대화를 정리하면 번호가 바뀌지만 뿌리는 그대로다
  rootOf(view) {
    return this.roots.get(view.key) || view.key
  }
  #rooted(sessions) {
    for (const s of sessions)
      if (s._lineage_root_id && s._lineage_root_id !== s.id) this.roots.set(s.id, s._lineage_root_id)
  }
  // 뿌리로 연 대화. 정리된 뒤의 번호를 알면 그것으로 연다
  openRoot(root, title) {
    if (this.rootOf(this.view) === root) return
    return this.open([...this.roots].findLast(([, from]) => from === root)?.[0] || root, title)
  }
  // 이 앱이 붙어 있는 대화
  views() {
    return [this.view, ...this.away.values()]
  }
  // session: 지금 연결에서 부르는 번호나 저장된 번호
  viewOf(session) {
    return this.views().find(view => session && [view.id, view.key].includes(session))
  }

  // 이 에이전트의 메인 대화. 데스크톱처럼 제목으로 묻는다. 없으면 만들지 않는다
  async #main() {
    if (this.state !== 'on') return null
    const {sessions = []} = await this.client.request('session.list', {
      profile: this.profile,
      title: MAIN,
      limit: 200,
      include_hidden: true
    })
    // 제목으로 찾을 줄 모르는 서버는 그냥 목록을 준다
    const found = sessions.find(s => (s.root_title || s.title || '').trim() === MAIN)
    if (found?.resolved_id && found.resolved_id !== found.id) this.roots.set(found.resolved_id, found.id)
    return found && {key: found.resolved_id || found.id, title: titled(MAIN), at: '', from: ''}
  }
  // 헤르메스가 프로젝트로 묶어 둔 대화. 대화가 없는 프로젝트는 뺀다
  async #projects() {
    if (this.state !== 'on') return null
    const {projects = []} = await this.client.request(
      'projects.tree',
      {profile: this.profile, preview_limit: MOST}, // 찾기가 모두 보게 제목까지 다 받는다
      60000
    )
    for (const p of projects) this.#rooted(p.previewSessions || [])
    const targets = projects.filter(p => !p.isNoProject && !p.isAuto).map(p => ({id: p.id, name: p.label}))
    const got = projects
      .filter(p => !p.isNoProject && p.sessionCount)
      .map(p => ({
        id: p.id,
        name: p.label,
        count: p.sessionCount,
        keys: p.sessionIds || [],
        rows: (p.previewSessions || []).map(lineOf)
      }))
    return {got, targets}
  }
  // 세션 목록. 예약으로 저절로 돈 것은 뺀다(데스크톱의 최근 목록과 같다). 프로젝트에 든 대화는 projects에만 있다
  async list(offset = 0) {
    const query = new URLSearchParams({
      limit: 50,
      offset,
      min_messages: 1,
      archived: 'exclude',
      order: 'recent',
      exclude_sources: 'cron',
      profile: this.profile
    })
    const {place} = this
    const [{sessions = [], total = 0}, main, projects] = await Promise.all([
      this.gate.read(`/api/profiles/sessions?${query}`),
      this.#main().catch(error => console.error(error.message)),
      offset ? null : this.#projects().catch(error => console.error(error.message))
    ])
    if (place !== this.place) return this.list() // 받는 사이 다른 에이전트로 바꾸었다
    if (projects) Object.assign(this, {projects: projects.got, targets: projects.targets})
    this.#rooted(sessions)
    const inside = new Set(this.projects.flatMap(p => p.keys))
    if (main) this.main = main
    // 첫 말이 갔는지 모르는 새 대화는 서버의 목록에 없다. 글을 되찾게 따로 준다
    const lost = [...this.doubts]
      .filter(([key, doubt]) => doubt.place === place && !sessions.some(s => s.id === key))
      .map(([key, {text}]) => ({key, title: oneLine(text), at: '', from: '갔는지 모르는 말'}))
    const next = offset + sessions.length
    return {
      next: sessions.length && next < total ? next : 0, // 더 읽을 자리. 없으면 0
      lost,
      main: this.main || null,
      projects: this.projects.map(({keys, ...p}) => p),
      rows: sessions.filter(s => !inside.has(s.id)).map(lineOf)
    }
  }
  #page(key, cursor) {
    const query = new URLSearchParams({
      profile: this.profile,
      limit: PAGE,
      order: 'latest',
      include_compacted: true, // 헤르메스가 정리(압축)한 앞 대화도
      tool_preview_chars: LOOK,
      ...(cursor && {before_cursor: cursor})
    })
    return this.gate.read(`/api/sessions/${encodeURIComponent(key)}/messages?${query}`)
  }
  async #reload(view) {
    const {messages = [], pagination} = await this.#page(view.key)
    // 앞의 말을 더 불러 두었으면 그대로 두고, 겹치는 줄부터 바꾼다
    const got = new Set(messages.map(m => m.id))
    const old = pagination?.has_more
      ? view.kept.slice(
          0,
          Math.max(
            0,
            view.kept.findIndex(m => got.has(m.id))
          )
        )
      : []
    if (!old.length) view.more = pagination?.has_more ? pagination.next_cursor : null
    this.#fill(view, [...old, ...messages])
  }
  // 쪽을 이어 붙여 한 번에 읽는다. 도구를 부른 줄과 그 답이 다른 쪽에 있을 수 있다
  #fill(view, kept) {
    Object.assign(view, {kept, rows: rowsOf(kept), read: true})
  }
  // 새 대화. 서버의 세션은 첫 말을 보낼 때 만든다
  fresh() {
    this.#leave()
    this.view = blank(null, this.place)
    this.#show()
  }
  // 보던 대화를 떠난다. 일하는 중이면 돌아올 때 쓰던 답이 이어지게 남겨 둔다
  #leave() {
    const {view} = this
    if (view.id && (view.running || view.waits.length || view.sending) && this.state === 'on')
      this.away.set(view.key, view)
  }
  // 이 앱이 붙어 있는 대화 가운데 일하는 중인 것
  #busy() {
    return this.views()
      .filter(view => view.running && view.key)
      .map(view => view.key)
  }
  async open(key, title = '') {
    this.#leave()
    const view = (this.view = this.away.get(key) || blank(key, this.place))
    this.away.delete(key)
    view.title ||= title
    view.loading = true
    this.#show()
    try {
      if (this.state === 'on') await this.#enter(view, Boolean(view.id))
      else await this.#reload(view) // 붙어 있지 않아도 지난 대화는 읽는다
    } finally {
      view.loading = false
      this.#show()
    }
  }
  // 세션에 들어간다. 다시 붙은 뒤에도 부른다. 멈춰 있던 물음과 하던 일을 되찾는다
  async #enter(view, stay = false) {
    // 옛 방식은 답을 기다리는 물음을 이 부름의 답보다 먼저 다시 준다. 번호를 안 뒤에 붙인다
    const left = (this.left = [])
    const now = await this.client
      .request(
        'session.resume',
        {
          session_id: view.key,
          profile: this.profile,
          omit_messages: true, // 기록은 #reload가 나누어 읽는다
          ...(this.canonical && {source: 'desktop'})
        },
        60000
      )
      .finally(() => {
        if (this.left === left) this.left = null
      })
    if (this.view !== view) return
    view.id = now.session_id
    this.#know(view, now)
    view.title = titled(now.info?.title) || view.title
    view.asks = view.asks.filter(a => a.kind === 'model')
    // 떠나 있는 동안에도 받아 둔 답은 그대로 잇는다
    if (!stay || !view.running) {
      view.live = now.inflight?.assistant ? [{text: now.inflight.assistant}] : []
      view.now = null
      if (view.running && !view.live.length) view.doing = '일하는 중입니다. 앞부분은 답이 끝나면 보입니다.'
    }
    // 끊긴 사이에 다 끝났다
    if (!view.running && !now.pending) view.waits = []
    for (const prompt of now.prompts || []) this.#ask(prompt.kind, prompt)
    for (const request of left) this.#asked(request)
    // 하던 답을 받아 두었으면 끝날 때 읽는다. 서버는 도구를 쓸 때마다 적어 두어, 지금 읽으면 같은 글이 두 번 보인다
    if (!stay || !view.running || !view.read) await this.#reload(view)
    view.loading = false
    this.#seek(view)
    this.#show()
    this.emit('settled', view)
  }
  #know(view, {running, execution_generation: n, pending, info}) {
    if (info) this.#brain(view, info)
    if (typeof running === 'boolean') view.running = running
    if (Number.isInteger(n)) view.gen = n
    if (Array.isArray(pending)) {
      view.waits = pending.filter(p => p.status === 'queued').map(p => ({text: p.text || '', sub: p.input_id}))
      view.taken = pending.map(p => p.input_id)
    }
  }
  // 짧은 소식에는 모델이 없다
  #brain(view, {model, provider, reasoning_effort: effort}) {
    if (!model) return
    view.brain = {model, provider: provider || '', effort: effort ?? view.brain?.effort ?? ''}
    if (view.next.model === model && (!provider || view.next.provider === provider)) this.#undefer(view, 'model')
    if (view.next.effort === effort) this.#undefer(view, 'reasoning')
  }
  #inLine(view, job) {
    const done = view.line.then(job)
    view.line = done.catch(() => {})
    return done
  }
  // 미뤄 둔 것이 이루어졌거나 막혔다
  #undefer(view, what) {
    const {model, provider, effort} = view.next
    view.next = what === 'model' ? {...(effort && {effort})} : {...(model && {model, provider})}
  }
  // 이 대화에서 고를 수 있는 모델과 깊이. 서버가 연결해 둔 것뿐이다
  async models() {
    const {view} = this
    const {providers = []} = await this.client
      .request(
        'model.options',
        {profile: this.profile, explicit_only: true, ...(view.id && {session_id: view.id})},
        60000
      )
      .catch(error => {
        throw refused(error, '모델 목록을 받지 못했습니다.')
      })
    const depths = ({
      reasoning,
      reasoning_efforts: own,
      persistent_reasoning: lasting,
      can_disable_reasoning: off
    } = {}) =>
      reasoning === false
        ? []
        : EFFORTS.filter(e =>
            e === 'none' ? off !== false : e === 'persistent' ? lasting : !own?.length || own.includes(e)
          )
    this.offers = providers
      .filter(p => p.authenticated !== false)
      .map(p => ({
        id: p.slug,
        name: p.name,
        models: (p.models || [])
          .filter(id => !p.unavailable_models?.includes(id))
          .map(id => ({id, efforts: depths(p.capabilities?.[id])}))
      }))
      .filter(p => p.models.length)
    return this.offers
  }
  // 이 대화의 모델이나 깊이를 바꾼다. 에이전트의 기본 설정은 그대로다. 답하는 중이면 서버가 다음 말부터 쓴다
  // confirm: 비싼 모델처럼 서버가 되물은 것을 허락한 표
  async pick(n, want) {
    const {view} = this
    if (n !== view.n) throw new WorkError('그새 다른 대화로 바뀌어 모델을 바꾸지 않았습니다.')
    return this.#inLine(view, () => this.#pick(view, want))
  }
  async #pick(view, {model, provider, effort, confirm}) {
    if (this.state !== 'on' || view.loading || (view.key && !view.id))
      throw new WorkError('아직 연결되지 않아 바꾸지 않았습니다. 연결된 뒤에 다시 골라 주세요.')
    const want = model ? {model, provider} : {effort}
    // 새 대화는 첫 말을 보낼 때 이대로 만든다
    if (!view.id) {
      const {efforts} = this.offers.find(p => p.id === provider)?.models.find(m => m.id === model) || {}
      view.brain = {...view.brain, ...want}
      if (efforts && !efforts.includes(view.brain.effort)) delete view.brain.effort // 새 모델이 받지 않는 깊이
    } else {
      const got = await (
        this.canonical
          ? this.#mutate(view, model ? 'model' : 'reasoning', {...want, ...(confirm && {confirm})})
          : this.client.request(
              'config.set',
              this.#params(view, {
                ...(model
                  ? {key: 'model', value: `${model} --provider ${provider} --session`}
                  : {key: 'reasoning', value: effort}),
                ...(confirm && {confirm_expensive_model: true})
              }),
              60000
            )
      ).catch(error => {
        throw refused(error, model ? '모델을 바꾸지 못했습니다.' : '생각하는 깊이를 바꾸지 못했습니다.')
      })
      if (got.confirm_required) this.#doubtful(view, want, got)
      else if (got.deferred || got.status === 'deferred') view.next = {...view.next, ...want}
      else this.#undefer(view, model ? 'model' : 'reasoning') // 앞에 미뤄 둔 것을 대신한다
    }
    this.#show()
  }
  // 서버는 대화의 판 번호가 맞을 때만 고친다. 어긋나면 지금 번호를 알려 주니 그것으로 한 번 다시 한다
  // again: 그새 판이 바뀌어 거절되었을 때, 다시 하기 전에 볼 것
  async #mutate(view, operation, payload, again = () => {}) {
    const ask = () =>
      this.client.request(
        'session.mutate',
        this.#params(view, {
          request_id: randomUUID(),
          expected_revision: view.rev,
          expected_generation: view.gen ?? 0,
          operation,
          payload
        }),
        60000
      )
    view.rev ??= 0
    const kept = ({revision, execution_generation: gen}) => {
      if (Number.isInteger(revision)) view.rev = revision
      if (Number.isInteger(gen)) view.gen = gen
    }
    const got = await ask().catch(async error => {
      const {data = {}} = error
      if (!['revision_conflict', 'stale_generation'].includes(data.reason)) throw error
      kept(data)
      await again()
      return ask()
    })
    kept(got)
    return got
  }
  // 목록의 대화를 고친다. 열어 두지 않은 대화도 된다
  async #change(key, operation, payload, no) {
    const view = this.views().find(v => v.id && v.key === key) || {id: key}
    await this.#mutate(view, operation, payload).catch(error => {
      throw refused(error, no)
    })
    this.emit('list')
    return view
  }
  async rename(key, title) {
    const view = await this.#change(
      key,
      'rename',
      {title},
      '이름을 바꾸지 못했습니다. 보관한 것까지 같은 이름의 대화가 있으면 바꿀 수 없습니다.'
    )
    view.title = title
    this.#show()
  }
  // 목록에서만 치운다. 서버의 기록은 남고, 헤르메스 데스크톱의 보관함에서 꺼낸다
  async archive(key) {
    const view = this.views().find(v => v.key === key)
    if (view?.running || view?.sending || view?.waits.length)
      throw new WorkError('에이전트가 일하는 중입니다. 답이 끝난 뒤에 다시 해 주세요.')
    this.parting.add(key)
    try {
      await this.#change(key, 'archive', {archived: true}, '보관하지 못했습니다.')
    } finally {
      this.parting.delete(key)
    }
    if (this.view.key === key) this.fresh()
  }
  // project: 프로젝트의 번호. 없으면 프로젝트에서 뺀다
  move(key, project) {
    const project_membership = project ? {state: 'assigned', project_id: project} : {state: 'detached'}
    return this.#change(key, 'sidebar', {project_membership}, '옮기지 못했습니다.')
  }
  // 보고 있는 대화를 이 답까지 복사해 새 대화로 연다
  async branch(n, through) {
    const {view} = this
    if (n !== view.n || !view.id) throw new WorkError('그새 다른 대화로 바뀌었습니다.')
    const got = await this.#mutate(view, 'branch', {through_message_id: through}).catch(error => {
      throw refused(error, '새 대화로 복사하지 못했습니다.')
    })
    this.emit('list')
    if (view === this.view) return this.open(got.branched_session_id, '')
  }
  // 서버가 이 모델로 바꿔도 되는지 되물었다
  #doubtful(view, {model, provider}, {confirm, confirm_message: text}) {
    view.asks = view.asks.filter(ask => ask.kind !== 'model')
    view.asks.push({
      id: randomUUID(),
      kind: 'model',
      text: model,
      about: text || '',
      want: {model, provider, confirm: confirm || true}
    })
  }
  // 갔는지 모르던 말을 서버의 기록에서 찾는다
  #seek(view) {
    const doubt = this.doubts.get(view.key)
    if (!doubt) return
    const got = view.taken?.includes(doubt.sub) || view.rows.some(row => row.subs?.includes(doubt.sub))
    if (got) this.doubts.delete(view.key)
    else doubt.sought = true
  }
  async older() {
    const {view} = this
    if (!view.more || view.fetching) return
    view.fetching = true
    const {messages = [], pagination} = await this.#page(view.key, view.more).finally(() => (view.fetching = false))
    this.#fill(view, [...messages, ...view.kept])
    view.more = pagination?.has_more ? pagination.next_cursor : null
    this.#show()
  }

  // 에이전트가 있는 컴퓨터의 파일. 그림은 글자(data:)로, to를 주면 그 자리에 받는다
  file(where, to) {
    const query = new URLSearchParams({path: where, profile: this.profile})
    return to
      ? this.gate.save(`/api/fs/download?${query}`, to)
      : this.gate
          .read(`/api/fs/read-data-url?${query}`)
          .then(({dataUrl = ''}) => (/^data:image\//.test(dataUrl) ? dataUrl : ''))
  }

  // n: 화면이 보고 있던 대화. 그새 바뀌었으면 보내지 않는다
  // files: 이 PC의 자료(papers.cjs)
  // from: 고쳐서 다시 보내는 앞의 말 {n: 번호, end: 고치기 시작한 때의 끝}. 그 말부터 뒤를 지우고 보낸다
  async send(n, text, files = [], spot = null, from = null) {
    text = String(text || '').trim()
    if (!text) return
    if (/^\/new$/i.test(text)) return this.fresh()
    const {view, client} = this
    if (n !== view.n)
      throw new WorkError('그새 다른 대화로 바뀌어 보내지 않았습니다. 대화를 확인하고 다시 보내 주세요.')
    if (this.state !== 'on' || view.loading)
      throw new WorkError('아직 연결되지 않아 보내지 않았습니다. 연결된 뒤에 다시 눌러 주세요.')
    if (view.key && !view.id)
      throw new WorkError('이 대화를 열지 못해 보내지 않았습니다. 왼쪽 목록에서 대화를 다시 눌러 주세요.')
    if (this.doubts.has(view.key)) throw new WorkError('앞에 보낸 말이 갔는지 먼저 정해 주세요.')
    if (this.parting.has(view.key)) throw new WorkError('보관하는 중이라 보내지 않았습니다.')
    if (from && (view.running || view.waits.length))
      throw new WorkError('에이전트가 일하는 중입니다. 답이 끝난 뒤에 다시 보내 주세요.')
    view.note = ''
    view.sending = true // 보내는 사이 다른 대화로 가도 이 답을 받는다
    try {
      await this.#send(view, client, text, files, spot, from)
    } finally {
      view.sending = false
    }
  }
  async #send(view, client, text, files, spot, from) {
    if (!view.id)
      await this.#inLine(view, async () => {
        if (view.id) return
        const made = await client
          .request('session.create', {
            profile: this.profile,
            source: 'gui',
            ...(view.brain?.model && {model: view.brain.model, provider: view.brain.provider}),
            ...(view.brain?.effort && {reasoning_effort: view.brain.effort}),
            ...(this.canonical && {request_id: randomUUID()})
          })
          .catch(error => {
            throw refused(error, '새 대화를 만들지 못해 말을 보내지 않았습니다.')
          })
        Object.assign(view, {id: made.session_id, key: made.stored_session_id || made.session_id})
        this.#know(view, made)
        if (view !== this.view) this.away.set(view.key, view) // 만드는 사이 다른 대화로 옮겨 갔다
      })
    else await view.line // 바꾸던 모델로 답하게 한다
    if (/^\/[a-z][\w-]*(\s|$)/i.test(text)) {
      text = await this.#command(view, text)
      if (!text) return
    }
    if (this.client !== client) throw new WorkError('그새 연결이 바뀌어 보내지 않았습니다. 다시 보내 주세요.')
    // 갔는지 모르면 쓰던 그대로 돌려준다. 짚은 곳은 그새 바뀔 수 있어 어디였는지만 글로 남긴다
    const at = spot ? `("${spot.document}"의 ${[spot, ...(spot.more || [])].map(p => p.spot).join(', ')}) ` : ''
    const mine = {text: at + text, files}
    if (this.papers) text = await this.papers.pack(view, text, files, spot)
    if (from) {
      await this.#rewind(view, from).catch(error => {
        throw refused(error, '앞의 말을 지우지 못해 보내지 않았습니다.')
      })
    }
    const sub = randomUUID()
    const params = this.#params(view, {text})
    try {
      if (!this.canonical) view.waits = [...view.waits, {text, sub}]
      this.#show()
      const got = await client.request('prompt.submit', {...params, submission_id: sub}, LONG).catch(error => {
        // 옛 서버는 이 번호를 모른다. 받기 전에 거절한 것이 분명할 때만 번호 없이 다시 보낸다
        if (error.code === 4000 && /submission_id/.test(error.message))
          return client.request('prompt.submit', params, LONG)
        throw error
      })
      this.papers?.told(view)
      if (got?.execution_generation) view.gen = got.execution_generation
      // 하던 일에 바로 보탠 말은 따로 시작하지 않는다. 그 일이 끝날 때 함께 지운다
      if (['steered', 'redirected'].includes(got?.status))
        for (const w of view.waits) if (w.sub === sub) w.joined = true
    } catch (error) {
      view.waits = view.waits.filter(w => w.sub !== sub)
      const said = error.name === 'JsonRpcGatewayError' || Number.isInteger(error.code)
      if (!said || error.data?.reason === 'SESSION_OWNER_UNCONFIRMED') {
        this.doubts.set(view.key, {...mine, cut: Boolean(from), sub, sought: false, place: view.place})
        this.emit('list')
        return this.#show()
      }
      this.#show()
      throw Object.assign(refused(error, '서버가 이 말을 받지 않았습니다.'), {cut: Boolean(from)})
    }
  }
  // 이 말부터 뒤를 지운다. 다른 곳에서 더 나눈 말이 있으면 지우지 않고 그 말을 먼저 보인다
  async #rewind(view, {n, end}) {
    const same = async () => {
      await this.#reload(view)
      if (view.kept.at(-1)?.id === end) return
      if (view === this.view) this.emit('view', this.shown())
      const why = '그새 이 대화에 새 말이 더해져 보내지 않았습니다. 대화를 확인하고 다시 보내 주세요.'
      throw Object.assign(new WorkError(why), {end: view.kept.at(-1)?.id})
    }
    await same()
    await this.#mutate(view, 'rewind', {target_message_id: n}, same)
    view.heard = []
    this.#fill(
      view,
      view.kept.filter(m => m.id < n)
    )
    this.#show()
  }
  // 빗금으로 시작하는 명령(/status, 스킬 이름). 답은 알림으로 보이고, 에이전트에게 할 말이 되는 것은 그 말을 돌려준다
  async #command(view, text) {
    const got = await this.client
      .request('slash.exec', this.#params(view, {command: text.slice(1)}), 120000)
      .catch(error => {
        // 옛 방식은 스킬을 다른 이름으로 부른다
        const [, name, arg = ''] = text.match(/^\/(\S+)\s*([^]*)$/)
        if (error.code === 4018 && /command\.dispatch/.test(error.message))
          return this.client.request('command.dispatch', this.#params(view, {name, arg}), 120000)
        throw error
      })
      .catch(error => {
        throw refused(error, '이 명령은 여기서 되지 않습니다. 헤르메스 데스크톱에서 해 주세요.')
      })
    // 되돌린 말(prefill)은 다시 보내지 않고 보이기만 한다
    const send = ['send', 'skill'].includes(got?.type) ? String(got.message || '') : ''
    const said = [got?.output, got?.notice, !send && got?.message].filter(Boolean).join('\n\n')
    if (said || !send)
      this.#heard(view, {who: 'note', text: text.split(/\s/)[0], more: said || '했습니다.', open: true})
    return send
  }
  #heard(view, row) {
    // 일하는 동안의 알림은 쓰고 있는 답 사이에 두었다가, 끝나면 그 답 뒤로 옮긴다
    if (view.running || view.ending) view.live.push(row)
    else view.heard.push({at: new Date().toISOString(), ...row, after: view.rows.at(-1)?.n ?? null})
    this.#show()
  }
  // 문서를 거두며 알릴 것
  note(view, text) {
    this.#heard(view, {who: 'note', text: '문서', more: text, open: true})
  }
  // 갔는지 모르는 말을 정했다. 글과 넣은 자료를 돌려준다
  settle() {
    const doubt = this.doubts.get(this.view.key)
    this.doubts.delete(this.view.key)
    this.emit('list')
    this.#show()
    return {text: doubt?.text || '', files: doubt?.files || []}
  }
  async stop() {
    const {view} = this
    if (!view.id) return
    await this.client
      .request('session.interrupt', this.#params(view, this.canonical ? {execution_generation: view.gen} : {}))
      .catch(error => {
        throw refused(error, '멈추지 못했습니다.')
      })
  }

  // 답을 기다리는 것. 새 방식은 사건으로, 옛 방식은 서버의 물음(#asked)으로 온다
  #ask(kind, p, respond) {
    const {view} = this
    const base = {id: p.prompt_id || p.qid || randomUUID(), gen: p.execution_generation ?? view.gen, respond}
    if (view.asks.some(ask => ask.id === base.id)) return
    if (kind === 'approval')
      view.asks.push({
        ...base,
        kind,
        text: p.command || p.description || '',
        // 예약 여러 개를 골라 허락하는 카드는 데스크톱에서 답한다. 여기서는 거절만 된다
        about: p.jobs?.length
          ? '예약할 것을 골라야 해서, 허락은 헤르메스 데스크톱에서 해 주세요.'
          : p.command
            ? p.description || ''
            : '',
        choices: p.jobs?.length ? ['deny'] : p.choices?.length ? p.choices : ['once', 'deny']
      })
    else if (kind === 'clarify')
      view.asks.push({...base, kind, text: p.question || '', choices: p.choices || [], many: p.multi_select === true})
    else return
    this.#show()
    this.emit('ask')
  }
  // 에이전트가 이 PC를 처음 쓰려 한다. 어느 대화에서 왔든 지금 화면에 한 번만 묻는다. 참이나 거짓을 준다
  // id: 묻는 부탁의 번호. 부탁이 모두 거두어지거나 연결이 끊기면 물음도 접는다
  consent(id) {
    this.asking ??= {...Promise.withResolvers(), ids: new Set()}
    this.asking.ids.add(id)
    this.#show()
    return this.asking.promise
  }
  // 그 답. null이면 답 없이 접는다
  allow(yes) {
    const {asking} = this
    this.asking = null
    asking?.resolve(yes)
    if (asking) this.#show()
  }
  // 다른 대화의 물음은 답하지 않고 둔다. 그 대화를 열면 서버가 다시 준다. 못 한다고 답하면 데스크톱에 뜬 같은 물음까지
  // 끝나고, 넘긴다고 답해도 붙은 것이 아테나뿐이면 거절로 끝난다
  #asked(request) {
    const {id, method, params, respond} = request
    if (this.device && method.startsWith('device.')) {
      if (params.profile && params.profile !== this.profile) return void request.fail(4403, 'Another agent is open.')
      return void this.device.answer(this.place, request).catch(error => {
        console.error(error)
        request.fail(-32603, 'internal error')
      })
    }
    if (this.left) return void this.left.push(request)
    if (/^(sudo|secret|vault\.)/.test(method)) {
      if (params.session_id === this.view.id)
        this.#heard(this.view, noteOf('', '비밀번호나 비밀 값을 묻고 있습니다. 헤르메스 데스크톱에서 답해 주세요.', ''))
      return
    }
    if (!['approval', 'clarify'].includes(method)) return void request.decline?.('not shown here')
    if (params.session_id !== this.view.id) return
    if (method === 'approval') this.#ask(method, {...params, prompt_id: id}, choice => respond({choice}))
    else {
      const answers = {}
      const all = params.questions || []
      for (const q of all)
        this.#ask(method, {...q, prompt_id: `${id} ${q.qid}`}, answer => {
          answers[q.qid] = answer
          return Object.keys(answers).length < all.length || respond({answers})
        })
    }
  }
  // value: 허락이면 고른 것, 물음이면 답(여럿이면 배열)
  async answer(id, value) {
    const {view} = this
    const ask = view.asks.find(a => a.id === id)
    if (!ask) throw new WorkError('이미 지난 물음입니다.')
    if (ask.kind === 'model') {
      if (value === true) await this.pick(view.n, ask.want) // 바꾸지 못하면 물음을 남겨 둔다
      view.asks = view.asks.filter(a => a !== ask)
      return this.#show()
    }
    const said = Array.isArray(value) ? JSON.stringify(value) : String(value)
    if (ask.kind === 'approval' && !ask.choices.includes(said)) throw new WorkError('고를 수 없는 답입니다.')
    if (ask.respond) {
      if (ask.respond(said) === false) throw new WorkError('연결이 끊겨 답하지 못했습니다. 다시 연결되면 눌러 주세요.')
    } else
      await this.client
        .request(
          `${ask.kind}.respond`,
          this.#params(view, {
            execution_generation: ask.gen,
            prompt_id: id,
            ...(ask.kind === 'approval' ? {choice: said} : {answer: said})
          })
        )
        .catch(error => {
          throw refused(error, '답을 전하지 못했습니다. 이미 지난 물음일 수 있습니다.')
        })
    view.asks = view.asks.filter(a => a !== ask)
    this.#show()
  }

  #hear({type, session_id: id, payload: p = {}, execution_generation: gen}) {
    if (type === 'gateway.ready') {
      this.canonical = p?.session_authority === true
      return this.ready?.(true)
    }
    if (['sessions.changed', 'projects.changed', 'session.title', 'message.complete'].includes(type)) this.#listed()
    if (type === 'request.cancel' && this.asking?.ids.delete(p.request_id || p.id) && !this.asking.ids.size)
      this.allow(null)
    const view = [this.view, ...this.away.values()].find(view => id && view.id === id)
    if (!view) return
    // 떠나 둔 대화의 물음은 그 대화를 열 때 서버가 다시 준다
    if (view !== this.view && /^(approval|clarify)\.request$/.test(type)) return
    if (Number.isInteger(gen)) view.gen = gen
    const last = view.live.at(-1)
    if (type === 'session.info') {
      this.#know(view, {...p, info: p})
      if (p.title) view.title = titled(p.title)
    } else if (type === 'session.updated') {
      // 답하는 중에 고른 것이 다음 말 앞에서 막혔다
      if (!['model', 'reasoning'].includes(p.operation) || !['refused', 'confirmation_required'].includes(p.status))
        return
      this.#undefer(view, p.operation)
      if (p.status === 'refused')
        return this.#heard(view, noteOf('', '고르신 것으로 바꾸지 못했습니다.', oneLine(p.detail || p.reason)))
      this.#doubtful(view, p.payload, p)
    } else if (type === 'session.title') view.title = titled(p.title) || view.title
    else if (type === 'message.start') {
      view.turn = (view.turn || 0) + 1
      const sub = p.user_submission_id
      const mine = view.waits.find(w => !w.joined && (sub ? w.sub === sub : true))
      // 옛 방식은 기다리던 여러 말을 한 번에 시작한다
      view.waits = view.waits.filter(w => w !== mine && (sub || !p.user_text?.includes(w.text)))
      view.now = p.user_text || mine ? {text: p.user_text || mine.text, sub: sub || mine?.sub} : null
      Object.assign(view, {
        live: view.live.filter(b => b.who === 'note'),
        running: true,
        next: {}, // 고른 것은 말을 시작하기 전에 바뀌어 있다
        note: '',
        doing: '',
        todos: []
      })
    } else if (type === 'message.delta') {
      if (last?.text !== undefined && last.segment === p.segment) last.text += p.text || ''
      else view.live.push({text: p.text || '', segment: p.segment})
    } else if (type === 'message.interim') {
      if (p.text && !p.already_streamed && last?.text !== p.text) view.live.push({text: p.text, segment: 'interim'})
    } else if (type === 'tool.start')
      view.live.push({tool: p.name || '', about: oneLine(p.context) || about(p.args), id: p.tool_id})
    else if (type === 'tool.complete') {
      const tool = view.live.find(b => b.id && b.id === p.tool_id)
      if (tool) Object.assign(tool, {done: true, failed: p.is_error === true, result: resultOf(shape(p.result))})
    } else if (type === 'tool.progress') {
      const tool = view.live.find(b => b.id && b.id === p.tool_id)
      if (!tool || !p.message) return
      tool.about = oneLine(p.message)
    } else if (type === 'reasoning.delta') {
      if (last?.think !== undefined) last.think += p.text || ''
      else view.live.push({think: p.text || ''})
    } else if (type === 'reasoning.available') {
      // 조각으로 이미 받았으면 같은 글이다
      if (p.text && !view.live.some(b => b.think !== undefined)) view.live.push({think: p.text})
    } else if (type === 'todo.updated') view.todos = p.todos || []
    else if (/^subagent\./.test(type)) {
      const id = p.subagent_id || `${p.goal} ${p.task_index}`
      let helper = view.live.find(b => b.id === id)
      if (!helper) {
        if (type === 'subagent.complete') return
        view.live.push((helper = {tool: 'subagent', id}))
      }
      helper.about = oneLine([p.goal, p.tool_name].filter(Boolean).join(' · ')) || helper.about
      if (type === 'subagent.complete') Object.assign(helper, {done: true, failed: /fail|error/.test(p.status)})
    } else if (type === 'status.update') {
      if (/^compact|^compress/.test(p.kind)) view.doing = /ing$/.test(p.kind) ? '앞 대화를 정리하는 중입니다.' : ''
      else if (/fallback/i.test(`${p.kind} ${p.text}`)) return this.#heard(view, noteOf('', '', String(p.text || '')))
      else view.doing = oneLine(p.text)
    } else if (['background.complete', 'btw.complete', 'review.summary'].includes(type)) {
      if (!p.text) return
      const title = {'background.complete': '뒤에서 시킨 일의 답', 'btw.complete': '곁질문의 답'}[type]
      return this.#heard(view, noteOf('', title, String(p.text)))
    } else if (type === 'approval.request') this.#ask('approval', p)
    else if (type === 'clarify.request') this.#ask('clarify', p)
    else if (type === 'approval.settled' || type === 'clarify.settled')
      view.asks = view.asks.filter(a => a.id !== p.prompt_id)
    else if (type === 'request.cancel') {
      const gone = String(p.request_id || p.id || '')
      view.asks = view.asks.filter(a => !gone || a.id.split(' ')[0] !== gone)
    } else if (type === 'error') {
      view.running = false
      view.note = oneLine(p.message) || '하던 것을 끝내지 못했습니다.'
    } else if (type === 'message.complete') return void this.#done(view, p)
    else return
    this.#show()
  }
  // 답이 끝났다. 서버의 기록을 다시 읽어 바꿔 끼운다. 그새 다음 말이 시작되었으면 그것은 그대로 둔다
  async #done(view, p) {
    const {turn} = view
    Object.assign(view, {
      running: false,
      doing: '',
      todos: [],
      asks: view.asks.filter(a => a.kind === 'model'),
      waits: view.waits.filter(w => !w.joined)
    })
    if (p.status === 'error' || p.outcome === 'failed') view.note = oneLine(p.error || p.text) || '끝내지 못했습니다.'
    else if (p.status === 'interrupted' || p.outcome === 'interrupted')
      view.live.push({who: 'note', text: STOPPED, more: ''}) // 다음 말을 보내도 그 자리에 남는다
    if (!view.live.some(b => b.text?.trim()) && p.text) view.live.push({text: p.text})
    view.ending = true // 기록을 다시 읽는 중. 이때 온 알림도 이 답 뒤에 둔다
    this.#show()
    try {
      await this.#reload(view)
      view.ending = false
      if (turn === view.turn) {
        const said = view.rows.at(-1)?.stopped // 기록에 이미 멈췄다고 적혀 있다
        const notes = view.live.filter(b => b.who === 'note' && !(said && b.text === STOPPED))
        Object.assign(view, {live: [], now: null})
        for (const note of notes) this.#heard(view, note)
        if (p.unsaved && p.text) this.#heard(view, noteOf('', '서버가 저장하지 못한 답입니다.', p.text))
      }
    } catch (error) {
      view.ending = false
      console.error(error) // 받은 글은 화면에 그대로 남는다
    }
    if (view !== this.view && !view.running && !view.sending && !view.waits.length && !view.asks.length)
      this.away.delete(view.key)
    this.#show()
    this.emit('settled', view)
  }
  #say(text) {
    this.view.note = text
    this.view.loading = false
    this.#show()
  }
  #listed() {
    clearTimeout(this.listing)
    this.listing = setTimeout(() => this.emit('list'), 700)
    this.listing.unref?.()
  }
  // 글자가 쏟아질 때 화면을 너무 자주 그리지 않는다
  #show() {
    this.showing ||= setTimeout(() => {
      this.showing = null
      this.emit('view', this.shown())
    }, 50)
  }
  // 화면에 넘길 것. 이미 기록에 있는 지금 말은 뺀다
  shown() {
    const {id, gen, rev, line, kept, taken, turn, ending, read, fetching, gave, asks, now, waits, ...rest} = this.view
    const lastMe = rest.rows.findLast(row => row.who === 'me')
    const written =
      now && (now.sub ? rest.rows.some(row => row.subs?.includes(now.sub)) : lastMe?.text === split(now.text).text)
    const {heard, rows} = rest
    const seen = new Set(rows.map(row => row.n))
    delete rest.heard
    return {
      ...rest,
      end: kept?.at(-1)?.id,
      edits: Boolean(this.canonical), // 옛 방식의 서버에서는 이름 바꾸기와 고쳐 보내기를 하지 않는다
      // 알림은 그때 마지막이던 기록 뒤에 끼운다
      rows: heard.length
        ? [
            ...heard.filter(h => !seen.has(h.after)),
            ...rows.flatMap(row => [row, ...heard.filter(h => h.after === row.n)])
          ]
        : rows,
      busy: this.#busy(),
      doubt: this.doubts.get(rest.key) || null,
      now: now && !written ? {...now, ...split(now.text)} : null,
      waits: waits.map(w => ({...w, ...split(w.text)})),
      asks: [
        ...(this.asking ? [{id: 'device', kind: 'device'}] : []),
        ...asks.map(({respond, want, gen: _, ...ask}) => ask)
      ]
    }
  }
}
// 서버가 분명히 거절했다. 서버의 까닭을 함께 보인다
function refused(error, text) {
  const why = Number.isInteger(error.code) ? oneLine(error.message) : ''
  if (!(error instanceof WorkError)) console.error(error.message)
  return error instanceof WorkError
    ? error
    : new WorkError(why ? `${text} (서버의 말: ${why})` : `${text} 연결을 확인해 주세요.`)
}

module.exports = {Chat, rowsOf}

// 개발자 모드의 대화. 고른 에이전트의 세션을 읽고, 헤르메스 데스크톱의 연결 코드(gateway/client.cjs)로 이어서 말한다.
// 화면(screen/remote.mjs)은 view를 그리기만 한다. 끝난 말은 늘 서버의 기록을 다시 읽어 보이고, 여기에는 적어 두지 않는다.
const {EventEmitter} = require('node:events')
const {randomUUID} = require('node:crypto')
const {WorkError} = require('../document.cjs')
const {JsonRpcGatewayClient} = require('./gateway/client.cjs')

const PAGE = 80
const LONG = 1_800_000 // 데스크톱과 같다. 옛 방식의 서버는 말을 받은 뒤 늦게 답할 수 있다
const MAIN = 'Bot Chat' // 에이전트마다 하나인 메인 대화의 제목. 헤르메스가 숨김으로 두어 목록에는 나오지 않는다
const LOOK = 4000 // 도구의 답과 알림을 화면에 넘기는 길이
const STOPPED = '여기서 멈췄습니다.'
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
// 데스크톱이 말에 덧붙여 저장한 것을 떼고, 붙인 그림은 파일로 따로 준다
function meOf(said) {
  const files = []
  const text = said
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
  return {text, files}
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
const blank = key => ({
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
  note: '',
  loading: Boolean(key),
  read: !key // 서버의 기록을 읽었다. 새 대화는 읽을 것이 없다
})

class Chat extends EventEmitter {
  // Client: 시험에서 바꿔 끼운다
  constructor(gate, Client = JsonRpcGatewayClient) {
    super()
    this.device = null // 이 PC에서 일하기(device.cjs). dev.cjs가 넣는다
    Object.assign(this, {gate, Client, state: 'off', why: '', profile: '', view: blank(null), tries: 0})
    this.away = new Map() // 답이 나오는 동안 떠나 둔 대화. 세션의 번호: view. 그 답을 계속 받아 둔다
    this.doubts = new Map() // 갔는지 모르는 말. 세션의 번호: {text, sub, sought, place}
  }
  // 이 프로필로 붙어 둔다. 끊기면 저절로 다시 붙는다
  join(profile) {
    this.leave()
    this.profile = profile
    this.main = null
    this.away.clear()
    this.view = blank(null)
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
      if (this.view.key) await this.#enter(this.view).catch(error => this.#say(error.message))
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
    return found && {key: found.resolved_id || found.id, title: titled(MAIN), at: '', from: ''}
  }
  // 세션 목록. 예약으로 저절로 돈 것은 뺀다(데스크톱의 최근 목록과 같다)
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
    const [{sessions = [], total = 0}, main] = await Promise.all([
      this.gate.read(`/api/profiles/sessions?${query}`),
      this.#main().catch(error => console.error(error.message))
    ])
    if (main) this.main = main
    // 첫 말이 갔는지 모르는 새 대화는 서버의 목록에 없다. 글을 되찾게 따로 준다
    const lost = [...this.doubts]
      .filter(([key, {place}]) => place === this.place && !sessions.some(s => s.id === key))
      .map(([key, {text}]) => ({key, title: oneLine(text), at: '', from: '갔는지 모르는 말'}))
    return {
      total,
      lost,
      main: this.main || null,
      rows: [
        ...sessions.map(s => ({
          key: s.id,
          title: s.title || oneLine(s.preview) || '제목 없음',
          at: new Date((s.last_activity_at || s.last_active || s.started_at || 0) * 1000).toISOString(),
          from: NAMES[s.source] || ''
        }))
      ]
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
    this.view = blank(null)
    this.#show()
  }
  // 보던 대화를 떠난다. 일하는 중이면 돌아올 때 쓰던 답이 이어지게 남겨 둔다
  #leave() {
    const {view} = this
    if (view.id && (view.running || view.waits.length) && this.state === 'on') this.away.set(view.key, view)
  }
  // 이 앱이 붙어 있는 대화 가운데 일하는 중인 것
  #busy() {
    return [this.view, ...this.away.values()].filter(view => view.running && view.key).map(view => view.key)
  }
  async open(key, title = '') {
    this.#leave()
    const view = (this.view = this.away.get(key) || blank(key))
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
    view.asks = []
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
  }
  #know(view, {running, execution_generation: n, pending}) {
    if (typeof running === 'boolean') view.running = running
    if (Number.isInteger(n)) view.gen = n
    if (Array.isArray(pending)) {
      view.waits = pending.filter(p => p.status === 'queued').map(p => ({text: p.text || '', sub: p.input_id}))
      view.taken = pending.map(p => p.input_id)
    }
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
  async send(n, text) {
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
    view.note = ''
    if (!view.id) {
      const made = await client
        .request('session.create', {
          profile: this.profile,
          source: 'gui',
          ...(this.canonical && {request_id: randomUUID()})
        })
        .catch(error => {
          throw refused(error, '새 대화를 만들지 못해 말을 보내지 않았습니다.')
        })
      Object.assign(view, {id: made.session_id, key: made.stored_session_id || made.session_id})
      this.#know(view, made)
      if (view !== this.view) this.away.set(view.key, view) // 만드는 사이 다른 대화로 옮겨 갔다
    }
    if (/^\/[a-z][\w-]*(\s|$)/i.test(text)) {
      text = await this.#command(view, text)
      if (!text) return
    }
    const sub = randomUUID()
    const doubt = {text, sub, sought: false, place: this.place}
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
      if (got?.execution_generation) view.gen = got.execution_generation
      // 하던 일에 바로 보탠 말은 따로 시작하지 않는다. 그 일이 끝날 때 함께 지운다
      if (['steered', 'redirected'].includes(got?.status))
        for (const w of view.waits) if (w.sub === sub) w.joined = true
    } catch (error) {
      view.waits = view.waits.filter(w => w.sub !== sub)
      const said = error.name === 'JsonRpcGatewayError' || Number.isInteger(error.code)
      if (!said || error.data?.reason === 'SESSION_OWNER_UNCONFIRMED') {
        this.doubts.set(view.key, doubt)
        this.emit('list')
        return this.#show()
      }
      this.#show()
      throw refused(error, '서버가 이 말을 받지 않았습니다.')
    }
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
  // 갔는지 모르는 말을 정했다. 글을 돌려준다
  settle() {
    const doubt = this.doubts.get(this.view.key)
    this.doubts.delete(this.view.key)
    this.emit('list')
    this.#show()
    return doubt?.text || ''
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
    if (['sessions.changed', 'session.title', 'message.complete'].includes(type)) this.#listed()
    if (type === 'request.cancel' && this.asking?.ids.delete(p.request_id || p.id) && !this.asking.ids.size)
      this.allow(null)
    const view = [this.view, ...this.away.values()].find(view => id && view.id === id)
    if (!view) return
    // 떠나 둔 대화의 물음은 그 대화를 열 때 서버가 다시 준다
    if (view !== this.view && /^(approval|clarify)\.request$/.test(type)) return
    if (Number.isInteger(gen)) view.gen = gen
    const last = view.live.at(-1)
    if (type === 'session.info') {
      this.#know(view, p)
      if (p.title) view.title = titled(p.title)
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
    Object.assign(view, {running: false, doing: '', todos: [], asks: [], waits: view.waits.filter(w => !w.joined)})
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
    if (view !== this.view && !view.running && !view.waits.length) this.away.delete(view.key)
    this.#show()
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
    const {id, gen, kept, taken, turn, ending, read, fetching, asks, now, ...rest} = this.view
    const lastMe = rest.rows.findLast(row => row.who === 'me')
    const written = now && (now.sub ? rest.rows.some(row => row.subs?.includes(now.sub)) : lastMe?.text === now.text)
    const {heard, rows} = rest
    const seen = new Set(rows.map(row => row.n))
    delete rest.heard
    return {
      ...rest,
      // 알림은 그때 마지막이던 기록 뒤에 끼운다
      rows: heard.length
        ? [
            ...heard.filter(h => !seen.has(h.after)),
            ...rows.flatMap(row => [row, ...heard.filter(h => h.after === row.n)])
          ]
        : rows,
      busy: this.#busy(),
      doubt: this.doubts.get(rest.key) || null,
      now: written ? null : now,
      asks: [...(this.asking ? [{id: 'device', kind: 'device'}] : []), ...asks.map(({respond, gen: _, ...ask}) => ask)]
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

// 맡긴 일의 폴더, 문서 판, 헤르메스 대화를 다룬다. 화면과 Electron은 모른다. 기록과 폴더는 여기에, 하는 일은 work/에 나누어 둔다
const {execFileSync} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {EventEmitter} = require('node:events')
const {Tools} = require('./tools.cjs')
const {Hub} = require('./hub.cjs')
const {Links} = require('./links.cjs')
const {Schedules} = require('./schedule.cjs')
const {Hermes} = require('./hermes.cjs')
const {School, realDay} = require('./school.cjs')
const protection = require('./protect.cjs')
const {AIS, claude} = require('./ais.cjs')
const {
  ENGINE,
  PYTHON,
  HERMES,
  BUNDLED,
  WorkError,
  hashOf,
  hash,
  now,
  keep,
  read,
  load,
  aside: setAside,
  HALF,
  document,
  SOURCES,
  RESULTS,
  VERSIONS
} = require('./document.cjs')
const {Box} = require('./box.cjs')
const {Guard} = require('./guard.cjs')
const {Folders} = require('./folders.cjs')
const {WHO: DEV} = require('./dev/door.cjs')
const {TIMED, MAIN, GONE, UNREAD, EFFORTS} = require('./work/common.cjs')
const {status, summary, calm} = require('./work/messages.cjs')
const {seatsIn} = require('./work/ask.cjs')
const {parseEdits} = require('./work/edits.cjs')

const OWN = /^[0-9a-f]{8}$/ // 일의 번호
// 폴더에 이런 파일만 있는지
const only = (folder, fits) =>
  fs
    .readdirSync(folder, {recursive: true, withFileTypes: true})
    .every(f => f.isDirectory() || fits(f.name, path.relative(folder, f.parentPath)))

// 일반 설치판은 이전 경로를 유지한다. Store판은 긴 경로에 대비해 두 글자만 늘린다.
function defaultDesk({
  platform = process.platform,
  programData = process.env.ProgramData,
  tmpdir = os.tmpdir(),
  userdomain = process.env.USERDOMAIN,
  username = os.userInfo().username,
  windowsStore = process.windowsStore
} = {}) {
  const suffix = hashOf(userdomain + '\\' + username).slice(0, 8)
  return path.join(
    platform === 'win32' ? programData : tmpdir,
    (windowsStore === true ? 'school-agent-s-' : 'school-agent-') + suffix
  )
}

// AI가 쓰는 폴더. 경로에 윈도 사용자 이름이 들지 않고, 이 사용자만 열 수 있는 곳에 둔다. 한 PC를 여럿이 쓰면 저마다
// 다른 폴더를 쓴다.
function outside(root) {
  for (const name of ['', 'home']) fs.mkdirSync(path.join(root, name), {recursive: true})
  const done = path.join(root, '.private') // 파일이 많아지면 몇 초씩 걸려 처음 한 번만 한다
  if (fs.existsSync(done)) return root
  if (process.platform === 'win32')
    execFileSync(
      'icacls',
      [
        root,
        '/inheritance:r',
        '/grant:r',
        `${process.env.USERDOMAIN}\\${process.env.USERNAME}:(OI)(CI)F`,
        'SYSTEM:(OI)(CI)F'
      ],
      {windowsHide: true, stdio: 'ignore'}
    )
  else fs.chmodSync(root, 0o700)
  fs.writeFileSync(done, '')
  return root
}
const readLists = () => {
  if (BUNDLED)
    try {
      return JSON.parse(fs.readFileSync(path.join(path.dirname(ENGINE), 'tools.json'), 'utf8'))
    } catch (error) {
      console.error(error)
    }
}

// 일의 기능을 맡은 자리마다 나눈 것. 저마다 앞의 것을 이어받는 클래스를 만든다. 한 자리의 이름은 다른 자리에서도 부르고,
// _로 시작하는 이름은 work.cjs와 work/ 밖에서 부르지 않는다.
const PARTS = [
  require('./work/engine.cjs'),
  require('./work/create.cjs'),
  require('./work/say.cjs'),
  require('./work/handover.cjs'),
  require('./work/send.cjs'),
  require('./work/turn.cjs'),
  require('./work/ask.cjs'),
  require('./work/timed.cjs'),
  require('./work/memory.cjs'),
  require('./work/agents.cjs'),
  require('./work/names.cjs'),
  require('./work/check.cjs'),
  require('./work/folders.cjs'),
  require('./work/kits.cjs'),
  require('./work/tools.cjs'),
  require('./work/past.cjs'),
  require('./work/talk.cjs'),
  require('./work/behind.cjs'),
  require('./work/results.cjs'),
  require('./work/edits.cjs'),
  require('./work/copies.cjs'),
  require('./work/score.cjs'),
  require('./work/projects.cjs'),
  require('./work/shelf.cjs')
]
class Works extends PARTS.reduce((base, part) => part(base), EventEmitter) {
  _rosterGeneration = 0
  back = new Set() // 뒤에서 돌던 명령의 결과가 와서 앱이 이어 갈 일(_behind)
  _checked = new WeakMap() // 일마다 검사에 통과한 기록과 사본의 지문만 메모리에 둔다.
  constructor(
    root,
    {command = HERMES, guardCommand, budget = 900, box = null, windowsStore, desk = defaultDesk({windowsStore})} = {}
  ) {
    super()
    Object.assign(this, {
      root: path.resolve(root),
      command,
      budget,
      running: new Map(),
      works: new Map(),
      lines: new Map(),
      warm: new Map(),
      permits: new Map(),
      questions: new Map(),
      dropped: new Set(),
      cutting: new Set(),
      calming: new Set(),
      spare: null,
      seen: new Map(),
      names: new Map()
    })
    fs.mkdirSync(this.root, {recursive: true})
    this.deskRoot = outside(path.resolve(desk))
    const data = path.join(this.root, '..')
    this.guard = new Guard(this.root, {
      command: guardCommand,
      invalidate: (id, lost) => {
        // 한 번 쓰고 버리는 이름표는 세지 않는다
        if (!/^(past|save)-/.test(id)) this.names.set(id, (this.names.get(id) || 0) + 1)
        const work = this.works.get(id)
        if (!work) return
        this._checked.delete(work)
        if (lost) {
          work.remask = true
          const run = this.running.get(id)
          if (run) run.learned = true
        }
      },
      torn: id => this._torn(id)
    })
    this.rooms = new Map() // 원격 대화에 이은 일의 문서 도구 자리(dev/kit.cjs)
    this.tools = new Tools(readLists()) // 도구 목록은 묶을 때 적어 두었다. 없으면 도구를 켜서 묻는다
    // 보호를 끈 일의 작업 폴더
    this.folders = new Folders(path.join(data, '폴더 사본'), {
      inside: file => this.inside(file),
      own: [data, this.deskRoot],
      left: files => this.emit('took', files),
      idle: work => this.works.get(work.id) === work && !this.closing && !this.running.has(work.id),
      settled: work => this.save(work, work.updated),
      base: work => this.bases[work.project]
    })
    Object.assign(this, {pipes: new Set(), connecting: new Map()}) // 켜 둔 연결, 여는 중인 대화
    this.pages = new Map() // 그려 둔 미리보기
    this.looked = new Map() // 결과 문서마다 마지막으로 읽었을 때의 시각과 크기
    this.spoiled = [] // 깨져서 비우고 시작한 설정의 이름
    this.hermes = new Hermes({
      data,
      lost: this.spoiled,
      guard: this.guard,
      deskRoot: this.deskRoot,
      undone: () => this._unlearn(),
      off: name => this.emit('off', name),
      hidden: () => this._hidden(),
      // 하는 일이 하나면 그 일에, 아니면 메인 대화에 물음을 둔다.
      held: rule => this.propose(this.get(this.running.size === 1 ? [...this.running.keys()][0] : MAIN), rule)
    })
    this.links = new Links(this)
    this.school = new School(data, this.guard, this.spoiled)
    // 스킬의 스크립트를 가둬 돌리는 자리. 파이썬은 설치한 앱에 실린 것, Node는 이 앱의 Electron을 쓴다. 원본이 없으면
    // 돌리지 않는다.
    // 스킬의 부품을 받는 uv와 npm도 앱에 실린 것(runtime/box)이다. 개발할 때는 환경 변수로 그 폴더를 알려 준다.
    // python.exe는 앱의 판이 바뀌어도 그대로일 때가 많아, 함께 든 부품까지 보고 사본을 새로 만들지 정한다.
    const within = dir =>
      ['.', 'Lib']
        .flatMap(sub =>
          fs
            .readdirSync(path.join(dir, sub), {withFileTypes: true})
            .filter(f => f.isFile())
            .map(f => {
              const {size, mtimeMs} = fs.statSync(path.join(dir, sub, f.name))
              return [sub, f.name, size, mtimeMs].join()
            })
        )
        .join('\n')
    const tool = (name, env, exe, mark) => {
      try {
        const source = BUNDLED ? path.join(path.dirname(PYTHON), '..', 'box', name) : process.env[env]
        fs.accessSync(path.join(source, exe))
        return {source, exe, mark: mark(source)}
      } catch {
        return null
      }
    }
    this.box =
      box ||
      new Box(path.join(data, '상자'), {
        python: BUNDLED
          ? {source: path.dirname(PYTHON), exe: 'python.exe', mark: within(path.dirname(PYTHON))}
          : {source: process.env.SCHOOL_BOX_PYTHON, exe: 'python.exe'},
        node: process.versions.electron
          ? {
              source: path.dirname(process.execPath),
              exe: path.basename(process.execPath),
              mark: process.versions.electron
            }
          : null,
        uv: tool('uv', 'SCHOOL_BOX_UV', 'uv.exe', dir => fs.statSync(path.join(dir, 'uv.exe')).mtimeMs),
        npm: tool('npm', 'SCHOOL_BOX_NPM', 'bin/npm-cli.js', dir => hash(path.join(dir, 'package.json')))
      })
    // 지난번에 끝을 못 본 실행이 남긴 것을 거둔다
    if (process.platform === 'win32')
      (async () => this.box.clean(this.hermes.needs()))().catch(error => console.error(error))
    // 다른 PC에서 가져오다 멈췄으면 있던 것으로 되돌린다. 못 하면 다음에 켤 때 다시 한다
    try {
      require('./move.cjs').mend(this)
    } catch (error) {
      console.error(error)
    }
    this.choice = path.join(data, 'AI.json')
    this.projectsFile = path.join(data, '프로젝트.json')
    this.savedProjects = []
    const names = load(this.projectsFile, [], () => this.spoiled.push('프로젝트 목록'))
    if (Array.isArray(names) && names.every(name => typeof name === 'string' && name)) this.savedProjects = names
    // 프로젝트마다 고른 폴더. 적용될 때마다 결과의 사본을 거기에도 둔다
    this.copiesFile = path.join(data, '사본 지문.txt')
    this.placesFile = path.join(data, '사본 폴더.json')
    const foldersIn = (file, what) =>
      Object.assign(
        Object.create(null),
        Object.fromEntries(
          Object.entries(load(file, {}, () => this.spoiled.push(what)) || {}).filter(([, at]) => typeof at === 'string')
        )
      )
    this.places = foldersIn(this.placesFile, '함께 저장할 폴더')
    // 프로젝트마다 정한 폴더. 보호를 끈 일이 거기서 바로 일한다
    this.basesFile = path.join(data, '프로젝트 폴더.json')
    this.bases = foldersIn(this.basesFile, '프로젝트 폴더')
    this.directionsFile = path.join(data, '프로젝트 지침.json')
    this.ai = 'chatgpt' // 새로 맡기는 일을 할 AI
    // 구독(ChatGPT, Claude)에서 교사가 고른 모델과, 헤르메스가 대화를 열며 고를 수 있다고 알려 준 모델들. 헤르메스가
    // 알려 주지 않은 모델은 고를 수 없다
    this.models = {}
    this.offers = {}
    this.picks = {} // 헤르메스의 목록에서 골라 연결한 AI. {헤르메스가 부르는 이름: {name, model}}
    const chosen = load(this.choice, {}, () => this.spoiled.push('고른 AI')) || {}
    try {
      const {ai, picks} = chosen
      for (const [id, pick] of Object.entries(picks || {}))
        if (!Object.hasOwn(AIS, id) && typeof pick?.name === 'string' && typeof pick.model === 'string')
          this.picks[id] = {
            name: pick.name,
            model: pick.model,
            ...(typeof pick.address === 'string' && {address: pick.address})
          }
      if (this.known(ai)) this.ai = ai
    } catch {}
    try {
      const {models, offers, effort} = chosen
      if (EFFORTS.includes(effort)) this.effort = effort
      for (const id of Object.keys(AIS)) {
        if (Array.isArray(offers?.[id])) this.offers[id] = offers[id].filter(m => typeof m === 'string')
        if (typeof models?.[id] === 'string' && this.offers[id]?.includes(models[id])) this.models[id] = models[id]
      }
    } catch {}
    // 사용량이 차면 이어서 할 AI(비면 잇지 않고 기다린다)와, 그 AI가 새 일까지 맡고 있는 동안의 {from, to, until}
    this.backup = ''
    this.away = null
    if (this.known(chosen.backup)) Object.assign(this, {backup: chosen.backup, away: chosen.away || null})
    this.found = claude.find() // 엔진을 켤 때 있던 Claude Code
    this.nameless = new WeakMap() // 일마다 마지막으로 준 에이전트의 글과 거기서 이름을 지운 것
    this.airedMark = new WeakMap() // 일마다 대화에 넣은 기억과 스킬 목록을 마지막으로 살핀 때의 이름 표시(_namesMark)
    this.seating = new Map() // 보호를 바꾼 뒤 AI 폴더를 비우고 있는 일
    this.asking = new Map() // 도구가 앱에 부탁한 것의 줄. 일마다 하나, 학교 양식에 넣는 것은 모두 함께 하나
    this.whence = new Map() // 폴더나 압축 파일에서 온 자료 → 그 안의 자리('상담 기록/3월'). 놓을 이름의 앞에 붙인다
    this.zips = new Map() // 압축 파일에서 푼 자료 → 교사가 넣은 압축 파일
    this.sealed = new Set() // 암호가 걸렸거나 망가져 풀지 못한 압축 파일. 원본 그대로 넣고 알린다
    this.checks = new Map() // 확인 창마다 지금 살피는 차례. 살피는 중에 창을 닫았거나 다시 살피면 앞의 결과는 버린다
    this.checked = new Map() // 확인 창이 보관한 초안 번호와 입력 사본
    this.patience = 20 // 연결이 꺼지기를 기다리는 시간(초). 연결은 10초 안에 꺼지지 않으면 강제로 끈다(line.cjs)
    this.lent = null // 확인 창이 빌려 쓰는, 미리 열어 둔 자리의 번호
    this.hub = new Hub(async (ask, who, gone) => {
      if (who === TIMED) return this.ring()
      if (who === DEV) return this.door(ask, gone) // 개발자 모드(dev/door.cjs)
      this.lines.get(who)?.hear?.()
      // 이미 가린 채로 돌려주는 글은 임시 이름표 정리 등 마지막 비동기 작업까지 끝난 뒤에 확인한다.
      const guarded = ['mask', 'past', 'list', 'duties', 'app', 'swap'].includes(ask.do) && this.get(who).protect
      const generation = this._rosterGeneration
      const moved = this._moved
      const check = () => {
        if (guarded && (this.relisting || generation !== this._rosterGeneration))
          throw new WorkError('학생 명단이 바뀌는 중이라 결과를 주지 않았다. 다시 요청한다.')
        if (['list', 'past', 'duties'].includes(ask.do) && moved !== this._moved)
          throw new WorkError('그사이 교사가 일을 지우거나 보호를 켜서 결과를 주지 않았다. 다시 요청한다.')
      }
      check()
      if (ask.do === 'mask' && ask.picture === true) this._warn(this.get(who), '그림')
      const result = await (ask.do === 'mask'
        ? this._maskTool(
            who,
            ask.learnt ? await this._nameless(who, ask.texts, ask.learnt) : ask.texts,
            ask.marked === true,
            ask.seen === true
          )
        : ask.do === 'app'
          ? this._inTurn('앱 설정', who, gone, (run, still) => this._setup(this.get(who), ask, still))
          : who === MAIN && (this.get(MAIN).protect || ['list', 'duties', 'tell', 'stop'].includes(ask.do))
            ? this._answer(ask, gone)
            : this._table(who, ask, gone))
      check()
      if (ask.do === 'mask' && ask.learnt === true) this.running.get(who)?.aired?.(result)
      return result
    })
    this.on('idle', () => this.sweepUp())
    this.timed = new Schedules(data, {cron: args => this.hermes.cron(this.command, args), home: this.hermes.home()})
    // 읽지 못한 일과, 그 가운데 옆으로 옮기지 못해 제자리에 남은 수, 그 일들의 문서가 있는 폴더. 나머지 일만 연다
    this.broken = []
    this.stuck = 0
    this.unread = []
    // 지우다 만 일은 AI 폴더와 메인 대화에 남은 것까지 마저 지운다. 표시가 되는 폴더는 맨 나중에 지운다.
    const gone = [
      ...new Set(
        [this.root, this.deskRoot]
          .flatMap(root => fs.readdirSync(root))
          .filter(name => name.startsWith(GONE))
          .map(name => name.slice(GONE.length))
      )
    ]
    // 살피다 꺼져 남은 임시 자리
    for (const id of fs.readdirSync(this.root))
      if (/^\.(점검|확인|지난|옮김|재적용)-/.test(id))
        fs.rmSync(path.join(this.root, id), {recursive: true, force: true})
    for (const id of fs.readdirSync(this.root)) {
      const file = path.join(this.root, id, 'work.json')
      if (id.startsWith('.')) continue
      // 받다가 적지 못한 일은 넣은 자료의 사본뿐이라 치운다. 한 번이라도 일했으면 보낸 기록이나 문서가 있어 둔다
      if (!fs.existsSync(file)) {
        try {
          if (OWN.test(id) && only(path.join(this.root, id), (name, at) => name === 'work.json.tmp' || at === SOURCES))
            fs.rmSync(path.join(this.root, id), {recursive: true, force: true})
        } catch (error) {
          console.error(error)
        }
        continue
      }
      let work
      try {
        work = JSON.parse(read(file))
        work.documents = work.documents.filter(d => d.versions.length)
        work.messages.every(m => m.who.length)
        work.documents.every(d => d.name.length && d.versions.every(v => v.file.length))
        work.updated.localeCompare('')
        // 보호가 생기기 전의 대화는 잇지 않는다
        if (!work.desk) Object.assign(work, {protect: true, desk: {files: {}, sources: {}}, sent: 0, session: null})
        // 예전 연결 방식의 대화는 요약으로 잇는다
        if (work.session && work.link !== 'acp') Object.assign(work, {session: null, recap: true})
        // 기억에서 이름을 지우지 않고 연 대화다. 헤르메스는 첫머리를 저장해 두고 다시 쓴다
        if (work.session && work.protect && !work.veiled)
          Object.assign(work, {session: null, recap: true, past: [...(work.past || []), work.session]})
        work.link = 'acp'
        work.veiled = true
        // 이름을 바꾸기 전에 띄워 둔 물음
        for (const c of work.changes || [])
          if (c.what === '배운 것') Object.assign(c, {what: '기억한 것', key: c.key?.replace('배운 것', '기억한 것')})
        if (work.permission === 'never') delete work.permission // 묻지 않기는 앱을 켜 둔 동안만 간다
        // 가명을 확정하기 전에 꺼졌다. 아직 대화에 적지 않은 말이라 받기 전으로 되돌린다. 쓴 글은 입력 칸에 남아 있다
        if (work.pendingReview) {
          if (work.pendingReview.fresh) {
            this._clean(work.pendingReview)
            this._scrap(work)
            continue
          }
          this._rollback(work, work.pendingReview)
          this.save(work, work.updated)
        }
        if (work.stale) {
          this._settle(work)
          this.save(work, work.updated)
        }
        // 갑자기 꺼지기 전의 일에 하려던 말이 다음 일에 끼어들지 않게 한다
        if (work.queued) work.queued = work.queued.map(calm)
        // 적어 두지 않으면 켤 때마다 멈춘 때가 달라져, 다시 해도 메인이 그 결과를 잇지 못한다
        if (work.state === 'working' || (work.state === 'ready' && work.messages.some(m => m.who === 'teacher'))) {
          this._fail(work, 'off', '', Boolean(work.began && !this._pointed(work)))
          try {
            this.save(work, work.updated)
          } catch (error) {
            console.error(error)
          }
        }
        // 하던 일이 끝나면 바꾸기로 하고 꺼졌다
        if (work.shieldNext !== undefined) {
          protection.turn(work, work.shieldNext)
          this._drop(work)
          try {
            this.save(work, work.updated)
          } catch (error) {
            console.error(error)
          }
        }
        this.works.set(id, work)
        for (const doc of work.documents) this._recover(work, doc)
      } catch (error) {
        // 글자는 맞아도 속이 빈 기록과, 여는 데 걸리는 기록도 읽지 못한 것으로 친다. 하나 때문에 앱이 켜지지 않으면 안 된다
        // 끝내 잠겨 있거나 적을 자리가 없을 뿐 깨진 것이 아니다
        if (error instanceof WorkError || (work && error.syscall)) throw error
        // 폴더째 옆으로 옮겨 둔다. 자료와 문서는 그 안에 그대로 있고, 같은 번호의 새 일이 덮어쓰지 않는다.
        console.error(error)
        this.works.delete(id)
        this.broken.push(id)
        let at = path.join(this.root, `${UNREAD}${id}-${Date.now()}`)
        // 메인 대화는 바로 새로 적으므로 깨진 기록을 덮지 않게 치워 둔다
        try {
          fs.renameSync(path.join(this.root, id), at)
        } catch (error) {
          console.error(error)
          this.stuck++
          at = path.join(this.root, id)
          if (id === MAIN) setAside(file)
        }
        if (fs.existsSync(path.join(at, RESULTS)) && fs.readdirSync(path.join(at, RESULTS)).length)
          this.unread.push(path.join(at, RESULTS))
      }
    }
    if (!this.works.has(MAIN)) this.save(this._create({id: MAIN, session: null}, {title: '아테나'}))
    const main = this.get(MAIN)
    main.title = '아테나' // 전에 첫 말을 고쳐 이름까지 바뀐 것을 되돌린다
    // 남은 AI 대화와 이름표는 엔진이 켜져야 지운다. 폴더와 함께 번호까지 없어지지 않게 적어 둔다(sweepUp).
    for (const id of gone)
      try {
        const work = JSON.parse(fs.readFileSync(path.join(this.root, GONE + id, 'work.json'), 'utf8'))
        this._owe(main, {
          sessions: [...(work.past || []), work.session].filter(Boolean),
          books: work.protect || work.tagged ? [id] : []
        })
        this.save(main)
      } catch (error) {
        if (error.code !== 'ENOENT') console.error(error)
      }
    if (main.messages.some(m => gone.includes(m.work))) {
      main.messages = main.messages.filter(m => !gone.includes(m.work))
      this.save(main)
    }
    for (const id of gone)
      for (const place of [
        path.join(this.root, '..', '브라우저', id),
        path.join(this.root, '..', '폴더 사본', id),
        ...this.desks(id),
        path.join(this.deskRoot, GONE + id),
        path.join(this.root, GONE + id)
      ])
        try {
          fs.rmSync(place, {recursive: true, force: true})
        } catch (error) {
          console.error(error)
          break
        }
    // 미리 열어 두고 쓰지 않은 대화의 AI 폴더. 앱을 끌 때마다 하나씩 남는다. 앱이 여는 데 쓰는 두 파일만 있을 때
    // 치운다. 이 폴더는 자료 폴더를 따로 정해 켠 아테나도 함께 써서, 모르는 번호라고 다 치우면 안 된다.
    for (const id of fs.readdirSync(this.deskRoot))
      if (OWN.test(id) && !this.works.has(id))
        try {
          if (only(this.desk({id}), name => name === '앱.json' || name === '.hermes.md'))
            fs.rmSync(this.desk({id}), {recursive: true, force: true})
        } catch (error) {
          console.error(error)
        }
    this._sweep()
    try {
      this.school.mend()
      this.hermes.mend()
    } catch (error) {
      console.error(error)
    }
    // 읽지 못한 일이면 닫아만 둔다
    for (const told of main.messages)
      if (told.who === 'told' && told.open && !this.works.has(told.work)) told.open = false
    // 앱이 꺼지는 바람에 알리지 못한 결과
    for (const work of this.works.values())
      try {
        this._arrived(work)
      } catch (error) {
        console.error(error)
      }
    // 앱을 다시 켰으면 저절로 잇지 않고 다음 말에 함께 보낸다. 아직 끝나지 않은 일의 것은 끝난 뒤에 잇게 둔다
    const {ready} = this._due(main)
    if (ready.length) {
      main.left = [main.left, ...ready.map(m => m.then)].filter(Boolean).join('\n')
      for (const m of ready) delete m.then
      try {
        this.save(main, main.updated)
      } catch (error) {
        console.error(error)
      }
    }
    // 앱만 갑자기 죽으면 엔진은 살아남아 뒤에서 명령을 계속 돌린다. 끄게 하고, 그사이 끝난 결과는 저절로 잇지 않고
    // 교사의 다음 말에 함께 보낸다.
    try {
      this._gatherAll()
      this.back.clear()
      const notes = this.hermes.home('school-agent', '대화')
      for (const name of fs.existsSync(notes) ? fs.readdirSync(notes) : [])
        if (/\.(behind|ended|ended\.read)$/.test(name)) {
          if (name.endsWith('.behind')) fs.writeFileSync(path.join(notes, name.replace(/behind$/, 'halt')), '')
          fs.rmSync(path.join(notes, name), {force: true})
        }
    } catch (error) {
      console.error(error)
    }
  }
  // 베끼거나 이름을 되돌리다 꺼져 남은 임시 자리를 켤 때 치운다. 덜 베낀 자료가 다음 말에 AI에게 가지 않는다.
  _sweep() {
    const list = at => {
      try {
        return fs.readdirSync(at).map(name => path.join(at, name))
      } catch {
        return []
      }
    }
    for (const work of this.works.values())
      for (const at of [
        ...[SOURCES, RESULTS].map(name => this.folder(work, name)),
        ...list(this.folder(work, VERSIONS))
      ])
        for (const file of list(at))
          if (HALF.test(path.basename(file)))
            try {
              fs.rmSync(file, {recursive: true, force: true})
            } catch (error) {
              console.error(error)
            }
  }
  // 이름표 파일이 깨지면 그 이름을 함께 가려야 하는 다른 일도 보내지 않는다. 무엇 때문인지와 풀 길을 말한다.
  _torn(id) {
    const file = [...this.school.forms(), ...this.school.shared()].find(f => f.scope === id)
    return (
      (file
        ? `학교 양식 창에 넣은 "${file.name}"의`
        : id === MAIN
          ? '아테나와 나눈 대화의'
          : `"${this.works.get(id)?.title || '지난'}" 일의`) +
      ' 이름표 파일이 깨져 이름을 확인할 수 없어 멈췄습니다. ' +
      (file
        ? '그 파일을 빼고 다시 넣으면 됩니다.'
        : id === MAIN
          ? '설정의 "의견 보내기"로 알려 주세요. 보호를 끈 일은 그대로 할 수 있습니다.'
          : '그 일의 문서를 다른 곳에 저장해 둔 뒤 그 일을 지우면 다른 일은 다시 할 수 있습니다.')
    )
  }
  // 일의 기록에 적힌 이름으로 파일을 읽고 쓰고 지우는 곳은 모두 여기를 지난다. 다른 PC에서 가져온 기록이 일 폴더 밖을
  // 가리키면 멈춘다.
  folder(work, ...rest) {
    const home = path.join(this.root, work.id)
    const at = path.join(home, ...rest)
    if (path.dirname(home) !== path.normalize(this.root) || (at !== home && !at.startsWith(home + path.sep)))
      throw new Error('일 폴더 밖의 파일이 적혀 있다')
    return at
  }
  desk(work, ...rest) {
    return path.join(this.desks(work.id)[work.flip ? 1 : 0], ...rest)
  }
  // 보호를 바꾸면 다른 쪽을 쓴다(protect.cjs의 swap)
  desks(id) {
    return [id, id + '-2'].map(name => path.join(this.deskRoot, name))
  }
  get(id) {
    const work = this.works.get(id)
    if (!work) throw new WorkError('없는 일입니다.')
    return work
  }
  // 가명을 확정하는 중인 새 일은 아직 받은 것이 아니라 보이지 않는다. 열어서 말을 보태거나 줄 세울 수 없게 한다.
  list() {
    return [...this.works.values()]
      .filter(w => !w.pendingReview?.fresh)
      .sort((a, b) => b.updated.localeCompare(a.updated))
  }
  save(work, at = now()) {
    work.updated = at
    const file = this.folder(work, 'work.json')
    // 일하는 담당과 기다리는 허락, 물음, 뒤에서 도는 명령, 적지 못했다는 안내는 그때만 있는 것이라 적지 않는다
    keep(
      file,
      JSON.stringify(
        work,
        function (key, value) {
          return this === work && ['seats', 'permits', 'question', 'behind'].includes(key)
            ? undefined
            : this === work && key === 'messages'
              ? value.filter(m => !m.unsaved)
              : value
        },
        1
      )
    )
    if (!work.pendingReview?.fresh) this.emit('change', work)
  }

  // ChatGPT와 Claude 구독은 앱이 정해 둔 것이고(ais.cjs), 나머지는 교사가 헤르메스의 목록에서 골라 연결한 것이다.
  known(ai) {
    return Object.hasOwn(AIS, ai) || Object.hasOwn(this.picks, ai)
  }
  // 연결을 끊었거나 다른 PC에서 옮겨 온 일의 AI는 그 일에 적어 둔 이름으로 부른다
  nameOf(ai, work) {
    return AIS[ai]?.name || this.picks[ai]?.name || work?.aiName || 'AI'
  }
  // 헤르메스가 아는 이름(제공자:모델)
  modelOf(ai) {
    return AIS[ai]
      ? this.models[ai]
        ? `${AIS[ai].model.split(':')[0]}:${this.models[ai]}`
        : AIS[ai].model
      : `${ai}:${this.picks[ai]?.model}`
  }
  // 교사가 말하기 전에 엔진과 빈 대화를 하나 미리 열어 둔다. 여는 데 십여 초, 엔진까지 켜면 사십 초쯤 걸린다.
  // 말을 건네고 이만큼(밀리초) 지나 AI에게 닿았을 때 'sent'를 알린다. 이때 다음 대화를 열면 이 일의 첫 답이 늦어지지
  // 않는다. 그 전에 끝난 일도 미리 연 대화를 썼으므로 그대로 알리고, 그새 또 말을 건넸으면 그 말부터 다시 센다
  soon = 3000
  // 일하다 앱이 꺼진 일이 그때까지 만들어 둔 문서를 거둔다. 멈추기를 눌렀을 때와 같다. 가리개가 켜진 뒤에 한 번 하고,
  // 그 일에 온 말은 다 거두기를 기다린다(_reseat). AI가 도구를 쓰기 전에 꺼졌으면(began) 만든 것이 없다.
  reaping = new Map()
  unsavedWait = 10000
  // 일을 지우거나 보호를 켤 때마다 센다. 그 일의 글을 앞의 상태로 뽑아 가리던 답은 주지 않고(hub), 메인이 만들던 글은
  // 보내지 않고 다시 만든다(_fresh).
  _moved = 0
  realDay = realDay
  stillWait = 10000
  // 프로젝트마다 교사가 적어 둔 지침. 그 프로젝트의 모든 일이 따른다. 읽지 못하는 파일은 빈 것으로 보지 않고 덮어쓰지도
  // 않으며, 쓸 때마다 다시 읽어 본다.
  _directions = null
}
module.exports = {Works, document, WorkError, defaultDesk, parseEdits, status, summary, seatsIn}

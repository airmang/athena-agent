// 개발자 모드. 다른 PC의 헤르메스 게이트웨이에 있는 자기 에이전트와 아테나에서 일하려고 켜는 숨은 자리다.
// 꺼져 있으면 여기 있는 것은 아무것도 열리지 않는다. 가리기와는 상관이 없다.
// dev/door.cjs 교무수첩 문, dev/gate.cjs 서버와 로그인, dev/chat.cjs 세션과 대화, dev/device.cjs 이 PC의 명령
const fs = require('node:fs')
const os = require('node:os')
const {randomUUID} = require('node:crypto')
const path = require('node:path')
const {WorkError, keep, load} = require('./document.cjs')
const {peek} = require('./peek.cjs')
const {Door, FILE} = require('./dev/door.cjs')

const KEPT = '개발자 모드.json'
const FIRST = {
  on: false,
  way: 'here',
  url: '',
  login: true,
  token: '',
  profile: '', // 고르기 전에는 서버의 기본 에이전트
  profiles: [],
  device: '', // 서버가 이 PC를 알아보는 번호
  hands: {} // 이 PC에서 일해도 되는지 답한 것. 서버와 에이전트: 참이나 거짓
}

const GUIDE = `선생님의 학교 PC에서 아테나(교사용 앱)가 켜져 있으면, 그 PC의 터미널에서 이 명령으로 교무수첩을 읽고 적을 수 있다.
쓰는 법은 학교 PC(device="user")에서 아래를 돌리면 나온다.

sh ~/.athena/athena help

먼저 그것을 읽고, 되는 일과 지킬 것을 스킬로 적어 둬. 앞으로 할 일, 메모, 수업 메모, 업무분장, 교시 시각, 시간표, 학사일정을 묻거나 적어 달라고 하거나 한글, 엑셀 같은 문서를 만들어 달라고 하면 이 명령을 써.`

// 그 컴퓨터의 경로에서 이 PC에 쓸 수 있는 파일 이름만
const nameOf = where =>
  String(where)
    .split(/[\\/]/)
    .pop()
    .replace(/[:*?"<>|\r\n]/g, ' ')

class Dev {
  // tell(이름, 값): 화면에 알린다. crypt: safeStorage
  constructor({works, home, win, tell, crypt, version = '', door = new Door(works)}) {
    Object.assign(this, {works, win, tell, crypt, version, door, file: path.join(home, KEPT)})
    this.seen = new Set()
    this.now = {...FIRST, ...load(this.file, {})}
  }
  #keep(next) {
    Object.assign(this.now, next)
    keep(this.file, JSON.stringify(this.now))
  }
  get remote() {
    return this.now.on && this.now.way === 'remote'
  }
  // 앱을 켤 때. 켜 두었을 때만 교무수첩 문을 연다. 서버에는 에이전트 화면을 처음 볼 때 붙는다
  start() {
    if (this.now.on) return this.door.open()
  }
  #chat() {
    if (!this.now.on) throw new WorkError('개발자 모드가 꺼져 있습니다.')
    if (this.chat) return this.chat
    const {Chat} = require('./dev/chat.cjs')
    this.gate = this.#gate(this.now.url, this.#token())
    this.chat = new Chat(this.gate)
    this.chat.device = this.#device()
    this.chat.on('state', () => this.tell('dev', this.state()))
    const {Papers} = require('./dev/papers.cjs')
    this.papers = this.chat.papers = this.door.papers = new Papers(this.works, this.chat)
    this.chat.on('view', view => this.tell('remote', this.#seen(view)))
    this.chat.on('settled', view =>
      this.papers
        .settle(view)
        .then(() => this.tell('remote', this.#seen(this.chat.shown())))
        .catch(error => {
          console.error(error)
          this.chat.note(view, '만든 문서를 문서 칸에 넣지 못했습니다.')
        })
    )
    this.chat.on('list', () => this.tell('remote', null))
    return this.chat
  }
  // 화면에 넘길 대화. work: 이은 일의 번호
  #seen(view) {
    return {...view, work: this.papers.find(this.chat.view)?.id || null}
  }
  // 이 PC에서 일하기. 에이전트마다 처음 쓰려 할 때 한 번 묻고, 답을 적어 둔다
  #device() {
    const {Device} = require('./dev/device.cjs')
    if (!this.now.device) this.#keep({device: randomUUID()})
    return new Device({
      id: this.now.device,
      version: this.version,
      shell: this.works.hermes.shell,
      allowed: place => this.now.hands[place],
      ask: (_, id) => this.chat.consent(id)
    })
  }
  // 설정에서 고른 서버와 에이전트. 아직 붙기 전에도 chat.place와 같다
  get #place() {
    return `${this.now.url} ${this.now.profile}`
  }
  // project: 그 대화가 든 프로젝트의 번호
  #menu(line, key, project) {
    const {Menu} = require('electron')
    return new Promise((resolve, reject) => {
      let picked = false
      const go = (job, done) => () => {
        picked = true
        job().then(() => resolve(done), reject)
      }
      const to = line.targets.map(({id, name}) => ({
        label: name.replaceAll('&', '&&'),
        type: 'checkbox',
        checked: id === project,
        enabled: id !== project,
        click: go(() => line.move(key, id), `"${name}" 프로젝트로 옮겼습니다.`)
      }))
      if (project)
        to.push(
          {type: 'separator'},
          {label: '프로젝트에서 빼기', click: go(() => line.move(key), '프로젝트에서 뺐습니다.')}
        )
      Menu.buildFromTemplate([
        {label: '이름 바꾸기', click: () => resolve('rename')},
        {label: '다른 프로젝트로 옮기기', enabled: to.length > 0, submenu: to},
        {
          label: '보관하기',
          click: go(() => line.archive(key), '보관했습니다. 헤르메스 데스크톱의 보관함에서 꺼낼 수 있습니다.')
        }
      ]).popup({window: this.win(), callback: () => setTimeout(() => picked || resolve(''), 200)})
    })
  }
  #allow(yes) {
    const {chat} = this
    this.#keep({hands: {...this.now.hands, [this.#place]: yes}})
    if (!yes) chat.device.drop()
    chat.allow(yes)
    chat.client?.redeclareDevice()
    this.tell('dev', this.state())
    return this.state()
  }
  #gate(url, token) {
    const {Gate} = require('./dev/gate.cjs')
    return new Gate(this.win, url, token)
  }
  #token() {
    const {token} = this.now
    if (!token) return ''
    try {
      return this.crypt.decryptString(Buffer.from(token, 'base64'))
    } catch (error) {
      console.error(error)
      return ''
    }
  }
  // 게이트웨이에 적힌 에이전트의 이름. 데스크톱에서 보이는 이름과 같다
  async #names(gate) {
    const {profiles = []} = await gate.read('/api/profiles')
    return profiles.map(p => ({name: p.name, label: p.display_name?.trim() || p.name}))
  }
  state() {
    const {on, way, url, login, profile, profiles} = this.now
    return on
      ? {
          on,
          way,
          url,
          login,
          profile,
          profiles,
          label: way === 'remote' ? profiles.find(p => p.name === profile)?.label || profile : '',
          state: this.chat?.state || 'off',
          why: this.chat?.why || '',
          hands: this.now.hands[this.#place] ?? null, // 이 PC에서 일하기. 아직 묻지 않았으면 null
          guide: GUIDE
        }
      : {on}
  }
  async turn(on) {
    if (on === this.now.on) return this.state()
    if (on) await this.door.open()
    else {
      this.door.shut()
      await this.#forget()
      this.now = {...FIRST}
    }
    this.#keep({on})
    this.tell('dev', this.state())
    return this.state()
  }
  // 아직 로그인하는 중인 새 연결을 그만둔다
  #quit() {
    const {next} = this
    this.next = null
    next?.window?.destroy()
  }
  // 미리 본 파일의 사본. 다음 것을 볼 때, 연결을 지울 때, 앱을 끌 때 지운다
  #unsee(but) {
    for (const folder of this.seen) {
      if (folder === but) continue
      try {
        fs.rmSync(folder, {recursive: true, force: true})
        this.seen.delete(folder)
      } catch (error) {
        console.error(error) // 아직 쓰는 중이면 다음에 지운다
      }
    }
  }
  async #forget() {
    this.#unsee()
    this.#quit()
    const chat = this.#chat()
    chat.leave()
    chat.removeAllListeners()
    await this.gate.forget()
    await this.gate.leave()
    this.chat = this.gate = this.papers = this.door.papers = null
  }
  // 모두 지우기, 앱 끝내기
  async wipe() {
    if (this.now.on) await this.#forget()
    this.door.shut()
  }
  leave() {
    this.chat?.leave()
    this.#unsee()
  }
  #join() {
    const chat = this.#chat()
    if (!this.remote || !this.now.url) return
    if (chat.state === 'off') return chat.join(this.now.profile)
  }

  commands() {
    const chat = () => {
      const now = this.#chat()
      if (!this.remote) throw new WorkError('설정의 개발자 모드에서 원격 게이트웨이에 먼저 연결해 주세요.')
      return now
    }
    return {
      dev: () => this.state(),
      devTurn: ({on}) => this.turn(on === true),
      // 서버에 물어 로그인 방식과 프로필을 안다
      devLook: async ({url}) => {
        this.#chat()
        return this.#gate(url).look()
      },
      // 연결한다. token을 주면 토큰으로, 아니면 서버의 로그인 화면으로. 새 서버의 연결은 따로 만들어 로그인까지 된 뒤에
      // 바꾸므로, 그 전에 실패하거나 그만두면 쓰던 연결은 그대로다
      devJoin: async ({url, token = ''}) => {
        const line = this.#chat()
        const given = String(token).trim()
        const gate = this.#gate(url, given)
        this.#quit()
        this.next = gate
        const old = this.gate
        try {
          const found = await gate.look()
          if (!found.login && !given) throw new WorkError('이 서버는 세션 토큰으로 연결합니다. 토큰을 넣어 주세요.')
          const signed = await gate.check().then(
            () => true,
            error => {
              if (error.name !== 'Locked') throw error
              if (given) throw new WorkError('서버가 이 토큰을 받지 않았습니다. 토큰을 다시 확인해 주세요.')
              return this.next === gate && gate.login()
            }
          )
          // 창을 닫았거나, 그새 개발자 모드를 끄거나 로그아웃했다
          if (!signed || this.next !== gate) return this.state()
          const profiles = await this.#names(gate)
          const own = profiles.some(p => p.name === this.now.profile)
          const profile = own ? this.now.profile : (await gate.read('/api/profiles/active')).current
          if (this.next !== gate) return this.state()
          line.leave()
          this.gate = line.gate = gate
          this.#keep({
            way: 'remote',
            url: gate.base,
            login: found.login,
            // 이 PC에서 잠글 수 없으면 적어 두지 않고 앱을 끌 때까지만 쓴다
            token:
              given && this.crypt.isEncryptionAvailable() ? this.crypt.encryptString(given).toString('base64') : '',
            profile,
            profiles
          })
        } finally {
          if (this.next === gate) this.next = null
          // 쓰지 않게 된 서버의 로그인은 남기지 않는다. 같은 서버면 로그인도 같다
          const unused = this.gate === gate ? old : gate
          if (unused.base !== this.gate?.base) await unused.forget()
        }
        await line.join(this.now.profile)
        return this.state()
      },
      // 이 컴퓨터: 원격을 끊고 원래 아테나만 쓴다. 로그인은 남겨 다시 고르면 바로 붙는다
      devHere: () => {
        this.#chat().leave()
        this.#quit()
        this.#keep({way: 'here'})
        this.tell('dev', this.state())
        return this.state()
      },
      devLogout: async () => {
        this.#chat().leave()
        this.#quit()
        await this.gate.forget()
        this.gate.token = ''
        this.#keep({way: 'here', token: ''})
        this.tell('dev', this.state())
        return this.state()
      },
      devProfile: async ({name}) => {
        const now = chat()
        if (!this.now.profiles.some(p => p.name === name)) throw new WorkError('이 서버에 없는 에이전트입니다.')
        this.#keep({profile: name})
        await now.join(name)
        return this.state()
      },
      // 에이전트 화면
      air: async () => {
        await this.#join()
        // 게이트웨이에서 이름을 바꾸었으면 따라간다
        if (this.chat.state === 'on')
          await this.#names(this.gate)
            .then(profiles => this.#keep({profiles}))
            .catch(error => console.error(error.message))
        return {...this.state(), view: this.#seen(this.chat.shown())}
      },
      airAgain: () => chat().again(),
      airList: ({offset}) => chat().list(Number(offset) || 0),
      airOpen: ({key, title}) => chat().open(String(key), String(title || '')),
      airNew: () => chat().fresh(),
      airOlder: () => chat().older(),
      // 이은 일의 문서를 다른 곳(만든 문서, 찾기)에서 눌렀다
      airWork: async ({id}) => {
        const line = chat()
        await this.#join()
        const {remote, title} = this.works.get(id)
        if (remote?.at !== line.place) throw new WorkError('다른 서버나 에이전트의 대화입니다.')
        return line.openRoot(remote.key, title)
      },
      airSend: ({n, text, files, spot, from}) =>
        chat()
          .send(
            n,
            text,
            [].concat(files || []).filter(file => typeof file === 'string'),
            spot,
            from
          )
          // cut: 앞의 말은 지웠고 고친 말만 받지 않았다. end: 그새 더해져 이제 알린 말. 화면이 가리게 까닭과 함께 준다
          .catch(error => {
            const {cut, end, message} = error
            if (!cut && !end) throw error
            return {why: message, cut, end}
          }),
      airBranch: ({n, at}) => chat().branch(n, Number(at)),
      airRename: ({key, title}) => chat().rename(String(key), String(title).trim().slice(0, 100)),
      // 대화 줄의 메뉴. 한 것이 있으면 무엇을 했는지 준다
      airMenu: ({key, project}) => this.#menu(chat(), String(key), project),
      // 앞의 답에 든 문서를 문서 칸에 넣는다
      airKeep: async ({n, path: where}) => {
        const {view} = chat()
        if (n !== view.n || !view.key) throw new WorkError('그새 다른 대화로 바뀌었습니다.')
        if (view.running) throw new WorkError('에이전트가 일하는 중입니다. 답이 끝난 뒤에 다시 눌러 주세요.')
        await this.papers.gather(view, [String(where)])
        this.tell('remote', this.#seen(this.chat.shown()))
      },
      airFile: ({path: where}) => chat().file(String(where)),
      // 에이전트가 준 파일을 아테나의 미리보기로 본다
      airPeek: async ({path: where}) => {
        const line = chat()
        const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), '아테나 미리보기-'))
        this.seen.add(folder)
        this.#unsee(folder)
        const file = path.join(folder, nameOf(where))
        await line.file(String(where), file)
        return peek(file)
      },
      // 에이전트가 준 파일을 고른 자리에 받는다. 그만두면 아무것도 주지 않는다
      airSave: async ({path: where}) => {
        const {view} = chat()
        const {app, dialog} = require('electron')
        const {filePath} = await dialog.showSaveDialog(this.win(), {
          title: '파일 받기',
          defaultPath: path.join(app.getPath('downloads'), nameOf(where))
        })
        if (!filePath) return
        await this.papers.save(view, String(where), filePath)
        return {file: filePath}
      },
      airModels: () => chat().models(),
      airPick: ({n, model, provider, effort}) => chat().pick(n, {model, provider, effort}),
      airSettle: () => chat().settle(),
      airStop: () => chat().stop(),
      airAnswer: ({id, value}) => {
        const line = chat()
        return id === 'device' ? this.#allow(value === true) : line.answer(id, value)
      },
      devHands: ({on}) => {
        chat()
        return this.#allow(on === true)
      }
    }
  }
}

module.exports = {Dev, KEPT, FILE}

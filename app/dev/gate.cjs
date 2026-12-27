// 개발자 모드의 연결. 헤르메스 게이트웨이 서버 하나의 주소를 살피고, 서버의 로그인 화면을 앱 창으로 열고, 읽는 요청과
// 웹소켓에 붙을 한 번짜리 표를 받는다. 비밀번호는 서버의 화면에 넣고 아테나는 받지 않는다.
// 쿠키는 이 연결만 쓰는 방에 두고, 그 방은 그 서버 밖으로 가지 못한다. 앱이 이름 풀이를 꺼 두어 web.cjs의 프록시로 나간다.
const fs = require('node:fs')
const {createHash, randomUUID} = require('node:crypto')
const {isIPv4} = require('node:net')
const {BrowserWindow, net, session} = require('electron')
const {PORTAL} = require('../browser.cjs')
const {WorkError} = require('../document.cjs')
const web = require('../web.cjs')

const HOME = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/
const near = host => (isIPv4(host) ? HOME.test(host) : /^(localhost|\[::1\]|.+\.local)$/i.test(host))
const WAIT = 20000

// 적은 주소를 서버의 밑 주소로. 끝의 빗금과 물음은 뗀다
function baseOf(text) {
  const said = String(text || '').trim()
  const url = URL.parse(/^[a-z][a-z\d+.-]*:\/\//i.test(said) ? said : `https://${said}`)
  if (!said || !url || !/^https?:$/.test(url.protocol) || url.username)
    throw new WorkError('주소를 읽지 못했습니다. https://로 시작하는 주소를 적어 주세요.')
  if (PORTAL.test(url.href)) throw new WorkError('업무포털에는 연결하지 않습니다.')
  if (url.protocol === 'http:' && !near(url.hostname))
    throw new WorkError('인터넷 주소는 https만 됩니다. http는 이 PC나 집, 학교 안의 주소만 됩니다.')
  return url.origin + url.pathname.replace(/\/+$/, '')
}

class Gate {
  // host(): 앱의 큰 창. 연결 하나는 서버 하나만 안다. 쿠키를 두는 방도 서버마다 달라 다른 서버로 가지 않는다
  constructor(host, address, token = '') {
    Object.assign(this, {host, base: address ? baseOf(address) : '', token})
  }
  async #room() {
    return (this.room ||= (async () => {
      const {port, name, pass} = await web.pin(true)
      this.line = {port, name, pass}
      const room = session.fromPartition(
        `persist:gateway-${createHash('sha256').update(this.base).digest('hex').slice(0, 16)}`
      )
      room.setPermissionRequestHandler((_, __, done) => done(false))
      room.setPermissionCheckHandler(() => false)
      room.on('will-download', event => event.preventDefault())
      room.webRequest.onBeforeRequest(({url}, done) => done({cancel: !this.#mine(url)}))
      await room.setProxy({proxyRules: `http://127.0.0.1:${port}`, proxyBypassRules: '<-loopback>'})
      return room
    })())
  }
  #mine(url) {
    const {origin} = URL.parse(url) || {}
    return /^(data|blob):/.test(url) || Boolean(this.base && origin === new URL(this.base).origin)
  }
  // 이 서버에만 보낸다. {status, body}를 준다. 닿지 못하면 말로 알린다
  // bare: 로그인과 토큰을 싣지 않는다. 어떤 서버인지 아직 모르는 주소에 쓴다
  // to: 답을 읽지 않고 그 파일에 적는다
  async ask(path, {method = 'GET', bare = false, to = ''} = {}) {
    const {base, token} = this
    const room = await this.#room()
    return new Promise((resolve, reject) => {
      let out = null
      const far = () => {
        out?.destroy()
        reject(new WorkError('서버에 닿지 못했습니다. 주소와 인터넷 연결을 확인해 주세요.'))
      }
      const request = net.request({
        url: base + path,
        method,
        session: room,
        useSessionCookies: !bare,
        redirect: 'manual'
      })
      const timer = setTimeout(() => {
        request.abort()
        far()
      }, WAIT)
      request.setHeader('Origin', new URL(base).origin)
      if (token && !bare) request.setHeader('X-Hermes-Session-Token', token)
      request.on('login', ({isProxy, port}, done) =>
        isProxy && port === this.line.port ? done(this.line.name, this.line.pass) : done()
      )
      request.on('redirect', status => {
        clearTimeout(timer)
        request.abort()
        resolve({status, body: null})
      })
      request.on('response', response => {
        const parts = []
        out = to && response.statusCode === 200 ? fs.createWriteStream(to) : null
        out?.on('error', error => {
          clearTimeout(timer)
          request.abort()
          reject(error)
        })
        response.on('data', part => {
          timer.refresh() // 큰 파일도 오고 있는 동안은 기다린다
          if (out) out.write(part)
          else parts.push(part)
        })
        response.on('error', far)
        response.on('end', () => {
          clearTimeout(timer)
          if (out) return out.end(() => resolve({status: 200, body: null}))
          let body = null
          try {
            body = JSON.parse(Buffer.concat(parts).toString('utf8'))
          } catch {}
          resolve({status: response.statusCode, body})
        })
      })
      request.on('error', () => {
        clearTimeout(timer)
        far()
      })
      request.end()
    })
  }
  async read(path) {
    const {status, body} = await this.ask(path)
    if (status === 401 || status === 403 || (status >= 300 && status < 400)) throw new Locked()
    if (status !== 200 || !body) throw new WorkError(`서버가 답을 주지 않았습니다(${status}).`)
    return body
  }
  // 파일로 받는다. 다 받은 뒤에만 그 이름이 된다
  async save(path, to) {
    const part = `${to}.${randomUUID().slice(0, 8)}.받는중`
    try {
      const {status} = await this.ask(path, {to: part})
      if (status === 401 || (status >= 300 && status < 400)) throw new Locked()
      if (status !== 200)
        throw new WorkError(`서버가 파일을 주지 않았습니다(${status}). 그사이 지웠거나 옮겼을 수 있습니다.`)
      await fs.promises.rename(part, to)
    } finally {
      await fs.promises.rm(part, {force: true})
    }
  }
  // 어떻게 로그인하는 서버인지. {login: 로그인 화면이 있는지, version}
  async look() {
    const {status, body} = await this.ask('/api/status', {bare: true})
    if (status !== 200 || typeof body?.version !== 'string')
      throw new WorkError(
        '헤르메스 게이트웨이가 아닌 것 같습니다. 헤르메스 데스크톱에 넣은 주소와 같은지 확인해 주세요.'
      )
    return {
      base: this.base,
      login: body.auth_required === true,
      version: body.version
    }
  }
  // 로그인이나 토큰이 맞는지. 아니면 Locked
  check() {
    return this.read('/api/profiles/sessions?limit=1')
  }
  // 웹소켓 주소. 표는 30초 동안 한 번만 쓸 수 있어 붙을 때마다 받는다. 로그인되었는지도 이것으로만 안다
  async door(profile) {
    const url = new URL(this.base.replace(/^http/, 'ws') + '/api/ws')
    url.searchParams.set('profile', profile)
    if (this.token) url.searchParams.set('token', this.token)
    else {
      const {status, body} = await this.ask('/api/auth/ws-ticket', {method: 'POST'})
      if (status >= 500 || status === 429) throw new WorkError(`서버가 답을 주지 않았습니다(${status}).`)
      if (status !== 200 || !body?.ticket) throw new Locked()
      url.searchParams.set('ticket', body.ticket)
    }
    return url.href
  }
  // 서버의 로그인 화면을 연다. 표를 받을 수 있게 되면 닫고 true, 그냥 닫으면 false
  async login() {
    if (this.window) return this.window.focus()
    const room = await this.#room()
    const window = (this.window = new BrowserWindow({
      parent: this.host() || undefined,
      width: 480,
      height: 720,
      title: '게이트웨이 로그인',
      autoHideMenuBar: true,
      webPreferences: {session: room, sandbox: true, contextIsolation: true, nodeIntegration: false}
    }))
    const page = window.webContents
    page.setWindowOpenHandler(() => ({action: 'deny'}))
    const root = new URL(this.base).pathname.replace(/\/$/, '')
    const signing = url => {
      const {origin, pathname} = URL.parse(url) || {}
      return origin === new URL(this.base).origin && /^\/(login|auth)(\/|$)/.test(pathname.slice(root.length))
    }
    try {
      return await new Promise((resolve, reject) => {
        const done = () =>
          this.door('default').then(
            () => resolve(true),
            error => (error instanceof Locked ? page.loadURL(`${this.base}/login`).catch(() => {}) : reject(error))
          )
        for (const moving of ['will-navigate', 'will-redirect'])
          page.on(moving, event => {
            if (signing(event.url)) return
            event.preventDefault()
            // 로그인을 마치면 서버의 첫 화면으로 간다. 그 화면은 열지 않는다
            if (this.#mine(event.url)) done()
            else
              reject(
                new WorkError(
                  '이 서버는 다른 누리집에서 로그인합니다. 아직 아이디와 비밀번호로 로그인하는 서버만 됩니다.'
                )
              )
          })
        window.on('closed', () => resolve(false))
        page.loadURL(`${this.base}/login`).catch(error => {
          if (error.code !== 'ERR_ABORTED' && !window.isDestroyed())
            reject(new WorkError('로그인 화면을 열지 못했습니다. 주소와 인터넷 연결을 확인해 주세요.'))
        })
      })
    } finally {
      this.window = null
      if (!window.isDestroyed()) window.destroy()
    }
  }
  // 로그인을 지운다
  async forget() {
    this.window?.destroy()
    if (!this.base) return
    const room = await this.#room()
    await room.clearStorageData()
    await room.clearCache()
  }
  async leave() {
    this.window?.destroy()
    if (this.room) await web.pin(false)
    this.room = null
  }
}
// 로그인이 없거나 끝났다
class Locked extends WorkError {
  constructor() {
    super('로그인이 필요합니다.')
    this.name = 'Locked'
  }
}

module.exports = {Gate, Locked, baseOf}

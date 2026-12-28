// 이 PC에서 일하기. 개발자 모드의 에이전트가 이 PC의 명령을 쓴다. 헤르메스 데스크톱의 "Execution on this computer"와
// 같은 규격이라, 서버는 아테나를 데스크톱처럼 대한다. 허락받은 에이전트의 대화에만 표(grant)를 주고, 표가 있는 명령만 돌린다.
// 위험한 명령을 물을지는 그 에이전트의 허락 설정대로 서버가 정한다. 화면 조작은 하지 않는다.
const {spawn} = require('node:child_process')
const {randomBytes} = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const WINDOWS = process.platform === 'win32'
const LIFE = 12 * 3600 // 표를 쓸 수 있는 시간(초)
const MOST = 1 << 20 // 명령의 출력은 마지막 1MB만 돌려준다
const REST = 250 // 셸이 끝난 뒤 남은 출력을 기다리는 시간. 뒤에 띄워 둔 일은 끝나기를 기다리지 않는다
const REFUSED = 4403
const FOREIGN = 4404
const BROKEN = 4500
// 에이전트의 명령에 넘기지 않는 환경값. 데스크톱과 같다
const SECRET =
  /TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|_KEY$|^(HERMES|npm_config|npm_package|pnpm_config|ELECTRON|SCHOOL)_/i

const quote = text => `'${text.replaceAll("'", "'\\''")}'`
// C:\Users\me를 Git Bash의 /c/Users/me로
const inShell = where =>
  WINDOWS ? where.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`).replaceAll('\\', '/') : where
// 깔려 있는 bash. 윈도의 System32에 있는 bash는 다른 것(WSL)이라 찾지 않는다
function bashOf(own) {
  const {ProgramFiles = '', LOCALAPPDATA = ''} = process.env
  const places = WINDOWS
    ? [
        ...[path.join(ProgramFiles, 'Git'), path.join(LOCALAPPDATA, 'Programs', 'Git')].map(at =>
          path.join(at, 'bin', 'bash.exe')
        ),
        own
      ]
    : ['/bin/bash', '/usr/bin/bash']
  return places.find(at => at && fs.existsSync(at)) || ''
}
// talk: 이 명령을 부탁한 대화. 교무수첩 문(door.cjs)이 어느 대화의 문서인지 안다
function envOf(talk) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !SECRET.test(name)))
  // Git Bash가 /로 시작하는 인자를 윈도 경로로 바꾸지 않게
  env.ATHENA_TALK = String(talk).replace(/[^\w-]/g, '')
  return WINDOWS ? {MSYS_NO_PATHCONV: '1', MSYS2_ARG_CONV_EXCL: '*', ...env} : env
}
// 딸린 프로그램까지 끈다. 윈도의 taskkill은 부모가 먼저 끝난 것을 놓치므로, 남은 것은 셸의 묶음(group)으로 한 번 더 끈다
function kill(child, bash, group) {
  if (WINDOWS)
    spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {windowsHide: true, stdio: 'ignore'})
      .on('error', () => child.kill())
      .on('close', () => {
        if (group)
          spawn(bash, ['-c', `kill -9 -- -${group}`], {windowsHide: true, stdio: 'ignore'}).on('error', () => {})
      })
  else
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      // 이미 끝났다
    }
}
// 명령 하나. {done, stop}을 준다
function run(bash, {command, cwd, login, stdin, session_id: talk, timeout_s: seconds}) {
  const script = cwd ? `cd -- ${quote(cwd)} || exit 126\n${command}` : command
  const note = WINDOWS && path.join(os.tmpdir(), `athena-${randomBytes(8).toString('hex')}`) // 셸이 제 묶음의 번호를 적는 곳
  const child = spawn(bash, [login ? '-lc' : '-c', note ? `echo $$ > ${quote(inShell(note))}\n${script}` : script], {
    cwd: os.homedir(),
    detached: !WINDOWS,
    env: envOf(talk),
    windowsHide: true
  })
  const heard = []
  let size = 0
  let truncated = false
  let ended = null
  let stop
  const done = new Promise(resolve => {
    let over = false
    const finish = (code, more = '') => {
      if (over) return
      over = true
      clearTimeout(timer)
      if (note) fs.rmSync(note, {force: true})
      // 잘린 자리가 글자 가운데면 그 글자는 버린다
      const kept = Buffer.concat(heard).subarray(-MOST)
      let from = 0
      while (truncated && from < 4 && (kept[from] & 0xc0) === 0x80) from++
      resolve({
        output: kept.subarray(from).toString() + (ended?.said ?? more),
        exit_code: ended?.code ?? code,
        truncated
      })
    }
    stop = (code, said) => {
      if (over || ended) return
      ended = {code, said}
      kill(child, bash, note && fs.existsSync(note) && Number(fs.readFileSync(note, 'utf8')))
    }
    const timer = setTimeout(() => stop(124, `\n[Command timed out after ${seconds}s]`), seconds * 1000)
    // 끝난 뒤에도 받아서 버린다. 뒤에 띄워 둔 일이 막히지 않는다
    const hear = data => {
      if (over) return
      heard.push(data)
      size += data.length
      truncated ||= size > MOST
      while (size - heard[0].length >= MOST) size -= heard.shift().length
    }
    child.stdout.on('data', hear)
    child.stderr.on('data', hear)
    child.on('error', error => finish(127, error.message))
    child.on('exit', code => setTimeout(finish, REST, code ?? 1))
    child.on('close', code => finish(code ?? 1))
  })
  child.stdin.on('error', () => {}) // 읽지 않고 끝나는 명령
  child.stdin.end(stdin ?? '')
  return {done, stop: () => stop(130, '\n[Command cancelled]')}
}

class Device {
  // id: 이 PC의 번호, shell: 명령 부품(shell.cjs), allowed(에이전트): true, false, 아직 묻지 않았으면 undefined
  // ask(에이전트, 부탁의 번호): 선생님께 묻고 답을 적어 둔 뒤 그 답을 준다
  constructor({id, version, shell, allowed, ask}) {
    Object.assign(this, {id, version, shell, allowed, ask})
    this.grants = new Map() // 표: {agent, session, until}
    this.running = new Map() // 명령의 번호: {agent, session, stop}
  }
  // 서버에 알리는 이 PC. 막아 둔 에이전트에게는 알리지 않는다
  tell(agent) {
    if (this.allowed(agent) === false) return null
    const build = Number(os.release().split('.')[2]) // 윈도 11도 이름은 10이라고 한다
    return {
      device_id: this.id,
      mode: 'always',
      os: {win32: 'windows', darwin: 'macos'}[process.platform] || 'linux',
      os_version: `${WINDOWS && build >= 22000 ? os.version().replace('10', '11') : os.version()} (${os.release()})`,
      arch: process.arch,
      hostname: os.hostname(),
      username: os.userInfo().username,
      home: os.homedir(),
      shell: WINDOWS ? 'Git Bash' : 'bash',
      shell_available: true, // 없으면 허락할 때 받는다
      cwd: inShell(os.homedir()),
      temp_dir: inShell(os.tmpdir()),
      computer_use: false,
      app_version: this.version
    }
  }
  // 막거나 연결을 끊었다. 준 표를 거두고 돌던 명령을 멈춘다
  drop() {
    this.grants.clear()
    for (const {stop} of this.running.values()) stop()
  }
  // 서버의 부탁 하나. agent: 부탁한 에이전트
  async answer(agent, {id, method, params, respond, fail}) {
    const session = params.session_id
    if (params.device_id !== this.id) return fail(FOREIGN, 'This window is a different device.')
    const mine = held => held?.agent === agent && held.session === session
    if (method === 'device.authorize') {
      if (!(this.allowed(agent) ?? (await this.ask(agent, id)))) return respond({denied: true, reason: 'off'})
      if (!bashOf(this.shell.bash) && !(await this.shell.get()))
        return respond({denied: true, reason: 'Git Bash could not be installed on this computer'})
      // 기다리는 사이 막았다
      if (!this.allowed(agent)) return respond({denied: true, reason: 'off'})
      const grant = randomBytes(24).toString('base64url')
      this.grants.set(grant, {agent, session, until: Date.now() + LIFE * 1000})
      return respond({grant, scope: 'session', expires_in_s: LIFE})
    }
    if (method === 'device.exec') {
      const held = this.grants.get(params.grant)
      if (!this.allowed(agent) || !mine(held) || held.until < Date.now())
        return fail(REFUSED, 'Unknown or expired grant: the user has not allowed this action.')
      if (this.running.has(params.exec_id)) return fail(REFUSED, 'A command with this exec id is already running.')
      const bash = bashOf(this.shell.bash)
      if (!bash) return fail(BROKEN, 'Git for Windows is needed to run commands on this computer.')
      const seconds = Math.min(Math.max(Number(params.timeout_s) || 180, 1), 86400)
      const {done, stop} = run(bash, {...params, timeout_s: seconds})
      this.running.set(params.exec_id, {agent, session, stop})
      const result = await done
      this.running.delete(params.exec_id)
      return respond(result)
    }
    if (method === 'device.cancel') {
      const one = this.running.get(params.exec_id)
      if (mine(one)) one.stop()
      return respond({cancelled: mine(one)})
    }
    if (method === 'device.release')
      return respond({released: mine(this.grants.get(params.grant)) && this.grants.delete(params.grant)})
    return fail(-32601, `no handler for server request: ${method}`)
  }
}

module.exports = {Device}

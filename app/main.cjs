const fs = require('node:fs')
const path = require('node:path')
// 정식 판에는 beta.cjs가 없으므로 베타가 쓰던 두 파일만 직접 지운다.
function clearBetaFiles(home) {
  for (const name of ['사용 기록.json', '사용 기록.json.tmp']) {
    try {
      fs.rmSync(path.join(home, name), {force: true})
    } catch (error) {
      console.error(error)
    }
  }
}
module.exports = {clearBetaFiles}
if (!process.versions.electron) return

const electron = require('electron')
const {app, BrowserWindow, clipboard, dialog, ipcMain, Notification, powerMonitor, screen, session, shell, Menu, Tray} =
  electron
const {pathToFileURL} = require('node:url')
// 개발용 PC에서만 쓰는 설정. 설치한 앱은 읽지 않는다.
if (!app.isPackaged)
  try {
    process.loadEnvFile(path.join(__dirname, '..', '.env.local'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
const {Works, WorkError} = require('./work.cjs')
const {planned} = require('./plan.mjs')
const desk = require('./desk.cjs')
const aside = require('./aside.cjs')
const float = require('./float.cjs')
const bell = require('./bell.cjs')
const tool = require('./tool.cjs')
const web = require('./web.cjs')
const term = require('./term.cjs')
const webtool = require('./webtool.cjs')
const {reason} = require('./document.cjs')
const commandsOf = require('./commands.cjs')
const dev = require('./dev.cjs')
// 베타 판에만 든다. 정식 판에는 파일이 없고, 소스로 켠 앱은 세거나 보내지 않는다
let beta = null
if (app.isPackaged)
  try {
    beta = require('./beta.cjs')
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') console.error(error)
  }

if (process.env.SCHOOL_AGENT_HOME) app.setPath('userData', path.resolve(process.env.SCHOOL_AGENT_HOME))
// 스토어 앱이 AppData에 쓴 파일은 한글 같은 다른 프로그램에 보이지 않아 사용자 폴더에 둔다.
else if (process.windowsStore) app.setPath('userData', path.join(app.getPath('home'), '.athena'))
const page = pathToFileURL(path.join(__dirname, 'index.html')).href
let pendingSends = 0 // 자료를 살피는 동안 화면에서 보내기를 기다리는 말
// commands: 화면이 부르는 명령의 표(commands.cjs), leaving: 앱을 끝내는 중
let win
let works
let commands
let developer // 개발자 모드
let tray
let resting
let leaving = false
// 오류 보내기에 쓸 최근 오류. 오류 글에는 파일 이름이나 답이 섞일 수 있어 오류의 종류와 코드에서 난 자리만 남긴다. 이
// PC 밖으로 저절로 나가지 않는다.
const errors = []
const complain = console.error
console.error = (...args) => {
  const lines = require('node:util')
    .format(...args)
    .split('\n')
  const kind = lines
    .map(l => l.match(/^\s*(\w*(?:Error|Exception))\b/)?.[1])
    .filter(Boolean)
    .at(-1)
  errors.push(
    [
      `${new Date().toLocaleString('ko-KR')} ${kind || '알림'} ${args.find(a => a?.code)?.code || ''}`,
      ...lines
        .map(l => l.match(/^\s*(?:at .*?|File ".*?)([\w.-]+\.(?:c?js|mjs|py))(?:"?, line |:)(\d+)/))
        .filter(Boolean)
        .slice(0, 8)
        .map(m => `  ${m[1]}:${m[2]}`)
    ].join('\n')
  )
  if (errors.length > 8) errors.shift()
  complain(...args)
}
const picked = new Set() // 교사가 고르거나 끌어다 놓거나 붙여 넣은 파일만 받는다
// 붙여 넣은 것을 두는 자리. 일을 맡기면 일의 폴더로 옮겨 가므로, 앱을 켤 때 쓰던 글에 딸린 것만 남기고 비운다
const {pasted} = desk

// 앱을 다시 켤 때 넘길 것. 설치한 앱은 아무것도 넘기지 않는다(탐색기에서 받았던 파일이 다시 붙지 않게). 개발 실행은
// 시작 파일이 있어야 한다.
const anew = () => (app.isPackaged ? [] : process.argv.slice(1).filter(arg => arg !== '--hidden'))
// 끝내는 중(하던 일을 멈추고 도구와 엔진을 닫는 십여 초)에 다시 켜면 여기에 적어 두고, 다 끝난 뒤 새로 켠다. 넘어온
// 파일도 함께 넘긴다.
// null이면 아무도 켜지 않았고, false면 설치나 제거가 끝내기를 기다리므로 켜지 않는다.
let back = null
function comeBack(files = []) {
  if (back === false) return
  if (!back)
    new Notification({title: '아테나를 끝내는 중입니다', body: '다 끝나면 다시 켭니다. 잠시만 기다려 주세요.'}).show()
  back = [...(back || []), ...files]
}
const sure = (message, detail, yes = '지우기') =>
  dialog.showMessageBoxSync(win, {
    type: 'warning',
    message,
    detail,
    buttons: ['그대로 두기', yes],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  }) === 1
// 가릴 수 없는 것이 AI에게 갈 때 띄우는 경고 창. 답을 기다리지 않고 일은 그대로 이어진다.
const CAUTION = {
  브라우저: ['브라우저에서는', 'AI가 웹 화면을 직접 읽습니다. 학생 정보가 보이는 화면은 열지 마세요.'],
  사진: [
    '사진에서는',
    'AI가 선생님이 넣은 사진을 그림째 봅니다. 이 PC에서 읽은 이름과 번호는 [학생1] 같은 표시로 바꿔 보내지만, 얼굴과 읽지 못한 글자(손글씨, 흐린 글자)는 그대로 보입니다. 보이면 안 되는 사진은 파일 옆의 "그림째 보냄"을 눌러 글자만 보내기로 바꿔 주세요.'
  ],
  '사진 원본': [
    '사진의 원본에서는',
    'AI가 짠 코드가 그림이나 동영상을 만들려고 사진의 원본을 씁니다. 사진 속 이름표나 얼굴은 가려지지 않습니다.'
  ],
  그림: [
    '그림에서는',
    '이 PC에 있는 그림을 AI가 그림째 보거나 새 그림의 바탕으로 쓰려고 그대로 보냅니다. 새 그림은 OpenAI가 그립니다. 그림 속 이름표나 얼굴은 가려지지 않습니다.'
  ],
  형식: [
    '이 파일에서는',
    '아테나가 읽지 못하는 형식의 파일은 가리지 못하고 원본 그대로 AI에게 갑니다. 학생 정보가 들어 있으면 보내기 전에 파일 옆의 ×를 눌러 빼 주세요.'
  ],
  '내려받은 파일': ['내려받은 이 파일에서는', '아테나가 읽지 못하는 형식이라 가리지 못하고 AI가 원본 그대로 씁니다.']
}
// what: 까닭 하나나 여럿. 함께 넣은 자료의 까닭은 한 창에 모은다. on: 자료를 넣은 창
function caution(what, on = win) {
  const list = [].concat(what).filter(name => Object.hasOwn(CAUTION, name))
  what = list[0]
  if (leaving || !on || desk.prefs.unwarned || !list.length) return
  const where = list.length > 1 ? '넣은 자료에서는' : CAUTION[what][0]
  const note = list.map(name => CAUTION[name][1]).join('\n\n')
  const detail =
    what === '브라우저'
      ? `${note} ${desk.prefs.web === 'edge' ? '새로 뜬 엣지 창에서 AI가 하는 일을 볼 수 있습니다.' : 'AI가 하는 일은 대화 옆 웹 화면에서 볼 수 있습니다.'}`
      : note
  return dialog
    .showMessageBox(on, {
      type: 'warning',
      title: '아테나',
      message: `${where} 이름과 개인정보를 다 가리지 못합니다.`,
      detail,
      buttons: ['확인'],
      checkboxLabel: '다시 보지 않기'
    })
    .then(({checkboxChecked}) => {
      if (checkboxChecked) desk.commands.setPrefs({unwarned: true})
    })
    .catch(console.error)
}
ipcMain.on('pending-sends', (event, n) => {
  if (win && event.sender === win.webContents && event.senderFrame?.url === page && Number.isSafeInteger(n) && n >= 0)
    pendingSends = n
})
ipcMain.handle('do', async (event, name, args = {}) => {
  if (!win || event.sender !== win.webContents || event.senderFrame?.url !== page || !Object.hasOwn(commands, name))
    return {error: '허용되지 않은 요청입니다.'}
  try {
    const ok = await commands[name](args)
    // 이미 맡긴 말이다. 쓰던 글을 못 지웠다고 실패로 알리면 두 번 보내게 된다
    if (name === 'start' || name === 'say')
      try {
        desk.sent(args.id ?? (args.protect === false ? 'bare' : null), args)
      } catch (error) {
        console.error(error)
      }
    return {ok}
  } catch (error) {
    if (!(error instanceof WorkError)) console.error(error)
    const other = '하던 것을 끝내지 못했습니다.'
    const why = reason(error, other)
    return {
      error:
        why === other || why === '문서를 처리하지 못했습니다.'
          ? `${why} 다시 해도 안 되면 설정의 "의견·오류와 정보"에서 알려 주세요.`
          : why
    }
  }
})

// 큰 창을 열어 그 일을 보인다. 끝났다는 알림이나 트레이의 하는 일을 눌렀을 때.
function show(id, text) {
  open()
  tell('show', id, text)
}
// 창을 막 열었으면 화면을 읽은 뒤에 알린다
function tell(...what) {
  const go = () => win?.webContents.send(...what)
  win.webContents.isLoadingMainFrame() ? win.webContents.once('did-finish-load', go) : go()
}
// 탐색기의 "보내기 > 아테나에 맡기기"나 아이콘에 끌어다 놓아 넘어온 파일. 큰 창을 열어 지금 보는 일의 자료로 넣기만
// 하고 보내지는 않는다. 폴더는 안의 파일로 편다.
// 끊긴 네트워크 폴더의 파일이면 확인이 오래 걸릴 수 있어 창부터 열고, 있는 것만 넣는다.
const handed = argv => (app.isPackaged ? argv.slice(1).filter(a => !a.startsWith('-') && path.isAbsolute(a)) : [])
async function take(argv) {
  open()
  const paths = handed(argv)
  const files = (
    await Promise.all(
      paths.map(f =>
        fs.promises.stat(f).then(
          s => (s.isFile() || s.isDirectory()) && f,
          () => false
        )
      )
    )
  ).filter(Boolean)
  if (!paths.length || !win) return
  files.forEach(f => picked.add(f))
  const tell = () => {
    if (files.length) win?.webContents.send('files', files)
    else win?.webContents.send('notice', '넣을 수 있는 파일이 없습니다. 파일이 그 자리에 있는지 확인해 주세요.')
  }
  win.webContents.isLoadingMainFrame() ? win.webContents.once('did-finish-load', tell) : tell()
}
// 창을 닫고 두 시간까지는 엔진과 대화를 켜 둔다. 한 시간 수업을 하고 돌아와도 다시 켜기를 기다리지 않는다.
function rest() {
  clearTimeout(resting)
  resting = setTimeout(() => {
    if (!win && !works.running.size) works.rest().catch(console.error)
  }, 7200000)
}
// 윈도에 로그인할 때 창 없이 켜졌으면 엔진과 대화를 미리 연다. 켠 직후의 첫 일이 늦는 것은 대부분 엔진을 켜는 시간이다.
// 창을 열지 않으면 두 시간 뒤에 끈다.
// 로그인 직후에는 다른 프로그램도 켜지므로 20초 비킨다. 아직 쓴 적이 없거나 AI 연결을 끊었거나 남은 메모리가 2GB보다
// 적으면 전처럼 창을 열 때 켠다.
function warm() {
  setTimeout(() => {
    const joined = works.ai === 'chatgpt' ? works.hermes.connected() : works.known(works.ai)
    if (
      win ||
      leaving ||
      !joined ||
      require('node:os').freemem() < 2 ** 31 ||
      !works.list().some(work => work.messages.length)
    )
      return
    works.prepare()
    rest()
  }, 20000)
}
function open() {
  clearTimeout(resting)
  if (win) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    return
  }
  // 닫을 때의 크기와 자리로 연다. 그 자리가 지금 모니터에 다 들어오지 않으면(모니터를 뺐으면) 처음 크기로 연다.
  const seat = path.join(app.getPath('userData'), '창.json')
  let kept = {}
  try {
    kept = JSON.parse(fs.readFileSync(seat, 'utf8')) || {}
  } catch {
    /* 처음 켰다 */
  }
  const seen =
    [kept.x, kept.y, kept.width, kept.height].every(Number.isFinite) &&
    screen
      .getAllDisplays()
      .some(
        ({workArea: a}) =>
          kept.x >= a.x - 10 &&
          kept.y >= a.y - 10 &&
          kept.x + kept.width <= a.x + a.width + 10 &&
          kept.y + kept.height <= a.y + a.height + 10
      )
  // 1366×768 노트북에서는 880이 화면 밖으로 나간다
  const tint = desk.overlay()
  const room = screen.getPrimaryDisplay().workAreaSize
  win = new BrowserWindow({
    ...(seen
      ? {x: kept.x, y: kept.y, width: kept.width, height: kept.height}
      : {width: Math.min(1360, room.width), height: Math.min(880, room.height)}),
    minWidth: 900,
    minHeight: 560,
    show: false,
    backgroundColor: tint.color,
    autoHideMenuBar: true,
    ...(process.platform === 'win32' ? {titleBarStyle: 'hidden', titleBarOverlay: tint} : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  if (seen && kept.max) win.maximize()
  win.on('close', event => {
    // 닫으면 끝내기로 정했으면 메뉴의 끝내기와 같은 길로 끝낸다. 창은 하던 일을 멈춘 뒤에 닫힌다.
    if (!leaving && desk.leaves(win)) {
      event.preventDefault()
      return quit()
    }
    if (!leaving && pendingSends > 0 && !sureClose()) return event.preventDefault()
    try {
      fs.writeFileSync(seat, JSON.stringify(aside.was(win) || {...win.getNormalBounds(), max: win.isMaximized()}))
    } catch (error) {
      console.error(error)
    }
  })
  desk.dress(win)
  // 답에 든 링크는 창 안에서 열지 않고 선생님의 브라우저로 연다.
  const out = address => {
    if (/^https?:\/\//i.test(address)) shell.openExternal(address).catch(console.error)
  }
  win.webContents.setWindowOpenHandler(({url}) => {
    out(url)
    return {action: 'deny'}
  })
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.webContents.on('context-menu', (_, at) => {
    const items = at.isEditable
      ? [
          {label: '잘라내기', role: 'cut', enabled: at.editFlags.canCut},
          {label: '복사', role: 'copy', enabled: at.editFlags.canCopy},
          {label: '붙여넣기', role: 'paste', enabled: at.editFlags.canPaste},
          {type: 'separator'},
          {label: '모두 선택', role: 'selectAll'}
        ]
      : [
          ...(/^https?:\/\//i.test(at.linkURL)
            ? [
                {label: '브라우저에서 열기', click: () => out(at.linkURL)},
                {
                  label: '주소 복사',
                  click: () => {
                    clipboard.writeText(at.linkURL).catch(console.error)
                  }
                }
              ]
            : []),
          ...(at.selectionText.trim() ? [{label: '복사', role: 'copy'}] : [])
        ]
    if (items.length) Menu.buildFromTemplate(items).popup({window: win})
  })
  // 화면이 멎거나 꺼지면 화면만 다시 띄운다. 맡긴 일은 화면과 따로 돌아서 그대로 이어진다.
  const page_ = win.webContents
  let asking = false
  let gone = 0
  const again = (message, detail, dead) => {
    if (asking || leaving || page_.isDestroyed()) return
    asking = true
    const yes =
      dialog.showMessageBoxSync(win, {
        type: 'warning',
        message,
        detail: `${detail} 맡긴 일은 멈추지 않고 계속됩니다. 쓰던 글은 조금 전까지 적어 둔 것이 남습니다.`,
        buttons: [dead ? '창 닫기' : '기다리기', '화면 다시 띄우기'],
        defaultId: 1,
        cancelId: 0,
        noLink: true
      }) === 1
    asking = false
    if (page_.isDestroyed()) return
    // 꺼진 화면은 기다려도 돌아오지 않는다. 창만 닫고 트레이에 남는다
    if (yes) page_.reload()
    else if (dead) win.destroy()
  }
  win.on('unresponsive', () => again('화면이 멎었습니다.', '잠시 기다리면 풀릴 수도 있습니다.'))
  page_.on('render-process-gone', (_, {reason}) => {
    if (reason === 'clean-exit' || leaving) return
    console.error(new Error(`화면이 꺼짐: ${reason}`))
    // 한 번은 묻지 않고 다시 띄운다. 1분 안에 또 꺼지면 묻는다.
    if (Date.now() - gone > 60000) {
      gone = Date.now()
      page_.reload()
    } else again('화면이 다시 꺼졌습니다.', '다시 띄워도 같으면 아테나를 끝냈다가 켜 주세요.', true)
  })
  win.once('ready-to-show', async () => {
    win.show()
    for (const what of works.untold()) await caution(what)
  })
  win.on('closed', () => {
    pendingSends = 0
    tool.close()
    aside.close()
    win = null
    setImmediate(() => {
      if (!leaving) web.place()
    }) /* 앱을 끝내며 닫을 때 새 창을 만들면 끝나지 않는다 */
    desk.flush()
    works.hermes.cancel()
    works.uncheck()
    rest()
  })
  win.loadURL(page)
  // 오래 걸리는 엔진은 바로 켜고, 문서 도구와 대화는 첫 화면을 다 그릴 만큼 지난 뒤에 연다. 한꺼번에 켜면 프로그램
  // 대여섯 개가 화면과 다투어 창이 늦게 보인다.
  works.wake()
  win.webContents.once('did-finish-load', () =>
    setTimeout(() => {
      if (win) works.prepare()
    }, 500)
  )
}

const sureClose = () =>
  dialog.showMessageBoxSync(win, {
    type: 'question',
    message: '자료를 살피고 보내는 중인 말이 있습니다.',
    buttons: ['잠시 기다리기', '보내지 않고 닫기'],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  }) === 1
const waiting = () => pendingSends > 0 || desk.sending() // 자료를 살피고 보내는 중인 말
const behind = () => works.list().some(w => w.behind) // 뒤에서 도는 명령
function sureQuit() {
  if (!works.running.size && !behind()) return !waiting() || sureClose()
  const what = works.running.size ? '그 일은' : '뒤에서 도는 명령이'
  const detail = waiting()
    ? `지금 끝내면 ${what} 멈추고, 자료를 살피는 중인 말은 보내지 않습니다.`
    : `지금 끝내면 ${what} 멈춥니다.`
  return (
    dialog.showMessageBoxSync({
      type: 'question',
      message: '아직 하고 있는 일이 있습니다.',
      detail,
      buttons: ['계속 하기', '멈추고 끝내기'],
      cancelId: 0,
      noLink: true
    }) === 1
  )
}
const reopen = () => (leaving ? comeBack() : open())
function quit() {
  if (sureQuit()) app.quit()
}

// 로그인할 때 창 없이 켠다. 윈도의 시작 앱 목록에 이 이름으로 보인다.
const login = {name: '아테나', args: ['--hidden']}
function settle() {
  // 스토어 앱은 묶음의 설정(app/store/extensions.xml)으로 켜지고, 끄는 것은 윈도 설정에서 한다.
  const store = process.windowsStore
  if (!store) app.setAppUserModelId('kr.schoolagent.athena')
  const asked = path.join(app.getPath('userData'), '로그인할 때 켜기')
  // 처음 한 번만 켠다. 교사가 끄면 다시 켜지 않는다
  if (app.isPackaged && !store && !fs.existsSync(asked)) {
    app.setLoginItemSettings({...login, openAtLogin: true})
    fs.writeFileSync(asked, '')
  }
  tray = new Tray(path.join(__dirname, 'tray.png'))
  tray.setToolTip('아테나')
  tray.on('click', reopen)
  const menu = () =>
    Menu.buildFromTemplate([
      ...desk.lines(),
      {label: '열기', click: reopen},
      ...(store
        ? [{label: '윈도에 로그인하면 아테나 켜 두기 설정', click: () => shell.openExternal('ms-settings:startupapps')}]
        : app.isPackaged
          ? [
              {
                label: '윈도에 로그인하면 아테나 켜 두기',
                type: 'checkbox',
                checked: app.getLoginItemSettings(login).launchItems.some(i => i.name === login.name && i.enabled),
                click: item => app.setLoginItemSettings({...login, openAtLogin: item.checked})
              }
            ]
          : []),
      {type: 'separator'},
      {label: '끝내기', click: quit}
    ])
  tray.on('right-click', () => tray.popUpContextMenu(menu()))
}

// 설치 파일이 새 판을 깔기 전에 부른다. 켜져 있던 앱과 엔진이 다 꺼질 때까지 기다린다.
// --wipe: 제거 프로그램이 "아테나에 둔 것도 지울까요?"에 예라고 했을 때 부른다. 모두 지우기와 같은 길로 일과 자료, 엔진
// 쪽의 기억과 ChatGPT 연결을 지운다.
// 이 폴더에 남는 설정과 화면 기억은 앱이 꺼진 뒤 제거 프로그램이 폴더째 지운다.
if (process.argv.includes('--quit') || process.argv.includes('--wipe'))
  app
    .whenReady()
    .then(async () => {
      // 하는 일이 있으면 켜져 있던 앱이 교사에게 묻는다. 계속 하겠다고 하면 설치를 멈춘다.
      for (let n = 0; !app.requestSingleInstanceLock(); n++) {
        if (n === 35) return app.exit(1)
        await new Promise(r => setTimeout(r, 1000))
      }
      const off = new Works(path.join(app.getPath('userData'), 'works'), {windowsStore: process.windowsStore})
      if (!process.argv.includes('--wipe')) {
        await off.hermes.stop(off.command)
        return app.exit()
      }
      try {
        app.exit((await off.wipe([pasted(), dev.FILE])).length ? 1 : 0)
      } catch (error) {
        console.error(error)
        app.exit(1)
      }
    })
    .catch(error => {
      console.error(error)
      app.exit(1)
    }) // 켜지 못한 채 남아 설치나 제거를 붙잡지 않게 한다
else if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_, argv) => {
    const off = argv.includes('--quit') || argv.includes('--wipe')
    if (leaving) {
      if (off) back = false
      else if (!argv.includes('--hidden')) comeBack(handed(argv))
      return
    }
    argv.includes('--quit') ? quit() : argv.includes('--hidden') || take(argv).catch(console.error)
  })
  app.on('will-quit', () => {
    if (back) app.relaunch({args: [...anew(), ...back]})
  })
  // 끄기만 해서는 크로미움이 맞춤법 사전을 구글에서 받는다
  app.on('session-created', made => made.setSpellCheckerLanguages([]))
  app
    .whenReady()
    .then(() => {
      if (!beta) clearBetaFiles(app.getPath('userData'))
      const options = {windowsStore: process.windowsStore}
      // [파이썬, "-X", "utf8", "-m", "hermes_cli.main"] 꼴로 적으면 묶어 넣은 것처럼 헤르메스에 AI 목록도 묻는다
      if (!app.isPackaged && process.env.SCHOOL_AGENT_HERMES)
        options.command =
          process.env.SCHOOL_AGENT_HERMES[0] === '['
            ? JSON.parse(process.env.SCHOOL_AGENT_HERMES)
            : process.env.SCHOOL_AGENT_HERMES
      works = new Works(path.join(app.getPath('userData'), 'works'), options)
      // 문서 도구가 만들 때마다 고른 문서 서식(paper)을 읽는다
      works.prefsFile = path.join(app.getPath('userData'), '설정.json')
      works.confirming = () => desk.prefs.confirm === true // 고치기 전에 묻기를 켰는지
      const made = commandsOf({
        electron,
        works,
        win: () => win,
        desk,
        aside,
        float,
        tool,
        web,
        term,
        beta,
        picked,
        errors,
        sure,
        caution,
        anew,
        unfinished: () => Boolean(works.running.size || behind() || waiting()),
        developer: () => developer
      })
      const {removeWorks, faces} = made
      commands = made.commands
      // 대화로 앱의 설정을 바꾸는 통로(change.cjs)가 쓰는 화면 쪽 기능. 바뀌면 화면이 설정과 목록을 다시 읽는다
      works.app = {
        prefs: () => desk.commands.prefs(),
        setPrefs: next => desk.commands.setPrefs(next),
        open: name => {
          if (!win) return false
          win.webContents.send('pane', name)
          return true
        },
        beside: id => {
          if (!win) return false
          aside.open(id, win)
          return true
        },
        // 저장할 자리는 교사가 창에서 고른다. 답은 기다리지 않는다
        give: ask => {
          if (!win) return false
          commands.toolSave({...ask, give: true}).then(
            told => told && win?.webContents.send('notice', told),
            error => win?.webContents.send('notice', error.message)
          )
          return true
        },
        // 묻는 것은 대화의 상자가 했다
        remove: ids => removeWorks(works.list().filter(w => ids.includes(w.id) && w.id !== 'main')),
        faces: {
          list: () => faces().list(works.hermes.roles()),
          name: (seat, name) => faces().name(seat, name),
          clear: seat => faces().clear(seat),
          drop: seat => faces().drop(seat),
          kinds: () => faces().kinds(),
          pick: (seat, id) => faces().pick(seat, id)
        }
      }
      works.on('settings', moved => win?.webContents.send('prefs', moved)) // moved: 이름을 바꾸거나 없앤 프로젝트
      works.on('change', work => win?.webContents.send('change', work))
      works.on('ais', () => win?.webContents.send('ais'))
      works.on('saying', (id, text) => win?.webContents.send('saying', id, text))
      // 이 일이 미리 열어 둔 대화를 썼으면, 끝나기 전에 또 맡길 수 있게 하나 더 연다
      works.on('sent', () => {
        if (win) works.prepare()
      })
      works.on('idle', () => {
        if (win) works.prepare()
        else if (!leaving) rest()
        works.awake() // 예약한 일이 있으면 엔진이 켜져 있어야 때를 잰다
      })
      // 창을 보고 있지 않으면 끝난 일을 알린다. 누르면 그 일을 연다. 메인 대화가 시킨 일이 아직 돌고 있으면 그 일이 끝날
      // 때 알린다.
      works.on('end', work => {
        // 멈춰 둔 줄은 곧 이어지지 않으므로 알린다
        if (
          leaving ||
          !desk.prefs.notify ||
          win?.isFocused() ||
          !['done', 'failed'].includes(work.state) ||
          (work.id === 'main' && works.running.size) ||
          (work.state === 'done' && (!work.protect || work.queued?.[0]?.checked) && work.queued?.length && !work.paused)
        )
          return
        // 교실 화면을 학생과 함께 볼 수 있다. 일 제목(이름이 들 수 있다)은 어느 알림에도 적지 않는다
        const note = new Notification({
          title: work.state === 'failed' ? '끝내지 못했습니다' : planned(work) ? '계획을 세웠습니다' : '끝났습니다',
          body: work.timed ? '예약한 일입니다.' : '누르면 그 일이 열립니다.'
        })
        note.on('click', () => show(work.id))
        note.show()
      })
      // 줄에 세운 말이 저절로 전해지지 못하고 남았다. 끝났다는 알림도 뜨지 않았으므로 여기서 알린다.
      works.on('held', work => {
        if (leaving || !desk.prefs.notify || win?.isFocused()) return
        const note = new Notification({title: '전하지 못한 말이 있습니다', body: '확인하고 다시 보내 주세요.'})
        note.on('click', () => show(work.id))
        note.show()
      })
      works.on('off', name =>
        win?.webContents.send(
          'notice',
          `"${name}" 스킬에 이름이나 연락처로 보이는 말이 있어 꺼 두었습니다. "기억한 것"에서 읽어 보고, 학생 정보가 아니면 켜서 쓰세요. 학생 명단에 있거나 가리기로 한 말이면 "고치기"로 빼야 다시 꺼지지 않습니다.`
        )
      )
      // 가릴 수 없는 것을 처음 쓸 때 띄우는 경고 창. 답을 기다리지 않고 일은 그대로 이어진다.
      works.on('warn', (work, what) => (win ? caution(what) : works.unwarned(work, what)))
      // 보호를 끈 일이 명령을 해도 되는지 묻고 기다린다. 명령에는 파일 이름이 들 수 있어 알림에 적지 않는다.
      works.on('permit', work => {
        if (leaving || !desk.prefs.notify || win?.isFocused()) return
        const note = new Notification({title: '허락을 기다립니다', body: 'AI가 이 PC에서 하려는 일을 확인해 주세요.'})
        note.on('click', () => show(work.id))
        note.show()
      })
      // AI가 일하다 멈춰 묻는다. 물음에는 이름이 들 수 있어 알림에 적지 않는다.
      works.on('ask', work => {
        if (leaving || !desk.prefs.notify || win?.isFocused()) return
        const note = new Notification({title: '선생님께 여쭤볼 것이 있습니다', body: '답해 주시면 이어서 합니다.'})
        note.on('click', () => show(work.id))
        note.show()
      })
      session.defaultSession.setPermissionRequestHandler((_, __, done) => done(false))
      session.defaultSession.webRequest.onBeforeRequest((request, done) =>
        done({cancel: !/^(file|data|devtools):/.test(request.url)})
      )
      // Electron 43부터 자리를 주지 않으면 늘 다운로드 폴더에서 연다. '.'을 주면 전처럼 윈도가 기억한 마지막 폴더에서
      // 연다.
      const choose = dialog.showOpenDialog
      dialog.showOpenDialog = (on, options) => choose(on, {defaultPath: '.', ...options})
      app.setAboutPanelOptions({
        applicationName: '아테나',
        copyright: '헤르메스 에이전트(Hermes Agent)를 엔진으로 씁니다.'
      })
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: '아테나',
            submenu: [
              {label: '아테나 정보', role: 'about'},
              {label: '끝내기', accelerator: 'Ctrl+Q', click: quit}
            ]
          },
          {
            label: '편집',
            submenu: [
              {label: '되돌리기', role: 'undo'},
              {label: '다시 하기', role: 'redo'},
              {type: 'separator'},
              {label: '잘라내기', role: 'cut'},
              {label: '복사', role: 'copy'},
              {label: '붙여넣기', role: 'paste'},
              {label: '모두 선택', role: 'selectAll'}
            ]
          },
          {
            label: '보기',
            submenu: [
              {label: '크게', accelerator: 'Ctrl+=', click: () => desk.zoom(1)},
              {label: '작게', accelerator: 'Ctrl+-', click: () => desk.zoom(-1)},
              {label: '원래 크기', accelerator: 'Ctrl+0', click: () => desk.zoom(0)},
              {type: 'separator'},
              {label: '전체 화면', role: 'togglefullscreen'},
              ...(app.isPackaged ? [] : [{type: 'separator'}, {role: 'reload'}, {role: 'toggleDevTools'}])
            ]
          }
        ])
      )
      // 업무 견본이 넘긴 기록을 새 일의 자료로 넣는다. 보내는 것은 교사가 한다
      tool.start(works, {
        hand: ({name, text, say}) => {
          const folder = path.join(pasted(), Math.random().toString(36).slice(2, 10))
          const file = path.join(
            folder,
            `${
              name
                .replace(/[\\/:*?"<>|\r\n]/g, ' ')
                .trim()
                .slice(0, 60) || '기록'
            }.csv`
          )
          fs.mkdirSync(folder, {recursive: true})
          fs.writeFileSync(file, text)
          picked.add(file)
          win?.webContents.send('files', [file], say)
        },
        setuk: async () =>
          (
            await dialog.showOpenDialog(win, {
              title: '점검할 세특 고르기',
              properties: ['openFile'],
              filters: [{name: '엑셀, 한글', extensions: ['xlsx', 'xls', 'cell', 'csv', 'hwpx', 'hwp']}]
            })
          ).filePaths[0],
        warn: shown => webtool.warn({works, dialog, win, prefs: desk.prefs, setPrefs: desk.commands.setPrefs}, shown)
      })
      web.start(() => win)
      works.web = (work, more) =>
        desk.prefs.web === 'app' &&
        ((got, onFile, busy) =>
          web.seat(work.id, got, onFile, {...more, busy, keep: () => desk.prefs.weblogin && !work.timed}))
      term.start(
        () => win,
        id => {
          const work = works.works.get(id)
          return work && !work.protect && works.folders.of(work)[0]
        }
      )
      settle()
      aside.start({works, show})
      // 큰 창의 그 탭으로 간다. 큰 창을 닫아 두었으면 연다
      const toPad = name => {
        reopen()
        if (win) tell('pane', name)
      }
      float.start({works, read: desk.read, write: desk.write, show: toPad})
      bell.start({works, show: () => toPad('term')})
      Object.values(works.bases).forEach(f => picked.add(f)) // 교사가 고른 프로젝트 폴더
      desk.start({works, picked, bring: commands, caution, open: reopen, login, tray})
      // 작업 폴더
      Object.assign(
        commands,
        require('./folders.cjs').commands({
          works: () => works,
          picked,
          ask: options => dialog.showOpenDialog(win, options)
        })
      )
      Object.assign(commands, require('./files.cjs').commands({works, win: () => win, picked, sure})) // 파일 화면
      // 숨은 개발자 모드
      developer = new dev.Dev({
        works,
        home: app.getPath('userData'),
        win: () => win,
        tell: (name, value) => win?.webContents.send(name, value),
        crypt: electron.safeStorage,
        version: app.getVersion()
      })
      Object.assign(commands, developer.commands())
      Promise.resolve(developer.start()).catch(console.error)
      try {
        beta?.start({works, home: app.getPath('userData'), version: app.getVersion(), prefs: () => desk.prefs})
      } catch (error) {
        console.error(error)
      }
      powerMonitor.on('suspend', () => works.timed.slept())
      works.clock() // 숨은 채 켜져도 예약한 일이 있으면 엔진을 켠다
      if (process.argv.includes('--hidden')) warm()
      else take(process.argv).catch(console.error)
    })
    .catch(error => {
      // 창도 트레이도 없이 남으면 다시 켜지지도 않는다
      console.error(error)
      dialog.showErrorBox(
        '아테나를 켜지 못했습니다',
        reason(
          error,
          'PC를 다시 시작한 뒤 켜 주세요. 그래도 켜지지 않으면 아테나를 다시 설치해 주세요. 만든 문서와 자료는 그대로 있습니다.'
        )
      )
      app.exit(1)
    })
  app.on('window-all-closed', () => {}) // 창을 닫아도 트레이에 남아 맡긴 일을 한다
  app.on('before-quit', event => {
    if (leaving === 'done' || !works) return
    works.hermes.cancel()
    event.preventDefault()
    if (leaving) return
    leaving = works.closing = true
    developer?.leave()
    desk.flush() // 도구를 닫는 사이 일이 끝나도 다음 대화를 열지 않게 바로 알린다
    tool
      .close()
      .then(() =>
        Promise.race([works.stopAll(), new Promise(r => setTimeout(r, 20000))]).then(() =>
          Promise.race([Promise.all([works.closeLines(), web.leave()]), new Promise(r => setTimeout(r, 3000))])
        )
      )
      .finally(async () => {
        // 다시 켤 것이면 엔진이 꺼지기를 기다린다. 늦게 듣는 끄기가 새로 켠 엔진을 끄지 않게 한다.
        if (back) await works.hermes.stop(works.command)
        else works.hermes.leave(works.command)
        try {
          desk.sweep()
        } catch (error) {
          console.error(error)
        }
        leaving = 'done'
        app.quit()
      })
  })
}

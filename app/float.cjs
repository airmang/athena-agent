// 띄워 두는 교무수첩. 한글이나 다른 프로그램을 쓰면서 할 일과 메모를 보고, 새로 적고, 끝낸 것을 표시한다.
// 고치기, 지우기, 맡기기는 큰 창에서 한다. 큰 창을 닫아도 남고, AI는 부르지 않는다.
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {reason, WorkError} = require('./document.cjs')
const memos = require('./memos.cjs')

const page = pathToFileURL(path.join(__dirname, 'float.html')).href
const SEAT = '띄운 교무수첩.json' // 창의 자리와 항상 위
let works
let show
let read
let write
let box = null
let look = {zoom: 1, color: '#fcfbf8'} // 설정의 화면 모양(desk.cjs)

const window = () => (box?.isDestroyed() ? null : box)
const changed = () => window()?.webContents.send('changed')
// 전에 두었던 자리. 그 모니터를 떼었으면 큰 창이 있는 모니터의 오른쪽 위에 둔다
function seat(near) {
  const {screen} = require('electron')
  const old = read(SEAT, null)
  const [x, y, width, height] = ['x', 'y', 'width', 'height'].map(k => old?.[k])
  if ([x, y, width, height].every(Number.isFinite)) {
    const {workArea: a} = screen.getDisplayMatching({x, y, width, height})
    if (x < a.x + a.width - 80 && x + width > a.x + 80 && y >= a.y && y < a.y + a.height - 80)
      return {x, y, width, height}
  }
  const {workArea: a} = near ? screen.getDisplayMatching(near.getBounds()) : screen.getPrimaryDisplay()
  return {x: a.x + a.width - 364, y: a.y + 24, width: 340, height: Math.min(520, a.height - 48)}
}
const remember = () => {
  if (window()) write(SEAT, {...box.getNormalBounds(), top: box.isAlwaysOnTop()})
}
function open(near) {
  if (window()) {
    if (box.isMinimized()) box.restore()
    box.show()
    return box.focus()
  }
  const {BrowserWindow} = require('electron')
  const mine = (box = new BrowserWindow({
    ...seat(near),
    minWidth: 280,
    minHeight: 260,
    title: '아테나 교무수첩',
    alwaysOnTop: read(SEAT, null)?.top !== false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    backgroundColor: look.color,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'float-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  }))
  mine.webContents.setWindowOpenHandler(() => ({action: 'deny'}))
  mine.webContents.on('will-navigate', event => event.preventDefault())
  mine.webContents.on('did-finish-load', () => {
    mine.webContents.setZoomFactor(look.zoom)
    mine.show()
  })
  // 빈 창으로 남으면 다시 띄울 길이 없다
  mine.webContents.on('render-process-gone', () =>
    setImmediate(() => {
      if (!mine.isDestroyed()) mine.destroy()
    })
  )
  mine.on('close', remember)
  mine.on('closed', () => {
    if (box === mine) box = null
  })
  mine.loadURL(page)
}
const keeping = job => {
  if (works.moving) throw new WorkError('옮기거나 모두 지우는 중입니다. 끝난 뒤에 적어 주세요.')
  job()
  works.emit('settings') // 큰 창의 교무수첩에도 보인다
}
const asks = {
  look: () => {
    const now = {duties: works.school.duties(), memos: [], unread: '', look, top: box.isAlwaysOnTop()}
    try {
      return {...now, memos: memos.read(works.school.data)}
    } catch (error) {
      return {...now, unread: error.message}
    }
  },
  duties: ({list}) => keeping(() => works.school.addDuties(list)),
  memo: ({text}) => keeping(() => memos.keep(works.school.data, {text})),
  done: ({id, done}) => keeping(() => works.school.keepDuty({id: String(id), done: Boolean(done)})),
  top: ({on}) => {
    box.setAlwaysOnTop(Boolean(on))
    remember()
  },
  open: ({tab}) => show(tab === 'memos' ? 'memos' : 'term')
}

module.exports = {
  open,
  window,
  // show: 큰 창을 열어 그 탭으로 간다. read, write: 설정 폴더의 파일(desk.cjs)
  start(given) {
    ;({works, show, read, write} = given)
    for (const event of ['settings', 'pad']) works.on(event, changed)
    require('electron').ipcMain.handle('float', async (event, name, ask) => {
      if (
        !window() ||
        event.sender !== box.webContents ||
        event.senderFrame?.url !== page ||
        !Object.hasOwn(asks, name)
      )
        return {error: '허용되지 않은 요청입니다.'}
      try {
        return {ok: await asks[name](ask || {})}
      } catch (error) {
        if (!(error instanceof WorkError)) console.error(error)
        return {error: reason(error, '하지 못했습니다. 큰 창에서 해 주세요.')}
      }
    })
  },
  // 화면 모양을 바꾸면 함께 바꾼다
  dress(next) {
    look = next
    window()?.setBackgroundColor(look.color)
    window()?.webContents.setZoomFactor(look.zoom)
    changed()
  }
}

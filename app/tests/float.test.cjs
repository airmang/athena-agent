// 띄워 두는 교무수첩(float.cjs). 할 일과 메모 말고는 내주지 않는지, 자리를 기억하는지 본다. 정해진 답을 넣은 회귀 시험이다.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const Module = require('node:module')
const os = require('node:os')
const path = require('node:path')
const {EventEmitter} = require('node:events')
const {pathToFileURL} = require('node:url')
const {School} = require('../school.cjs')

const page = pathToFileURL(path.join(__dirname, '..', 'float.html')).href
function setup(t, kept = null) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'float-'))
  t.after(() => fs.rmSync(data, {recursive: true, force: true}))
  const boxes = []
  const shown = []
  const area = {x: 0, y: 0, width: 1920, height: 1040}
  let file = kept
  let handle
  class Box {
    constructor(options) {
      boxes.push(this)
      this.at = options
      this.top = options.alwaysOnTop
      this.sent = 0
      this.runs = {}
      this.webContents = {
        setWindowOpenHandler() {},
        on() {},
        setZoomFactor() {},
        send: () => this.sent++
      }
    }
    on(name, run) {
      this.runs[name] = run
    }
    loadURL() {}
    setBackgroundColor() {}
    show() {}
    focus() {}
    isMinimized() {
      return false
    }
    isAlwaysOnTop() {
      return this.top
    }
    setAlwaysOnTop(on) {
      this.top = on
    }
    getNormalBounds() {
      const {x, y, width, height} = this.at
      return {x, y, width, height}
    }
    getBounds() {
      return this.getNormalBounds()
    }
    close() {
      this.runs.close()
      this.gone = true
      this.runs.closed()
    }
    isDestroyed() {
      return Boolean(this.gone)
    }
  }
  const electron = {
    BrowserWindow: Box,
    ipcMain: {
      handle: (_, run) => {
        handle = run
      }
    },
    screen: {getDisplayMatching: () => ({workArea: area}), getPrimaryDisplay: () => ({workArea: area})}
  }
  const load = Module._load
  const source = require.resolve('../float.cjs')
  t.mock.method(Module, '_load', (name, ...rest) => (name === 'electron' ? electron : load(name, ...rest)))
  delete require.cache[source]
  t.after(() => {
    delete require.cache[source]
  })
  const works = Object.assign(new EventEmitter(), {school: new School(data)})
  const float = require(source)
  float.start({
    works,
    show: name => shown.push(name),
    read: () => file,
    write: (_, value) => {
      file = value
    }
  })
  const ask = (name, args, url = page) => handle({sender: boxes.at(-1).webContents, senderFrame: {url}}, name, args)
  return {float, works, boxes, shown, ask, kept: () => file}
}

test('띄운 교무수첩은 할 일과 메모만 보고 적으며, 적으면 두 창에 알린다', async t => {
  const {float, works, boxes, shown, ask} = setup(t)
  float.open()
  let told = 0
  works.on('settings', () => told++)
  works.school.keepCharge('정보부 기획')
  assert.deepEqual(await ask('duties', {list: [{text: '정산', due: '2027-03-15'}, {text: '수합'}]}), {ok: undefined})
  assert.deepEqual(await ask('memo', {text: '연수 장소'}), {ok: undefined})
  const {ok} = await ask('look')
  assert.deepEqual(
    [ok.duties.map(d => d.text), ok.memos.map(m => m.text), ok.charge],
    [['정산', '수합'], ['연수 장소'], undefined]
  )
  // 끝냄만 바꾼다. 글과 마감은 큰 창에서 고친다
  await ask('done', {id: ok.duties[0].id, done: true, text: '다른 글', due: ''})
  const [first] = works.school.duties()
  assert.deepEqual([first.text, first.due, Boolean(first.done)], ['정산', '2027-03-15', true])
  assert.equal(told, 3)
  assert.equal(boxes[0].sent, 3)
  works.emit('pad') // 큰 창에서 적었다
  assert.equal(boxes[0].sent, 4)
  await ask('open', {tab: 'memos'})
  await ask('open', {tab: 'settings'})
  assert.deepEqual(shown, ['memos', 'term'])
  assert.match((await ask('dropDuty', {id: first.id})).error, /허용되지 않은/)
  assert.match((await ask('look', {}, 'https://example.com')).error, /허용되지 않은/)
  works.moving = true
  assert.match((await ask('memo', {text: '늦은 글'})).error, /끝난 뒤/)
})

test('띄운 교무수첩은 둔 자리와 항상 위를 기억하고, 없어진 모니터에는 열지 않는다', async t => {
  const {float, boxes, ask, kept} = setup(t)
  float.open()
  assert.equal(boxes[0].at.alwaysOnTop, true)
  await ask('top', {on: false})
  boxes[0].at = {x: 300, y: 200, width: 400, height: 500}
  boxes[0].close()
  assert.equal(float.window(), null)
  float.open()
  assert.deepEqual([boxes[1].at.x, boxes[1].at.width, boxes[1].at.alwaysOnTop], [300, 400, false])
  boxes[1].at = {x: 3000, y: 200, width: 400, height: 500}
  boxes[1].close()
  assert.equal(kept().x, 3000)
  float.open()
  assert.ok(boxes[2].at.x + boxes[2].at.width <= 1920)
})

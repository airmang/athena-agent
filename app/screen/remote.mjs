// 개발자 모드의 에이전트 자리와 설정(dev.cjs). 꺼져 있으면 메뉴와 설정에 아무것도 보이지 않는다.
import {ui} from './state.mjs'
import {$, el} from './dom.mjs'
import {MAIN, call, isFar, seeWorks, notice, quiet} from './base.mjs'
import {leave} from './agents.mjs'
import {dateText, showBoard} from './board.mjs'
import {calm, panes} from './keys.mjs'
import {showPane} from './settings.mjs'
import {showGiven} from './compare.mjs'
import {choose, giveBack, paste, setSpot} from './draft.mjs'
import {lookFor} from './seek.mjs'
import {askProject} from './works.mjs'
import {plain, rich} from '../rich.mjs'
import {filesIn, isPaper} from '../dev/given.mjs'

const TAPS = 7
const TOOLS = {
  terminal: '명령',
  execute_code: '코드 실행',
  read_file: '파일 읽기',
  write_file: '파일 쓰기',
  patch: '파일 고치기',
  search_files: '파일 찾기',
  web_search: '웹 검색',
  vision_analyze: '그림 보기',
  delegate_task: '나누어 맡기기',
  subagent: '나누어 맡긴 일',
  process_manage: '돌던 명령 살피기',
  cronjob_manage: '예약한 일 정리',
  session_search: '지난 대화 찾기',
  skills_list: '스킬 목록 보기',
  browser_exec: '브라우저 쓰기',
  computer_use: '화면 조작',
  image_generate: '그림 만들기',
  video_generate: '동영상 만들기',
  video_analyze: '동영상 보기',
  text_to_speech: '소리로 읽기',
  message_agent: '다른 에이전트에게 말하기',
  tool_search: '도구 찾기',
  tool_describe: '도구 살피기',
  skill_manage: '스킬 고치기',
  todo_list: '할 일 정리',
  todo: '할 일 정리',
  web_extract: '웹 읽기',
  clarify: '되묻기',
  memory: '기억',
  skill_view: '스킬 읽기'
}
const SAID = {
  off: '연결하지 않음',
  joining: '연결하는 중',
  on: '',
  again: '연결이 끊겨 다시 잇는 중',
  locked: '로그인이 끝났습니다. 연결 설정에서 다시 로그인해 주세요.'
}
const CHOICES = {once: '이번만 허락', session: '이 대화에서는 계속 허락', always: '늘 허락', deny: '거절'}
const DEPTHS = {
  none: '생각 안 함',
  minimal: '아주 얕게',
  low: '얕게',
  medium: '보통',
  high: '깊게',
  xhigh: '아주 깊게',
  max: '최대',
  ultra: '울트라',
  persistent: '끝까지'
}
let dev = {on: false}
let view = null
const NONE = {rows: [], lost: [], main: null, projects: [], next: 0}
let list = NONE
let fresh = true // 이 에이전트의 화면을 아직 열지 않았다
const drafts = new Map() // 대화마다 쓰다 만 것 {text, files, redo}
// 고쳐서 다시 보내는 말 {n: 그 말의 번호(이미 지웠으면 0), was: 고치기 전의 글, end: 고치기 시작한 때의 끝, aside: 쓰던 것}
let redo = null
let files = [] // 지금 말에 넣은 이 PC의 자료
const who = () => dev.label || '에이전트' // 게이트웨이에 적힌 이름
const seat = () => view?.key || ''
const nest = () => `${view?.place} ${seat()}` // 쓰다 만 글을 두는 자리. 새 대화도 에이전트마다 따로다
// 이 대화에 이은 일의 자리. 아직 문서가 없으면 메인 대화다
export const farSeat = () => (isFar(ui.works.find(w => w.id === view?.work)) ? view.work : MAIN)
// 이은 일을 다른 곳에서 골랐다. 그 대화를 연다
export function visit(id) {
  if (view?.work === id) return
  fresh = false
  quiet(call('airWork', {id}))
}

const button = (text, onclick, props = {}) => el('button', text, {type: 'button', onclick, ...props})
const when = at => {
  const day = new Date(at)
  if (!at || Number.isNaN(day.getTime())) return ''
  return day.toDateString() === new Date().toDateString()
    ? day.toLocaleTimeString('ko-KR', {hour: '2-digit', minute: '2-digit', hour12: false})
    : dateText(day.toLocaleDateString('sv-SE'))
}

// 세션 목록
// say: 스스로 새로 읽다 실패한 것은 알리지 않는다. 끊긴 것은 위에 이미 보인다
async function load(offset = 0, say = agent.do) {
  if (dev.state === 'off' || dev.state === 'locked') return
  const got = await say('airList', {offset})
  list = {...got, rows: offset ? [...list.rows, ...got.rows] : got.rows}
  drawList()
  // 처음 열면 데스크톱에서 에이전트를 누른 것처럼 메인 대화를 보인다
  if (fresh && view && !view.key && list.main && dev.state === 'on') quiet(call('airOpen', list.main))
  if (dev.state === 'on') fresh = false
}
const opened = new Set() // 펴 둔 프로젝트
let shown = '' // 목록에 마지막으로 보인, 열어 둔 대화와 그 프로젝트
function lineFor(row, project = '') {
  const line = button('', () => go(() => call('airOpen', {key: row.key, title: row.title})))
  line.append(
    el('b', row.title),
    el('small', [view?.busy.includes(row.key) ? '답하는 중' : when(row.at), row.from].filter(Boolean).join(' · '))
  )
  line.setAttribute('aria-current', row.key === view?.key)
  if (row === list.main) line.className = 'main'
  if (row === list.main || !view?.edits || !row.at) return line
  const menu = () =>
    quiet(
      call('airMenu', {key: row.key, project}).then(did => {
        if (did !== 'rename') return did && notice(did)
        askProject({
          title: '대화 이름 바꾸기',
          value: row.title,
          label: '바꾸기',
          most: 100,
          hint: '대화 이름',
          sample: '',
          go: title => call('airRename', {key: row.key, title}),
          done: async () => {}
        })
      })
    )
  line.oncontextmenu = event => {
    event.preventDefault()
    menu()
  }
  const box = el('div', '', {className: 'line'})
  const title = '이름 바꾸기, 프로젝트로 옮기기, 보관하기'
  box.append(line, button('⋯', menu, {className: 'dots', title, ariaLabel: `${row.title} 메뉴`}))
  return box
}
function projectFor({id, name, count, rows}, word) {
  const box = el('details', '', {open: Boolean(word) || opened.has(id)})
  const head = el('summary')
  // 아직 펴거나 접기 전이다
  head.onclick = () => {
    if (word) return
    if (box.open) opened.delete(id)
    else opened.add(id)
  }
  const busy = rows.some(row => view?.busy.includes(row.key))
  head.append(el('b', name), el('small', busy ? '답하는 중' : `${count}`))
  box.append(head, ...rows.map(row => lineFor(row, id)))
  return box
}
function drawList() {
  const word = $('airfind').value.trim().toLowerCase()
  const has = text => !word || text.toLowerCase().includes(word)
  const some = rows => rows.filter(row => row && has(row.title)).map(row => lineFor(row))
  // 다른 대화를 열면 그 대화가 든 프로젝트를 편다. 접은 것은 그대로 둔다
  const mine = list.projects.find(p => p.rows.some(row => row.key === view?.key))
  const now = `${view?.key} ${mine?.id || ''}`
  if (mine && shown !== now) opened.add(mine.id)
  if (!view?.key || mine || list.rows.some(row => row.key === view.key) || list.main?.key === view.key) shown = now
  // 프로젝트 이름으로 찾으면 그 안의 대화를 모두 보인다
  const projects = list.projects
    .map(p => ({...p, rows: has(p.name) ? p.rows : p.rows.filter(row => has(row.title))}))
    .filter(p => p.rows.length)
    .map(p => projectFor(p, word))
  const first = some([...list.lost, list.main])
  const rest = some(list.rows)
  $('airlist').replaceChildren(
    ...first,
    ...(projects.length ? [el('h2', '프로젝트'), ...projects] : []),
    ...(projects.length && rest.length ? [el('h2', '다른 대화')] : []),
    ...rest,
    ...(first.length + projects.length + rest.length
      ? []
      : [el('p', word ? '찾은 대화가 없습니다.' : '아직 대화가 없습니다.')]),
    ...(list.next ? [button('더 보기', () => quiet(load(list.next, call)), {className: 'link'})] : [])
  )
}
// 다른 대화로 옮긴다
async function go(job) {
  await quiet(job())
  $('airsay').focus()
}

// 에이전트가 준 파일. 그림은 여기서 보이고, 무엇이든 이 PC에 받을 수 있다
const pictures = new Map() // 경로: {going: 그림 글자의 약속, src, width, height}
const pictured = where => {
  const key = `${dev.url} ${dev.profile} ${where}`
  if (!pictures.has(key)) {
    if (pictures.size > 40) pictures.delete(pictures.keys().next().value)
    const kept = {}
    kept.going = agent.do('airFile', {path: where}).then(src => (kept.src = src))
    pictures.set(key, kept)
  }
  return pictures.get(key)
}
const IMAGE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i
function fileBox(where, ready = true) {
  const box = el('span', '', {className: 'given'})
  const name = where.split(/[\\/]/).pop()
  if (ready && IMAGE.test(name)) {
    const kept = pictured(where)
    const {width, height} = kept
    // 다시 그릴 때는 알아 둔 크기로 자리를 먼저 잡는다. 글이 밀리지 않는다
    const img = el('img', '', {alt: name, hidden: !kept.src, ...(width && {src: kept.src, width, height})})
    if (!width) {
      img.onload = () => {
        Object.assign(kept, {width: img.naturalWidth, height: img.naturalHeight})
        settle()
      }
      kept.going.then(
        src => src && Object.assign(img, {src, hidden: false}),
        () => {
          box.append(el('small', '그림을 불러오지 못했습니다.'))
          settle()
        }
      )
    }
    box.append(img)
  }
  box.append(
    button(`${name} 보기`, () => showGiven(name, agent.do('airPeek', {path: where}), `${who()}의 파일`), {
      title: where
    }),
    button('받기', () => quiet(call('airSave', {path: where}).then(got => got && notice(`받았습니다. ${got.file}`))), {
      ariaLabel: `${name} 받기`
    })
  )
  // 지금 답의 문서는 저절로 들어간다. 전에 준 것을 넣을 때 쓴다
  if (ready && isPaper(name))
    box.append(
      button('문서 칸에 넣기', () => quiet(call('airKeep', {n: view.n, path: where})), {
        ariaLabel: `${name} 문서 칸에 넣기`,
        title: '옆의 문서 칸에서 버전을 견주고 고칩니다. 같은 이름이면 다음 버전이 됩니다'
      })
    )
  return box
}
function told(text, ready = true) {
  const {files, kept} = filesIn(text, n => `![](air-file-${n})`)
  const box = el('div', '', {className: 'rich'})
  box.append(
    ...rich(kept, paste, name => {
      const where = files[name.match(/^air-file-(\d+)$/)?.[1]]
      return where ? fileBox(where, ready) : null
    })
  )
  return box
}
// 접어 둔 것. 펼친 것은 다시 그려도 펼쳐 둔다
const unfolded = new Set()
function fold(key, title, ...inside) {
  const more = el('details', '', {open: unfolded.has(key)})
  more.ontoggle = () => {
    if (more.open) unfolded.add(key)
    else unfolded.delete(key)
    if (more.isConnected) look() // 펴서 읽는 중이면 새 글이 와도 끌고 내려가지 않는다
  }
  const head = el('summary')
  head.append(title)
  more.append(head, ...inside)
  return more
}
const stepsOf = (tools, key) => {
  const steps = el('ul', '', {className: 'doing'})
  steps.append(
    ...tools.map((t, n) => {
      const line = el('li')
      const head = el('span')
      head.append(t.think ? '생각' : TOOLS[t.name || t.tool] || t.name || t.tool)
      if (t.about) head.append(' ', el('code', t.about))
      if (t.failed) head.append(el('small', ' 실패'))
      else if (t.tool && !t.done) head.append(el('small', ' 하는 중'))
      const inside = t.think || t.result
      line.append(inside ? fold(`${key} ${n}`, head, el('pre', inside)) : head)
      return line
    })
  )
  return steps
}
const acts = (...buttons) => {
  const box = el('div', '', {className: 'acts'})
  box.append(...buttons)
  return box
}
// 고쳐서 다시 보내기. 쓰던 글은 따로 두었다가 보내거나 그만두면 돌려놓는다
function again({n, text}) {
  if (view.running) return notice('답이 끝난 뒤에 고쳐 주세요.')
  if ($('airgo').dataset.busy) return notice('앞의 말을 보내는 중입니다.')
  if (redo && redo.n !== n) notice('고치던 말을 먼저 보내거나 그만두어 주세요.')
  else if (!redo) write({text, redo: {n, was: text, end: view.end, aside: writing()}})
  $('airsay').focus()
}
// 고쳐 보내기를 그만둔다. 손댄 글과 넣은 자료는 쓰던 글 뒤에 남긴다
export function undo() {
  if (!redo) return false
  const {n, was, aside} = redo
  const mine = writing()
  write(n && mine.text === was && !mine.files.length ? aside : joined(aside, mine))
  return true
}
function said(row) {
  const box = el('div', '', {className: `said ${row.who}`})
  const key = `${view.key} ${row.at || row.n}` // 멈추면 서버가 줄의 번호를 새로 매긴다. 때는 그대로다
  if (row.who === 'me') {
    if (row.text) box.append(el('p', row.text))
    box.append(...(row.files || []).map(where => fileBox(where)))
    if (row.spots?.length) box.append(el('small', `짚은 곳: ${row.spots.join('\n')}`))
    if (row.given?.length) box.append(el('small', `넣은 자료: ${row.given.join(', ')}`))
    // 짚은 곳이나 넣은 자료는 되살리지 못한다
    if (view.edits && row.n && row.text && ![row.spots, row.given, row.files].some(all => all?.length))
      box.append(acts(button('고쳐서 다시 보내기', () => again(row), {title: '고쳐서 보내면 이 말부터 다시 합니다'})))
  } else if (row.who === 'note') {
    if (row.open) box.append(el('small', row.text), told(row.more))
    else box.append(row.more ? fold(key, row.text, el('pre', row.more)) : el('small', row.text))
  } else {
    if (row.think && row.text.trim()) box.append(fold(`${key} 생각`, '생각', el('pre', row.think)))
    if (row.text.trim()) box.append(told(row.text))
    const steps = row.steps || []
    const tools = steps.filter(t => !t.think).length
    if (steps.length) box.append(fold(key, tools ? `한 일 ${tools}가지` : '생각', stepsOf(steps, key)))
    if (row.stopped) box.append(el('small', '여기서 멈췄습니다.'))
    if (row.text.trim())
      box.append(
        acts(
          button('답 복사', event => {
            const {target} = event
            quiet(
              call('copy', {text: plain(row.text.trim())}).then(() => {
                target.textContent = '복사했습니다'
                setTimeout(() => (target.textContent = '답 복사'), 2000)
              })
            )
          }),
          ...(row.end
            ? [
                button('여기까지 복사해 새 대화 열기', () => go(() => call('airBranch', {n: view.n, at: row.end})), {
                  title: '이 답까지 나눈 대화로 새 대화를 하나 더 엽니다. 이 대화는 그대로 있습니다'
                })
              ]
            : [])
        )
      )
  }
  return box
}
const MARKS = {completed: '☑', in_progress: '▶', cancelled: '–'}
function todosOf(todos) {
  const box = el('ul', '', {className: 'said doing', ariaLabel: '할 일 목록'})
  box.append(...todos.map(t => el('li', `${MARKS[t.status] || '☐'} ${t.content || ''}`)))
  return box
}
// 맨 아래를 보고 있으면 글이 늘어도 맨 아래에 둔다
let low = true
let top = 0
const look = () => {
  const box = $('airtalk')
  low = box.scrollHeight - box.scrollTop - box.clientHeight < 80
}
// 스크롤 알림은 늦게 온다. 그새 글이 늘어 끝에서 멀어진 것은 위로 올려 읽는 것이 아니다
const scrolled = () => {
  const was = top
  top = $('airtalk').scrollTop
  if (!low || top < was) look()
}
const settle = () => {
  if (!low) return
  $('airtalk').scrollTop = $('airtalk').scrollHeight
  top = $('airtalk').scrollTop
}
let drawnRows = null
function drawTalk() {
  const box = $('airtalk')
  drawAsks()
  const from = box.scrollHeight - box.scrollTop
  // 기록은 바뀌었을 때만 다시 만든다. 글자가 올 때마다 다시 만들면 읽던 글의 선택이 풀린다
  const key = JSON.stringify([
    who(),
    view.key,
    view.loading,
    view.more,
    view.rows.length,
    view.rows[0]?.n,
    view.rows.filter(row => row.who === 'note').length,
    view.rows.at(-1)
  ])
  const fresh = drawnRows?.key !== key
  if (fresh) {
    const kept = el('div')
    // 도구와 생각만 있는 줄이 이어지면 하나로 모은다
    const rows = []
    for (const row of view.rows) {
      const last = rows.at(-1)
      const steps = [...(row.think && !row.text.trim() ? [{think: row.think}] : []), ...(row.tools || [])]
      if (row.who === 'remote' && !row.text.trim() && last?.who === 'remote') {
        last.steps.push(...steps)
        last.stopped ||= row.stopped
        last.till = row.n
      } else rows.push({...row, steps, till: row.n})
    }
    if (view.more) kept.append(button('앞의 말 더 보기', () => quiet(call('airOlder')), {className: 'link'}))
    // 한 차례의 마지막 답에서만 갈라 연다. end: 그 답과 이어 한 일의 끝 번호
    rows.forEach((row, k) => {
      const next = rows[k + 1]
      if (view.edits && row.who === 'remote' && (!next || next.who === 'me')) row.end = row.till
    })
    kept.append(...rows.map(said))
    if (view.loading) kept.append(el('p', '불러오는 중입니다.', {className: 'soft'}))
    else if (!rows.length && !view.now && !view.waits.length)
      kept.append(
        el('p', `${who()}에게 할 말을 적어 주세요. 여기서 한 말은 헤르메스 데스크톱에서도 보입니다.`, {
          className: 'soft'
        })
      )
    const same = drawnRows?.seat === view.key
    drawnRows = {key, seat: view.key, same}
    box.replaceChildren(kept, el('div'))
  }
  const live = box.lastChild
  live.replaceChildren(
    ...(view.now ? [said({who: 'me', text: view.now.text, given: view.now.given, spots: view.now.spots})] : []),
    ...view.live.map((b, k) => {
      if (b.who === 'note') return said(b)
      if (b.text !== undefined) {
        const box = el('div', '', {className: 'said remote'})
        box.append(told(b.text, false)) // 쓰는 중인 경로로는 그림을 부르지 않는다
        return box
      }
      const steps = stepsOf([b], `live ${b.id ?? k}`)
      steps.classList.add('said')
      return steps
    }),
    ...(view.todos.length ? [todosOf(view.todos)] : []),
    ...(view.running && !view.asks.length ? [el('p', view.doing || '일하는 중입니다.', {className: 'soft'})] : []),
    ...(view.note ? [el('p', view.note, {className: 'soft'})] : []),
    ...view.waits.map(w => {
      const row = said({who: 'me', text: w.text, given: w.given, spots: w.spots})
      row.classList.add('waiting')
      row.append(el('small', '차례를 기다리는 중'))
      return row
    })
  )
  // 앞의 말을 더 불렀으면 읽던 자리에, 맨 아래를 보고 있었거나 다른 대화를 열었으면 맨 아래에 둔다
  if (fresh && !drawnRows.same) low = true
  if (!$('seek').hidden) lookFor()
  if (low) settle()
  else if (fresh) box.scrollTop = box.scrollHeight - from
}
// 이 대화의 모델과 생각하는 깊이. 답하는 중에 고른 것은 다음 말부터다
const brain = () => ({...view.brain, ...view.next})
function drawBrain() {
  const {model, effort} = brain()
  const later = Object.keys(view.next).length ? '다음 말부터 ' : ''
  $('airbrain').textContent =
    later + [model?.split('/').pop() || '기본 모델', DEPTHS[effort] || effort].filter(Boolean).join(' · ')
  $('airbrain').disabled = $('airgo').disabled
}
let offers = [] // 서버가 고르게 해 준 모델
function drawBrains() {
  const box = $('airbrains')
  const now = brain()
  const {n} = view
  const pick = (name, mine, want) => {
    const one = button(name, () => {
      box.hidePopover()
      if (!mine) quiet(call('airPick', {n, ...want}))
    })
    one.setAttribute('aria-pressed', mine)
    return one
  }
  const all = offers.flatMap(p => p.models.map(m => ({...m, provider: p.id})))
  const same = m => m.id === now.model && (!now.provider || m.provider === now.provider)
  const {efforts = Object.keys(DEPTHS).slice(0, 6)} = all.find(same) || {}
  const depths = el('div', '', {className: 'depths'})
  depths.append(...efforts.map(e => pick(DEPTHS[e] || e, e === now.effort, {effort: e})))
  const groups = offers.map(p => {
    const group = el('div')
    group.append(
      el('h3', p.name),
      ...p.models.map(m => pick(m.id, same({...m, provider: p.id}), {model: m.id, provider: p.id}))
    )
    return group
  })
  const find = el('input', '', {
    type: 'search',
    ariaLabel: '모델 찾기',
    placeholder: '모델 찾기',
    hidden: all.length < 13
  })
  find.oninput = () => {
    const word = find.value.trim().toLowerCase()
    for (const group of groups) {
      const rows = [...group.querySelectorAll('button')]
      for (const row of rows) row.hidden = !row.textContent.toLowerCase().includes(word)
      group.hidden = rows.every(row => row.hidden)
    }
  }
  box.replaceChildren(
    ...(efforts.length ? [el('h3', '생각하는 깊이'), depths] : []),
    find,
    ...groups,
    el('p', '이 대화만 다음 말부터 바뀝니다. 에이전트의 기본 모델은 그대로입니다.')
  )
}
let drawnAsks = ''
function drawAsks() {
  const key = JSON.stringify([view.asks, view.doubt, dev.state])
  if (key === drawnAsks) return
  drawnAsks = key
  const boxes = view.asks.map(ask => {
    const box = el('div', '', {className: 'ask'})
    const send = value => {
      for (const b of box.querySelectorAll('button')) b.disabled = true
      call('airAnswer', {id: ask.id, value}).catch(() => {
        for (const b of box.querySelectorAll('button')) b.disabled = false
      })
    }
    const acts = el('div', '', {className: 'row'})
    if (ask.kind === 'device') {
      box.append(
        el('h2', `${who()}에게 이 PC를 쓰게 할까요?`),
        el(
          'p',
          '이 PC의 파일을 읽고 고치고, 명령을 돌리고, 교무수첩을 읽고 적습니다. 다음부터는 묻지 않습니다. 설정의 개발자 모드에서 언제든 끕니다.'
        )
      )
      acts.append(
        button('허락', () => send(true)),
        button('거절', () => send(false))
      )
      box.append(acts)
      return box
    }
    if (ask.kind === 'model') {
      box.append(el('h2', `${ask.text} 모델로 바꿀까요?`), el('p', ask.about))
      acts.append(
        button('바꾸기', () => send(true)),
        button('그대로 두기', () => send(false))
      )
      box.append(acts)
      return box
    }
    if (ask.kind === 'approval') {
      box.append(el('h2', '이 명령을 해도 되는지 묻습니다'), el('pre', ask.text))
      if (ask.about) box.append(el('p', ask.about))
      acts.append(...ask.choices.map(c => button(CHOICES[c] || c, () => send(c))))
      box.append(acts)
      return box
    }
    box.append(el('h2', ask.text))
    const own = el('input', '', {type: 'text', ariaLabel: '직접 적은 답', placeholder: '직접 적기'})
    if (ask.many) {
      const picks = ask.choices.map(c => {
        const pick = el('label')
        pick.append(el('input', '', {type: 'checkbox', value: c}), c)
        return pick
      })
      box.append(...picks)
      acts.append(
        own,
        button('답하기', () => {
          const all = [
            ...picks
              .map(p => p.firstChild)
              .filter(p => p.checked)
              .map(p => p.value),
            own.value.trim()
          ].filter(Boolean)
          if (all.length) send(all)
        })
      )
    } else
      acts.append(
        ...ask.choices.map(c => button(c.replace(/ \(Recommended\)$/i, ' (권함)'), () => send(c))),
        own,
        button('답하기', () => own.value.trim() && send(own.value.trim()))
      )
    box.append(acts)
    return box
  })
  const {doubt} = view
  if (doubt) {
    const box = el('div', '', {className: 'ask'})
    const row = el('div', '', {className: 'row'})
    row.append(
      button('입력칸에 도로 넣기', () =>
        quiet(
          call('airSettle').then(mine => {
            const now = writing()
            // 앞의 말을 이미 지우고 보낸 것은 쓰던 글과 섞지 않는다
            write(mine.cut && !redo ? {...mine, redo: {n: 0, aside: now}} : putBack(now, mine))
            $('airsay').focus()
          })
        )
      ),
      button('그만두기', () => quiet(call('airSettle')))
    )
    box.append(
      el('h2', doubt.sought ? '이 말을 서버의 기록에서 찾지 못했습니다' : '연결이 끊겨 이 말이 갔는지 모릅니다'),
      el('pre', doubt.text),
      el(
        'p',
        doubt.sought
          ? '이미 갔을 수도 있습니다. 위 대화를 보고 다시 보낼지 정해 주세요.'
          : '다시 이으면 서버의 기록에서 찾아봅니다.'
      ),
      row
    )
    boxes.push(box)
  }
  $('airasks').replaceChildren(...boxes)
}
function drawRemote() {
  const {state} = dev
  $('airstate').textContent =
    dev.way !== 'remote'
      ? '연결 설정에서 원격 게이트웨이를 골라 주세요.'
      : [SAID[state], dev.why].filter(Boolean).join(' · ')
  $('airagain').hidden = state !== 'again'
  if (!view) return
  $('remote').querySelector('h1').textContent = view.title || '새 대화'
  $('airstop').hidden = !view.running
  $('airgo').disabled = state !== 'on' || view.loading
  drawBrain()
  drawTalk()
}
function drawFiles() {
  $('airfiles').replaceChildren(
    ...files.map(file =>
      button(`${file.split(/[\\/]/).pop()} ×`, () => put(files.filter(f => f !== file)), {
        title: `${file}\n누르면 뺍니다`
      })
    )
  )
}
function put(next) {
  files = [...new Set(next)]
  drawFiles()
}
const writing = () => ({text: $('airsay').value, files, redo})
function write({text = '', files = [], redo: next = null} = {}) {
  redo = next
  $('airredo').hidden = !redo
  $('airredo').firstChild.textContent = redo?.n
    ? '이 말부터 다시 합니다. 보내면 뒤에 나눈 말은 지워지고, 만든 문서는 남습니다.'
    : '앞의 말은 이미 지웠고 고친 말은 보내지 못했습니다. 다시 보내면 이어집니다.'
  $('airsay').value = text
  put(files)
}
const joined = (mine, old = {text: '', files: []}) => ({
  text: [mine.text, old.text].filter(Boolean).join('\n'),
  files: [...mine.files, ...old.files]
})
export const seatNow = () => view?.n
// 대화 목록에서 찾는다. 접어 두었으면 편다
export function findTalk() {
  if (!$('airfind').checkVisibility()) $('airlists').click()
  $('airfind').focus()
  $('airfind').select()
}
// 보내지 못한 것을 쓰던 글 앞에 둔다. 고치는 말이 있으면 그 글에는 섞지 않는다
const putBack = (slot, back) =>
  slot?.redo ? {...slot, redo: {...slot.redo, aside: joined(back, slot.redo.aside)}} : joined(back, slot)
const ready = () => view && !$('airgo').disabled && !$('airgo').dataset.busy
// item: 보낼 것 {text, files, redo}. 입력칸은 부르는 쪽이 비운다
function post({text, files, redo = null}, spot = null) {
  const where = nest()
  const known = seat()
  const {n} = view
  const at = farSeat()
  $('airgo').dataset.busy = 1
  low = true
  // cut: 앞의 말은 이미 지웠다, end: 그새 더해져 이제 알린 말. 그 말까지 보고 다시 보내는 것으로 친다
  const back = ({cut, end = redo?.end} = {}) => {
    const stays = view?.n === n || (known && nest() === where)
    const now = stays ? writing() : drafts.get(where)
    const next =
      redo && !now?.redo
        ? {
            text,
            files,
            redo: {
              ...redo,
              n: cut ? 0 : redo.n,
              end,
              aside: joined({text: '', files: []}, now)
            }
          }
        : putBack(now, {text, files})
    if (stays) write(next)
    else drafts.set(where, next)
    // 서버가 정리해 번호가 바뀐 대화는 같은 일을 쓴다. 그 대화의 새 말에 앞의 자리를 붙이지 않는다
    if (at !== MAIN && (stays || ui.current !== at)) giveBack(at, spot, Boolean(now?.text || now?.files.length))
  }
  // 받지 않은 것이 분명하면 쓰던 자리에 글을 되돌린다. 갔는지 모르면 앱이 따로 묻는다(doubt)
  call('airSend', {n, text, files, spot, from: redo?.n ? {n: redo.n, end: redo.end} : null})
    .then(
      got => {
        if (!got?.why) return
        back(got)
        notice(got.why, true)
      },
      () => back()
    )
    .finally(() => delete $('airgo').dataset.busy)
}
// 문서 칸에서 고른 답을 이 대화에 말한다. 입력칸에 쓰던 것은 그대로 둔다
export function tell(text) {
  if (ready()) return post({text, files: []})
  write(putBack(writing(), {text, files: []}))
  notice('지금은 보낼 수 없어 쓰던 글에 넣어 두었습니다.')
}
function take(next) {
  // 다른 대화로 옮겼으면 쓰던 글은 그 대화에 두고 간다. 새 대화는 첫 말에 key만 생긴다
  const moved = view?.n !== next.n
  const listed = moved || view.key !== next.key || String(view.busy) !== String(next.busy)
  if (moved && view) drafts.set(nest(), writing())
  if (view?.running && !next.running) pictures.clear() // 같은 이름으로 다시 만든 그림일 수 있다
  view = next
  if (moved) {
    $('airbrains').hidePopover()
    calm()
  }
  // 앞 대화에서 찾던 말은 따라오지 않는다
  if (moved && ui.board === 'remote') $('seek').hidden = true
  if (moved) {
    write(drafts.get(nest()))
    $('remote').classList.remove('listing')
  }
  if (listed) drawList()
  if (ui.board === 'remote' && ui.current !== farSeat()) choose(farSeat(), {board: 'remote'})
  drawRemote()
}

// 연결 상태와 설정
function know(next) {
  const was = dev
  dev = next
  ui.far = dev.on && dev.way === 'remote' ? `${dev.url} ${dev.profile}` : ''
  seeWorks()
  $('remotes').hidden = !dev.on
  $('remotes').textContent = $('remotes').title = dev.label || '게이트웨이'
  $('remote').ariaLabel = who()
  $('airsay').ariaLabel = `${who()}에게 할 말`
  $('airsay').placeholder = `${who()}에게 할 말. 파일은 끌어다 놓아도 됩니다`
  document.querySelector('[data-pane=dev]').hidden = !dev.on
  if (!dev.on && ui.board === 'remote') showBoard(false)
  if (!dev.on) {
    view = null
    if (was.on) $('find').dispatchEvent(new Event('input')) // 찾아 둔 목록에 남은 이 설정도 지운다
    list = NONE
    drafts.clear()
    return
  }
  if (was.profile !== dev.profile) {
    fresh = true
    list = NONE
    drawList()
  }
  if (!$('dev').hidden) drawDev()
  drawRemote()
}
let picked = '' // 아직 연결하지 않고 고르기만 한 방식
function drawDev() {
  const way = picked || dev.way
  const box = $('dev')
  for (const pick of box.querySelectorAll('[name=devway]')) pick.checked = pick.value === way
  box.querySelector('form').hidden = way !== 'remote'
  if (document.activeElement !== $('devurl')) $('devurl').value ||= dev.url
  box.querySelector('.token').hidden = dev.login !== false && !asking
  box.querySelector('.who').hidden = dev.way !== 'remote' || dev.profiles.length < 2
  $('devwho').replaceChildren(
    ...dev.profiles.map(({name, label}) =>
      el('option', label === name ? name : `${label} (${name})`, {value: name, selected: name === dev.profile})
    )
  )
  box.querySelector('.out').hidden = dev.way !== 'remote'
  box.querySelector('.hands').hidden = dev.way !== 'remote'
  $('devhands').checked = dev.hands === true
  $('devhands').indeterminate = dev.hands === null
  box.querySelector('.now').textContent =
    dev.way !== 'remote'
      ? ''
      : dev.state === 'on'
        ? '연결되었습니다.'
        : [SAID[dev.state], dev.why].filter(Boolean).join(' · ')
  box.querySelector('pre').textContent = dev.guide
}
let asking = false // 토큰을 넣어야 하는 서버

export function start() {
  const box = $('dev')
  panes.dev = async () => {
    know(await call('dev'))
    drawDev()
  }
  // 버전 글자를 이어서 일곱 번 누르면 켜진다
  let taps = 0
  let fading
  $('version').onclick = () => {
    clearTimeout(fading)
    fading = setTimeout(() => (taps = 0), 2000)
    if (dev.on || ++taps < TAPS) return
    taps = 0
    quiet(
      call('devTurn', {on: true}).then(next => {
        know(next)
        showPane('dev')
        notice('개발자 모드를 켰습니다.')
      })
    )
  }
  for (const pick of box.querySelectorAll('[name=devway]'))
    pick.onchange = () => {
      picked = pick.value
      if (picked === 'here' && dev.way === 'remote') quiet(call('devHere').then(know))
      drawDev()
    }
  box.querySelector('form').onsubmit = event => {
    event.preventDefault()
    const go = box.querySelector('form .row button')
    const url = $('devurl').value.trim()
    const token = $('devtoken').value
    if (!url) return notice('게이트웨이 주소를 적어 주세요. 헤르메스 데스크톱에 넣은 주소와 같습니다.')
    go.disabled = true
    box.querySelector('.now').textContent = '서버에 물어보는 중입니다.'
    quiet(
      call('devLook', {url})
        .then(found => {
          asking = !found.login
          drawDev()
          if (asking && !token) {
            $('devtoken').focus()
            return notice('이 서버는 세션 토큰으로 연결합니다. 토큰을 넣고 다시 눌러 주세요.')
          }
          if (found.login) box.querySelector('.now').textContent = '열린 창에서 로그인해 주세요.'
          return call('devJoin', {url, token}).then(next => {
            $('devtoken').value = ''
            picked = next.way === 'remote' ? '' : picked
            know(next)
          })
        })
        .finally(() => {
          go.disabled = false
          drawDev()
        })
    )
  }
  $('devwho').onchange = () => quiet(call('devProfile', {name: $('devwho').value}).then(know))
  $('devhands').onchange = () =>
    quiet(
      call('devHands', {on: $('devhands').checked})
        .then(know)
        .finally(drawDev)
    )
  box.querySelector('.out').onclick = () => quiet(call('devLogout').then(know))
  box.querySelector('.copy').onclick = () =>
    quiet(call('copy', {text: dev.guide}).then(() => notice(`복사했습니다. ${who()}에게 보내 주세요.`)))
  box.querySelector('.off').onclick = () =>
    quiet(
      call('devTurn', {on: false}).then(next => {
        picked = ''
        $('devurl').value = $('devtoken').value = ''
        know(next)
        showPane('about')
        notice('개발자 모드를 껐습니다.')
      })
    )

  $('remotes').onclick = () => {
    showBoard(true, 'remote')
    quiet(
      call('air').then(now => {
        know(now)
        take(now.view)
        return load()
      })
    )
  }
  $('airredo').querySelector('button').onclick = () => {
    undo()
    say.focus()
  }
  $('airnew').onclick = () => go(() => call('airNew'))
  $('airfind').oninput = drawList
  $('airagain').onclick = () => quiet(call('airAgain'))
  $('airset').onclick = () => {
    leave()
    $('prefs').click()
    showPane('dev')
  }
  $('airtalk').onscroll = scrolled
  new ResizeObserver(settle).observe($('airtalk')) // 창의 크기를 바꿔도 보던 끝에 둔다
  const say = $('airsay')
  const send = () => {
    const mine = writing()
    mine.text = mine.text.trim()
    if (!mine.text || !ready()) return
    // 이은 일이 없으면 ui.spot은 메인 대화에서 짚은 것이다
    const at = farSeat()
    const spot = at !== MAIN && ui.current === at && ui.spot ? {...ui.spot, work: at} : null
    write(mine.redo?.aside)
    if (spot) setSpot(null)
    post(mine, spot)
  }
  $('remote').querySelector('form').onsubmit = event => {
    event.preventDefault()
    send()
  }
  say.onkeydown = event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
    event.preventDefault()
    send()
  }
  $('airbrains').onbeforetoggle = event => {
    if (event.newState !== 'open') return
    const {n} = view
    $('airbrains').replaceChildren(el('p', '모델 목록을 받는 중입니다.'))
    call('airModels').then(
      got => {
        if (view?.n !== n || !$('airbrains').matches(':popover-open')) return
        offers = got
        drawBrains()
      },
      () => $('airbrains').hidePopover() // 까닭은 이미 알렸다
    )
  }
  $('airstop').onclick = () => quiet(call('airStop'))
  // 자료는 이 PC에 둔 사본의 자리를 에이전트에게 알린다. 에이전트가 이 PC에서 직접 연다
  const add = list => {
    put([...files, ...list])
    say.focus()
  }
  const given = list => add([...list].map(file => agent.pathOf(file)).filter(Boolean))
  $('airput').onclick = () => quiet(call('pick').then(add))
  const room = $('remote')
  room.ondragover = event => {
    event.preventDefault()
    event.stopPropagation()
  }
  room.ondrop = event => {
    event.preventDefault()
    event.stopPropagation()
    given(event.dataTransfer.files)
  }
  say.onpaste = event => {
    if (![...event.clipboardData.files].some(file => agent.pathOf(file))) return
    event.preventDefault()
    given(event.clipboardData.files)
  }
  // 문서가 있을 때는 대화 자리에 목록이 오고(listing), 없을 때는 옆의 목록을 펴고 접는다(folded). 접은 것은 기억한다
  const fold = shut => {
    const beside = document.body.matches('.far.result')
    $('remote').classList.toggle('listing', beside && !shut)
    if (beside) return
    $('remote').classList.toggle('folded', shut)
    localStorage.setItem('airfolded', shut ? '1' : '')
  }
  $('remote').classList.toggle('folded', Boolean(localStorage.getItem('airfolded')))
  $('airlists').onclick = () => {
    fold(false)
    $('airfold').focus()
  }
  $('airfold').onclick = () => {
    fold(true)
    $('airlists').focus()
  }
  // 문서 칸의 단추(이 값으로 맞추기 등)가 입력칸에 적는 말은 이 대화의 입력칸으로 옮긴다
  $('input').addEventListener('input', () => {
    if (ui.board !== 'remote' || !$('input').value) return
    say.value = [say.value.trim(), $('input').value].filter(Boolean).join('\n')
    $('input').value = ''
    say.focus()
  })
  agent.onDev?.(know)
  agent.onRemote?.(next => {
    if (next) take(next)
    else if (ui.board === 'remote') quiet(load())
  })
  quiet(call('dev').then(know))
}

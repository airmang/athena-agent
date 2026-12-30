// 지금 보는 일, 읽던 자리, 고른 AI, 알림, 앱 부르기
import {ui} from './state.mjs'
import {unread, markRead} from '../read.mjs'
import {$, el, stored} from './dom.mjs'
import {draft, saidNow, MIXED} from './draft.mjs'
import {draw} from './draw.mjs'
import {calm, OFF} from './keys.mjs'

export const drafts = new Map() // 글, 짚은 곳, 고른 자료와 답한 말은 일마다 한 묶음으로 옮긴다
// 살피는 동안에도 다른 자리는 그대로 쓴다. 보내기를 누른 자리만 sends에 둔다.
// 아직 거둘 수 있는 말(waiting)의 수가 바뀔 때마다 앱에 알려, 그런 말이 있을 때 창을 닫으면 앱이 묻게 한다. 앱에 넘긴
// 말은 앱이 세므로 뺀다.
export const sends = new (class extends Map {
  set(seat, send) {
    super.set(seat, send)
    this.tell()
    return this
  }
  delete(seat) {
    const had = super.delete(seat)
    if (had) this.tell()
    return had
  }
  tell() {
    Promise.resolve(
      (window.athena?.pendingSends ?? window.agent?.pendingSends)?.([...this.values()].filter(s => s.waiting).length)
    ).catch(() => {})
  }
})()
export const checks = new Map()
export const panels = new Map()
export const missed = new Set() // 다른 일을 보는 사이 말을 보내지 못한 자리. 그 일을 열면 푼다
export let roster = 0
export const sending = () => ui.switching || sends.has(ui.place)
// 다른 일에 떠 있는 자료 확인은 가려 둔다
export const shownDialog = () => {
  const all = [...document.querySelectorAll('dialog[open]:not([hidden])')]
  return all.find(d => !d.classList.contains('own')) || all[0] || null
}
export let fresh = 0 // fresh: 새 일을 연 횟수. 보내는 사이 다시 연 새 일을 보낸 일로 바꾸지 않는다
// 다른 일을 보다가 누르면 아직 보내는 중인 그 자리로 돌아간다. 그 자리에서 또 누르거나 프로젝트나 에이전트가
// 다르면(same) 다음 일을 새로 연다
export const anew = (seat, same = () => true) => {
  const send = sends.get(seat)
  if (!send || ui.place === seat || !same(send.draft)) fresh++
}
// directions: 프로젝트마다 적어 둔 지침. projects: 빈 것까지 모든 프로젝트 이름. newProject: 지금 여는 새 일이 들어갈
// 프로젝트. 쓰던 글과 한 묶음으로 옮긴다
export let projects = []
export let before = null // 기다림이나 보호를 열기 전의 side. 닫으면 이리로 돌아간다
export const lookIn = name => {
  if (!['waits', 'privacy'].includes(ui.side)) before = ui.side
  ui.side = name
}

export const work = () => ui.works.find(w => w.id === ui.current)
// 아직 아무 말도 나누지 않은 교사. 한 번 나눴으면 일을 모두 지워도 처음으로 돌아가지 않는다
export const newcomer = () => {
  if (ui.works.some(w => w.messages.length)) localStorage.setItem('begun', '1')
  return !localStorage.getItem('begun')
}
// 지금 연결한 원격 에이전트와 하는 일(개발자 모드). 원격 대화 옆에서만 보인다
// 지금 말을 적는 칸
export const sayBox = () => $(ui.board === 'remote' ? 'airsay' : 'input')
export const isFar = w => Boolean(w?.remote && w.remote.at === ui.far)
// 원격 대화에 이은 일은 그 서버와 에이전트에 연결했을 때만 보인다(기준.md)
export function seeWorks(every = ui.every) {
  ui.every = every
  ui.works = every.filter(w => !w.remote || isFar(w))
}
// 오늘 화면이나 교무수첩, 내 페이지가 대화를 가리고 있다
const covered = () => Boolean(ui.paged || (ui.board && !isFar(work())))
// 끝난 뒤 아직 열어 보지 않은 일(read.mjs). 일마다 마지막으로 본 답의 때와 처음 센 때를 이 PC에 적어 둔다. 마지막으로
// 보던 일은 오늘 화면의 "이어서 하기"에 쓴다.
let marks = stored('read', {})
const since =
  stored('readSince', null) ??
  (() => {
    const at = new Date().toISOString()
    localStorage.setItem('readSince', JSON.stringify(at))
    return at
  })()
export const isNew = w => w.id !== viewing() && unread(w, marks, since) // 지금 보고 있는 일은 새것이 아니다
const viewing = () => (covered() ? null : ui.current)
// 일마다 읽던 자리(맨 위에 보이던 말의 차례와 그 말이 놓인 높이. 보이지 않는 말은 자리를 어림해 두어 굴린 길이로는 못
// 돌아온다). 맨 아래를 보고 있었으면 적지 않는다(돌아오면 늘 맨 아래). 앱을 끄면 잊는다
export const scrolls = new Map()
export let placed = null
export let scroller = null
export let atop = 0
let kept_ = null
// follow: 새 말을 따라가는지. 손으로 위로 굴리면 멈추고 맨 아래로 내리면 다시 따라간다. low: 지금 맨 아래에 붙어
// 있는지. placed: 마지막으로 아는 자리, scroller: 그 자리를 잰 칸, atop: 위를 읽을 때 맨 위에 보이던 말의 차례.
// kept_: 마지막으로 맞췄을 때 맨 위에 보이던 말과 그 높이
// 문서가 있는 일은 바깥 칸이 구른다
export const talkBox = () => $(document.body.classList.contains('result') ? 'talk' : 'messages')
export const scrollTo_ = (box, top) => {
  if (box === scroller && !box.clientHeight) return
  box.scrollTop = top
  placed = box.scrollTop
  scroller = box
  kept_ = topmost(box)
}
// 보이지 않아 자리를 어림해 둔 말로 옮겨 가기 전에, 그 둘레의 말까지 제 높이로 잡는다.
export const realHeight = node => {
  const all = [...$('messages').children]
  const n = all.findIndex(said => said.contains(node))
  for (const said of all.slice(Math.max(0, n - 10), n + 11)) said.style.contentVisibility = 'visible'
  return node
}
// 맨 위에 보이는 말의 차례와 그 말이 놓인 높이, 그리고 그 자리로 돌아가기.
export const topmost = box => {
  const top = box.getBoundingClientRect().top
  const all = [...$('messages').children]
  const at = all.findIndex(node => node.getBoundingClientRect().bottom > top)
  return {at, off: at < 0 ? 0 : all[at].getBoundingClientRect().top - top}
}
export const stand = (box, {at, off}) =>
  scrollTo_(
    box,
    box.scrollTop +
      realHeight($('messages').children[at]).getBoundingClientRect().top -
      box.getBoundingClientRect().top -
      off
  )
// 앱이 맞춘 자리에서 달라졌으면 손으로 굴린 것이다.
export function settle(box) {
  if (box !== scroller || !box.clientHeight || Math.abs(box.scrollTop - placed) <= 1) return
  // 보이지 않던 위쪽 말의 높이가 잡혀 브라우저가 메운 것이다. 읽는 자리는 그대로다
  const now = topmost(box)
  if (now.at >= 0 && now.at === kept_?.at && Math.abs(now.off - kept_.off) <= 1) {
    placed = box.scrollTop
    return
  }
  const was = placed
  const left = box.scrollHeight - box.scrollTop - box.clientHeight
  placed = box.scrollTop
  if (placed < was && left <= 1) return // 글이 줄거나 칸이 커져 저절로 밀려 올라간 것이다
  ui.follow = ui.low = left < 80
  if (ui.follow) {
    $('newer').hidden = true
    return scrolls.delete(box.dataset.seen)
  }
  kept_ = now
  atop = now.at
  scrolls.set(box.dataset.seen, now)
}
// 답을 맞춰 둔 뒤 그 아래에 검산 결과나 바뀐 곳이 늦게 붙으면, 그동안 손으로 굴리지 않았을 때만 다시 맞춘다.
export function reaim() {
  const box = talkBox()
  settle(box)
  if (box === scroller && box.clientHeight && ui.follow && !ui.low && $('seek').hidden) aim(box, work())
}
export const asksNow = now => (now?.question ? 'question' : now?.permits?.length ? `permit${now.permits[0].id}` : '')
// 새 말로 데려간다. 답을 기다리는 허락이나 물음이 있으면 그 첫머리부터 보인다. 문서가 있는 일은 끝내지 못한 까닭이나
// 되물은 것, 마지막 답의 첫 줄부터, 문서가 없으면 되물은 것부터, 나머지는 맨 아래를 보인다.
export function aim(box, now) {
  const said = kind => [...$('messages').children].findLast(node => node.classList.contains(kind))
  const rest = now?.state !== 'working'
  const done =
    rest && now?.messages.findLast(m => m.who !== 'told' && !m.applied && !m.rejected && !m.restored)?.who === 'agent'
  // 허락이 여럿이면 먼저 물은 것부터 본다
  const boxes = [...$('messages').children].filter(node => !node.dataset.n)
  const held =
    asksNow(now) &&
    (now.question ? boxes.findLast(node => node.matches('.question')) : boxes.find(node => node.matches('.ask')))
  const answer =
    held ||
    (box === $('messages')
      ? rest &&
        now?.messages.at(-1)?.asks?.length &&
        [...$('messages').children].findLast(node => node.dataset.n)?.querySelector('.ask')
      : box === $('talk') &&
        ((now?.state === 'failed' && said('failed')) ||
          (document.body.classList.contains('tab-check') && !$('asks').hidden ? $('asks') : done && said('agent'))))
  scrollTo_(
    box,
    answer
      ? box.scrollTop +
          answer.getBoundingClientRect().top -
          box.getBoundingClientRect().top -
          (box.querySelector('header')?.offsetHeight || 0) -
          12
      : box.scrollHeight
  )
  ui.follow = true
  ui.low = !answer
  $('newer').hidden = true
}
export function noteSeen() {
  // 설정 같은 창이 대화를 가리고 있으면 아직 안 본 것이다
  const w = work()
  if (covered() || !w || !document.hasFocus() || shownDialog()) return false
  return see(w)
}
export function see(w) {
  const next = markRead(
    w,
    marks,
    ui.every.map(w => w.id)
  )
  if (!next) return false
  marks = next
  localStorage.setItem('read', JSON.stringify(marks))
  return true
}
// 직접 넣은 주소는 주소마다 이름이 다르다
export const other = id =>
  ui.others?.find(o => o.id === id) ||
  (String(id).startsWith('custom:')
    ? (row => row && {...row, id})(ui.others?.find(o => o.kind === 'address'))
    : undefined)
export const nameOf = id => ui.ais.find(a => a.id === id)?.name || other(id)?.name || 'AI'
export const on = () => ui.ais.some(a => a.now && a.state === 'on')
// 쓰다가 로그인이 풀렸는지. 다시 연결했으면(joined) 멈춘 일이 남아 있어도 아니다
export const down = id =>
  ui.works.some(
    w => w.state === 'failed' && w.fail?.kind === 'login' && !w.fail.joined && (w.fail.ai || 'chatgpt') === id
  )
// 지금 보는 일을 하는 AI. 메인 대화와 새 일은 고른 AI로 하되, 그 AI의 사용량이 찼으면 다시 생길 때(until)까지 정해 둔
// AI가 대신한다.
export const standIn = () => ui.ais.find(a => a.until > Date.now())
export const chosen = () => standIn() || ui.ais.find(a => a.now)
export const settled = a => a.now && a === chosen()
export const workerOf = now => (now && now.id !== MAIN ? now.ai || 'chatgpt' : chosen()?.id)
// 새 일을 맡을 에이전트에 따로 정해 둔 AI
export const chosenAi = () => (!work() && ui.agents.find(a => a.seat === ui.newAgent)?.ai) || ''
export const worker = () => chosenAi() || workerOf(work())
export const lost = (now = work()) => down(now ? workerOf(now) : worker())
export const MAIN = 'main'
export const kept = {failed: '끝내지 못함', stopped: '멈춤', working: '하는 중', unsent: '말을 전하지 못한 일'}
// 12월 19일 오후 10:42
const stamp = new Intl.DateTimeFormat('ko-KR', {month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit'})
export const when = at => stamp.format(new Date(at))
export const day = at => {
  const ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5)
  return (
    ['오늘', '어제'][ago] ||
    new Date(at).toLocaleDateString('ko-KR', {
      ...(new Date(at).getFullYear() !== new Date().getFullYear() && {year: 'numeric'}),
      month: 'long',
      day: 'numeric'
    })
  )
}
// aimed: 마우스로 마지막에 누른 단추. raised: 알림이 난 자리. pressed: 마지막에 누른 단추. 알림이 떠 칸이 짧아져도
// 보이게 한다
let timer
export let raised = null
let pressed = null
let aimed = null
// 짧은 알림은 5초 뒤에 사라지고 한 문장을 넘는 긴 알림은 남는다. 둘 다 다른 대화나 화면으로 가면 닫힌다. 안 된 까닭과
// 어느 대화에나 해당하는 알림(stay)은 닫을 때까지 남는다. 길어도 잘 끝났다는 알림은 stay를 false로 불러 글 길이만큼
// 두었다가 치운다.
export let firm = false
export const hush = () => {
  clearTimeout(timer)
  timer = 0
  $('notice').hidden = true
}
export const pass = () => {
  if (!firm) hush()
}
// 알림 자리: 열린 창, AI를 연결하는 화면, 아니면 입력칸 위. 알림이 떠 있는 채로 화면이 바뀌면 다시 정한다.
export function seatNotice() {
  const box = ui.joining ? document.body : shownDialog() || (ui.board === 'remote' ? $('remote') : $('form'))
  if ($('notice').parentElement !== box) box === $('form') ? box.prepend($('notice')) : box.append($('notice'))
}
export function notice(text, stay = text.length > 40 && 'here', go = null, label = '열기') {
  firm = stay === true
  seatNotice()
  raised = $('notice').parentElement
  $('notice').replaceChildren(
    el('span', text),
    ...(go
      ? [
          el('button', label, {
            type: 'button',
            onclick: () => {
              hush()
              go()
            }
          })
        ]
      : []),
    el('button', '닫기', {
      type: 'button',
      onclick: () => {
        hush()
        calm()
      }
    })
  )
  $('notice').hidden = false
  if (raised.matches('dialog:modal')) $('notice').scrollIntoView({block: 'nearest'})
  else if (raised.contains(pressed)) pressed.scrollIntoView({block: 'nearest'})
  clearTimeout(timer)
  timer = stay ? 0 : setTimeout(hush, 5000 + Math.max(0, text.length - 40) * 100)
}
// 메뉴 화면에서 다른 갈래나 줄로 가면 그 화면에서 난 알림은 거둔다. 인터넷이 끊겼다는 것과 누를 것(되돌리기, 열기)이
// 붙은 알림은 남긴다.
export const turnAway = () => {
  if (raised?.matches('.room') && $('notice').children.length < 3 && !saidNow(OFF)) hush()
}
let lapse = null // 마지막에 안 된 일의 이름(name)과 그 알림(told). 같은 일이 다시 되면 거둔다
export async function call(name, args) {
  let mine // 기다리는 동안 띄운 알림. 끝났을 때 그대로 떠 있으면 거둔다
  const slow =
    ['keepRoster', 'rosterWord'].includes(name) &&
    setTimeout(() => {
      notice('명단을 바꾸는 중입니다. 보내던 말이 있으면 그 말이 나간 뒤에 바꿉니다.', true)
      mine = $('notice').firstChild
    }, 1000)
  try {
    const out = await agent.do(name, args)
    if (lapse?.name === name && lapse.told === $('notice').firstChild) hush()
    if (['undo', 'restore'].includes(name) && saidNow(MIXED)) hush()
    if (out?.listed || ['addShared', 'dropForm'].includes(name)) {
      // 명단에 새로 든 말은 쓰던 글이나 살피는 말에서 전에 풀어 두었어도 다시 가린다.
      const listed = new Set(out?.listed)
      for (const d of [draft(), ...drafts.values(), ...[...sends.values()].map(s => s.draft)]) {
        if (d.free) d.free.splice(0, d.free.length, ...d.free.filter(w => !listed.has(w)))
      }
      roster++
      ui.prompted = stored('rosterTip', false)
      draw()
    }
    return out
  } catch (error) {
    notice(error.message, true)
    lapse = {name, told: $('notice').firstChild}
    throw error
  } finally {
    clearTimeout(slow)
    if (mine?.isConnected) hush()
  }
}
export const quiet = promise => promise.catch(() => {})
// 일과 프로젝트 목록, 프로젝트의 지침과 폴더를 함께 새로 받는다. 빈 프로젝트가 바뀐 것은 앱이 따로 알리지 않는다.
export const loadProjects = () =>
  Promise.all([
    quiet(
      call('projects').then(list => {
        projects = list || []
      })
    ),
    quiet(
      call('directions').then(texts => {
        ui.directions = texts || {}
      })
    ),
    quiet(
      call('places').then(now => {
        ui.places = now || {}
      })
    ),
    quiet(
      call('bases').then(now => {
        ui.bases = now || {}
      })
    )
  ])
export const reload = () =>
  Promise.all([
    call('list').then(list => {
      seeWorks(list)
    }),
    loadProjects()
  ])

// 이번 말에 함께 갈 앞말의 사진. 고쳐서 다시 보내면 그 말부터 뒤에 넣은 사진이 모두 새 말로 옮겨 간다.
export function earlier() {
  const now = work()
  const at = ui.redo ? (now?.messages.findIndex(m => m.who === 'teacher' && m.at === ui.redo) ?? -1) : -1
  return [
    ...new Set([
      ...(at < 0 ? [] : now.messages.slice(at).flatMap(m => (m.who === 'teacher' ? m.files || [] : []))),
      ...ui.carry
    ])
  ].filter(name => now?.photos?.[name] && !now.photos[name].letters)
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  sends.tell() // 화면을 다시 띄우면 앞에서 기다리던 말은 쓰던 글로 돌아가 있다
  // 첫 누름에 화면이 밀리면 두 번 누른 둘째가 그 자리에 온 다른 단추에 떨어진다. 그것은 버린다. 다시 그린 같은 단추를
  // 이어 누르는 것은 받는다. 메뉴나 목록을 여닫는 단추는 연 것을 도로 닫지 않게 둘째를 버린다
  addEventListener(
    'click',
    event => {
      const button = event.target.closest?.('button')
      if (
        event.detail > 1 &&
        ((button !== aimed && button?.textContent !== aimed?.textContent) ||
          button?.matches('[popovertarget], [data-side]'))
      ) {
        event.preventDefault()
        event.stopImmediatePropagation()
        return
      }
      pressed = button
      if (event.detail) aimed = button // 키보드나 앱이 누른 것(0)은 세지 않는다
    },
    true
  )
  // 창 안에서 난 알림은 그 창과 함께 닫는다
  document.addEventListener(
    'close',
    event => {
      if (event.target === raised) hush()
      else if (event.target.contains($('notice'))) seatNotice()
    },
    true
  )
}

// 화면 전체를 다시 그리는 차례와 대화 위의 줄
import {ui} from './state.mjs'
import {$, el} from './dom.mjs'
import {
  sends,
  panels,
  shownDialog,
  work,
  aim,
  noteSeen,
  other,
  nameOf,
  worker,
  lost,
  MAIN,
  seatNotice,
  quiet
} from './base.mjs'
import {drawSpotActs, hint} from './draft.mjs'
import {cheering, drawSeats, pose} from './faces.mjs'
import {replies, papered} from './asks.mjs'
import {drawSummary, drawFirst} from './verify.mjs'
import {drawModel} from './model.mjs'
import {drawSide, waits, tell, drawPlan} from './waits.mjs'
import {drawMessages} from './talk.mjs'
import {editDirection, pickBase, drawWorks} from './works.mjs'
import {drawDocument, stops} from './document.mjs'
import {isTool, drawKits} from './kits.mjs'
import {drawShelf, folders, way, permits} from './compare.mjs'
import {prepare} from './attach.mjs'
import {drawFiles} from './review.mjs'
import {drawBoard, pad} from './board.mjs'
import {drawConnect} from './connect.mjs'
import {goFound} from './seek.mjs'

export let talkTab = new Map() // 일마다 고른 왼쪽 탭('check' | 'chat'). 정할 것·바뀐 곳이 있으면 기본 'check'
export function drawTalkTabs(now) {
  const box = $('talktabs')
  const hasCheck = Boolean(
    papered(now) && now?.state !== 'working' && (!$('asks').hidden || !$('summary').hidden || !$('changes').hidden)
  )
  box.hidden = !hasCheck
  // 원격 대화의 답은 대화에만 있다
  const far = ui.board === 'remote'
  const fallback = far || now?.state === 'failed' ? 'chat' : 'check'
  const mode = hasCheck ? talkTab.get(now.id) || fallback : 'chat'
  document.body.classList.toggle('tab-check', hasCheck && mode === 'check')
  // 되물은 것은 답을 기다리는 것이라 '확인할 것'에서는 답보다 위에, 대화에서는 말한 차례대로 아래에 둔다.
  const asks = $('asks')
  const first = hasCheck && mode === 'check'
  if (!far && (asks.nextElementSibling === $('messages')) !== first)
    first ? $('messages').before(asks) : $('messages').after(asks)
  for (const btn of box.querySelectorAll('button')) btn.setAttribute('aria-selected', String(btn.dataset.tab === mode))
  stops(box)
}
// 확인할 것(정할 것, 검산, 바뀐 곳)과 문서에서 짚은 곳은 원격 대화를 보는 동안 그 대화 옆에 둔다. 문서 칸은 그대로 쓴다
function seatChecks(far) {
  // 이은 일이 없는 원격 대화에는 메인 대화에서 짚은 곳을 보이지 않는다
  const next = far && ui.current !== MAIN ? $('airfiles') : $('caution')
  if ($('spot').nextElementSibling !== next) next.before($('spot'))
  const head = far ? $('remote').querySelector('header') : $('talk').querySelector('header')
  if ($('talktabs').parentElement === head) return
  head.append($('talktabs'))
  const all = [$('asks'), $('summary'), $('changes')]
  if (far) $('airchecks').append(...all)
  else $('talk').append(...all)
}
// 좁은 자리에는 파일 이름을 빼고 하는 일만 적는다. 다 적힌 것은 대화와 펼친 것에 있다
export const brief = (status = '') => status.slice(status.lastIndexOf(': ') + 1).trim()
export function draw() {
  const now = work()
  ui.held = waits()
  // 엔진을 다시 켜면 같은 번호의 물음이 또 온다
  for (const id of replies.keys()) if (!ui.works.some(w => w.id === id && w.question)) replies.delete(id)
  $('title').textContent = $('title').title = now?.title || '새 일'
  $('title').parentElement.classList.toggle('new-work-title', !now && !goingTo())
  // 찾을 대화도 문서도 없다
  $('beside').hidden = !now?.messages.length || ui.board || Boolean(ui.paged)
  $('seeker').hidden = ui.board || (!now?.messages.length && !now?.documents.length)
  drawFrom(now)
  drawProject(now)
  // 맨 위에는 보고 있는 일의 상태만 보인다. 다른 일은 몇 개인지만 알리고, 누르면 펼친다
  const busy = now?.state === 'working' ? now : null
  const others = ui.works.filter(w => w !== now && w.state === 'working').length
  $('status').hidden = now?.state !== 'working'
  const failed = ui.works.filter(w => w.state === 'failed').length
  const wrong = ui.joining && !['look', 'pick', 'more', 'form', 'agree', 'wait', 'missing', 'old'].includes(ui.joining)
  tell(
    $('doing'),
    ui.joining
      ? ['missing', 'old'].includes(ui.joining)
        ? `Claude Code ${ui.joining === 'old' ? '업데이트' : '설치'}를 기다리는 중`
        : wrong
          ? `${nameOf(ui.joinee)}에 연결하지 못함`
          : ui.joining === 'wait'
            ? other(ui.joinee) && other(ui.joinee).kind !== 'login'
              ? `${nameOf(ui.joinee)}에 연결하는 중`
              : `${nameOf(ui.joinee)} 로그인을 기다리는 중`
            : ui.joining === 'look'
              ? ''
              : 'AI 연결을 기다리는 중'
      : busy
        ? brief(busy.status)
        : lost()
          ? `${nameOf(worker())} 연결이 끊김`
          : !navigator.onLine
            ? '인터넷이 끊긴 것으로 보임'
            : others
              ? `다른 일 ${others}개 하는 중`
              : failed
                ? `끝내지 못한 일 ${failed}개`
                : ''
  ) // 기다리는 것은 목록에 있고, 알릴 것이 없으면 비운다
  $('peek').ariaLabel = $('doing').textContent // 알림 자리(role=status)의 글은 단추 이름에 들어가지 않는다
  // 하는 일은 펼치고, 끝내지 못한 일만 있으면 기다리는 것을 연다
  $('peek').hidden = !$('doing').textContent
  $('peek').disabled = (!busy && !others && !failed) || Boolean(ui.joining)
  $('peek').title = busy || others || !failed ? '지금 하는 일 펼치기' : '끝내지 못한 일 보기'
  $('doing').classList.toggle('fail', wrong || (!ui.joining && !busy && ((failed > 0 && !others) || !navigator.onLine)))
  $('athena').classList.toggle('on', ui.joining ? ui.joining === 'wait' : Boolean(busy))
  // 정말 일할 때만 일하는 모습이다(로그인을 기다릴 때는 테두리만). 하던 일이 모두 끝난 순간에 다 한 모습을 한 번,
  // 끝내지 못했으면 갸웃한다.
  // 끝났어도 그 일에 선생님이 답할 것이 남았거나 전해 둔 다음 말이 곧 시작되면 다 한 모습은 건너뛴다. 새 일이 시작되면
  // 다 한 모습을 보이던 중이라도 일하는 모습으로 간다.
  const last = ui.works.find(w => w.id === ui.drawn)
  const ended =
    !ui.joining && !busy && last?.state === 'done' && (ui.held.some(x => x.w === last) || last.queued?.length)
      ? 'rest'
      : !ui.joining && !busy && last?.state
  $('athena').classList.toggle('busy', !ui.joining && Boolean(busy))
  ui.drawn = !ui.joining && busy ? busy.id : ''
  if (busy && !ui.joining) {
    $('athena').classList.remove('tilt')
    pose(ui.looks?.ask && ui.held.some(x => x.w === busy && (x.w.question || x.permits.length)) ? 'ask' : 'work')
  } else if (ended === 'done') pose('done')
  else if (ended === 'failed') {
    pose('rest')
    $('athena').classList.add('tilt')
    setTimeout(() => $('athena').classList.remove('tilt'), 900)
  } else if (!cheering || ui.joining) pose('rest')
  drawSeats((!ui.joining && busy?.seats) || [])
  hint()
  drawConnect()
  drawPlan()
  drawModel()
  way.draw()
  permits.draw()
  quiet(drawShelf())
  folders.draw()
  document.body.classList.toggle('home', ui.current === MAIN)
  document.body.classList.toggle('board', Boolean(ui.board))
  $('board').hidden = ui.board !== 'today'
  $('pad').hidden = ui.board !== 'pad'
  $('remote').hidden = ui.board !== 'remote'
  if (ui.board === 'pad') pad.draw()
  else if (ui.board === 'today') drawBoard()
  // 페이지 보기: 도구 자리(#toolbox)를 가운데 페이지 칸으로 옮겨 쓰고, 끝나면 문서 칸에 돌려놓는다
  document.body.classList.toggle('paged', Boolean(ui.paged))
  $('pageview').hidden = !ui.paged
  if (ui.paged && $('toolbox').parentElement !== $('pageview')) $('pageview').append($('toolbox'))
  if (!ui.paged && $('toolbox').parentElement !== $('paper')) $('paper').insertBefore($('toolbox'), $('empty'))
  document.body.classList.toggle('blank', !ui.joining && !now?.messages.length) // 아직 아무 말도 없는 첫 화면
  document.body.classList.toggle('far', ui.board === 'remote')
  document.body.classList.toggle(
    'result',
    ui.board === 'remote' ? Boolean(now?.remote && now.documents.length) : widened(now)
  )
  seatChecks(ui.board === 'remote')
  drawKits(now)
  drawFirst(now)
  drawSide(now)
  prepare()
  drawFiles()
  // 이력의 판 목록은 지금 보는 문서를 따른다
  drawChecks()
  drawSummary(now)
  drawMessages(now)
  drawDocument(now)
  drawTalkTabs(now)
  drawSpotActs()
  drawWorks()
  queueMicrotask(() => {
    if (noteSeen()) drawWorks()
  }) // 오늘 화면은 메인 대화를 고른 뒤에 켜지므로 그 뒤에 센다
}
// 아테나가 시킨 일이면 제목 위에서 마지막으로 시킨 말로 돌아간다. 교사가 연 일에 아테나가 이어 시켰어도 교사의 일이다.
const toldTo = now =>
  now && now.id !== MAIN && !now.timed
    ? (ui.works.find(w => w.id === MAIN)?.messages || []).filter(m => m.who === 'told' && m.work === now.id)
    : []
function drawFrom(now) {
  const told = toldTo(now)
  $('from').hidden = !told.length
  $('fromnote').hidden = !told.length || !now.messages[0]?.via
  $('fromnote').textContent =
    `아테나가 시킨 일입니다.${told.some(m => m.open) ? ' 결과는 아테나와의 대화에도 알립니다.' : ''}`
}
// 이 일을 맡은 에이전트의 이름과 모습. 아테나가 하는 일이면 없다.
export const faceOf = seat => {
  const face = seat && ui.crew.find(f => f.seat === seat)
  return face ? {seat, name: face.name || face.role} : null
}
// 제목 아래의 에이전트와 프로젝트. 새 일이면 넣을 프로젝트를 보이고 뺄 수 있게 한다. 소식이 올 때마다 단추를 새로
// 만들지 않는다.
export const goingTo = () => ui.newProject || sends.get(ui.place)?.draft.project || '' // 살피는 동안에는 보낸 말의 프로젝트
function drawProject(now) {
  const box = $('project')
  const name = now ? now.project || '' : goingTo()
  const toggle = $('project-toggle')
  toggle.hidden = !name
  toggle.title = [name, now?.title].filter(Boolean).join(' · ') // 제목을 덮는 단추라 잘린 제목도 여기서 보인다
  const free = !now && Boolean(ui.newProject)
  const who = faceOf(now ? now.id !== MAIN && now.agent : ui.newAgent)
  const led = Boolean(ui.directions[name])
  const base = ui.bases[name]
  const key = JSON.stringify([name, free, who?.name, !now, led, base])
  if (box.dataset.key === key) return
  box.dataset.key = key
  toggle.setAttribute('aria-expanded', 'false')
  toggle.onclick = () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true'
    toggle.setAttribute('aria-expanded', String(open))
    toggle.setAttribute('aria-label', open ? '프로젝트 메뉴 닫기' : '프로젝트 메뉴 열기')
  }
  const mine = who && el('span', who.name, {className: 'who', title: `${who.name} 에이전트가 맡습니다`})
  if (mine && !now)
    mine.append(
      el('button', '×', {
        type: 'button',
        title: '아테나에게 맡기기',
        ariaLabel: `${who.name}에게 맡기지 않기`,
        onclick: () => {
          ui.newAgent = ''
          draw()
          $('input').focus()
        }
      })
    )
  const projectLabel = name && el('span', '', {className: 'project-label'})
  if (projectLabel) projectLabel.append(el('span', '프로젝트'), el('b', name))
  const actions = name && el('span', '', {className: 'project-actions'})
  if (actions)
    actions.append(
      el('button', led ? '지침' : '지침 적기', {
        type: 'button',
        className: 'link project-direction',
        title: '이 프로젝트의 모든 일이 늘 따를 것을 적어 둡니다',
        onclick: () => {
          toggle.setAttribute('aria-expanded', 'false')
          toggle.setAttribute('aria-label', '프로젝트 메뉴 열기')
          editDirection(name)
        }
      }),
      el('button', base ? `폴더: ${base.split(/[\\/]/).filter(Boolean).pop() || base}` : '폴더 정하기', {
        type: 'button',
        className: 'link project-folder',
        title: base || '이 프로젝트의 일이 쓸 폴더를 고릅니다',
        onclick: () => {
          toggle.setAttribute('aria-expanded', 'false')
          toggle.setAttribute('aria-label', '프로젝트 메뉴 열기')
          quiet(pickBase(name))
        }
      })
    )
  box.replaceChildren(
    ...(mine ? [mine, ...(name ? [' · '] : [])] : []),
    ...(projectLabel ? [projectLabel] : []),
    ...(actions ? [actions] : []),
    ...(free
      ? [
          el('button', '×', {
            type: 'button',
            title: '프로젝트에 넣지 않기',
            ariaLabel: `${name} 프로젝트에 넣지 않기`,
            onclick: () => {
              ui.newProject = ''
              draw()
              $('input').focus()
            }
          })
        ]
      : [])
  )
}
// 자료 확인은 그 일을 볼 때만 보인다. 지운 일의 것은 닫는다.
export function drawChecks() {
  for (const [seat, send] of panels) {
    if (seat && seat !== 'bare' && !ui.works.some(w => w.id === seat)) {
      send.close()
      continue
    }
    const was = send.box.hidden
    send.box.hidden = seat !== ui.place || Boolean(ui.joining || ui.board || ui.paged)
    if (was && !send.box.hidden) {
      seatNotice()
      ;(
        send.box.querySelector(send.box.classList.contains('own') ? '.back-to-input' : '.go:enabled') || send.box
      ).focus({preventScroll: true})
    } else if (!was && send.box.contains($('notice'))) seatNotice()
  }
  const here = shownDialog()
  const own = Boolean(here?.classList.contains('own'))
  document.body.classList.toggle('checking', own)
  for (const id of ['talk', 'form', 'paper', 'board', 'pad', 'remote', 'pageview']) $(id).inert = own
}
export const widened = now => papered(now) || Boolean(ui.kit)
export const latest = now => now?.messages.findLast(m => m.who === 'agent')
// 다시 적어 고쳐 보낼 수 있는 말: 마지막에 한 말. 자리를 짚어 한 말이면 자리 없이 보내게 되므로 없다고 본다.
export const again = now => {
  const m = now?.messages.findLast(o => o.who === 'teacher' && !o.passed && !o.auto)
  return m && !m.spot ? m : null
}
// 아직 정하지 않은 것. 되돌린 뒤에 문서가 또 바뀌었으면 그 물음은 맞지 않는다.
export const finalOf = w => w?.messages.findLast(m => m.shield === undefined) // 보호를 바꿨다는 줄은 결과가 아니다
// 화면 도구의 판은 문서끼리 견준 물음과 무관하다(work/edits.cjs restore와 같게)
export const asksOf = now =>
  !now || now.state === 'working'
    ? []
    : (latest(now)?.asks || []).filter(
        a =>
          !a.differ ||
          a.differ ===
            now.documents
              .filter(d => !isTool(d))
              .map(d => d.versions.at(-1).n)
              .join()
      )

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('#project-toggle, .project-actions')) {
      $('project-toggle').setAttribute('aria-expanded', 'false')
      $('project-toggle').setAttribute('aria-label', '프로젝트 메뉴 열기')
    }
  })
  document.addEventListener(
    'keydown',
    event => {
      const toggle = $('project-toggle')
      if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
        event.preventDefault()
        event.stopPropagation()
        toggle.setAttribute('aria-expanded', 'false')
        toggle.setAttribute('aria-label', '프로젝트 메뉴 열기')
        toggle.focus()
      }
    },
    true
  ) // 다른 Esc(keys.mjs)보다 먼저 받아 메뉴만 닫는다
  $('from').onclick = () => {
    const main = ui.works.find(w => w.id === MAIN)
    const told = toldTo(work()).at(-1)
    const n = main.messages.findLastIndex(m => m.who === 'teacher' && m.at === told.turn)
    goFound(MAIN, n < 0 ? main.messages.indexOf(told) : n, [])
  }
  for (const btn of $('talktabs').querySelectorAll('button'))
    btn.onclick = () => {
      const now = work()
      if (!now) return
      talkTab.set(now.id, btn.dataset.tab)
      drawTalkTabs(now)
      if (btn.dataset.tab === 'chat') aim($('talk'), now)
      else $('talk').scrollTop = 0
    }
  window.addEventListener('focus', () => {
    if (noteSeen()) drawWorks()
  })
  // 대화를 가리던 창을 닫으면 그때 본 것으로 친다 // 앱을 보지 않는 사이 끝난 일은 창으로 돌아왔을 때 본 것으로 친다
  document.addEventListener(
    'close',
    () => {
      if (noteSeen()) drawWorks()
    },
    true
  )
}

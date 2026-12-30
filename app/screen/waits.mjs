// 왼쪽 자리, 하는 일의 걸음, 기다리는 것
import {ui} from './state.mjs'
import {planned} from '../plan.mjs'
import {$, el} from './dom.mjs'
import {sending, MAIN, when, call, quiet} from './base.mjs'
import {planBox, heldIn, permitBox, questionBox, ruleBox, askBox} from './asks.mjs'
import {widened, latest, asksOf} from './draw.mjs'
import {narrow, placeFace, leaks} from './model.mjs'
import {showSent} from './seek.mjs'
import {visit} from './works.mjs'
import {KIND} from './attach.mjs'
import {shut} from './agents.mjs'

// 좁은 창에서는 메뉴 화면이 목록 자리까지 쓴다. 찾기는 찾은 것을 목록에 보이므로 덮지 않는다
const covered = () => narrow.matches && Boolean(document.querySelector('.room[open]:not(#findroom)'))
export function drawSide(now) {
  const open = ui.side ?? (widened(now) ? '' : 'history')
  const room = document.querySelector('.room[open]')
  const seen = Boolean(open) && !covered()
  $('side').hidden = !open
  document.body.classList.toggle('listing', Boolean(ui.side)) // 좁은 창의 교무수첩에서도 목록을 보인다(pad.css)
  for (const button of document.querySelectorAll('[data-side]')) {
    const on = button.dataset.side === 'history' ? seen : !room && button.dataset.side === open
    button.setAttribute('aria-expanded', on)
    $(button.dataset.side).hidden = button.dataset.side !== open
  }
  $('shield').setAttribute('aria-expanded', !room && open === 'privacy')
  $('prefs').setAttribute('aria-expanded', room === $('settings'))
  drawWaits()
  placeFace(seen && !ui.joining)
  $('close').textContent = '목록'
  $('protect').disabled = sending()
  if (now) $('protect').checked = now.shieldNext ?? now.protect // shieldNext: 지금 하는 말이 끝나면 바꾸기로 한 것
  const on = now ? now.protect : $('protect').checked
  const sends = (now?.messages || []).filter(m => m.sent)
  $('fixed').hidden = !now
  $('bare').hidden = !on
  $('caution').hidden = on
  $('fixed').firstElementChild.textContent = !now
    ? ''
    : now.shieldNext !== undefined
      ? `지금 하는 말이 끝나면 ${now.shieldNext ? '켭니다' : '끕니다'}. 바로 바꾸려면 멈추기를 누르세요.`
      : on
        ? '끄면 다음 말부터 이 대화와 자료를 이름 그대로 보냅니다.'
        : '켜면 앞에서 나눈 말과 자료를 다시 가려 새 대화로 잇습니다. 이미 나간 말은 되돌릴 수 없습니다.'
  $('shield').textContent = on ? '보호 켜짐' : '보호 꺼짐'
  $('shield').title = on ? '개인정보 보호 켜짐' : '개인정보 보호 꺼짐'
  $('shield').classList.toggle('off', !on)
  // 이 PC에서 프로그램을 돌리는 플러그인이 켜져 있으면 보호를 켠 일에서도 그 사실을 늘 알린다. 설정의 플러그인 칸에서는
  // 일과 상관없이 보인다
  const leak = `이 PC에서 프로그램을 돌리는 플러그인(${leaks.join(', ')})이 켜져 있습니다. 그 프로그램은 이름을 가리기 전의 내용을 볼 수 있어 개인정보 보호를 보장할 수 없습니다.`
  for (const line of document.querySelectorAll('.leaky')) {
    const near = line.parentElement === $('form')
    line.textContent = near
      ? `켜 둔 플러그인(${leaks[0]}${leaks.length > 1 ? ` 외 ${leaks.length - 1}개` : ''}) 때문에 개인정보 보호를 보장할 수 없습니다.`
      : leak
    line.title = near ? leak : ''
    line.hidden = !leaks.length || (!on && !line.closest('#plugins'))
  }
  document.querySelector('[data-side=privacy]').textContent = `보호 ${on ? '켜짐' : '꺼짐'}`
  $('privacy').querySelector('b').textContent = on ? '켜짐' : '꺼짐'
  $('privacy').querySelector('b').classList.toggle('off', !on)
  drawPairs(now)
  $('sends').replaceChildren(
    ...(sends.length
      ? sends.map(m => {
          const row = el('button', '', {type: 'button', onclick: () => quiet(showSent(now.id, [].concat(m.sent)))})
          row.append(el('b', when(m.at)), el('span', counted(m) || '보기'))
          return row
        })
      : [el('p', '아직 없습니다.')])
  )
}
// 맡긴 일이 지금까지 한 것과 지금 하는 것
// AI가 할 일을 적어 두었으면 아직 하지 않은 것을 다음 할 일로 잇는다.
export const span = sec => (sec < 60 ? `${sec}초` : `${Math.floor(sec / 60)}분${sec % 60 ? ` ${sec % 60}초` : ''}`) // 걸린 시간
// 나눠 맡긴 담당 한 줄. 그 담당만 멈출 수 있다. 엔진이 하던 것을 거두기까지 몇 초 동안은 멈추는 중으로 보인다.
// 화면에 보이는 그 이름으로 부른다. 처음부터 있는 셋은 "자료 담당", 교사가 만든 것은 "통계 도우미" 꼴이다
export const titled = label => (ui.crew.some(f => f.role === label) ? label : `${label} 담당`)
function crewLine(now, c) {
  const li = el('li', (c.seats.map(titled).join(', ') || '담당') + (c.goal ? `: ${c.goal}` : ''), {
    className: c.end ? '' : 'on'
  })
  const sec = Math.round(((c.end || Date.now()) - c.at) / 1000)
  const time = el('small', c.goal == null && !c.end ? '일하는 중' : span(sec))
  if (c.goal != null && !c.end) time.dataset.since = c.at
  li.append(time)
  if (c.end ? c.stopped : c.halting) li.append(el('small', c.end ? '멈춤' : '멈추는 중'))
  else if (c.goal != null && !c.end) {
    const button = el('button', '멈추기', {
      type: 'button',
      className: 'link',
      ariaLabel: `${li.firstChild.data} 멈추기`,
      title: '이 에이전트만 멈춥니다. 나머지는 이어서 합니다',
      onclick: () => quiet(call('stopOne', {id: now.id, who: c.id}))
    })
    button.dataset.at = `crew/${c.id}`
    li.append(button)
  }
  return li
}
// 끝난 단계에는 그 일을 하고 있던 시간을 붙인다.
export function stepBox(now) {
  const box = el('ul', '', {className: 'steps'})
  const list = now?.steps?.length ? now.steps : [now?.status || '']
  const todo = now?.todo || []
  const clocked = now?.clocked || []
  const spent = s =>
    Math.round(
      clocked.reduce((sum, c, k) => (c.s === s && clocked[k + 1] ? sum + clocked[k + 1].at - c.at : sum), 0) / 1000
    )
  box.append(
    ...list.map(s => {
      const li = el('li', s, {className: s === now?.status ? 'on' : ''})
      const sec = s === now?.status ? 0 : spent(s)
      if (sec) li.append(el('small', span(sec)))
      return li
    }),
    ...(now?.crew || []).map(c => crewLine(now, c)),
    ...(todo.length ? [el('li', '다음 할 일', {className: 'ahead'}), ...todo.map(t => el('li', t))] : [])
  )
  return box
}
export const waits = () =>
  ui.works
    .map(w => ({
      w,
      failed: w.state === 'failed',
      asks: w.state === 'failed' && w.fail?.kind !== 'left' ? [] : asksOf(w),
      rules: heldIn(w),
      late: w.late || [],
      permits: w.permits || [],
      plan: planned(w)
    }))
    .filter(
      x => x.w.question || x.plan || x.permits.length || x.asks.length || x.rules.length || x.failed || x.late.length
    )
const waiting = () =>
  ui.held.reduce(
    (sum, x) =>
      sum +
      Boolean(x.w.question) +
      x.plan +
      x.permits.length +
      x.asks.length +
      x.rules.length +
      x.failed +
      x.late.some(item => !item.go),
    0
  )
// 예약한 시간에 하지 못한 일. 저절로 하지 않고 한 번에 묶어 묻는다.
const lateBox = all => {
  // 하겠다고 한 것은 차례를 기다리는 중이라 다시 묻지 않는다
  const list = all.filter(item => !item.go)
  const using = ui.ais.find(a => a.now)?.id
  if (!list.length) return []
  const box = el('div', '', {className: 'ask'})
  const row = el('div', '', {className: 'row'})
  const button = (label, go) =>
    el('button', label, {type: 'button', onclick: () => quiet(call('late', {go, ids: list.map(item => item.id)}))})
  row.append(button('지금 하기', true), button('건너뛰기', false))
  box.append(
    el('h2', `예약한 시간에 하지 못한 일이 ${list.length}개 있습니다. 지금 할까요?`),
    ...list.map(item =>
      el(
        'p',
        `${item.told}: ${item.text.length > 80 ? item.text.slice(0, 80) + '…' : item.text}${item.with ? ' · 학교 양식과 자료, 지난 대화도 봄' : ''}${item.protect ? '' : ' · 개인정보 보호 끔'}${item.ai !== (ui.agents.find(a => a.seat === item.agent)?.ai || using) ? ' (예약한 뒤에 쓰는 AI가 바뀌었습니다. 실행하면 지금 쓰는 AI로 합니다.)' : ''}${item.lack ? `\n${item.lack}` : ''}`,
        {title: item.text, className: item.lack ? 'lack' : ''}
      )
    ),
    row
  )
  return [box]
}
export const nameIn = w => (w.id === MAIN ? '아테나' : w.title)
// 알림 자리에 같은 글을 거듭 쓰면 화면 읽기 프로그램이 거듭 읽는다
export const tell = (node, text) => {
  if (node.textContent !== text) node.textContent = text
}
function drawWaits() {
  const list = ui.held
  const n = waiting()
  const button = document.querySelector('[data-side=waits]')
  tell(button, n ? `확인 ${n}` : '확인')
  button.hidden = !n && $('waits').hidden
  // 메뉴 화면을 연 동안에는 누르면 그 화면을 닫고 목록을 보인다
  const historyButton = document.querySelector('[data-side=history]')
  historyButton.textContent = $('side').hidden || covered() ? '목록' : '목록 접기'
  historyButton.title = historyButton.textContent === '목록 접기' ? '왼쪽 바 접기' : '왼쪽 바 펼치기'
  historyButton.ariaLabel = historyButton.title
  if ($('waits').hidden) return
  $('waits').lastElementChild.replaceChildren(
    ...(list.length
      ? list.map(({w, asks, rules, failed, late, plan}) => {
          const card = el('div', '', {className: 'wait-card'})
          const goWork = () => {
            visit(w.id)
            if (ui.side === 'waits') shut(true)
          }
          card.append(
            el('button', nameIn(w), {type: 'button', className: 'go', title: '이 일 열기', onclick: goWork}),
            ...(w.protect === false ? [el('p', '개인정보 보호를 끈 일입니다. 답은 그대로 보냅니다.')] : []),
            ...(failed ? [el('p', `${w.fail?.short || '끝내지 못함'}. 열어서 볼 수 있습니다.`)] : []),
            ...(w.question ? [questionBox(w, goWork)] : []),
            ...permitBox(w),
            ...(plan ? [planBox(w, goWork)] : []),
            ...askBox(w.id, asks, latest(w)?.differ, true),
            ...ruleBox(rules),
            ...lateBox(late)
          )
          return card
        })
      : [el('p', '지금은 확인할 일이 없습니다. 선택이나 승인이 필요한 일이 생기면 여기에 모입니다.')])
  )
}
// 맨 위 "지금 하는 일"을 누르면 하는 일마다 한 것, 하는 것, 다음 할 일을 편다.
let crews = new Map()
export function drawPlan() {
  const busy = ui.works.filter(w => w.state === 'working')
  if (!busy.length || ui.joining) $('plan').hidden = true // 펼칠 일이 없어지면 접는다
  $('peek').setAttribute('aria-expanded', !$('plan').hidden)
  if ($('plan').hidden) return
  const at = $('plan').contains(document.activeElement) && document.activeElement.dataset.at
  // 달라지지 않은 일은 자리도 옮기지 않는다. 누르고 있던 단추가 사라지면 누른 것이 없던 일이 된다.
  crews = new Map(
    busy.map(w => {
      const key = JSON.stringify([w.id, nameIn(w), w.status, w.steps, w.todo, w.clocked, w.crew])
      return [key, crews.get(key) || [el('h3', nameIn(w)), stepBox(w)]]
    })
  )
  const nodes = [...crews.values()].flat()
  const rows = $('plan').children
  for (const node of [...rows]) if (!nodes.includes(node)) node.remove()
  nodes.forEach((node, n) => {
    if (rows[n] !== node) $('plan').insertBefore(node, rows[n] || null)
  })
  if (at) $('plan').querySelector(`[data-at="${at}"]`)?.focus()
}
let paired = ''
// 이 PC에서의 이름과 AI에 보낸 이름. 많으면 앞의 것만 보인다.
function drawPairs(now) {
  const key = `${now?.id}/${now?.sent}/${now?.state}`
  if ($('privacy').hidden || key === paired) return
  paired = key
  $('pairs').replaceChildren()
  if (!now) return
  agent.do('pairs', {id: now.id}).then(
    list => {
      if (key !== paired) return
      const show = all => {
        const table = el('table')
        const row = (a, b, tag) => {
          const tr = el('tr')
          tr.append(el(tag, a), el(tag, b))
          return tr
        }
        table.append(
          row('이 PC에서', 'AI에 보낸 글', 'th'),
          ...(all ? list : list.slice(0, 6)).map(p =>
            row(p.real, p.free ? `${p.fake} (지금은 가리지 않음)` : p.fake, 'td')
          )
        )
        $('pairs').replaceChildren(
          ...(list.length ? [el('h3', '이 일에서 가려 보낸 것'), table] : []),
          ...(!all && list.length > 6
            ? [el('button', `그 밖의 ${list.length - 6}개 모두 보기`, {type: 'button', onclick: () => show(true)})]
            : [])
        )
      }
      show(false)
    },
    () => {
      paired = ''
    }
  )
}
export const counted = m =>
  Object.entries(m.count || {})
    .map(([k, n]) => `${KIND[k] || k} ${n}`)
    .join(', ') + (m.sharedCount ? ` · 이 가운데 ${m.sharedCount}개는 양식·공통 자료에서` : '')
// 지금도 끝내지 못한 채인 일. 다시 했거나 다른 말을 이어 갔으면 지난 일이다.
export function stuck(m, now) {
  const job = m.fail && ui.works.find(w => w.id === (m.work || now.id))
  return job?.state === 'failed' &&
    m.fail.at === job.fail?.at &&
    (m.work
      ? now.messages.findLast(o => o.who === 'work' && o.work === m.work)
      : now.messages.findLast(o => o.who === 'app' && o.fail)) === m
    ? job
    : null
}
export const opened = new Set() // 펼쳐 둔 지난 일과, 모두 펼친 프로젝트

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  setInterval(() => {
    for (const time of document.querySelectorAll('[data-since]'))
      time.textContent = span(Math.round((Date.now() - time.dataset.since) / 1000))
  }, 1000)
  $('peek').onclick = () => {
    if (!ui.works.some(w => w.state === 'working')) return document.querySelector('[data-side=waits]').click()
    $('plan').hidden = !$('plan').hidden
    drawPlan()
  }
  document.addEventListener('pointerdown', event => {
    if (!$('plan').hidden && !event.target.closest('.crew')) {
      $('plan').hidden = true
      drawPlan()
    }
  })
}

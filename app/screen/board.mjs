// 오늘 화면과 교무수첩, 파일 화면
import {ui} from './state.mjs'
import {dueIn} from '../duty.mjs'
import {lessonsAt, bellsOf, dayKey, mondayOf} from '../today.mjs'
import {dayParts} from '../day.mjs'
import {lastYear, remakeText} from '../lastyear.mjs'
import {filing} from '../files.mjs'
import {receiving} from '../inbox.mjs'
import {notebook} from '../pad.mjs'
import {$, el} from './dom.mjs'
import {lookIn, work, isNew, MAIN, kept, when, day, pass, notice, call, quiet} from './base.mjs'
import {farSeat} from './remote.mjs'
import {choose, saveDrafts} from './draft.mjs'
import {draw} from './draw.mjs'
import {todoOf, SETUP} from './verify.mjs'
import {nameIn} from './waits.mjs'
import {lookFor} from './seek.mjs'
import {visit, askProject, drawWorks} from './works.mjs'
import {leave, enter} from './agents.mjs'
import {settleFrame} from './forms.mjs'
import {lessonCell, movedTo, showTimetable} from './roster.mjs'
import {drawBells, PLAIN, gradesOf, drawCalendar} from './calendar.mjs'
import {handed} from './arrive.mjs'
import {add} from './send.mjs'

// 할 일이나 메모를 메인 대화의 쓰던 글 뒤에 적어만 둔다. 무엇을 해 달라고 할지는 교사가 덧붙여 보낸다.
// 붙여 넣을 때처럼(send.mjs) 긴 글은 자료로 넣는다
export function handOver(d) {
  leave()
  choose(MAIN)
  if (d.text.length > 3000 && work()?.state !== 'working') {
    add(
      call('pasteText', {text: d.text}).then(files => {
        notice('글이 길어 자료로 넣었습니다. 무엇을 할지 적어 보내 주세요.', false)
        return files
      })
    )
    return $('input').focus()
  }
  const was = $('input').value
  $('input').value =
    was +
    (was && !/\s$/.test(was) ? ' ' : '') +
    d.text +
    (d.due
      ? ` (마감 ${new Date(`${d.due}T00:00`).toLocaleDateString('ko-KR', {year: 'numeric', month: 'long', day: 'numeric'})})`
      : '')
  $('input').dispatchEvent(new Event('input'))
  $('input').focus()
}
// 오늘. 앱을 켜면 먼저 보인다. 이 PC에 받아 둔 시간표, 학사일정, 맡은 일과 기다리는 것으로만 그리고 AI는 부르지 않는다.
// 입력칸은 그대로 아래에 있고, 보내면 메인 대화로 넘어간다. 먼저 말을 걸거나 알림을 띄우지 않는다.
export function showBoard(focus = true, kind = 'today') {
  pass()
  ui.board = ''
  ui.paged = null
  if (focus) leave() /* 켤 때는 그새 누른 메뉴 화면을 닫지 않는다 */
  $('seek').hidden = true
  $('seeker').setAttribute('aria-expanded', false)
  lookFor() // 오늘 화면에는 찾을 대화가 없어 찾기 칸을 닫는다
  choose(kind === 'remote' ? farSeat() : MAIN)
  ui.board = kind
  draw()
  const loading = quiet(loadBoard())
  if (kind === 'pad') pad.focus()
  else if (kind === 'remote') $('airsay').focus()
  else if (focus) $('board').querySelector('h1').focus()
  return loading
}
export async function loadBoard() {
  if (ui.board === 'pad') return pad.load()
  if (ui.board === 'remote') return
  quiet(arrivals.load())
  const next = await call('today')
  ui.desk = next
  ui.loaded = Date.now()
  if (ui.board === 'today') drawBoard()
}
const clockText = time => time.replace(/^0/, '')
const lessonText = l => `${l.lesson.period}교시 ${l.lesson.class} ${l.lesson.subject}`.trim()
export const dateText = key =>
  new Date(`${key}T00:00`).toLocaleDateString('ko-KR', {month: 'long', day: 'numeric', weekday: 'short'})
let parts
// 오늘 화면에서 바로 적는 마감. 저장하는 곳은 "맡은 일"과 같다.
const dueForm = el('form', '', {className: 'due', hidden: true})
const [dueText, dueDay] = [
  el('input', '', {
    type: 'text',
    maxLength: 80,
    required: true,
    placeholder: '예: 학년 체험학습 정산',
    ariaLabel: '할 일'
  }),
  el('input', '', {type: 'date', max: '9999-12-31', required: true, ariaLabel: '마감 날짜'})
]
function openDue(on) {
  dueForm.hidden = !on
  $('board').querySelector('.adddue').setAttribute('aria-expanded', on)
  if (on) dueText.focus()
  else {
    dueForm.reset()
    leaveDue()
  }
}
// 적는 칸에 있던 초점만 단추로 옮긴다. 그 사이 다른 칸에 쓰기 시작했으면 건드리지 않는다.
function leaveDue() {
  const mine = dueForm.contains(document.activeElement) || document.activeElement === document.body
  if (mine) document.activeElement.blur()
  drawBoard()
  if (mine) $('board').querySelector('.adddue').focus()
}
// 끝낸 줄이 빠지면 다음 줄이 그 자리로 올라온다. 잇달아 눌러 다음 것까지 끝내지 않게 두 번째 누름은 버린다.
let finishing = 0
function finish(d, event) {
  if (event.detail > 1 || Date.now() - finishing < 700) return
  finishing = Date.now()
  const set = done => call('keepDuty', {id: d.id, done}).then(loadBoard)
  quiet(
    set(true).then(() => {
      finishing = Date.now()
      if (document.activeElement === document.body) $('board').querySelector('.adddue').focus()
      notice(`끝냈다고 표시했습니다: ${d.text}`, false, () => quiet(set(false)), '되돌리기')
    })
  )
}
// 오늘과 내일 바뀐 수업. 시간표 위에 접을 수 있게 두고, 접어 두면 다음에도 접힌 채 수만 보인다. 바뀐 것이 없으면 자리도
// 없다. 맡기기는 바뀐 것을 입력칸에 적어만 둔다.
function movesBox(weeks, days, now, iconLink) {
  const near = [0, 1].map(k => {
    const d = new Date(now)
    d.setDate(d.getDate() + k)
    return [d.getMonth() + 1, d.getDate()].join()
  })
  const rows = []
  for (const week of weeks)
    for (const l of week.lessons.filter(l => l.gone || l.from)) {
      const d = new Date(`${week.monday}T00:00`)
      d.setDate(d.getDate() + l.day - 1)
      const n = days(dayKey(d))
      const to = l.gone && movedTo(d, l, weeks)
      // 오늘이나 내일로 옮겨 간 수업은 옮겨 온 쪽에서 한 번만 보인다
      if (n < 0 || n > 1 || (to && near.includes(to.slice(0, 2).join()))) continue
      const what = `${['오늘', '내일'][n]} ${l.period}교시 ${l.class} ${l.subject}`.trim()
      const how = to
        ? `${to[0]}월 ${to[1]}일 ${to[2]}교시로 옮겨 감`
        : l.gone
          ? '빠짐'
          : `${l.from[0]}월 ${l.from[1]}일 ${l.from[2]}교시에서 옮겨 옴`
      const button = iconLink('맡기기', 'icon-hand', () => handOver({text: `${what} 수업 ${how}.`}), '일 시작하기')
      button.ariaLabel = `${what} 맡기기`
      const row = el('div')
      row.append(el('b', what), el('small', how), button)
      rows.push(row)
    }
  if (!rows.length) return []
  const box = el('details', '', {className: 'moves', open: !localStorage.getItem('movesShut')})
  const top = el('summary', `오늘·내일 바뀐 수업 ${rows.length}개`)
  top.dataset.at = 'moves'
  box.append(top, ...rows)
  box.ontoggle = () => localStorage.setItem('movesShut', box.open ? '' : '1')
  return [box]
}
export function drawBoard() {
  const box = $('board')
  const now = new Date()
  const today = dayKey(now)
  const [line, title, more] = box.querySelector('header').children
  const clock = ui.desk?.clock
  const bells = bellsOf(ui.desk?.bells).starts
  const ready = clock?.found && !clock.error && clock.teachers?.includes(clock.teacher)
  const at = ready ? lessonsAt(clock.weeks, ui.desk.bells, now) : {timed: false}
  const link = (text, onclick, props = {}) => el('button', text, {type: 'button', onclick, ...props})
  const iconLink = (text, icon, onclick, title = text) =>
    link(text, onclick, {className: `board-icon ${icon}`, ariaLabel: text, title})
  const openClock = () => $('clock').click()
  const openBells = () => drawBells()
  line.textContent = at.now ? `지금 ${lessonText(at.now)}` : ''
  line.hidden = !line.textContent
  // 맨 위 한 줄. 교시 시각을 적지 않았으면 어느 수업이 지났는지 알 수 없어 다음 수업을 말하지 않는다.
  if (at.timed && at.next) {
    const left =
      at.next.day === today &&
      Number(at.next.start.slice(0, -3)) * 60 +
        Number(at.next.start.slice(-2)) -
        (now.getHours() * 60 + now.getMinutes())
    title.replaceChildren(
      `다음 수업 ${at.next.day === today ? '' : dateText(at.next.day) + ' '}${lessonText(at.next)}${at.next.start ? ` · ${clockText(at.next.start)} 시작` : ''}`,
      ...(left
        ? [
            ' ',
            el(
              'em',
              `(${left >= 60 ? `${Math.floor(left / 60)}시간 ${left % 60 ? `${left % 60}분 ` : ''}` : `${left}분 `}뒤)`
            )
          ]
        : [])
    )
  } else title.textContent = at.timed ? '받아 둔 시간표에 남은 수업이 없습니다' : ui.desk ? '오늘' : ''
  more.replaceChildren(
    ...(ready && !at.timed
      ? ['교시마다 시작 시각을 적으면 지금 수업과 다음 수업을 알려 드립니다.', link('교시 시각 적기', openBells)]
      : [])
  )
  const before = at.timed && at.next && parts.next(at.next).past // 다음 수업의 지난 시간 메모
  if (before)
    more.replaceChildren(
      `지난 시간: ${before.text}`,
      link('수업 메모', () => parts.show(at.next))
    )
  const setup = ui.desk
    ? parts.setup(
        {ready: ready || clock?.error, year: ui.desk.year, rosters: ui.desk.rosters, duties: ui.desk.duties},
        SETUP
      )
    : {left: [], parts: []}
  const wrap = parts.wrap(ready)
  // 낮은 화면에서는 아래에 가려 있다
  if (wrap.parts.length) more.append(link('퇴근 전 정리 보기', () => box.querySelector('.wrapup').scrollIntoView()))
  // 이번 주 시간표. 일요일에는 다음 주를 보인다.
  const monday = mondayOf(now)
  const week = ready && clock.weeks.find(w => w.monday === dayKey(monday))
  const head = el('h2', '이번 주 시간표')
  head.append(el('span', '', {}))
  head.lastChild.append(
    ...(ready ? [iconLink('교시 시각', 'icon-clock', openBells), iconLink('시간표 열기', 'icon-open', openClock)] : [])
  )
  const weekend = new Date(monday)
  weekend.setDate(weekend.getDate() + 5)
  title.classList.toggle('far', Boolean(at.timed && at.next && !(week?.known && at.next.day < dayKey(weekend))))
  const days = key => Math.round((new Date(`${key}T00:00`) - new Date(now).setHours(0, 0, 0, 0)) / 864e5)
  const weekBox = [head, ...(ready ? movesBox(clock.weeks, days, now, iconLink) : [])]
  if (week?.known) {
    const dates = [0, 1, 2, 3, 4].map(n => {
      const d = new Date(monday)
      d.setDate(d.getDate() + n)
      return d
    })
    const table = el('table')
    const thead = el('thead')
    const top = el('tr')
    const body = el('tbody')
    top.append(
      el('th'),
      ...dates.map((d, n) =>
        el('th', `${'월화수목금'[n]} ${d.getMonth() + 1}/${d.getDate()}`, {
          className: dayKey(d) === today ? 'today' : ''
        })
      )
    )
    thead.append(top)
    for (let period = 1; period <= week.periods; period++) {
      const row = el('tr')
      const th = el('th', period)
      if (bells[period - 1]) th.append(el('small', clockText(bells[period - 1])))
      row.append(
        th,
        ...dates.map((d, n) => {
          const cell = lessonCell(week, d, n, period, clock.weeks)
          const key = dayKey(d)
          if (at.now?.day === key && at.now.lesson.period === period) cell.append(el('small', '지금'))
          if (at.next?.day === key && at.next.lesson.period === period) cell.classList.add('next')
          const lesson = week.lessons.find(l => l.day === n + 1 && l.period === period && !l.gone)
          if (lesson) parts.lesson(cell, {day: key, lesson})
          return cell
        })
      )
      body.append(row)
    }
    table.append(thead, body)
    weekBox.push(table, el('small', `컴시간알리미가 ${when(clock.at)}에 받은 시간표`))
  } else if (ready) weekBox.push(el('p', '이번 주 시간표는 아직 받지 않았습니다.'))
  else if (ui.desk) {
    const p = el(
      'p',
      clock?.error ||
        `${clock?.found ? '시간표에서 선생님 이름을 고르면' : '시간표를 연결하면'} 이번 주 수업과 다음 수업이 여기에 보입니다. `
    )
    p.append(iconLink('시간표 열기', 'icon-open', openClock))
    weekBox.push(p)
  }
  if (ui.desk?.unread) weekBox.push(el('p', ui.desk.unread))
  if (setup.left.includes('clock')) weekBox.length = 0 // 아래 줄에서 넣는다
  weekBox.push(...setup.parts)
  // 오른쪽: 이번 주 학교 일정과 챙길 것.
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  const from = dayKey(monday) > today ? dayKey(monday) : today // 일요일에는 시간표처럼 다음 주를 보인다
  const events = (ui.desk?.year?.events || []).filter(
    e => e.day >= from && e.day <= dayKey(sunday) && !PLAIN.includes(e.name)
  )
  const row = (kind, name, note, button, fail) => {
    const box = el('div')
    box.append(
      el('small', kind, {className: `kind${fail ? ' fail' : ''}`}),
      el('b', name),
      ...(note ? [el('small', note)] : []),
      ...(Array.isArray(button) ? [el('span', '', {className: 'acts'})] : button ? [button] : [])
    )
    if (Array.isArray(button)) box.lastChild.append(...button)
    for (const b of box.querySelectorAll('button')) b.ariaLabel ||= `${name} ${b.textContent}`
    return box
  }
  const yearHead = el('h2', '이번 주 학교 일정')
  yearHead.append(iconLink('학사일정 열기', 'icon-open', () => $('year').click()))
  const yearList = el('div')
  yearList.append(
    ...(!ui.desk
      ? []
      : !ui.desk.year
        ? [el('p', ui.desk ? '학사일정을 받아 두면 여기에 보입니다.' : '')]
        : events.length
          ? events.map(e =>
              row(
                e.day === today ? '오늘' : dateText(e.day),
                e.name,
                [e.grades?.length && gradesOf(e), e.note].filter(Boolean).join(' · ')
              )
            )
          : [el('p', '남은 학교 일정이 없습니다.')])
  )
  // 챙길 것: 선생님을 기다리는 것은 그 일로, 마감이 사흘 안인 맡은 일은 맡기기로, 오늘 예약한 일은 결과로 잇는다.
  const care = []
  const dues = pick => {
    for (const d of (ui.desk?.duties || [])
      .filter(d => !d.done && d.due && (days(d.due) <= 3 || d.due <= wrap.until) && pick(d))
      .sort((a, b) => a.due.localeCompare(b.due))) {
      const n = days(d.due)
      care.push(
        row(
          n < 0 ? `마감 ${-n}일 지남` : ['오늘 마감', '내일 마감'][n] || `마감 ${n}일 남음`,
          d.text,
          `할 일 · ${dateText(d.due)}`,
          [
            iconLink('완료', 'icon-check', event => finish(d, event), '완료 처리'),
            iconLink('맡기기', 'icon-hand', () => handOver(d), '일 시작하기'),
            ...wrap.acts(d)
          ],
          n < 0
        )
      )
    }
  }
  for (const h of ui.held) {
    const {w} = h
    const todo = todoOf(h)
    if (todo)
      care.push(
        row(
          '할 일 대기',
          nameIn(w),
          todo,
          iconLink(
            '열기',
            'icon-open',
            () => {
              if (w.id === MAIN) {
                lookIn('waits')
                draw()
              } else choose(w.id)
            },
            '열기'
          ),
          Boolean(h.failed)
        )
      )
  }
  dues(d => days(d.due) <= 0) // 지난 마감과 오늘 마감은 굴리지 않아도 보이게 앞에 둔다
  // 끝났는데 아직 열어 보지 않은 일. 기다리는 것이나 예약한 일로 이미 보이는 일은 빼고, 최근 것 다섯까지.
  const listed = new Set([
    ...ui.held.map(h => h.w.id),
    ...ui.works.filter(w => w.timed && dayKey(new Date(w.created)) === today).map(w => w.id)
  ])
  for (const w of ui.works.filter(w => !listed.has(w.id) && isNew(w)).slice(0, 5)) {
    listed.add(w.id)
    care.push(
      row(
        '새 답',
        nameIn(w),
        day(w.updated),
        iconLink('열기', 'icon-open', () => choose(w.id), '열기'),
        w.state === 'failed'
      )
    )
  }
  dues(d => days(d.due) > 0)
  const later = (ui.desk?.duties || []).filter(
    d => !d.done && d.due && days(d.due) > 3 && !(d.due <= wrap.until)
  ).length
  for (const w of ui.works.filter(
    w =>
      w.timed && w.state !== 'working' && dayKey(new Date(w.created)) === today && !ui.held.some(h => h.w.id === w.id)
  ))
    care.push(
      row(
        '예약한 일',
        w.title,
        w.state === 'failed' ? w.fail?.short || '끝내지 못함' : kept[w.state] || (isNew(w) ? '새 답' : '끝남'),
        link('결과 보기', () => choose(w.id)),
        w.state === 'failed'
      )
    )
  // 마지막으로 보던 일. 앱을 켤 때 저절로 열지 않고(오늘이 먼저) 한 번 눌러 잇는다.
  const last = ui.works.find(w => w.id === ui.lastWork)
  if (last && !listed.has(last.id))
    care.push(
      row(
        '이어서 하기',
        last.title,
        `${day(last.updated)} 마지막으로 본 일`,
        iconLink('열기', 'icon-open', () => choose(last.id), '열기')
      )
    )
  const careList = el('div')
  careList.append(...(care.length ? care : [el('p', ui.desk ? '지금은 챙길 것이 없습니다.' : '')]))
  const careHead = el('h2')
  careHead.append(
    el('span', '챙길 것', {title: '마감이 지났거나 마감일이 3일 남은 할 일'}),
    el('button', '할 일 추가', {
      type: 'button',
      className: 'adddue',
      ariaLabel: '할 일 추가',
      title: '할 일 추가',
      ariaExpanded: String(!dueForm.hidden),
      onclick: () => openDue(dueForm.hidden)
    })
  )
  const open = (ui.desk?.duties || []).filter(d => !d.done && !d.due).length
  if (later || open) {
    const rest = [later && `그 뒤의 마감 ${later}개`, open && `마감 없는 할 일 ${open}개`].filter(Boolean)
    careList.append(el('p', '', {className: 'later'}))
    careList.lastChild.append(iconLink(`${rest.join(', ')} 보기`, 'icon-more', () => $('term').click()))
  }
  // 작년 이맘때. 이름을 누르면 열리고, 다시 만들기는 문서를 새 일의 자료로 넣고 할 말을 적어만 둔다. 기록이 없으면
  // 제목도 보이지 않는다.
  const past = lastYear({works: ui.works, duties: ui.desk?.duties}, now)
  const pastBox = el('div', '', {className: 'past'})
  for (const p of ui.pastAll ? past : past.slice(0, 4)) {
    const line = row(
      p.kind,
      '',
      [dateText(dayKey(p.at)), p.about].filter(Boolean).join(' · '),
      p.again &&
        link('올해 것으로 다시 만들기', () =>
          quiet(
            call('remake', {id: p.id, name: p.name, n: p.n}).then(({files, hide}) =>
              handed(files, remakeText(p.name), hide)
            )
          )
        )
    )
    if (p.again) line.lastChild.ariaLabel = `${p.name} 올해 것으로 다시 만들기`
    line
      .querySelector('b')
      .append(
        link(p.name, () =>
          p.kind === '끝낸 할 일' ? $('term').click() : visit(p.id, p.kind === '문서' ? {name: p.name, n: p.n} : {})
        )
      )
    // 이름이 같은 문서가 여러 일에 있을 수 있다
    for (const button of line.querySelectorAll('button')) button.dataset.at = `${p.id}/${p.name}/${button.textContent}`
    pastBox.append(line)
  }
  const pastHead = el('h2', '작년 이맘때', {className: 'pasthead'})
  if (past.length > 4) {
    const label = ui.pastAll ? '줄이기' : `모두 보기 (${past.length})`
    pastHead.append(
      iconLink(label, ui.pastAll ? 'icon-collapse' : 'icon-expand', () => {
        ui.pastAll = !ui.pastAll
        drawBoard()
        $('board').querySelector('.pasthead [aria-expanded]').focus()
      })
    )
    pastHead.lastChild.setAttribute('aria-expanded', ui.pastAll)
  }
  // 30초마다 다시 그려도 누르려던 단추에 초점을 남긴다.
  for (const button of [...weekBox, yearHead, careHead, careList, pastHead, pastBox].flatMap(x => [
    ...x.querySelectorAll('button')
  ]))
    button.dataset.at ||= `${button.closest('div')?.querySelector('b')?.textContent || ''}/${button.textContent}`
  const focused = box.contains(document.activeElement) && document.activeElement.dataset.at
  const weekly = box.querySelector('.week')
  const aside = box.querySelector('.aside')
  const bare = Boolean(ui.desk) && !clock?.found && !clock?.error
  box.classList.toggle('bare', bare)
  weekly.replaceChildren(...weekBox)
  box.querySelector('.wrapup').replaceChildren(...wrap.parts)
  box.querySelector('.wrapup').hidden = !wrap.parts.length
  const cares = [careHead, dueForm, careList]
  const yearly = setup.left.includes('year') ? [] : [yearHead, yearList]
  // 급한 것이 첫 화면에 들게 챙길 것을 일정 앞에 둔다. 마감을 적는 동안에는 글자를 놓치지 않게 다시 그리지 않는다
  if (!dueForm.contains(document.activeElement))
    aside.replaceChildren(...cares, ...yearly, ...(past.length ? [pastHead, pastBox] : []))
  if (focused)
    [...box.querySelectorAll('button, summary')].find(b => b.dataset.at === focused)?.focus({preventScroll: true})
}
// 켜 둔 동안 30초마다 다시 그린다. 날이 바뀌면 왼쪽 목록과 열어 둔 시간표, 학사일정도 오늘에 맞춘다. 날이
// 바뀌었거나 5분이 지났으면 시간표와 일정을 새로 읽는다(알리미가 시간표를 새로 받았을 수 있다).
let drawnDay = dayKey(new Date())
export let pad
let desktop
export let sidefiles
let arrivals

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  // 수업 메모, 이어 둘 것, 퇴근 전 정리
  parts = dayParts({
    el,
    call,
    quiet,
    dateText,
    clockText,
    desk: () => ui.desk,
    works: () => ui.works,
    reload: loadBoard,
    hand: text => handOver({text}),
    go: id => choose(id),
    waits: id => ui.held.some(h => h.w.id === id)
  })
  dueForm.append(
    dueText,
    dueDay,
    el('button', '적어 두기'),
    el('button', '취소', {type: 'button', onclick: () => openDue(false)})
  )
  // 교무수첩에 적을 때처럼 "금요일까지"를 알아듣고 날짜 칸을 채운다
  // 직접 고른 날짜는 바꾸지 않는다
  let heard = ''
  dueText.oninput = () => {
    if (dueDay.value !== heard) return
    dueDay.value = heard = dueIn(dueText.value)?.due || ''
  }
  dueDay.oninput = () => {
    heard = dueDay.value && null
  }
  dueForm.onreset = () => {
    heard = ''
  }
  dueForm.onkeydown = event => {
    if (event.key === 'Escape' && !event.isComposing) {
      event.stopPropagation()
      openDue(false)
    }
  }
  dueForm.onsubmit = event => {
    event.preventDefault()
    const save = dueForm.querySelector('button')
    if (save.disabled) return
    save.disabled = true
    const due = dueDay.value
    const text = (heard && dueIn(dueText.value)?.text) || dueText.value.trim()
    quiet(
      call('keepDuty', {text, due})
        .then(async () => {
          dueForm.reset()
          dueForm.hidden = true
          leaveDue()
          await loadBoard()
          notice(`${dateText(due)} 마감을 교무수첩의 할 일에 적었습니다.`)
        })
        .finally(() => {
          save.disabled = false
        })
    )
  }
  setInterval(() => {
    if (document.hidden) return
    const today = dayKey(new Date())
    const turned = today !== drawnDay
    if (turned) {
      drawWorks()
      if ($('timetable').open) quiet(showTimetable(call('timetable')))
      if (ui.picked === drawnDay) ui.picked = today
      if ($('calendar').open) drawCalendar()
    }
    drawnDay = today
    if (ui.board) {
      if (turned || Date.now() - ui.loaded > 300_000) quiet(loadBoard())
      else if (ui.board === 'today') drawBoard()
    }
  }, 30_000)
  $('today').onclick = () => showBoard()
  pad = notebook({
    call,
    quiet,
    el,
    notice,
    day,
    when,
    hand: handOver,
    drafted: () => saveDrafts(),
    refound: () => $('find').value.trim() && drawWorks(),
    plain: name => PLAIN.includes(name),
    open: (tab, id) => {
      pad.turn(tab, id)
      showBoard(true, 'pad')
    }
  })
  $('notebook').onclick = () => $('term').click()
  // 파일 화면(files.mjs). 넣기는 탐색기에서 보낸 파일과 같은 길(handed)로 간다.
  desktop = filing({
    call,
    quiet,
    el,
    notice,
    ask: askProject,
    frame: settleFrame,
    open: box => {
      ui.wanted = box.id
      enter(box)
    },
    here: () => {
      const w = work()
      return w && w.id !== MAIN ? {id: w.id, name: w.title} : null
    },
    put: (list, to) => {
      if (to === 'new') $('new').click()
      else choose(to === 'main' ? MAIN : to)
      return handed(list)
    }
  })
  $('browse').onclick = () => quiet(desktop.show())
  // 대화 옆의 파일 칸. 넣기는 보고 있는 대화에만 한다.
  sidefiles = filing({
    call,
    quiet,
    el,
    notice,
    ask: askProject,
    frame: settleFrame,
    pane: $('filespane'),
    put: list => handed(list)
  })
  // 오늘 화면의 새로 받은 파일(inbox.mjs). 새 일의 입력칸에 놓기만 하고 보내지 않는다.
  arrivals = receiving({
    call,
    quiet,
    el,
    notice,
    board: $('board'),
    hand: list => {
      $('new').click()
      return handed(list)
    },
    see: path => quiet(desktop.reveal(path)),
    files: () => $('browse').click()
  })
  agent.onFolder(() => {
    if (ui.board === 'today') quiet(arrivals.load())
    desktop.changed()
    sidefiles.changed()
  })
}

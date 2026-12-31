// 학생 명단과 시간표
import {ui} from './state.mjs'
import {dayKey, mondayOf} from '../today.mjs'
import {$, el} from './dom.mjs'
import {when, notice, call, quiet} from './base.mjs'
import {review} from './review.mjs'
import {roomRow, fill, enter} from './agents.mjs'
import {showForms, lookAt} from './forms.mjs'

// 학생 명단. 파일을 읽은 것을 먼저 보이고, 교사가 넣으라고 한 것만 넣는다. 고른 명단의 이름은 오른쪽에 보인다.
let listing = null
let read = null
export const rosterName = list => [list.name, list.group].filter(Boolean).join(', ') // 파일 이름이 같은 다른 반 명단이 있다
export async function showRoster(again) {
  if (!again) {
    ui.wanted = 'roster'
    read = null
  }
  const {lists, words, broken} = await call('roster')
  const box = $('roster')
  const [head, drop] = box.querySelector('header').children
  const page = box.querySelector('article')
  if (again && !box.open) return
  const seen = read || lists.find(l => l.id === listing) || lists[0]
  listing = seen?.id
  const row = list =>
    roomRow(
      list.name,
      `${list.group ? list.group + ', ' : ''}${list.people.length}명, ${list.year}학년도${list.old ? '. 지난 학년도 명단입니다. 올해 것을 넣고 이것은 빼 주세요.' : new Date(list.at).getMonth() === 1 ? ' 2월에 넣음' : ''}`,
      list === seen,
      () => {
        read = null
        listing = list.id
        quiet(showRoster(true))
      }
    )
  const word = text => {
    const line = el('div', text)
    const out = el('button', '빼기', {
      type: 'button',
      className: 'folder',
      title: '빼기',
      ariaLabel: `${text} 빼기`,
      onclick: () => quiet(call('rosterWord', {word: text, on: false}).finally(() => showRoster(true)))
    })
    line.append(' ', out)
    return line
  }
  fill(
    box.querySelector('.list'),
    lists.length || words.length
      ? [...lists.map(row), ...words.map(word)]
      : [
          el(
            'p',
            broken
              ? '학생 명단 파일이 깨져 읽지 못했습니다. 넣어 두었던 명단과 직접 넣은 말을 다시 넣어 주세요. 명단부터 넣어야 합니다.'
              : '아직 넣은 명단이 없습니다.'
          )
        ]
  )
  box.querySelector('header').hidden = page.hidden = !seen
  if (seen) {
    head.textContent = read
      ? `${seen.name}에서 ${seen.people.length}명을 읽었습니다. 맞으면 넣어 주세요.`
      : rosterName(seen)
    drop.textContent = read ? '이 명단 넣기' : '빼기'
    drop.ariaLabel = read ? null : `${rosterName(seen)} 빼기`
    drop.classList.toggle('main', Boolean(read))
    drop.disabled = false
    drop.onclick = () => {
      drop.disabled = true
      quiet(
        (read
          ? call('keepRoster', {id: seen.id}).then(({replaced}) => {
              read = null
              notice(
                `${replaced ? '같은 이름의 명단을 새것으로 바꿨습니다. ' : ''}다음에 보낼 때부터 이 이름들을 가려 보냅니다. 이미 보낸 내용은 되돌릴 수 없습니다.`,
                false
              )
            })
          : call('dropRoster', {id: seen.id, name: rosterName(seen)})
        ).finally(() => showRoster(true))
      )
    }
    page.replaceChildren(
      ...(seen.skipped?.length
        ? [el('p', `이름으로 읽지 못해 뺀 칸: ${seen.skipped.join(', ')}`), el('h2', '넣을 이름')]
        : []),
      seen.people.map(p => [p.no, p.name, p.number].filter(Boolean).join(' ')).join('\n')
    )
  }
  enter(box)
}
// 일요일에는 다음 날부터의 주를 보여 준다.
let clock = null
let weeksAway = 0
function drawTimetable() {
  const box = $('timetable')
  const select = box.querySelector('select')
  const table = box.querySelector('table')
  const head = box.querySelector('header')
  const monday = mondayOf(new Date(), weeksAway)
  const week = clock.weeks.find(w => w.monday === dayKey(monday))
  box.querySelector('p').textContent = clock.error
    ? clock.error
    : !clock.found
      ? clock.picked
        ? '시간표가 없습니다. 컴시간알리미 폴더를 다시 골라 주세요.'
        : '이 PC에서 컴시간알리미를 찾지 못했습니다. 설치하면 자동으로 연결되고 다른 곳에 설치했으면 폴더를 골라 주세요.'
      : !clock.teacher
        ? '이름을 고르면 시간표가 보이고 아테나도 선생님의 수업과 빈 시간을 알고 일합니다.'
        : !clock.teachers.includes(clock.teacher)
          ? `시간표에 ${clock.teacher} 선생님이 없습니다. 이름을 다시 골라 주세요.`
          : `컴시간알리미가 ${when(clock.at)}에 받은 시간표입니다.`
  select.hidden = !clock.teachers.length
  head.hidden = !clock.weeks.length
  head.firstChild.textContent = `${monday.getMonth() + 1}월 ${monday.getDate()}일 주`
  head.children[2].setAttribute('aria-current', !weeksAway)
  select.replaceChildren(
    el('option', '이름 고르기', {value: ''}),
    ...clock.teachers.map(name => el('option', name, {value: name}))
  )
  select.value = clock.teachers.includes(clock.teacher) ? clock.teacher : ''
  table.hidden = !clock.weeks.length
  box.querySelector('.list').replaceChildren()
  if (!week?.known) {
    const row = el('tr')
    row.append(el('td', `${monday.getMonth() + 1}월 ${monday.getDate()}일 주의 시간표는 아직 없습니다.`))
    table.replaceChildren(row)
    return
  }
  const thead = el('thead')
  const top = el('tr')
  const body = el('tbody')
  const today = dayKey(new Date())
  const dates = [0, 1, 2, 3, 4].map(n => {
    const d = new Date(monday)
    d.setDate(d.getDate() + n)
    return d
  })
  top.append(
    el('th'),
    ...dates.map((d, n) =>
      el('th', `${'월화수목금'[n]} ${d.getMonth() + 1}/${d.getDate()}`, {className: dayKey(d) === today ? 'today' : ''})
    )
  )
  thead.append(top)
  for (let period = 1; period <= week.periods; period++) {
    const row = el('tr')
    row.append(el('th', period), ...dates.map((d, n) => lessonCell(week, d, n, period)))
    body.append(row)
  }
  table.replaceChildren(thead, body)
  drawMoves(week, dates)
}
// 시간표 한 칸. 시간표 화면과 오늘 화면이 같이 쓴다.
export function lessonCell(week, d, n, period, weeks = clock.weeks) {
  // weeks: 옮겨 간 자리를 찾을 받아 둔 모든 주
  const lesson = week.lessons.find(l => l.day === n + 1 && l.period === period)
  const cell = el('td', '', {className: dayKey(d) === dayKey(new Date()) ? 'today' : ''})
  if (lesson) {
    cell.append(el('span', lesson.subject, {className: 'lesson-name'}), el('small', lesson.class))
  }
  if (lesson?.gone) {
    const to = movedTo(d, lesson, weeks)
    cell.classList.add('gone')
    cell.append(
      el('small', to ? `→ ${to[0]}/${to[1]} ${to[2]}교시` : '빠짐', {
        className: 'lesson-note',
        title: to ? `${to[0]}월 ${to[1]}일 ${to[2]}교시로 이동` : '수업 빠짐'
      })
    )
  }
  if (lesson?.from) {
    cell.classList.add('moved')
    cell.append(
      el('small', `← ${lesson.from[0]}/${lesson.from[1]} ${lesson.from[2]}교시`, {
        className: 'lesson-note',
        title: `${lesson.from[0]}월 ${lesson.from[1]}일 ${lesson.from[2]}교시에서 이동`
      })
    )
  }
  if (!lesson && period > week.hours[n]) cell.classList.add('closed')
  return cell
}
// 받아 둔 모든 주에서 자리를 옮긴 수업. from은 [월, 일, 교시]
const movedLessons = (weeks = clock.weeks) =>
  weeks.flatMap(week =>
    week.lessons
      .filter(l => l.from)
      .map(l => {
        const d = new Date(`${week.monday}T00:00`)
        d.setDate(d.getDate() + l.day - 1)
        return {...l, to: [d.getMonth() + 1, d.getDate(), l.period]}
      })
  )
export const movedTo = (d, l, weeks) =>
  movedLessons(weeks).find(
    m =>
      m.from.join() === [d.getMonth() + 1, d.getDate(), l.period].join() &&
      m.subject === l.subject &&
      m.class === l.class
  )?.to
// 이 주에 바뀐 수업을 글로 모은다.
function drawMoves(week, dates) {
  const nth = ([month, date]) => dates.findIndex(d => d.getMonth() + 1 === month && d.getDate() === date)
  const spot = at => `${nth(at) < 0 ? `${at[0]}월 ${at[1]}일` : `${'월화수목금'[nth(at)]}요일`} ${at[2]}교시`
  const moves = [
    ...movedLessons()
      .filter(m => nth(m.to) >= 0 || nth(m.from) >= 0)
      .map(m => [m, `${spot(m.from)}에서 ${spot(m.to)}로 옮겨 ${nth(m.to) < 0 ? '갔습니다' : '왔습니다'}.`]),
    ...week.lessons
      .filter(l => l.gone && !movedTo(dates[l.day - 1], l))
      .map(l => [l, `${'월화수목금'[l.day - 1]}요일 ${l.period}교시가 빠졌습니다.`])
  ]
  if (moves.length)
    $('timetable')
      .querySelector('.list')
      .append(
        el('h2', weeksAway ? '이 주에 바뀐 수업' : '이번 주에 바뀐 수업'),
        ...moves.map(([l, text]) => {
          const row = el('div')
          row.append(el('b', `${l.subject} ${l.class}`), el('small', text))
          return row
        })
      )
}
let asked = 0
export async function showTimetable(next, opening) {
  if (opening) ui.wanted = 'timetable'
  const turn = ++asked
  const found = await next
  if (turn !== asked || (!opening && !$('timetable').open)) return // 나중에 고른 것만 보인다
  clock = found
  drawTimetable()
  enter($('timetable'))
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  $('names').onclick = $('hidemore').onclick = () => quiet(showRoster())
  $('addroster').onclick = async () => {
    $('addroster').disabled = true
    $('addroster').textContent = '읽는 중'
    try {
      read = (await call('addRoster')) || read
    } catch {
      /* 알림은 이미 띄웠다. */
    }
    $('addroster').disabled = false
    $('addroster').textContent = '명단 올리기'
    quiet(showRoster(true))
  }
  $('roster').querySelector('form').onsubmit = event => {
    event.preventDefault()
    const input = event.target.querySelector('input')
    const word = input.value.trim()
    if (word)
      quiet(
        call('rosterWord', {word})
          .then(() => {
            input.value = ''
            notice(`다음에 보낼 때부터 "${word}"도 가려 보냅니다.`)
          })
          .finally(() => showRoster(true))
      )
  }
  // 학교 양식과 공통 자료는 하나씩 가린 사본을 보이고 교사가 확인한 것만 넣는다.
  for (const form of [true, false]) {
    const button = $(form ? 'addforms' : 'addshared')
    const label = button.textContent
    button.onclick = async () => {
      button.disabled = true
      try {
        for (const file of await call(form ? 'pickForms' : 'pick')) {
          const seen = await review({files: [file], text: ''}, {keep: form ? '학교 양식' : '공통 자료'})
          if (!seen) continue
          button.textContent = '넣는 중'
          const done = await call('addShared', {file, form, hide: seen.hide, seal: seen.seal}).catch(() => null)
          button.textContent = label
          if (done) {
            notice(
              done.replaced
                ? `같은 이름의 ${form ? '양식을' : '자료를'} 새것으로 바꿨습니다. ${done.name}`
                : `${done.name} 파일을 넣어 두었습니다.`
            )
            await lookAt(done.name, !form)
          }
        }
      } catch {
        /* 알림은 이미 띄웠다. */
      }
      button.disabled = false
      button.textContent = label
      quiet(showForms(true))
    }
  }
  {
    const [back, now, ahead] = $('timetable').querySelectorAll('header button')
    back.onclick = () => {
      weeksAway--
      drawTimetable()
    }
    now.onclick = () => {
      weeksAway = 0
      drawTimetable()
    }
    ahead.onclick = () => {
      weeksAway++
      drawTimetable()
    }
    $('timetable').querySelector('.folder').onclick = () => quiet(showTimetable(call('alrimi')))
    $('timetable').querySelector('select').onchange = event =>
      quiet(showTimetable(call('teacher', {teacher: event.target.value})))
    $('clock').onclick = () => {
      weeksAway = 0
      quiet(showTimetable(call('timetable'), true))
    }
  }
}

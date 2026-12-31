// 교시 시각과 학사일정
import {ui} from './state.mjs'
import {bellsOf, dayKey, fillBells, lessonLength} from '../today.mjs'
import {$, el} from './dom.mjs'
import {when, call, quiet} from './base.mjs'
import {roomRow, enter} from './agents.mjs'
import {loadBoard, pad} from './board.mjs'

let bellPicker = null
let bellFor = null
const pad2 = n => String(n).padStart(2, '0')
const closeBellPicker = (refocus = false) => {
  if (refocus) bellFor?.btn.focus()
  if (bellPicker) bellPicker.hidden = true
  if (bellFor) bellFor.btn.setAttribute('aria-expanded', 'false')
  bellFor = null
}
function openBellPicker(input, btn, byKey) {
  const box = $('bells')
  if (bellFor?.input === input && bellPicker && !bellPicker.hidden) return closeBellPicker()
  if (!bellPicker) {
    bellPicker = el('div', '', {className: 'bell-picker', role: 'dialog', ariaLabel: '시각 선택', hidden: true})
    box.append(bellPicker)
  }
  closeBellPicker()
  bellFor = {input, btn}
  btn.setAttribute('aria-expanded', 'true')
  let [curH, curM] = (input.value || '08:50').split(':')
  // 빈 칸이면 고른 것으로 보이는 시각에서 바꾼다
  const setTime = (h = curH, m = curM) => {
    ;[curH, curM] = [h, m]
    input.value = `${h}:${m}`
    input.dispatchEvent(new Event('input', {bubbles: true}))
  }
  const hourCol = el('div', '', {className: 'bell-col'})
  hourCol.append(el('b', '시'))
  const hours = [
    ...Array.from({length: 16}, (_, i) => pad2(i + 7)),
    ...Array.from({length: 7}, (_, i) => pad2(i)),
    '23'
  ]
  for (const h of hours) {
    const b = el('button', `${h}시`, {
      type: 'button',
      onclick: () => {
        setTime(h)
        for (const x of hourCol.querySelectorAll('button')) x.setAttribute('aria-selected', String(x === b))
      }
    })
    b.setAttribute('aria-selected', String(h === curH))
    hourCol.append(b)
  }
  const minCol = el('div', '', {className: 'bell-col'})
  minCol.append(el('b', '분'))
  const mins = Array.from({length: 12}, (_, i) => pad2(i * 5))
  if (curM && !mins.includes(curM)) (mins.push(curM), mins.sort())
  for (const m of mins) {
    const b = el('button', `${m}분`, {
      type: 'button',
      onclick: () => {
        setTime(undefined, m)
        closeBellPicker(true)
      }
    })
    b.setAttribute('aria-selected', String(m === curM))
    minCol.append(b)
  }
  bellPicker.replaceChildren(hourCol, minCol)
  bellPicker.hidden = false
  const r = btn.getBoundingClientRect()
  const w = bellPicker.offsetWidth || 152
  const h = bellPicker.offsetHeight || 224
  const left = Math.max(12, Math.min(window.innerWidth - w - 12, r.right - w))
  const top = r.bottom + 6 + h > window.innerHeight - 12 ? Math.max(12, r.top - h - 6) : r.bottom + 6
  bellPicker.style.left = `${left}px`
  bellPicker.style.top = `${top}px`
  if (byKey) hourCol.querySelector('[aria-selected=true]').focus()
  hourCol.querySelector('[aria-selected=true]')?.scrollIntoView({block: 'center'})
  minCol.querySelector('[aria-selected=true]')?.scrollIntoView({block: 'center'})
}

// 교시 시각. 받아 둔 시간표의 교시 수만큼 칸을 보인다.
export function drawBells() {
  const box = $('bells')
  closeBellPicker()
  const {starts} = bellsOf(ui.desk?.bells)
  const length = lessonLength(ui.desk?.bells, ui.desk?.year?.school)
  const most = Math.max(7, ...(ui.desk?.clock?.weeks || []).map(w => w.periods || 0))
  box.querySelector('.list').replaceChildren(
    ...Array.from({length: Math.min(8, most)}, (_, k) => {
      const label = el('label', `${k + 1}교시`)
      const wrap = el('span', '', {className: 'bell-time'})
      const input = el('input', '', {type: 'time', value: starts[k] || ''})
      if (starts.some(Boolean)) input.dataset.own = starts[k] ? '' : 'blank'
      const clockBtn = el('button', '시각 고르기', {
        type: 'button',
        className: 'bell-clock',
        title: '시각 고르기',
        ariaLabel: `${k + 1}교시 시각 고르기`,
        ariaExpanded: 'false',
        onclick: event => {
          event.preventDefault()
          event.stopPropagation()
          openBellPicker(input, clockBtn, event.detail === 0)
        }
      })
      wrap.append(input, clockBtn)
      label.append(wrap)
      return label
    })
  )
  box.querySelector('select').value = String(length)
  box.showModal()
  box.querySelector('input').focus()
}
export const PLAIN = ['토요휴업일'] // 달력 칸에 글로 적지 않고 회색으로만 둘 일정 이름
// 나이스 학사일정. year가 비어 있으면 받는 중이고, seeking이면 인증키와 학교를 다시 고르는 중이다.
let year = null
let duties = [] // 마감을 달력에 함께 보일 남은 할 일
let seeking = false
let schools = null
let monthsAway = 0
let received = 0
let searched = 0
export const gradesOf = event => `${event.grades.join(', ')}학년`
const shortWhen = at => {
  const d = new Date(at)
  const p = n => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`
}
export function drawCalendar() {
  const box = $('calendar')
  const [form, trouble, list, change] = ['form', '.trouble', '.list', '.folder'].map(s => box.querySelector(s))
  const [title, ...months] = box.querySelector('header').children
  const table = box.querySelector('table')
  const found = table.nextElementSibling
  const asking = year && (seeking || !year.school)
  const shown = year?.at && !asking
  const failed = year?.error && !asking
  box.querySelector('p').textContent = !year
    ? '나이스에서 학사일정을 받는 중입니다.'
    : shown && !year.events.length
      ? `나이스에 올라온 ${year.school.name}의 일정이 아직 없습니다. ${when(year.at)}에 확인했습니다.`
      : shown
        ? `${year.school.name} 일정\n(${shortWhen(year.at)} 기준)`
        : '나이스에 올라온 우리 학교 일정을 받아 옵니다. 아테나도 이 일정을 보고 일합니다.'
  form.hidden = !asking
  $('neis').required = !year?.key || year.kind === 'key'
  $('neis').placeholder = $('neis').required ? '' : '넣어 둔 키를 바꿀 때만 적어 주세요'
  trouble.hidden = !failed
  if (failed) {
    const [head, why, again] = trouble.children
    head.textContent = `학사일정을 ${year.at ? '새로 ' : ''}받지 못했습니다`
    why.textContent = year.error
    again.hidden = year.kind === 'usage'
    again.disabled = false
    again.textContent = year.kind === 'key' ? '인증키 다시 넣기' : '다시 받기'
    again.onclick = () => {
      if (year.kind === 'key') return seek(true)
      again.disabled = true
      again.textContent = '받는 중'
      showCalendar(call('calendar'))
    }
  }
  change.hidden = !year?.school
  change.textContent = asking ? '바꾸지 않기' : '학교 바꾸기'
  change.title = change.textContent
  change.ariaLabel = change.textContent
  change.classList.toggle('icon-school', !asking)
  change.classList.toggle('icon-close', asking)
  box.querySelector('header').hidden = !shown && !(asking && schools)
  for (const button of months) button.hidden = !shown
  table.hidden = !shown
  list.replaceChildren()
  found.replaceChildren(
    ...((asking && schools) || []).map(s =>
      roomRow(s.name, s.place, s.name === year.school?.name && s.place === year.school.place, () => {
        seeking = false
        showCalendar(call('setSchool', s), true)
      })
    )
  )
  if (asking && schools)
    title.textContent =
      schools.length === 1
        ? '우리 학교가 맞으면 눌러 주세요'
        : schools.length
          ? `찾은 학교 ${schools.length}곳 가운데 우리 학교를 눌러 주세요`
          : '찾은 학교가 없습니다. 이름을 다시 적어 주세요.'
  if (shown) drawMonth(title, months, table, list)
  const at = document.activeElement
  // 누른 단추가 사라졌다
  if (box.open && (at === document.body || !at.checkVisibility())) box.querySelector('.back').focus()
}
function drawMonth(title, [back, now, ahead], table, list) {
  const first = new Date()
  first.setDate(1)
  first.setMonth(first.getMonth() + monthsAway)
  const date = n => {
    const d = new Date(first)
    d.setDate(n)
    return d
  }
  const today = dayKey(new Date())
  const all = new Set(year.events.flatMap(e => e.grades)).size
  title.textContent = first.toLocaleDateString('ko-KR', {year: 'numeric', month: 'long'})
  now.setAttribute('aria-current', !monthsAway)
  // 받은 날의 학년도와 다음 학년도만 있다. 받지 않은 달로는 넘기지 않는다. nth: 받은 첫 달부터 몇째 달인지
  const got = new Date(year.at)
  const nth =
    ((got.getMonth() + 10) % 12) + (first.getFullYear() - got.getFullYear()) * 12 + first.getMonth() - got.getMonth()
  back.disabled = nth <= 0
  ahead.disabled = nth >= 23
  const thead = el('thead')
  const top = el('tr')
  const body = el('tbody')
  top.append(...[...'월화수목금토일'].map(d => el('th', d)))
  thead.append(top)
  for (let n = 1 - ((first.getDay() + 6) % 7); n <= 1 || date(n).getMonth() === first.getMonth(); n += 7) {
    const row = el('tr')
    for (let m = n; m < n + 7; m++) {
      const d = date(m)
      const key = dayKey(d)
      const cell = el('td')
      row.append(cell)
      if (d.getMonth() !== first.getMonth()) continue
      const events = year.events.filter(e => e.day === key)
      const named = events.filter(e => !PLAIN.includes(e.name))
      const button = el('button', '', {
        type: 'button',
        onclick: () => {
          ui.picked = key
          drawCalendar()
          table.querySelector('[aria-pressed=true]').focus()
        }
      })
      const line = el('span', m)
      const dues = duties.filter(t => t.due === key)
      const mark = [key === today && '오늘', named.some(e => e.off) && '쉬는 날'].filter(Boolean).join(', ')
      if (mark) line.append(el('span', mark))
      button.append(
        line,
        ...named.flatMap(e => [
          el('b', e.name),
          ...(e.grades.length && e.grades.length < all ? [el('small', gradesOf(e))] : [])
        ]),
        ...dues.slice(0, dues.length > 3 ? 2 : 3).map(t => el('i', t.text)),
        ...(dues.length > 3 ? [el('small', `할 일 ${dues.length - 2}개 더`)] : [])
      )
      button.setAttribute('aria-pressed', key === ui.picked)
      button.setAttribute(
        'aria-label',
        [`${m}일`, mark, ...events.map(e => e.name), dues.length && `할 일 ${dues.length}개`].filter(Boolean).join(', ')
      )
      cell.className = `${key === today ? 'today ' : ''}${events.some(e => e.off) || !d.getDay() ? 'closed' : ''}`
      cell.append(button)
    }
    body.append(row)
  }
  table.replaceChildren(thead, body)
  if (!ui.picked) return
  const events = year.events.filter(e => e.day === ui.picked)
  list.append(
    el(
      'h2',
      new Date(`${ui.picked}T00:00`).toLocaleDateString('ko-KR', {month: 'long', day: 'numeric', weekday: 'long'})
    ),
    ...(events.length
      ? events.map(e => {
          const row = el('div')
          row.append(
            el('b', e.name),
            ...[e.off && '쉬는 날', e.grades.length && gradesOf(e), e.note]
              .filter(Boolean)
              .map(text => el('small', text))
          )
          return row
        })
      : [el('p', '일정이 없습니다.')])
  )
  const dues = duties.filter(t => t.due === ui.picked)
  if (dues.length)
    list.append(
      el('h2', '할 일'),
      ...dues.map(t =>
        el('button', t.text, {
          type: 'button',
          className: 'due',
          title: '교무수첩에서 보기',
          onclick: () => pad.show(t.id)
        })
      )
    )
}
async function loadDues() {
  duties = (await call('pad')).duties.filter(t => !t.done && t.due)
  if ($('calendar').open) drawCalendar()
}
async function showCalendar(next, anew) {
  // anew: 전에 받은 것을 치우고 받는다
  const turn = ++received
  const before = year
  if (anew) year = null
  if (anew || !$('calendar').open) drawCalendar()
  const found = await next.catch(() => before || {events: []}) // 알림은 이미 띄웠다
  if (turn === received) {
    year = found
    drawCalendar()
  }
}
function seek(open) {
  searched++
  seeking = open
  schools = null
  $('neis').value = ''
  $('school').value = (open && year.school?.name) || ''
  drawCalendar()
  if (open) (year.kind === 'key' ? $('neis') : $('school')).focus()
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  // 적은 칸은 교사의 것(own)이고, 나머지 칸은 적을 때마다 다시 채운다(today.mjs fillBells)
  $('bells').querySelector('form').oninput = ({target}) => {
    // 비운 채 저장한 칸(blank)은 그 앞의 시각을 새로 적을 때만 채운다
    const cells = [...$('bells').querySelectorAll('input')]
    if (target.type === 'time') {
      target.dataset.own = ''
      for (const i of cells.slice(cells.indexOf(target) + 1)) {
        if (i.dataset.own === '') break
        delete i.dataset.own
      }
    }
    fillBells(
      cells.map(i => ({value: i.value, own: 'own' in i.dataset})),
      Number($('bells').querySelector('select').value)
    ).forEach((value, k) => {
      if (cells[k].value !== value) cells[k].value = value
    })
  }
  $('bells').querySelector('.shut').onclick = () => {
    closeBellPicker()
    $('bells').close()
  }
  $('bells').addEventListener('close', () => closeBellPicker())
  // Esc는 고르는 창만 닫고 적던 시각은 남긴다. 글쇠로 다른 칸에 가도 닫는다
  $('bells').addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || !bellFor) return
    event.preventDefault()
    event.stopPropagation()
    closeBellPicker(true)
  })
  $('bells').addEventListener('focusin', event => {
    if (bellFor && event.target !== bellFor.btn && !bellPicker.contains(event.target)) closeBellPicker()
  })
  $('bells').addEventListener('pointerdown', event => {
    if (bellPicker && !bellPicker.hidden && !bellPicker.contains(event.target) && !event.target.closest('.bell-clock'))
      closeBellPicker()
  })
  $('bells').querySelector('form').onsubmit = event => {
    event.preventDefault()
    const list = [...$('bells').querySelectorAll('input')].map(input => input.value)
    const length = Number($('bells').querySelector('select').value)
    const save = $('bells').querySelector('form > .row button')
    save.disabled = true
    quiet(
      call('keepBells', {list, length})
        .then(() => {
          $('bells').close()
          return loadBoard()
        })
        .finally(() => {
          save.disabled = false
        })
    )
  }
  {
    const box = $('calendar')
    const form = box.querySelector('form')
    const find = form.querySelector('button')
    const turnTo = months => {
      monthsAway = months
      ui.picked = months ? '' : dayKey(new Date())
    }
    box.querySelectorAll('header button').forEach((button, n) => {
      button.onclick = () => {
        turnTo([monthsAway - 1, 0, monthsAway + 1][n])
        drawCalendar()
      }
    })
    box.querySelector('.folder').onclick = () => seek(!seeking)
    form.onsubmit = async event => {
      event.preventDefault()
      const turn = ++searched
      const key = $('neis').value
      const name = $('school').value
      find.disabled = true
      schools = null
      drawCalendar()
      const list = await call('findSchools', {name, key}).catch(() => null) // 알림은 이미 띄웠다
      find.disabled = false // 앞의 찾기가 끝나야 다시 찾는다. 늦게 끝난 옛 인증키가 새것을 덮지 않게 한다
      if (!list || turn !== searched) return // 그새 그만두었거나 화면을 닫았다
      const renewed = year.kind === 'key'
      $('neis').value = ''
      year.key = true
      if (renewed) year.kind = 'other'
      // 키만 다시 넣었으면 학교는 그대로다
      if (renewed && name === year.school?.name) {
        seeking = false
        return showCalendar(call('calendar'), true)
      }
      schools = list
      drawCalendar()
      ;(box.querySelector('table + .list button') || $('school')).focus()
    }
    // 작은 창에서 끝낸 할 일이 남아 보이지 않게 한다
    window.addEventListener('focus', () => box.open && quiet(loadDues()))
    box.onclose = () => {
      searched++
      form.reset()
    } // 인증키를 화면에 남기지 않는다
    $('year').onclick = () => {
      ui.wanted = 'calendar'
      seeking = false
      schools = null
      turnTo(0)
      showCalendar(call('calendar'))
      enter(box)
      quiet(loadDues())
    }
  }
}

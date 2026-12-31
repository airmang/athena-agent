// 띄워 두는 교무수첩(float.cjs)의 화면
import {daysTo, dueText, dutiesIn, extrasOf, grouped, holding, untilOf} from './duty.mjs'

const $ = id => document.getElementById(id)
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), {textContent: text ?? '', ...props})
const parts = {term: document.querySelector('.duties'), memos: document.querySelector('.memos')}
const [entry, memoEntry] = Object.values(parts).map(part => part.querySelector('form'))
const until = entry.querySelector('.until')
let tab = 'term'
let plain = false // "까지"를 마감으로 보지 않는다

// 못 한 것과, 방금 끝낸 것을 되돌리는 단추
function tell(text = '', back) {
  $('said').className = back || !text ? '' : 'fail'
  $('said').replaceChildren(...(text ? [el('span', text)] : []))
  if (back) $('said').append(el('button', '되돌리기', {type: 'button', onclick: back}))
}
const quiet = job => job.catch(error => tell(error.message))

const finish = (d, done) =>
  quiet(
    float
      .done({id: d.id, done})
      .then(() => tell(done ? `끝냈습니다: ${d.text}` : '', done && (() => finish(d, false))))
      .finally(load)
  )
function dutyRow(d) {
  const row = el('label', '', {className: 'duty'})
  const check = el('input', '', {type: 'checkbox', onchange: () => finish(d, check.checked)})
  row.append(check, el('span', d.text))
  if (d.due)
    row.append(el('small', [dueText(d.due), ...extrasOf(d)].join(' · '), {className: daysTo(d.due) < 0 ? 'fail' : ''}))
  return row
}
const memoRow = m => {
  const row = el('div', '', {className: 'memo'})
  row.append(el('p', m.text))
  return row
}
async function load() {
  const now = await float.look()
  Object.assign(document.documentElement.dataset, {
    mode: now.look.dark ? 'dark' : 'light',
    theme: now.look.theme,
    font: now.look.font
  })
  $('pin').ariaPressed = now.top
  $('pin').textContent = `항상 위 ${now.top ? '켬' : '끔'}`
  const groups = grouped(now.duties)
  parts.term
    .querySelector('.list')
    .replaceChildren(
      ...groups.flatMap(([name, some]) => [el('h2', name), ...some.map(dutyRow)]),
      ...(groups.length ? [] : [el('p', '남은 할 일이 없습니다.')])
    )
  const memos = now.memos.sort((a, b) => Boolean(b.pin) - Boolean(a.pin) || b.at.localeCompare(a.at)).slice(0, 30)
  parts.memos
    .querySelector('.list')
    .replaceChildren(
      ...memos.map(memoRow),
      ...(memos.length ? [] : [el('p', now.unread || '적어 둔 메모가 없습니다.')])
    )
}
function turn(to) {
  tab = to
  for (const id in parts) {
    parts[id].hidden = id !== to
    $(id).ariaCurrent = id === to
  }
  parts[to].querySelector('textarea').focus()
}

const listed = () => dutiesIn($('duty').value, {plain})
const hear = () => {
  if (!$('duty').value) plain = false
  untilOf(until, listed())
}
// 저장하지 못하면 쓴 글을 그대로 둔다
const adding = (form, save) => {
  form.onsubmit = event => {
    event.preventDefault()
    const go = form.querySelector('button:not([type])')
    if (go.disabled) return
    go.disabled = true
    quiet(
      holding([form.elements[0]], save())
        .then(() => {
          form.reset()
          hear()
          tell()
          form.elements[0].focus()
        })
        .finally(() => {
          go.disabled = false
        })
    )
  }
}
adding(entry, () => float.duties({list: listed()}))
adding(memoEntry, () => float.memo({text: $('memo').value}))
entry.oninput = hear
until.onclick = () => {
  plain = true
  hear()
  $('duty').focus()
}
$('duty').onkeydown = event => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  if (!event.repeat) entry.requestSubmit()
}
$('memo').onkeydown = event => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  if (!event.repeat) memoEntry.requestSubmit()
}
for (const id in parts) $(id).onclick = () => turn(id)
$('pin').onclick = () => quiet(float.top({on: $('pin').ariaPressed !== 'true'}).then(load))
$('large').onclick = () => quiet(float.open({tab}))
float.onChanged(() => quiet(load()))
addEventListener('focus', () => quiet(load())) // 밤새 띄워 두면 오늘과 지난 일이 바뀐다
turn(tab)
quiet(load()).finally(() => delete document.documentElement.dataset.wait)

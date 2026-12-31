// 교무수첩. 선생님이 적어 두는 할 일, 메모, 업무분장이다. 시간표, 학사일정, 학생 명단은 있던 화면을 같은 탭 줄로 잇는다.
// 이 PC에 적고 AI는 부르지 않는다. "맡기기"도 입력칸에 옮겨 적기만 하고 보내지 않는다.
import {daysTo, dueIn, dueText, dutiesIn, extrasOf, grouped, holding, listedIn, untilOf} from './duty.mjs'
import {wordsOf} from './find.mjs'
import {nextOpen} from './today.mjs'

const FEW = 30 // 메모를 처음에 보이는 수
const TABS = {duties: 'term', memos: 'memos', charge: 'charges'}
// hand: 입력칸에 옮겨 적는다(screen/board.mjs handOver). open: 교무수첩을 이 탭으로 연다. drafted: 쓰던 글을 적어 두게 한다. refound: 왼쪽 찾기 결과를 새로 그린다. plain: 학사일정에서 알릴 것 없는 이름인지
export function notebook({call, quiet, el, notice, day, when, hand, open, drafted, refound, plain}) {
  const $ = id => document.getElementById(id)
  const box = $('pad')
  const [duties, memos, charge] = ['.duties', '.memos', '.charge'].map(s => box.querySelector(s))
  const [entry, memoEntry] = [duties, memos].map(b => b.querySelector('form'))
  const find = memos.querySelector('[type=search]')
  let now = {duties: [], memos: [], charge: null, year: null, names: []}
  let tab = 'duties'
  let edit = null // 고치는 중인 것(editing)
  let left = null // 지난번에 고치다 만 것 [종류, id, was, 쓰던 값]
  let shown = FEW
  let aim = '' // 찾기에서 고른 것. 그려지면 그리로 간다
  let aimed = false
  let draft // 업무분장에 새로 적다 만 글
  let revise = null // 업무분장에서 고치던 항목 {at: 몇 번째 카드, was: 고치기 전 글, text: 쓰던 글}

  const load = async () => {
    const next = await call('pad')
    now = next
    follow()
    refound()
    if (!box.hidden) draw()
  }
  // 하지 못했어도 다시 읽어 화면을 저장된 대로 되돌린다
  const fresh = job =>
    job.then(load, error => {
      quiet(load())
      throw error
    })
  const change = job => quiet(fresh(job))
  const button = (text, about, onclick, title = text) => {
    const b = el('button', text, {type: 'button', onclick, title, ariaLabel: `${about.slice(0, 40)} ${text}`})
    b.dataset.act = text
    return b
  }
  // 고치다가 지웠으면 쓰던 글까지 되돌린다
  const undo = made =>
    notice(
      `지웠습니다: ${made.was.text.slice(0, 40)}`,
      false,
      () => quiet(fresh(call('undrop', {id: made.id})).then(() => made.changed() && begin(made))),
      '되돌리기'
    )
  const small = (...parts) => {
    const line = el('small')
    line.append(...parts)
    return line
  }

  // 그 자리에서 고치기. 다른 것을 고치러 가면 앞의 것은 저장한다. 바꾼 칸만 보내, 그새 다른 곳에서 바꾼 칸을 덮지 않는다.
  // was: 마지막으로 본 저장된 값, gone: 고치는 사이에 다른 곳에서 지웠다. 저장하면 새로 적는다
  function editing(kind, id, was, values = was) {
    const memo = kind === 'memo'
    const text = memo
      ? el('textarea', '', {ariaLabel: '메모', required: true})
      : el('input', '', {maxLength: 80, required: true, ariaLabel: '할 일'})
    const due = el('input', '', {type: 'date', max: '9999-12-31', ariaLabel: '마감'})
    const repeat = $('repeat').cloneNode(true)
    repeat.removeAttribute('id')
    repeat.ariaLabel = '되풀이'
    repeat.options[0].textContent = '되풀이 안 함'
    const alarm = el('input', '', {type: 'time', ariaLabel: '마감날 알림 시각', title: '마감날 알림 시각'})
    const fields = memo ? {text} : {text, due, repeat, alarm}
    const filled = () => Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.value]))
    for (const [name, field] of Object.entries(fields)) field.value = values[name] || ''
    const form = el('form', '', {className: 'edit', oninput: drafted})
    // 마감이 비어 있을 때 고치면서 적은 "금요일까지"는 새로 적을 때처럼 마감이 된다. 고른 날짜와 적은 글은 저장할 때까지 그대로 둔다
    const until = memo ? null : entry.querySelector('.until').cloneNode(true)
    let plain = Boolean(values.plain)
    let heard = null
    const show = () => {
      if (memo) return
      heard = (!plain && !due.value && text.value !== was.text && dueIn(text.value)) || null
      untilOf(until, [heard || {}])
    }
    text.addEventListener('input', show)
    // 날짜를 고르거나 지운 것도 정한 것이라, 그 뒤로는 글에서 알아듣지 않는다
    due.addEventListener('input', () => {
      plain = true
      show()
    })
    if (until)
      until.onclick = () => {
        plain = true
        show()
        drafted()
        text.focus()
      }
    show()
    const ready = () => ({...filled(), ...heard})
    const changes = () => Object.entries(ready()).filter(([name, value]) => value !== was[name])
    const made = {
      kind,
      id,
      form,
      fields,
      show,
      was,
      gone: false,
      values: () => ({...filled(), ...(plain && {plain})}),
      changed: () => changes().length > 0
    }
    made.save = () =>
      holding(
        Object.values(fields),
        call(memo ? 'keepMemo' : 'keepDuty', made.gone ? ready() : {id, ...Object.fromEntries(changes())})
      )
    const end = () => {
      edit = null
      drafted()
      draw()
      box.querySelector(`[data-id="${id}"] [data-act=고치기]`)?.focus({preventScroll: true})
    }
    const keep = () => {
      if (!text.readOnly) change(made.save().then(end))
    }
    const drop = () => {
      if (made.gone) return end()
      change(
        call(memo ? 'dropMemo' : 'dropDuty', {id}).then(() => {
          edit = null
          drafted()
          undo(made)
        })
      )
    }
    const row = el('div', '', {className: 'row'})
    row.append(
      ...(memo ? [] : [until, due, repeat, alarm]),
      el('button', '저장'),
      el('button', '그만두기', {type: 'button', className: 'quiet', onclick: end}),
      el('button', '지우기', {type: 'button', className: 'quiet', onclick: drop})
    )
    form.append(text, row)
    form.onsubmit = event => {
      event.preventDefault()
      keep()
    }
    form.onkeydown = event => {
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.stopPropagation()
        end()
      } else if (event.key === 'Enter' && !event.shiftKey && event.target.tagName !== 'BUTTON') {
        event.preventDefault()
        if (!event.repeat) keep()
      }
    }
    return made
  }
  const begin = next => {
    if (edit?.clash)
      return notice('고치시던 글이 다른 곳에서도 바뀌었습니다. 먼저 "저장"이나 "그만두기"를 눌러 주세요.', true)
    quiet(
      (edit?.changed() ? fresh(edit.save()) : Promise.resolve()).then(() => {
        edit = next
        drafted()
        draw()
        next.fields.text.focus()
      })
    )
  }
  // 단추가 옛 내용을 들고 있을 수 있어 마지막에 읽은 것으로 연다
  const amend = (kind, old) => {
    const list = kind === 'memo' ? now.memos : now.duties
    const {id, text, due = '', repeat = '', alarm = ''} = list.find(i => i.id === old.id) || old
    begin(editing(kind, id, kind === 'memo' ? {text} : {text, due, repeat, alarm}))
  }
  // 새로 읽은 것에 고치던 칸을 맞춘다. 손대지 않은 칸은 바뀐 값을 따르고, 쓰던 글은 지우지 않는다.
  function follow() {
    if (left) {
      const [kind, id, was, values] = left
      left = null
      edit ??= editing(kind, id, was, values)
    }
    if (!edit || edit.gone || (edit.kind === 'memo' && now.unread)) return
    const {fields, was} = edit
    const item = (edit.kind === 'memo' ? now.memos : now.duties).find(i => i.id === edit.id)
    if (!item) {
      if (!edit.changed()) return (edit = null)
      edit.gone = true
      return notice('고치시던 글이 그새 지워졌습니다. 저장하면 새로 적습니다.', true)
    }
    for (const [name, field] of Object.entries(fields)) {
      const value = item[name] || ''
      if (value === was[name]) continue
      if (field.value === was[name]) field.value = value
      else if (field.value !== value) {
        edit.clash = true // 다른 것을 고치러 갈 때 저절로 저장해 덮지 않는다
        notice('고치시던 글이 그새 다른 곳에서 바뀌었습니다. 저장하면 지금 쓰신 글이 남습니다.', true)
      }
      was[name] = value
    }
    edit.show()
  }
  // 고치는 칸에 쓰고 있으면 그 줄은 옮기지 않고 둘레만 다시 그린다. 칸을 옮기면 초점과 조합하던 글자가 사라진다.
  const busy = () => Boolean(edit?.form.isConnected && edit.form.contains(document.activeElement))
  const formRow = row => {
    if (busy()) return edit.form.parentElement
    row.append(edit.form)
    return row
  }
  const lost = kind => {
    return edit?.gone && edit.kind === kind ? [formRow(el('div', '', {className: kind}))] : []
  }

  // 할 일
  const finish = (d, done) =>
    change(
      call('keepDuty', {id: d.id, done}).then(
        () => done && notice(`끝냈습니다: ${d.text}`, false, () => finish(d, false), '되돌리기')
      )
    )
  // 밀렸거나 오늘 끝내지 못한 것을 다음 등교일로 한 번에 옮긴다. 되풀이하는 것은 이번 것만 옮긴다
  const move = (d, due) => call('keepDuty', {id: d.id, due, once: true})
  const later = d => {
    if (!d.due || daysTo(d.due) > 0) return []
    const next = nextOpen(now.year)
    // 그새 다시 고친 마감은 덮지 않는다
    const back = () =>
      now.duties.some(one => one.id === d.id && one.due === next.day && !one.done)
        ? change(move(d, d.due))
        : notice('그새 바뀐 할 일이라 되돌리지 않았습니다.', false)
    const to = button(`${next.word}로`, d.text, () =>
      change(move(d, next.day).then(() => notice(`${next.word}로 미뤘습니다: ${d.text}`, false, back, '되돌리기')))
    )
    to.className = 'later'
    to.title = dueText(next.day)
    return [to]
  }
  function dutyRow(d) {
    const row = el('div', '', {className: 'duty'})
    row.dataset.id = d.id
    if (edit?.id === d.id) return formRow(row)
    const check = el('input', '', {
      type: 'checkbox',
      checked: Boolean(d.done),
      ariaLabel: `${d.text} 끝냄`,
      onchange: () => finish(d, check.checked)
    })
    check.dataset.act = '끝냄'
    const events =
      d.due && !d.done
        ? [...new Set((now.year?.events || []).filter(e => e.day === d.due && !plain(e.name)).map(e => e.name))]
        : []
    const text = el('button', d.text, {
      type: 'button',
      className: 'text',
      title: '고치기',
      onclick: () => amend('duty', d)
    })
    text.dataset.act = '고치기'
    const about = el(
      'small',
      d.done ? `${day(d.done)} 끝냄` : d.due ? [dueText(d.due), ...extrasOf(d)].join(' · ') : '',
      {
        className: !d.done && d.due && daysTo(d.due) < 0 ? 'fail' : ''
      }
    )
    row.append(check, text, about)
    if (!d.done) {
      const acts = el('span', '', {className: 'acts'})
      acts.append(
        ...later(d),
        button('맡기기', d.text, () => hand(d), '일 시작하기')
      )
      row.append(acts)
    }
    if (events.length) row.append(el('small', `같은 날 학사일정: ${events.join(', ')}`, {className: 'under'}))
    return row
  }
  function drawDuties() {
    // 끝낸 일의 묶음을 드나드는 줄은 옮겨야 하므로 다 쓴 뒤에 그린다
    if (busy() && (edit.form.closest('.old') || now.duties.find(d => d.id === edit.id)?.done)) return
    const list = duties.querySelector('.list')
    const done = now.duties.filter(d => d.done).sort((a, b) => b.done.localeCompare(a.done))
    const old = el('details', '', {className: 'old'})
    old.append(el('summary', `끝낸 일 ${done.length}개`), ...done.map(dutyRow))
    old.open = Boolean(list.querySelector('.old')?.open) || done.some(d => d.id === aim)
    const groups = grouped(now.duties)
    fill(list, [
      ...lost('duty'),
      ...groups.flatMap(([name, some]) => [el('h2', name), ...some.map(dutyRow)]),
      ...(groups.length
        ? []
        : [
            el(
              'p',
              done.length ? '남은 할 일이 없습니다.' : '적어 둔 할 일이 없습니다. 마감을 정하면 날짜순으로 모입니다.'
            )
          ]),
      ...(done.length ? [old] : [])
    ])
  }

  // 메모
  const dayText = at =>
    `${new Date(at).getFullYear()}년 ${new Date(at).toLocaleDateString('ko-KR', {month: 'long', day: 'numeric', weekday: 'short'})}`
  const toDuty = m => {
    if ($('duty').value.trim()) return notice('쓰시던 할 일이 있습니다. 먼저 적거나 지운 뒤에 눌러 주세요.')
    open('duties')
    // 회의 메모처럼 글머리를 단 줄이 있으면 그 줄들을, 아니면 첫 줄을 옮긴다. 적기 전에 고칠 수 있다
    const list = listedIn(m.text)
    $('duty').value = list.length ? list.join('\n') : m.text.split('\n')[0].trim().slice(0, 80)
    $('duty').focus()
    entry.oninput()
  }
  // 등록한 명단의 이름. 앞에 한글이 붙어 있으면 다른 낱말의 끝일 수 있어 보지 않는다.
  const nameRule = names =>
    new RegExp(`(?<![가-힣])(${names.map(n => n.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')).join('|')})`, 'u')
  function named(text) {
    const names = now.names.filter(n => n.length > 1 && text.includes(n)).sort((a, b) => b.length - a.length)
    if (!names.length) return [text]
    return text.split(nameRule(names)).map((part, n) =>
      n % 2
        ? el('button', part, {
            type: 'button',
            className: 'name',
            title: `${part} 메모만 보기`,
            onclick: event => {
              event.stopPropagation()
              find.value = part
              find.oninput()
              find.focus()
            }
          })
        : part
    )
  }
  const shortWhen = at => {
    const d = new Date(at)
    const p = n => String(n).padStart(2, '0')
    return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`
  }
  const dropMemo = m =>
    change(
      call('dropMemo', {id: m.id}).then(() =>
        notice(`지웠습니다: ${m.text.slice(0, 40)}`, false, () => quiet(fresh(call('undrop', {id: m.id}))), '되돌리기')
      )
    )
  function memoRow(m) {
    const row = el('div', '', {className: 'memo'})
    row.dataset.id = m.id
    if (edit?.id === m.id) return formRow(row)
    const text = el('p', '', {onclick: () => getSelection().isCollapsed && amend('memo', m)})
    text.append(...named(m.text))
    row.append(
      text,
      small(
        el('span', shortWhen(m.at)),
        button('고치기', m.text, () => amend('memo', m), '수정'),
        button(m.pin ? '고정 풀기' : '고정', m.text, () => change(call('keepMemo', {id: m.id, pin: !m.pin}))),
        button('할 일로', m.text, () => toDuty(m), '할 일로 이동'),
        button('맡기기', m.text, () => hand({text: m.text}), '일 시작하기'),
        button('지우기', m.text, () => dropMemo(m), '삭제')
      )
    )
    return row
  }
  function drawMemos() {
    const known = word => now.names.some(n => n.toLowerCase() === word)
    const said = find.value.trim().toLowerCase()
    const words = known(said) ? [said] : wordsOf(said)
    // 명단의 이름이면 밑줄을 긋는 것과 같게 본다
    const rules = words.map(word => {
      const rule = known(word) && nameRule([word])
      return text => (rule ? rule.test(text) : text.includes(word))
    })
    const all = [...now.memos].sort((a, b) => Boolean(b.pin) - Boolean(a.pin) || b.at.localeCompare(a.at))
    const some = all.filter(m => rules.every(rule => rule(m.text.toLowerCase())))
    shown = Math.max(shown, some.findIndex(m => m.id === aim) + 1)
    const rest = some.length - shown
    // 상담 기록을 모아 정리할 때처럼, 찾은 메모를 적은 순서대로 이어 맡긴다
    const together = () =>
      hand({
        text: [
          `"${find.value.trim()}"(으)로 찾은 메모 ${some.length}개`,
          ...some.toSorted((a, b) => a.at.localeCompare(b.at)).map(m => `[${dayText(m.at)}]\n${m.text}`)
        ].join('\n\n')
      })
    fill(memos.querySelector('.list'), [
      ...lost('memo'),
      ...(words.length && some.length > 1
        ? [el('button', `찾은 메모 ${some.length}개 맡기기`, {type: 'button', className: 'more', onclick: together})]
        : []),
      ...some.slice(0, shown).map(memoRow),
      ...(some.length
        ? []
        : [el('p', now.unread || (words.length ? '찾는 말이 든 메모가 없습니다.' : '적어 둔 메모가 없습니다.'))]),
      ...(rest > 0
        ? [
            el('button', `더 보기 (${rest}개)`, {
              type: 'button',
              className: 'more',
              onclick: () => {
                shown += FEW
                draw()
              }
            })
          ]
        : [])
    ])
  }
  find.oninput = () => {
    shown = FEW
    drawMemos()
  }

  // 다시 그려도 누르려던 단추에 초점을 남긴다.
  function fill(list, rows) {
    const at = document.activeElement
    if (busy()) {
      const row = edit.form.parentElement
      const n = rows.indexOf(row)
      if (n < 0) return
      for (const other of [...list.children]) if (other !== row) other.remove()
      row.before(...rows.slice(0, n))
      return row.after(...rows.slice(n + 1))
    }
    const held = list.contains(at) && [at.closest('[data-id]')?.dataset.id, at.dataset.act]
    list.replaceChildren(...rows)
    const to = held?.[0] && list.querySelector(`[data-id="${held[0]}"]`)
    if (held)
      (
        [...(to?.querySelectorAll('button, input') || [])].find(
          b => b.dataset.act === held[1] && b.checkVisibility()
        ) || list.parentElement.querySelector('form input, form textarea')
      ).focus({preventScroll: true})
    const goal = aim && list.querySelector(`[data-id="${aim}"]`)
    if (!goal) return
    aim = ''
    goal.scrollIntoView({block: 'center'})
    goal.querySelector('button').focus({preventScroll: true})
  }
  // 새로 적기. 저장하지 못하면 글을 칸에 그대로 둔다.
  const adding = (form, save, told = () => {}) => {
    form.onsubmit = event => {
      event.preventDefault()
      const go = form.querySelector('button:not([type])')
      if (go.disabled) return
      go.disabled = true
      const old = new Set(now.duties.map(d => d.id))
      quiet(
        holding([...form.querySelectorAll('input, textarea')], save())
          .then(() => {
            form.reset()
            drafted()
            form.elements[0].focus()
            return load().then(() => told(old))
          })
          .finally(() => {
            go.disabled = false
          })
      )
    }
    form.oninput = drafted
  }
  // 글 속의 "금요일까지"는 마감이 되고, 누르면 글로 남는다. 여러 줄이면 줄마다 하나씩 적는다
  const until = entry.querySelector('.until')
  let loose = false
  const listed = () =>
    dutiesIn($('duty').value, {
      due: $('due').value,
      plain: loose,
      repeat: $('repeat').value,
      alarm: $('alarm').value
    })
  const showUntil = () => {
    if (!$('duty').value) loose = false
    untilOf(until, listed(), $('due').value)
    entry.querySelector('.again').hidden = !listed().some(d => d.due) // 마감이 있어야 정한다
  }
  // 마감순이라 적은 것이 목록 아래로 가 보이지 않을 수 있다. 그때만 어디에 적혔는지 알린다
  adding(
    entry,
    () => call('addDuties', listed()),
    old => {
      const [added, ...more] = now.duties.filter(d => !old.has(d.id))
      if (!added || more.length) return
      const row = duties.querySelector(`[data-id="${added.id}"]`)
      const {top, bottom} = row?.getBoundingClientRect() || {}
      if (!row || (top >= entry.getBoundingClientRect().bottom && bottom <= $('form').getBoundingClientRect().top))
        return
      notice(
        `적었습니다: ${added.text}${added.due ? ` · ${dueText(added.due)}` : ' · 마감 없음'}`,
        false,
        () => open('duties', added.id),
        '보기'
      )
    }
  )
  entry.oninput = () => {
    showUntil()
    drafted()
  }
  entry.onreset = () => setTimeout(showUntil)
  until.onclick = () => {
    loose = true
    showUntil()
    $('duty').focus()
  }
  $('duty').onkeydown = event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
    event.preventDefault()
    if (!event.repeat) entry.requestSubmit()
  }
  adding(memoEntry, () => call('keepMemo', {text: $('memo').value}))
  $('memo').onkeydown = event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
    event.preventDefault()
    if (!event.repeat) memoEntry.requestSubmit()
  }

  // 업무분장. 입력할 때마다 항목별 카드로 아래에 쌓이고, 항목마다 따로 고치거나 지울 수 있다.
  const write = charge.querySelector('form')
  const [, stop] = write.querySelectorAll('.row button')
  const [table, seek, rows] = ['.table', '[type=search]', '.rows'].map(s => write.querySelector(s))
  const savedBox = charge.querySelector('.charge-saved')
  let seen // 카드를 그릴 때 본 것. 같으면 다시 그리지 않아 쓰던 글의 커서와 한글 조합이 끊기지 않는다
  const split = text =>
    (text || '')
      .split(/\n{2,}/)
      .map(s => s.trim())
      .filter(Boolean)
  // 카드는 보이는 차례(at)로 가리킨다. 보고 있던 업무분장을 함께 보내, 그 사이 바뀌었으면 적지 않고 다시 보여 준다
  const reload = error => load().then(() => Promise.reject(error))
  let saving = false
  const saveCharge = (change, fields, done) => {
    if (saving) return
    const was = now.charge
    if (was == null) return notice('업무분장을 불러오는 중입니다. 잠시 뒤에 다시 눌러 주세요.', true)
    const value = change(split(was)).join('\n\n')
    if (value.length > 4000) return notice('업무분장은 4000자까지 적을 수 있습니다.', true)
    saving = true
    const saved = () => {
      now.charge = value
      done(value)
      return load()
    }
    quiet(
      holding(fields, call('keepCharge', {text: value, seen: was}).then(saved, reload)).finally(() => (saving = false))
    )
  }
  const swap = (at, text) => items => (at < 0 ? [...items, ...split(text)] : items.toSpliced(at, 1, ...split(text)))
  // 고치던 글이 있으면 먼저 끝내게 한다
  const unfinished = () => {
    if (!revise || revise.text === revise.was) return false
    notice('고치던 업무분장을 먼저 저장하거나 그만두세요.', true)
    savedBox.querySelector('textarea')?.focus()
    return true
  }
  const dropCharge = (at, was, fields = []) =>
    saveCharge(swap(at, ''), fields, value => {
      revise = null
      drafted()
      notice(
        `지웠습니다: ${was.slice(0, 40)}`,
        false,
        () => {
          if (saving) return notice('저장하는 중이라 되돌리지 않았습니다.', true)
          if (!unfinished()) quiet(call('backCharge', value).then(load, reload))
        },
        '되돌리기'
      )
    })
  function endRevise() {
    revise = null
    drafted()
    drawCharge()
    $('charge').focus()
  }
  function chargeForm() {
    const area = el('textarea', '', {rows: 2, maxLength: 4000, ariaLabel: '업무분장 수정', value: revise.text})
    const keep = () => {
      if (area.value.trim() === revise.was) return endRevise() // 고친 것이 없다
      if (!area.value.trim()) return revise.at < 0 ? endRevise() : dropCharge(revise.at, revise.was, [area])
      saveCharge(swap(revise.at, area.value), [area], () => {
        revise = null
        drafted()
      })
    }
    const form = el('form', '', {className: 'charge-edit'})
    const row = el('div', '', {className: 'row'})
    area.oninput = () => {
      revise.text = area.value
      drafted()
    }
    form.onsubmit = event => {
      event.preventDefault()
      if (!area.readOnly) keep()
    }
    form.onkeydown = event => {
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.stopPropagation()
        endRevise()
      } else if (event.key === 'Enter' && !event.shiftKey && event.target === area) {
        event.preventDefault()
        if (!event.repeat) form.requestSubmit()
      }
    }
    row.append(
      el('button', '저장', {title: '저장 (Enter)'}),
      el('button', '그만두기', {type: 'button', className: 'quiet', onclick: endRevise, title: '취소 (Esc)'})
    )
    form.append(area, row)
    return form
  }
  function chargeRow(was, at) {
    const acts = el('span', '', {className: 'charge-acts'})
    const act = (text, className, title, go) =>
      el('button', text, {
        type: 'button',
        className,
        title,
        ariaLabel: `${was.slice(0, 40)} ${title}`,
        onclick: () => saving || unfinished() || go()
      })
    acts.append(
      act('고치기', 'start', '수정', () => {
        revise = {at, was, text: was}
        drawCharge()
        savedBox.querySelector('textarea').focus()
      }),
      act('빼기', 'clear', '삭제', () => dropCharge(at, was))
    )
    return [el('p', was), acts]
  }
  function drawCharge() {
    write.hidden = false
    stop.hidden = !draft
    if ($('charge').value !== (draft ?? '')) $('charge').value = draft ?? '' // 같은 글을 다시 넣으면 한글 조합과 커서가 끊긴다
    if (now.charge == null) return // 아직 읽지 않았다
    const items = split(now.charge)
    // 고치는 사이에 다른 일이 바꿨으면 같은 글을 찾고, 없거나 여럿이면 쓰던 글을 맨 뒤에 둔다
    if (revise && items[revise.at] !== revise.was) {
      const same = items.indexOf(revise.was)
      revise.at = same === items.lastIndexOf(revise.was) ? same : -1
    }
    const lost = revise?.at === -1
    savedBox.hidden = !items.length && !lost
    const next = JSON.stringify([items, revise?.at])
    if (next === seen) return
    seen = next
    const typing = savedBox.querySelector('textarea') === document.activeElement
    savedBox.replaceChildren(
      ...[...items, ...(lost ? [revise.was] : [])].map((was, at) => {
        const card = el('div', '', {className: 'charge-item'})
        card.append(...(at === (lost ? items.length : revise?.at) ? [chargeForm()] : chargeRow(was, at)))
        return card
      })
    )
    if (typing) savedBox.querySelector('textarea')?.focus()
  }
  const close = () => {
    draft = undefined
    drafted()
    seek.hidden = rows.hidden = true
    rows.replaceChildren()
    seek.value = ''
    drawCharge()
    $('charge').focus()
  }
  write.onsubmit = event => {
    event.preventDefault()
    if ($('charge').readOnly) return
    const text = $('charge').value.trim()
    if (!text) return $('charge').focus()
    saveCharge(items => [...items, text], [$('charge')], close)
  }
  $('charge').onkeydown = event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
    event.preventDefault()
    if (!event.repeat) write.requestSubmit()
  }
  $('charge').oninput = () => {
    draft = $('charge').value
    stop.hidden = !draft
    drafted()
  }
  stop.onclick = close
  // 업무분장표는 이 PC에서 읽는다. 누른 줄만 쓰던 글 뒤에 붙고, 동료의 줄은 어디에도 적지 않는다.
  table.onclick = () => {
    table.disabled = true
    table.textContent = '읽는 중'
    quiet(
      call('readCharge')
        .then(list => {
          if (!list || tab !== 'charge') return // 읽는 동안 다른 탭으로 갔다
          // 목록이 길어 돌아가기는 위에 둔다
          rows.replaceChildren(
            ...list.map(({place, name, text}) => {
              const line = el('button', '', {
                type: 'button',
                onclick: () => {
                  $('charge').value = [$('charge').value.trim(), [place, text].filter(Boolean).join('\n')]
                    .filter(Boolean)
                    .join('\n\n')
                  line.disabled = true
                  $('charge').oninput()
                }
              })
              line.append(el('b', [place, name].filter(Boolean).join(' · ')), el('small', text))
              return line
            }),
            el('p', '찾는 이름이나 부서가 없습니다.', {hidden: true})
          )
          seek.hidden = rows.hidden = false
          seek.value = ''
          seek.focus()
        })
        .finally(() => {
          table.disabled = false
          table.textContent = '업무분장표에서 고르기'
        })
    )
  }
  seek.oninput = () => {
    const lines = [...rows.querySelectorAll('button')]
    for (const line of lines) line.hidden = !line.textContent.replace(/\s/g, '').includes(seek.value.replace(/\s/g, ''))
    rows.lastChild.hidden = lines.some(line => !line.hidden)
  }
  // 찾는 말에서 Enter가 적어 두기를 누르지 않게 한다
  seek.onkeydown = event => {
    if (event.key === 'Enter') event.preventDefault()
  }

  function draw() {
    for (const [name, part] of Object.entries({duties, memos, charge})) part.hidden = name !== tab
    ;({duties: drawDuties, memos: drawMemos, charge: drawCharge})[tab]()
  }
  for (const [name, id] of Object.entries(TABS)) $(id).onclick = () => open(name)
  $('float').onclick = () => quiet(call('float'))
  return {
    load,
    draw,
    door: () => TABS[tab], // 지금 탭의 단추
    // 탭을 고른다. id를 주면 읽은 뒤에 그 할 일이나 메모로 간다.
    turn(name, id = '') {
      tab = name
      aim = id
      aimed = Boolean(id)
      if (id) find.value = ''
      shown = FEW
    },
    show: id => open('duties', id),
    // 새로 적는 칸으로 간다. 찾기에서 골라 왔으면 고른 것에 둔다.
    focus: () => aimed || {duties: $('duty'), memos: $('memo'), charge: $('charge')}[tab].focus({preventScroll: true}),
    drafts: () => ({
      duty: $('duty').value,
      due: $('due').value,
      loose: loose ? 'loose' : '',
      repeat: $('repeat').value,
      alarm: $('alarm').value,
      memo: $('memo').value,
      charge: revise && revise.text !== revise.was ? [revise.at, revise.was, revise.text] : undefined,
      charged: draft,
      edit: edit?.changed() ? [edit.kind, edit.id, edit.was, edit.values()] : left
    }),
    restore(kept) {
      if (!$('duty').value) loose = Boolean(kept.loose)
      $('duty').value ||= kept.duty || ''
      for (const id of ['due', 'repeat', 'alarm']) $(id).value ||= kept[id] || ''
      $('due').dispatchEvent(new Event('change', {bubbles: true})) // 날짜가 있는 모양으로 바뀐다(datepicker.mjs)
      showUntil()
      $('memo').value ||= kept.memo || ''
      if (Array.isArray(kept.charge)) {
        const [at, was, text] = kept.charge
        revise ??= {at, was, text}
        draft ??= kept.charged
      } else draft ??= [kept.charged, kept.charge].filter(Boolean).join('\n\n') || undefined // 앞 버전은 고치던 글을 통째로 적어 두었다
      left = kept.edit
    },
    // Ctrl+K에서 찾은 것
    found: hit => [
      ...now.duties
        .filter(d => hit(d.text))
        .map(d => ({text: d.text, about: d.done ? '끝낸 할 일' : '할 일', go: () => open('duties', d.id)})),
      ...now.memos
        .filter(m => hit(m.text))
        .map(m => ({text: m.text.split('\n')[0], about: '메모', go: () => open('memos', m.id)}))
    ]
  }
}

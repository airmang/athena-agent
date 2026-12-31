// 세특 초안과 채점표를 하나씩 확인하기
import {ui} from './state.mjs'
import {$, el} from './dom.mjs'
import {work, notice, call, quiet} from './base.mjs'
import {selector} from './draft.mjs'
import {talkTab, drawTalkTabs} from './draw.mjs'
import {numberBox} from './asks.mjs'
import {drawSummary, unveil, reveal} from './verify.mjs'
import {single} from './compare.mjs'

// 한 명씩 보는 칸을 폈는지와 보고 있는 학생(세특은 줄 번호 at, 채점표는 줄 row). 새 버전이 되어도 보던 학생을
// 잇는다.
export let card = {key: '', on: false, at: 0}
// 넓은 칸을 펴면 견주기는 접는다
const unpair = () => {
  if (card.on && ui.versus) {
    ui.versus = false
    $('versus').setAttribute('aria-pressed', false)
    single()
  }
}
export const sureBusy = new Set() // 확인을 적는 중인 학생의 자리. 목록과 카드의 단추를 함께 막는다
export function setukBox(now) {
  const {name, rows, title, n: version} = ui.setuk
  const drafts = rows.filter(r => r['세특'])
  const none = rows.length - drafts.length
  const bare = drafts.filter(r => r.noEvidence).length
  const box = el('div', '', {className: 'ask'})
  const list = el('ol', '', {className: 'numbers students'})
  const acts = el('div', '', {className: 'row'})
  const head = el('h2')
  const save = el('button', '확인한 학생만 엑셀로 내보내기', {
    type: 'button',
    className: 'save',
    onclick: () =>
      quiet(
        call('saveSure', {id: now.id, name, n: version}).then(done => {
          if (done) notice(`${done.count}명을 내보냈습니다. ${done.folder}`)
        })
      )
  })
  const neis = el('button', '나이스 양식에 채우기', {
    type: 'button',
    title: '나이스에서 엑셀로 받은 양식을 고르면 확인한 학생의 칸을 채워 새 파일로 저장합니다',
    onclick: () =>
      quiet(
        call('fillNeis', {id: now.id, name, n: version}).then(done => {
          if (done) notice(`나이스 양식에 ${done.count}명을 채웠습니다. ${done.folder}`)
        })
      )
  })
  // 근거가 빈 초안은 확인할 수 없고, 확인한 수에도 넣지 않는다
  const done = drafts.filter(r => r.sure && !r.noEvidence).length
  head.textContent = `초안 ${drafts.length}명 가운데 ${done}명 확인${none ? `, 초안 없음 ${none}명` : ''}${bare ? `, 근거 보완 필요 ${bare}명` : ''}`
  save.disabled = neis.disabled = !done
  const seat = r => [now.id, name, r.spot].join('/')
  const check = (r, back) =>
    el('button', r.sure && !r.noEvidence ? '확인함' : '확인', {
      type: 'button',
      ariaLabel: `${[r['학번'], r['이름']].filter(Boolean).join(' ')} ${r.sure && !r.noEvidence ? '확인함' : '확인'}`,
      ariaPressed: Boolean(r.sure && !r.noEvidence),
      disabled: Boolean(r.noEvidence) || sureBusy.has(seat(r)),
      title: r.noEvidence ? '근거를 채운 뒤에 확인할 수 있습니다' : '',
      onclick: () => {
        const key = seat(r)
        const want = !r.sure
        if (sureBusy.has(key)) return
        sureBusy.add(key)
        drawSummary(work())
        quiet(
          call('sure', {id: now.id, name, row: r, on: want})
            .then(() => {
              r.sure = want
            })
            .finally(() => {
              sureBusy.delete(key)
              drawSummary(work())
              back()?.focus({preventScroll: true})
            })
        )
      }
    })
  const key = `${now.id}/${name}`
  if (card.key !== key) card = {key, on: false, at: 0}
  card.at = Math.max(0, Math.min(card.at, rows.length - 1))
  const again = (...marks) => {
    drawSummary(work())
    marks
      .map(mark => $('setukview').querySelector(mark) || $('summary').querySelector(mark))
      .find(node => node && !node.disabled)
      ?.focus({preventScroll: true})
  }
  const one = el('button', card.on ? '원본 표로 돌아가기' : '한 명씩 나란히 보기', {
    type: 'button',
    className: 'one',
    ariaExpanded: String(card.on),
    onclick: () => {
      card.on = !card.on
      unpair()
      if (card.on) unveil()
      again('.one')
    }
  })
  acts.append(neis, save, one)
  drawSetukView(now, rows, check, again)
  list.append(
    ...rows.map((r, at) => {
      const item = el('li')
      const what = el('button', '', {
        type: 'button',
        className: 'number',
        onclick: () => {
          if (card.on) {
            card.at = at
            again(`.students li:nth-child(${at + 1}) .number`)
          }
          const place = $('page').contentDocument?.querySelector(selector(r.spot))
          if (place) reveal(place)
        }
      })
      what.append(
        el('b', [r['학번'], r['이름']].filter(Boolean).join(' ')),
        el('span', `${rows.some(o => o.area !== r.area) ? `${r.area} · ` : ''}${r['근거 수준']} ${r.bytes}바이트`)
      )
      item.classList.toggle('bare', Boolean(r.noEvidence))
      item.append(
        what,
        ...(r.noEvidence ? [el('small', '근거 보완 필요', {className: 'badge'})] : []),
        ...[...r.issues, r['검토할 점']].filter(Boolean).map(t => el('p', t)),
        ...(r['세특'] ? [check(r, () => $('summary').querySelectorAll('.students li')[at]?.lastChild)] : [])
      )
      return item
    })
  )
  box.append(
    head,
    el('p', title),
    el(
      'p',
      '근거와 견주어 사실인지, 부풀린 곳은 없는지 확인해 주세요. 기재요령에 따라 AI 초안을 나이스에 그대로 넣을 수는 없습니다.'
    ),
    acts,
    list
  )
  return box
}
// 학생별로 확인하고 내보내는 자리로 간다. 이런 초안은 "저장"이 되지 않는데, 이 자리는 답 아래에 있어 안 보일
// 때가 많다.
export function toStudents({id, name}) {
  if (ui.current !== id || ui.doc !== name || ui.setuk?.id !== id || ui.setuk.name !== name) return
  talkTab.set(id, 'check')
  drawTalkTabs(work())
  const box = $('summary').querySelector('.students')?.closest('.ask')
  const next = box && [...box.querySelectorAll('.save, .one')].find(b => !b.disabled)
  // 낮은 창에서는 까닭을 적은 알림에 밀려 칸이 단추 하나만큼 낮아진다
  next?.focus()
  ;(next || box)?.scrollIntoView({block: 'center'})
}
const few = who => who.slice(0, 3).join(', ') + (who.length > 3 ? ` 외 ${who.length - 3}명` : '')
// 학생 한 명의 근거 원문과 세특 초안을 오른쪽 넓은 교정지(#setukview)에 2단 나란히 놓는다.
export function drawSetukView(now, rows, check, again) {
  const view = $('setukview')
  const on = Boolean(now && rows?.length && card.on)
  view.hidden = !on
  document.body.classList.toggle('setuk-open', on)
  if (!on) return view.replaceChildren()
  const r = rows[card.at]
  const same = r.same || []
  // 같은 표현은 가장 긴 것 하나만 적은 점검 글 대신 모두 누구와 같은지 적는다
  const found = [
    ...(r.issues || []).filter(t => !same.length || !t.startsWith('다른 학생과 같은 표현')),
    r['검토할 점'],
    ...same.map(o => `${few(o.who)} 학생과 같은 표현: ${o.text}`)
  ].filter(Boolean)
  const move = (label, name, step, other) =>
    el('button', label, {
      type: 'button',
      className: name,
      disabled: !rows[card.at + step],
      onclick: () => {
        card.at += step
        again('.' + name, '.' + other)
      }
    })
  const wrap = el('div', '', {className: 'setuk-card'})
  const top = el('div', '', {className: 'setuk-top'})
  const who = el('div', '', {className: 'setuk-who'})
  who.append(el('h3', [r['학번'], r['이름']].filter(Boolean).join(' ')), el('span', `${card.at + 1} / ${rows.length}`))
  const nav = el('div', '', {className: 'setuk-nav'})
  nav.append(
    move('이전 학생', 'prev', -1, 'next'),
    move('다음 학생', 'next', 1, 'prev'),
    el('button', '원본 표', {
      type: 'button',
      onclick: () => {
        card.on = false
        drawSummary(work())
      }
    }),
    ...(r['세특'] ? [check(r, () => $('setukview').querySelector('[aria-pressed]'))] : [])
  )
  top.append(who, nav)
  const proof = el('div', '', {className: 'setuk-proof'})
  const ev = el('section', '', {className: 'setuk-ev'})
  ev.append(
    el('h4', '근거 원문'),
    r['근거']?.trim()
      ? el('p', r['근거'])
      : el('p', '근거가 비어 있습니다. 근거를 채운 뒤 확인할 수 있습니다.', {className: 'none'}),
    ...(r['근거 수준'] ? [el('small', `근거 수준: ${r['근거 수준']}`)] : [])
  )
  const sheet = el('section', '', {className: 'setuk-sheet'})
  const meta = el('div', '', {className: 'setuk-meta'})
  meta.append(
    el('h4', `${r.area || '세특'} 초안`),
    el('span', `${r.bytes} / ${r.limit || 1500}바이트 · ${r.year || 2026}학년도 기재요령`)
  )
  const notes = el('div', '', {className: 'setuk-note'})
  notes.append(
    el('h4', '점검 결과'),
    ...(found.length
      ? found.map(t => el('p', t, {className: 'issue'}))
      : [el('p', '걸린 항목이 없습니다.', {className: 'ok'})])
  )
  const draft = el('p', '', {className: 'setuk-draft'})
  // parts: 다른 학생과 같은 곳을 나눈 초안. 그 자리에 밑줄을 친다
  draft.append(
    ...(r.parts?.map(([text, on]) => (on ? el('mark', text) : text)) || [r['세특'] || '초안이 아직 없습니다.'])
  )
  sheet.append(meta, draft, notes)
  proof.append(ev, sheet)
  wrap.append(top, proof)
  view.replaceChildren(wrap)
}
// 채점표가 열려 있으면 정한 만큼을 보이고, 넓은 칸(#setukview)에서 한 답안씩 점수를 받는다. 점수는 교사가 하나씩만
// 정한다. 한꺼번에 정하는 단추는 두지 않는다.
// card.by: 무엇끼리 묶어 이어 볼지. card.hide: 정하기 전에는 AI의 제안을 가린다.
const seatOf = r => JSON.stringify([r['학번'], r['이름'], r['항목']]) // 새 버전에서 줄이 밀려도 같은 답안을 찾는다
const whoOf = r => [r['학번'], r['이름']].filter(Boolean).join(' ') || '이름 없음'
const BY = {항목: r => r['항목'] || '항목 없음', 학생: whoOf}
const SAME = ['답안', '배점', '채점 기준']
const inLine = rows => {
  const groups = new Map()
  for (const r of rows) groups.set(BY[card.by](r), [...(groups.get(BY[card.by](r)) || []), r])
  return groups
}
let scoring = false // 점수를 저장하는 중
// 저장하는 동안 누른 것은 넣지 않고 알린다. 그 뒤로 이어 누르던 것도 손이 멈출 때(이때)까지 듣지 않는다. 하나만
// 빠지고 나머지가 들어가면 뒤가 한 명씩 밀려 다른 학생의 점수가 된다
let deaf = 0
const hit = score => {
  const button = $('setukview').querySelector(`[data-score="${score}"]`)
  if (button) button.click()
  else if ($('setukview').querySelector('.grade-score')) say(tooMuch(card.row))
}
// 저장하는 동안의 글쇠가 적던 칸에 남았다가 사라지지 않게 초점을 옮긴다
const seal = on => {
  const view = $('setukview')
  // 꺼진 단추는 눌러도 알 수 없어, 저장하는 동안에는 켜 두고 누르면 알린다
  for (const button of view.querySelectorAll('.setuk-nav [data-end]')) button.disabled = !on
  if (on && view.contains(document.activeElement)) view.querySelector('.grade-card').focus({preventScroll: true})
}
const LAPSED = '점수를 저장하는 동안 이어 누른 것은 넣지 않았습니다.'
const lost = new Set() // 저장하지 못한 채 남은 점수
const tellLost = (why, none) => {
  const names = [...lost]
  if (!names.length) return notice(none)
  const more = names.length > 5 ? ` 외 ${names.length - 5}개` : ''
  notice(`저장하지 못한 점수가 있습니다: ${names.slice(0, 5).join(', ')}${more}. ${why}`.trim(), true)
}
// 다른 것을 알릴 때도 저장하지 못한 점수를 함께 적어 덮지 않는다
const say = text => (lost.size ? tellLost(text) : notice(text))
// 지금 넓은 칸에 그려 둔 것. 다른 소식으로 다시 그릴 때 적던 숫자와 초점을 잃지 않게, 그대로면 두고 바뀌었을 때만 새로
// 그린다
let carded = []
export function gradeBox(now) {
  const {name, rows, rubric, issues, n: version} = ui.setuk
  const box = el('div', '', {className: 'ask'})
  const list = el('ol', '', {className: 'numbers students'})
  const key = `${now.id}/${name}`
  if (card.key !== key) {
    card = {key, on: false, row: null, by: '항목', hide: card.hide}
    lost.clear()
  }
  if (card.row && !rows.includes(card.row)) card.row = rows.find(r => seatOf(r) === seatOf(card.row))
  // 보던 답안이 없어졌으면 접는다. 다른 학생을 대신 보이면 그 학생에게 점수를 매기게 된다
  if (!card.row) card.on = false
  const groups = inLine(rows)
  const shown = () =>
    ui.setuk?.id === now.id && ui.setuk.name === name && ui.setuk.rubric && card.key === key ? ui.setuk.rows : null
  const line = [...groups.values()].flat()
  const r = card.row || line[0]
  const here = r ? groups.get(BY[card.by](r)) : []
  const open = r => r.score === undefined && !r.blocked
  const left = rows.filter(open).length
  const done = rows.filter(r => r.score !== undefined).length
  const stale = rows.filter(r => r.was !== undefined).length
  const redraw = (mark = '.grade-card') => {
    drawSummary(work())
    ;($('setukview').querySelector(mark) || $('summary').querySelector('.one'))?.focus({preventScroll: true})
    $('summary').querySelector('.students [aria-current=true]')?.scrollIntoView({block: 'nearest'})
  }
  const go = (r, mark) => {
    card.row = r
    card.on = true
    unpair()
    unveil()
    redraw(mark)
  }
  // 저장이 끝나야 다음 답안으로 간다. 저장하지 못해도 넘어가 뒤가 밀리지 않게 하고, 누구의 것인지 알린다.
  const put = (r, score, off = false) => {
    if (scoring) return
    if (!off && !(score >= 0 && score <= r['배점'])) return say(tooMuch(r))
    scoring = true
    seal(true)
    const label = `${whoOf(r)} ${r['항목']}`
    call('score', {id: now.id, name, row: r, score, off})
      .then(
        () => {
          // 저장하는 사이 새 버전이 왔으면 같은 답안에 잇는다. 답안이나 기준이 바뀌었으면 새로 연 것을 따른다.
          const seen = shown() || []
          const same = seen.includes(r)
            ? r
            : seen.find(o => !o.blocked && seatOf(o) === seatOf(r) && SAME.every(k => o[k] === r[k]))
          if (same) Object.assign(same, {score: off ? undefined : score, was: undefined})
          if (lost.delete(label)) tellLost('', `${label}의 점수를 저장했습니다.`)
        },
        error => {
          lost.add(label)
          tellLost(error.message)
        }
      )
      .finally(() => {
        scoring = false
        seal(false)
        const lapsed = deaf === Infinity
        if (lapsed) deaf = performance.now() + 700
        if (!shown() || !card.on) return void (lapsed && say(LAPSED))
        if (!off && seatOf(card.row || r) === seatOf(r)) {
          const list = [...inLine(shown()).values()].flat()
          const at = list.findIndex(o => seatOf(o) === seatOf(r))
          const next = [...list.slice(at + 1), ...list.slice(0, Math.max(at, 0))].find(open)
          if (!next && !lost.size) notice('정할 수 있는 점수를 모두 정했습니다.')
          if (next && !card.hide) card.row = next // 제안을 가렸으면 견주어 보고 넘어가게 그 자리에 둔다
        }
        redraw(card.hide && !off ? '.next:enabled' : undefined)
        if (lapsed) say(`${LAPSED} 지금 보이는 ${whoOf(card.row || r)} ${(card.row || r)['항목']}부터 정해 주세요.`)
      })
  }
  const pick = el('select', '', {
    ariaLabel: `${card.by} 고르기`,
    onchange: () => go(groups.get(pick.value).find(open) || groups.get(pick.value)[0])
  })
  pick.append(
    ...[...groups].map(([label, mine]) =>
      el('option', `${label} · ${mine.filter(r => r.score !== undefined).length}/${mine.length}`, {
        value: label,
        selected: mine === here
      })
    )
  )
  const save = el('button', '정한 점수만 엑셀로 내보내기', {
    type: 'button',
    className: 'save',
    disabled: !done,
    onclick: () =>
      quiet(
        call('saveSure', {id: now.id, name, n: version}).then(done => {
          if (done) notice(`정한 점수 ${done.count}개를 내보냈습니다. ${done.folder}`)
        })
      )
  })
  const one = el('button', card.on ? '원본 표로 돌아가기' : '점수 매기기', {
    type: 'button',
    className: 'one',
    ariaExpanded: String(card.on),
    disabled: !rows.length,
    onclick: () => (card.on ? ((card.on = false), redraw()) : go(open(r) ? r : line.find(open) || r))
  })
  const acts = el('div', '', {className: 'row'})
  acts.append(one, save)
  list.append(
    ...here.map(o => {
      const item = el('li')
      const what = el('button', '', {
        type: 'button',
        className: 'number',
        ariaCurrent: String(card.on && o === r),
        onclick: () => go(o)
      })
      what.append(
        el('b', card.by === '항목' ? whoOf(o) : o['항목']),
        el(
          'span',
          o.score !== undefined
            ? `${o.score}점`
            : o.blocked
              ? '정할 수 없음'
              : o.was !== undefined
                ? '다시 볼 것'
                : '아직',
          {className: o.score !== undefined ? 'done' : ''}
        )
      )
      item.append(what)
      return item
    })
  )
  box.append(
    el(
      'h2',
      `${new Set(rows.map(whoOf)).size}명 × ${rubric.length}항목 가운데 ${done}개 정함${stale ? `, 다시 볼 것 ${stale}개` : ''}`
    ),
    el('p', '채점표의 점수는 AI의 제안입니다. 점수는 선생님이 정하고, 정한 것만 내보냅니다.'),
    ...[
      ...issues.slice(0, 3),
      ...(issues.length > 3 ? [`그 밖에 볼 곳이 ${issues.length - 3}군데 더 있습니다.`] : [])
    ].map(t => el('p', t, {className: 'left'})),
    acts,
    pick,
    list
  )
  drawGradeView(r, {line, here, left, redraw, go, put})
  return box
}
const tooMuch = r => `${whoOf(r)} ${r['항목']}의 점수는 0점에서 ${r['배점']}점까지입니다.`
// 답안 칸. 왼쪽에 놓인다.
function answerPart(r) {
  const part = el('section', '', {className: 'setuk-ev'})
  part.append(
    el('h4', '답안'),
    r['답안'] ? el('p', r['답안']) : el('p', '빈 답안입니다.', {className: 'none'}),
    ...(r.astray ? [el('div', '답안이 넣은 자료의 글과 다릅니다. 잘못 옮겼는지 봐 주세요.', {className: 'again'})] : [])
  )
  return part
}
// 점수 칸. 배점이 10 이하의 정수면 단추로 누르고, 그 밖의 점수(0.5점 같은 것)는 숫자로 적는다.
function scorePart(r, put) {
  const part = el('div', '', {className: 'grade-score', role: 'group', ariaLabel: '점수 정하기'})
  const max = r['배점']
  const whole = Number.isInteger(max) && max <= 10
  const field = el('input', '', {
    inputMode: 'decimal',
    autocomplete: 'off',
    ariaLabel: `점수 적기(${max}점까지)`,
    placeholder: whole ? '그 밖의 점수' : `0~${max}`,
    value: r.score === undefined || (whole && Number.isInteger(r.score)) ? '' : r.score
  })
  const form = el('form', '', {
    noValidate: true,
    onsubmit: event => {
      event.preventDefault()
      if (field.value !== '') put(r, Number(field.value))
    }
  })
  form.append(field, el('button', '정하기'))
  part.append(
    ...(whole
      ? Array.from({length: max + 1}, (_, n) => {
          const button = el('button', n, {
            type: 'button',
            ariaPressed: String(r.score === n),
            ariaLabel: `${n}점`,
            onclick: () => put(r, n)
          })
          button.dataset.score = n
          return button
        })
      : []),
    form
  )
  return part
}
function drawGradeView(r, {line, here, left, redraw, go, put}) {
  const view = $('setukview')
  const on = Boolean(r && card.on)
  view.hidden = !on
  document.body.classList.toggle('setuk-open', on)
  if (!on) return ((carded = []), view.replaceChildren())
  const now = [ui.setuk.rows, JSON.stringify([r, card])]
  const foot = left
    ? `남은 답안 ${left}개. ${r.score !== undefined ? '이 답안의 점수는 단추로만 바꿉니다. 좌우 화살표로 넘깁니다.' : `${r['배점'] < 10 && Number.isInteger(r['배점']) ? '숫자를 누르면' : '숫자를 적고 Enter를 누르면'} 정해지고, 좌우 화살표로 넘깁니다.`}`
    : '정할 수 있는 점수를 모두 정했습니다.'
  // 다른 답안의 저장이 안 되어 남은 수만 바뀐 것이면 적던 숫자를 두고 그 글만 고친다
  if (view.querySelector('.grade-card') && now.every((v, k) => v === carded[k]))
    return void (view.querySelector('.grade-foot').textContent = foot)
  // 새 버전이 와도 같은 답안이면 적던 점수를 옮긴다
  const old =
    carded[0] &&
    carded[0] !== ui.setuk.rows &&
    view.dataset.seat === seatOf(r) &&
    view.querySelector('.grade-score input')
  const typing = old && document.activeElement === old
  view.dataset.seat = seatOf(r)
  carded = now
  const at = line.indexOf(r)
  const hidden = card.hide && r.score === undefined
  const wrap = el('div', '', {className: 'setuk-card grade-card', tabIndex: -1, ariaLabel: `${whoOf(r)}, ${r['항목']}`})
  const top = el('div', '', {className: 'setuk-top'})
  const who = el('div', '', {className: 'setuk-who'})
  const nav = el('div', '', {className: 'setuk-nav'})
  const proof = el('div', '', {className: 'setuk-proof'})
  const move = (label, name, to, title) => {
    const button = el('button', label, {
      type: 'button',
      className: name,
      title,
      disabled: !to,
      onclick: () => go(to)
    })
    if (!to) button.dataset.end = ''
    return button
  }
  who.append(el('h3', whoOf(r)), el('span', `${r['항목']} · ${here.indexOf(r) + 1} / ${here.length}`))
  nav.append(
    move('이전', 'prev', line[at - 1], '왼쪽 화살표'),
    move('다음', 'next', line[at + 1], '오른쪽 화살표'),
    el('button', '제안 가리고 매기기', {
      type: 'button',
      className: 'hide',
      ariaPressed: String(Boolean(card.hide)),
      title: '점수를 정한 뒤에 그 답안의 제안을 보여 줍니다',
      onclick: () => {
        card.hide = !card.hide
        redraw('.hide')
      }
    }),
    el('button', card.by === '항목' ? '학생별로 보기' : '항목별로 보기', {
      type: 'button',
      className: 'turn',
      onclick: () => {
        card.by = card.by === '항목' ? '학생' : '항목'
        redraw('.turn')
      }
    }),
    el('button', '원본 표', {
      type: 'button',
      onclick: () => {
        card.on = false
        redraw()
      }
    })
  )
  top.append(who, nav)
  const sheet = el('section', '', {className: 'setuk-sheet'})
  const meta = el('div', '', {className: 'setuk-meta'})
  const notes = el('div', '', {className: 'setuk-note'})
  const found = [...r.issues, r['검토할 점']].filter(Boolean)
  meta.append(el('h4', '채점 기준'), ...(r['배점'] ? [el('span', `배점 ${r['배점']}점`)] : []))
  notes.append(
    ...(hidden
      ? [el('h4', 'AI의 제안'), el('p', '가렸습니다. 점수를 정하면 보입니다.', {className: 'ok'})]
      : [
          el('h4', `AI의 제안${r['제안 점수'] ? ` · ${r['제안 점수']}점` : ''}`),
          el('p', r['근거'] || (r['제안 점수'] ? '근거를 적지 않았습니다.' : '아직 제안하지 않았습니다.')),
          ...found.map(t => el('p', t, {className: 'issue'}))
        ])
  )
  sheet.append(
    meta,
    el('p', r['채점 기준'] || '적힌 기준이 없습니다.', {className: 'grade-rule'}),
    ...(r.was !== undefined
      ? [el('p', `다시 볼 것 · 지난 점수 ${r.was}점. 정한 뒤에 답안이나 기준이 바뀌었습니다.`, {className: 'again'})]
      : []),
    ...(r.blocked ? [el('p', r.blocked, {className: 'again'})] : [scorePart(r, put)]),
    ...(r.score !== undefined
      ? [
          el('button', `정한 점수 ${r.score}점 지우기`, {
            type: 'button',
            className: 'undo',
            onclick: () => put(r, 0, true)
          })
        ]
      : []),
    notes
  )
  proof.append(answerPart(r), sheet)
  wrap.append(top, proof, el('p', foot, {className: 'grade-foot'}))
  // 새 버전이 와서 다시 그려도 초점을 칸에 둔다. 잃으면 이어 누른 숫자가 채점이 되지 않는다
  const inside = view.contains(document.activeElement)
  view.replaceChildren(wrap)
  if (inside) wrap.focus({preventScroll: true})
  const field = old && view.querySelector('.grade-score input')
  if (field) {
    field.value = old.value
    if (typing) field.focus({preventScroll: true})
  }
}
// 교사가 말로 정한 점수. AI가 올려 두었을 뿐이라 눌러야 정해진다.
export const askedBox = now =>
  Object.entries(now.asked || {})
    .filter(([, list]) => list.length)
    .map(([name, list]) => {
      const box = el('div', '', {className: 'ask'})
      const row = el('div', '', {className: 'row'})
      const button = (label, no) =>
        el('button', label, {
          type: 'button',
          onclick: () =>
            quiet(
              call('scoreAsked', {id: now.id, name, no, seen: list}).then(async ({done, left}) => {
                if (left.length)
                  notice(
                    `점수 ${done}개를 정했습니다. 답안이나 기준이 그새 바뀌어 정하지 않은 것: ${left.join(', ')}`,
                    true
                  )
                else if (!no) notice(`점수 ${done}개를 정했습니다.`)
                const seen = ui.setuk
                const {grade} =
                  seen?.rubric && seen.id === now.id && seen.name === name
                    ? await call('view', {id: now.id, name, version: seen.n})
                    : {}
                if (grade && ui.setuk === seen) {
                  ui.setuk = {...seen, ...grade}
                  drawSummary(work())
                }
              })
            )
        })
      row.append(button('이대로 정하기', false), button('버리기', true))
      box.append(
        el('h2', `말씀하신 점수 ${list.length}개`),
        el('p', `"${name}"에 적을 점수입니다. 아직 정해지지 않았으니 맞는지 보고 눌러 주세요.`),
        numberBox(
          list.map(a => ({
            what: `${whoOf(a)} · ${a['항목']}${a.same ? ' · AI 제안과 같음' : ''}`,
            before: a.was === undefined ? '' : `${a.was}점`,
            after: `${a.score}점`
          }))
        ),
        row
      )
      return box
    })

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  // 넓은 칸이 펴져 있고 글을 쓰는 중이 아니면 숫자로 점수를, 좌우 화살표로 앞뒤 답안을 누른다. 배점이 한 자리가 아니면
  // 숫자는 칸에 적히고 Enter로 정한다.
  // 이미 정한 답안은 잘못 누른 숫자로 바뀌지 않게 단추로만 바꾼다. 경계 손잡이처럼 화살표를 이미 쓴
  // 곳(defaultPrevented)의 글쇠는 듣지 않는다.
  const inside = node => node.closest?.('#setukview') || node.closest?.('.ask')?.querySelector('.students')
  // 저장하는 동안에는 마우스로 누른 것도 같다. 끝난 뒤에 누르면 다시 바로 듣는다
  const point = event => {
    if (!scoring) {
      if (event.type === 'pointerdown') deaf = 0
      return
    }
    if (!inside(event.target) || !event.target.closest('button, input, select')) return
    event.preventDefault()
    event.stopPropagation()
    deaf = Infinity
  }
  for (const type of ['pointerdown', 'mousedown', 'click']) document.addEventListener(type, point, true)
  document.addEventListener('keydown', event => {
    const view = $('setukview')
    const own = inside(event.target) || event.target === document.body
    if (
      !view.querySelector('.grade-card') ||
      !view.checkVisibility() ||
      event.defaultPrevented ||
      event.isComposing ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      (event.target.closest?.('input, textarea, select') && !(scoring && own)) ||
      document.querySelector('dialog[open], [popover]:not([popover=manual]):popover-open') // 풍선 도움말(manual)은 막지 않는다
    )
      return
    const {key, repeat} = event
    const arrow = {ArrowLeft: '.prev', ArrowRight: '.next'}[key]
    const field = view.querySelector('.grade-score input')
    if (scoring || deaf > performance.now()) {
      if (!(own ? /^([\d. ]|Enter|Backspace|Delete|Tab|Home|End|Arrow.+)$/ : /^(\d|Arrow(Left|Right))$/).test(key))
        return
      if (scoring) deaf = Infinity
      else deaf = performance.now() + 700
    } else if (arrow) view.querySelector(arrow).click()
    else if (!/^\d$/.test(key) || !field || repeat || view.querySelector('.undo')) return
    else if (card.row['배점'] < 10 && view.querySelector('[data-score]')) hit(key)
    else {
      field.value = key
      field.focus()
    }
    event.preventDefault()
  })
}

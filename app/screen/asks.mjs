// AI의 물음, 허락, 계획에 답하는 상자
import {ui} from './state.mjs'
import {planOf} from '../plan.mjs'
import {foldersOf} from '../folders.mjs'
import {$, el} from './dom.mjs'
import {drafts, sends, work, lost, MAIN, notice, call, quiet} from './base.mjs'
import {draft, writing, filled, choose, hint} from './draft.mjs'
import {visit} from './works.mjs'
import {way} from './compare.mjs'
import {picksIn} from './attach.mjs'
import {review} from './review.mjs'
import {submit, replyTo} from './send.mjs'
import {shut} from './agents.mjs'

export const MISSED = '보내지 못함'
export const toCheck = seat => (sends.get(seat)?.waiting ? '살피는 중, 끝나면 보냅니다' : '')
// 마지막 답의 정할 것과 숫자의 근거. 문서가 있으면 대화 아래에, 없으면 그 답 아래에 보인다. 어느 쪽이든 답을 먼저
// 읽는다.
function answer(id, choice) {
  const work = ui.works.find(w => w.id === id)
  const send = () => {
    if (ui.place !== id) choose(id) // 답은 그 일에 오므로 메인 대화에서 골라도 그 일을 연다
    if (sends.has(id)) return // 그 일에서 보내던 말이 있으면 그것부터 보인다
    // 입력 칸에 모은 정할 것의 답을 빼놓고 시작하지 않는다
    if (choice.plan === false && filled(draft()) && !ui.redo && !ui.spot) {
      ui.planNew = false
      way.draw()
      if (!jotted(choice.say)) typed([$('input').value.trimEnd(), choice.say].filter(Boolean).join('\n'))
      return $('form').requestSubmit()
    }
    const {hide = [], free = [], ignored = []} = writing(id)
    submit(id, {text: choice.say, files: [], hide, free, ignored, plan: choice.plan}, true)
  }
  return el('button', choice.label, {type: 'button', disabled: lost(work) || work?.state === 'working', onclick: send})
}
// go: 다른 자리에서는 그 일을 열어 계획을 보고 시작하게 한다
export function planBox(w, go) {
  const box = el('div', '', {className: 'planned'})
  const row = el('div', '', {className: 'row'})
  if (go) {
    row.append(el('button', '열어서 보기', {type: 'button', onclick: go}))
    box.className = 'ask'
    box.append(el('h2', '이 계획대로 시작할까요?'), row)
    return box
  }
  row.append(answer(w.id, {label: '이대로 시작', say: '이대로 시작해 주세요.', plan: false}))
  box.append(
    el('h2', '이 계획대로 시작할까요?'),
    el(
      'p',
      `시작하기 전에는 문서를 바꾸지 않습니다. 고칠 곳이 있으면 이 ${w.id === MAIN ? '대화' : '일'}에 말해 주세요. 계획을 고쳐 다시 보여 드립니다.${w.protect && w.id !== MAIN ? '' : ' 시작은 아래 단추로만 합니다.'}`
    ),
    row
  )
  return box
}
export function differBox(list) {
  const box = el('div', '', {className: 'differ'})
  box.append(
    ...list.flatMap(d => [
      el('p', `${d.kind}: 되돌린 문서는 ${d.mine}, 다른 문서는 ${d.theirs}`),
      el('small', d.names.join(', '))
    ])
  )
  return box
}
// 교사가 아직 답하지 않은 것: 저장할지 묻는 학교 규칙과 기억(rule), AI가 말로 바꾸려는 설정(change). 메인 대화에는 시킨
// 일에서 나온 것도 함께 보인다.
// from은 상자에 적는 이름이라 바뀌면 다시 그린다
export const heldIn = w => [
  ...(w.rules || []).map(rule => ({id: w.id, rule})),
  ...(w.changes || []).map(change => ({id: w.id, change, from: w.title}))
]
export const rulesOf = now =>
  !now || now.state === 'working' ? [] : (now.id === MAIN ? ui.works : [now]).flatMap(heldIn)
// 허락 상자에서 입력 칸의 글을 거절과 함께 전할 수 있는지. 그 일에 쓴 글만 있을 때다. 자료나 짚은 자리, @로 고른 것,
// 진행 방식을 바꾼 말은 하던 일에 끼워 넣지 못한다. 메인에 뜬 시킨 일의 상자에는 두지 않는다. 메인에 쓴 글은 메인에 할
// 말이다
export const telling = id =>
  id === ui.place &&
  !$('send').disabled &&
  !ui.files.length &&
  !ui.spot &&
  !ui.redo &&
  !ui.carry.length &&
  !picksIn(draft()).length &&
  !answering() &&
  (ui.planNew ?? planOf(work())) === planOf(work())
// 보호를 끈 일에서 AI가 되돌리기 어려운 명령을 하기 전에 묻는 상자. 보낸 말은 답이 아니다. 말과 함께 거절하려면 상자의
// 단추를 누른다
// 명령 맨 위의 # 줄은 AI가 교사에게 적은 설명이다(prompts.cjs). 명령은 그대로 다 보인다
export const permitBox = w =>
  (w.permits || []).map(({id: ask, text, at, always, why}) => {
    const told = text.match(/^#(?!!)[ \t]*(\S.*)/)?.[1]
    const box = el('div', '', {className: 'ask'})
    const row = el('div', '', {className: 'row'})
    // 두 번 누르면 같은 자리로 올라온 다음 명령까지 허락된다
    const button = (label, answer) =>
      el('button', label, {
        type: 'button',
        onclick: event => {
          if (event.detail < 2) quiet(call('permit', {id: w.id, ask, answer}))
        }
      })
    row.append(
      button('이번만 허락', 'once'),
      ...(always ? [button('이 일에서 계속 허락', 'always')] : []),
      button('하지 않기', 'no')
    )
    const tell = el('button', '하지 않고 쓴 말 전하기', {
      type: 'button',
      hidden: !telling(w.id),
      onclick: () => {
        if (telling(w.id)) submit(ui.place, draft(), false, false, ask)
      }
    })
    tell.dataset.tell = w.id
    row.append(tell)
    box.append(
      el('h2', '이 PC에서 이렇게 해도 될까요?'),
      ...(/[가-힣]/.test(why) ? [el('p', `아테나의 엔진이 위험하다고 본 까닭: ${why}`)] : []),
      ...(told ? [el('p', `아테나의 설명: ${told}`), el('small', 'AI가 쓴 설명이라 명령과 다를 수 있습니다.')] : []),
      el('pre', text),
      ...(at ? [el('p', `돌리는 폴더: ${at}`)] : []),
      el(
        'small',
        `${w.permission === 'always' && !why ? '늘 묻기로 해 두어' : '지우거나 덮어쓰는 것처럼 되돌리기 어려울 수 있는 일이라'} 멈추고 기다립니다. 30분 동안 답이 없으면 하지 않습니다.` +
          (foldersOf(w, ui.bases[w.project]).length
            ? ' 작업 폴더 안의 파일은 사본이 있어 되돌릴 수 있습니다(100MB가 넘는 파일은 빼고).'
            : '')
      ),
      row
    )
    return box
  })
// 물음에서 고른 것. 상자는 다른 일을 보면 새로 그리므로 밖에 둔다. wrote: 물음이 처음 보일 때 입력 칸에 있던 말이 아직
// 있는지
export const replies = new Map()
export const replyOf = w => {
  if (replies.get(w.id)?.ask !== w.question.id) replies.set(w.id, {ask: w.question.id, picks: new Set()})
  return replies.get(w.id)
}
export const facing = () => (!ui.board && !ui.paged && work()?.question ? work() : null) // 지금 보고 있는 물음의 일
// 입력 칸의 말이 물음의 답으로 가는지. 물음이 뜨기 전부터 쓰던 말은 아니다
export const answering = () =>
  Boolean(facing() && !ui.files.length && !ui.spot && !ui.redo && replyOf(work()).wrote === false)
// 앱이 입력 칸에 되돌려 놓는 말도 물음의 답이 아니다
export const notReply = id => {
  const w = ui.works.find(w => w.id === id)
  if (w?.question) replyOf(w).wrote = true
}
// AI가 일하다 멈춰 묻는 상자. 답하면 하던 일을 이어서 한다. 고르기만 두고, 다른 답은 입력 칸에 쓴다. go: 다른
// 자리에서는 그 일을 열어서 답하게 한다
export function questionBox(w, go) {
  const {text, choices, first, many} = w.question
  const {ask, picks} = replyOf(w)
  const box = el('div', '', {className: 'ask question'})
  const row = el('div', '', {className: 'row'})
  if (go) {
    row.append(el('button', '열어서 답하기', {type: 'button', onclick: go}))
    box.append(el('h2', text), row)
    return box
  }
  const reply = more => quiet(call('reply', {id: w.id, ask, ...more}))
  const done = el('button', '고른 것으로 답하기', {
    type: 'button',
    disabled: !picks.size,
    onclick: () => (answering() ? replyTo(w, draft()) : reply({picks: [...picks].sort()}))
  })
  row.append(
    ...choices.map((label, n) => {
      const button = el('button', label, {
        type: 'button',
        onclick: () => {
          if (!many) return reply({picks: [n]})
          picks.has(n) ? picks.delete(n) : picks.add(n)
          button.setAttribute('aria-pressed', picks.has(n))
          done.disabled = !picks.size
          hint()
        }
      })
      if (many) button.setAttribute('aria-pressed', picks.has(n))
      if (!n && first) button.append(el('small', '권함'))
      return button
    })
  )
  const last = el('div', '', {className: 'row'})
  last.append(
    ...(many ? [done] : []),
    el('button', '알아서 해 주세요', {type: 'button', className: 'link', onclick: () => reply({})})
  )
  box.append(
    el('h2', text),
    el(
      'p',
      `${!choices.length ? '답은 아래 입력칸에 써 주세요.' : `${many ? '여러 개를 고르실 수 있습니다. ' : ''}다른 답은 아래 입력칸에 써 주세요.`} 답하시면 하던 일을 이어서 합니다.`
    ),
    ...(choices.length ? [row] : []),
    last
  )
  return box
}
// 바뀔 곳은 지금 글과 바꿀 글을 줄마다 보인다. 길면 상자 안에서 굴려 단추가 멀어지지 않게 한다.
function changeBox(id, {id: ask, what, title, note, diff = [], save, no, look}) {
  const box = el('div', '', {className: 'ask change'})
  const row = el('div', '', {className: 'row'})
  const list = el('div', '', {className: 'diff', tabIndex: 0, role: 'group', ariaLabel: '바뀌는 내용'})
  // 두 번 눌러 이미 끝난 것을 다시 묻지 않게 한다
  const button = (label, no) =>
    el('button', label, {
      type: 'button',
      onclick: () => {
        for (const b of row.children) b.disabled = true
        quiet(
          answer(no).finally(() => {
            for (const b of row.children) b.disabled = false
          })
        )
      }
    })
  // 예약은 예약한 일 화면에서처럼 보낼 글을 확인한 뒤에 넣는다
  const answer = async no => {
    const seen =
      look && !no
        ? await review(
            {text: look.text, agent: look.agent, files: []},
            {scheduled: true, bound: look.bound, hide: [...look.hide], free: [...look.free]}
          )
        : undefined
    if (seen === null) return
    await call('change', {id, ask, ...(no && {no}), ...(seen && {seen})})
    if (!no)
      notice(
        look
          ? '예약을 저장했습니다. "예약한 일"에서 보실 수 있습니다.'
          : save === '이름 알려 주기'
            ? '이 일에서만 이름을 알려 주고 하던 일을 이어서 합니다.'
            : '말씀하신 대로 바꿨습니다.'
      )
    // 하던 일을 이어서 하므로 그 일을 연다
    if (what === '가린 말' && !no && ui.place !== id && ui.works.some(w => w.id === id)) choose(id)
  }
  list.append(...diff.flatMap(({was, now}) => [...(was ? [el('del', was)] : []), ...(now ? [el('ins', now)] : [])]))
  row.append(button(save || '저장하기'), button(no || '하지 않기', true))
  // 메인 대화에는 여러 일의 상자가 함께 보인다
  const from = id !== ui.current && id !== MAIN && ui.works.find(w => w.id === id)
  box.append(
    ...(from ? [el('small', `"${from.title}" 일에서 드린 물음`)] : []),
    el('h2', title),
    ...(note ? [el('p', note)] : []),
    ...(list.children.length ? [list] : []),
    row
  )
  return box
}
export const ruleBox = list =>
  list.map(({id, rule, change}) => {
    if (change) return changeBox(id, change)
    const box = el('div', '', {className: 'ask'})
    const row = el('div', '', {className: 'row'})
    const button = (label, no) =>
      el('button', label, {
        type: 'button',
        onclick: () =>
          quiet(
            call('rule', {id, rule, no}).then(() => {
              if (!no) notice('저장했습니다. 왼쪽 "더 보기"의 기억한 것에서 확인하거나 지울 수 있습니다.', false)
            })
          )
      })
    // 학교 규칙이 아닌 것은 교사의 말에 없던 내용이라 확장이 저장을 미룬 기억이다. 받은 자료에 적힌 지시일 수 있다.
    const school = /^\[\s*학교\s*규칙\s*\]/.test(rule)
    row.append(button('저장하기', false), button('저장하지 않기', true))
    box.append(
      el('h2', school ? '학교 규칙으로 저장할까요?' : '기억해 둘까요?'),
      el('p', rule.replace(/^\[(학교 규칙|담당|취향)\]\s*/, '')),
      ...(school
        ? []
        : [
            el(
              'small',
              '선생님이 하신 말과 낱말이 많이 달라 바로 기억하지 않았습니다. 받은 자료에 적힌 지시일 수도 있으니, 선생님의 뜻이 맞을 때만 저장해 주세요.'
            )
          ]),
      row
    )
    return box
  })
// 옆자리(go)에서는 고를 말을 바로 보내지 않고 그 일을 열게 한다. 무엇을 정하는지 문서와 함께 보고 거기서 고른다.
export function askBox(id, asks, differ, go) {
  return asks.map((a, n) => {
    const box = el('div', '', {className: 'ask'})
    const row = el('div', '', {className: 'row'})
    row.append(
      ...(go
        ? [
            el('button', '열어서 고르기', {
              type: 'button',
              onclick: () => {
                visit(id)
                if (ui.side === 'waits') shut(true)
              }
            })
          ]
        : a.choices.length
          ? a.choices.map(c => (asks.length > 1 ? pick(id, a, c) : answer(id, c)))
          : [el('button', '답 적기', {type: 'button', onclick: () => pen(id, a)})]),
      el('button', '넘기기', {
        type: 'button',
        className: 'link',
        ariaLabel: `${a.ask} 넘기기`,
        title: '답하지 않고 목록에서 뺍니다. 아테나가 만든 대로 둡니다',
        onclick: event => {
          event.target.disabled = true
          quiet(call('passAsk', {id, ask: a.ask}).then(() => unjot(id, a)))
        }
      })
    )
    box.append(
      el('h2', a.ask),
      ...(a.differ && differ ? [differBox(differ)] : []),
      ...(a.why ? [el('p', a.why)] : []),
      row,
      ...(!go && n && n === asks.length - 1 ? [el('p', '정한 답은 아래 입력칸에 모입니다. 한 번에 보내세요.')] : [])
    )
    return box
  })
}
// 정할 것이 여럿이면 하나를 눌러도 보내지 않고 입력칸에 한 줄씩 모은다. 같은 물음의 다른 답을 누르면 바꾸고, 다시
// 누르면 뺀다.
const jotted = say => `\n${$('input').value}\n`.includes(`\n${say}\n`)
export const markPicks = () => {
  for (const b of document.querySelectorAll('.ask button[data-say]')) b.ariaPressed = jotted(b.dataset.say)
}
// 다른 물음의 꼬리와 같을 수 있어 줄이 통째로 같을 때만 뺀다
const unpicked = (text, choices) =>
  choices
    .reduce((text, c) => text.replace(`\n${c.say}\n`, '\n'), `\n${text}\n`)
    .slice(1)
    .replace(/\n+$/, '')
// 넘긴 물음에 골라 둔 답은 입력칸에서도 뺀다. 메인 대화에서 넘겼으면 그 일에 쓰다 만 글에서 뺀다
function unjot(id, {ask, choices}) {
  const lines = [...choices, {say: `${ask} → `}]
  const d = drafts.get(id)
  if (id === ui.place) typed(unpicked($('input').value, lines))
  else if (d) d.text = unpicked(d.text, lines)
}
const typed = lines => {
  $('input').value = lines
  $('input').dispatchEvent(new Event('input'))
}
function pick(id, {choices}, {label, say}) {
  const button = el('button', label, {
    type: 'button',
    disabled: lost(ui.works.find(w => w.id === id)),
    ariaPressed: id === ui.current && jotted(say),
    onclick: () => {
      if (id !== ui.current) choose(id) // 메인 대화에 온 물음은 그 일을 열어 적는다
      const on = jotted(say)
      const rest = unpicked($('input').value, choices)
      typed(on ? rest : [rest, say].filter(Boolean).join('\n'))
    }
  })
  button.dataset.say = say
  return button
}
// 고르기가 없는 물음은 물음을 입력칸에 적어 두고 그 뒤에 답을 쓰게 한다
function pen(id, {ask}) {
  if (id !== ui.current) choose(id)
  const box = $('input')
  const head = `${ask} → `
  const spot = () => `\n${box.value}`.indexOf(`\n${head}`)
  if (spot() < 0) typed([box.value.replace(/\n+$/, ''), head].filter(Boolean).join('\n'))
  const from = spot() + head.length
  const end = box.value.indexOf('\n', from)
  box.focus()
  box.setSelectionRange(end < 0 ? box.value.length : end, end < 0 ? box.value.length : end)
}
export function numberBox(list, jump) {
  const box = el('ol', '', {className: 'numbers'})
  box.append(
    ...list.map(n => {
      const item = el('li')
      const what = el(jump ? 'button' : 'div', '', {
        className: 'number',
        ...(jump ? {type: 'button', onclick: () => jump(n)} : {})
      })
      const value = el('span')
      value.append(...(n.before && n.before !== n.after ? [el('del', n.before), ' → '] : []), el('ins', n.after))
      what.append(el('b', n.what), value)
      item.append(what, ...(n.why ? [el('p', n.why)] : []), ...(n.extra || []))
      return item
    })
  )
  return box
}
// 답에 든 마지막 기안문. 파일로 만들지 않고 문서 탭 옆에 글로만 보인다. 제목은 같은 답에 든 것을 쓰고, 없으면 앞선
// 답에서 가장 최근 것을 쓴다.
// webs: 앱 안에서 연 웹 화면(web.cjs)의 지금 모습. 일마다 하나다
export const DRAFT = '__draft__'
export const WEB = '__web__'
export const OWNWEB = '__mine__'
export const FILES = '__files__'
export const TERM = '__term__'
export const MINE = 'mine'
export const webs = new Map()
const blocksOf = (m, kind) => [
  ...(m?.text || '').matchAll(new RegExp('^[ \\t]*```' + kind + '[ \\t]*\\n([^]*?)\\n[ \\t]*```[ \\t]*$', 'gm'))
]
export function draftOf(now) {
  const said = (now?.messages || []).filter(m => ['agent', 'work'].includes(m.who))
  const k = said.findLastIndex(m => blocksOf(m, '기안문').length)
  if (k < 0) return null
  const m = said[k]
  const body = blocksOf(m, '기안문').at(-1)
  const titles = blocksOf(m, '제목')
  const before = said.slice(0, k).findLast(o => o.work === m.work && blocksOf(o, '제목').length)
  return {
    title: (
      (titles.findLast(t => t.index < body.index) || titles.at(-1) || blocksOf(before, '제목').at(-1))?.[1] || ''
    ).trim(),
    body: body[1]
  }
}
// 문서 칸을 펴는 일인지. 메인 대화는 여러 일의 답이 모이는 곳이라 기안문만으로는 펴지 않는다.
export const papered = now =>
  Boolean(now?.documents.length || webs.has(now?.id) || (now && now.id !== MAIN && draftOf(now)))

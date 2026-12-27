// 대화의 말을 그린다
import {ui} from './state.mjs'
import {rich, plain} from '../rich.mjs'
import {planned} from '../plan.mjs'
import {editsAt} from '../folders.mjs'
import {$, el} from './dom.mjs'
import {
  drafts,
  work,
  scrolls,
  placed,
  scroller,
  atop,
  talkBox,
  scrollTo_,
  realHeight,
  topmost,
  stand,
  settle,
  asksNow,
  aim,
  nameOf,
  down,
  workerOf,
  lost,
  MAIN,
  kept,
  when,
  day,
  notice,
  call,
  quiet,
  reload
} from './base.mjs'
import {writing, together, take, undone, choose, setSpot, hint, paste} from './draft.mjs'
import {draw, faceOf, latest, finalOf, asksOf} from './draw.mjs'
import {planBox, differBox, rulesOf, permitBox, notReply, questionBox, ruleBox, askBox, numberBox} from './asks.mjs'
import {jot} from './verify.mjs'
import {span, titled, stepBox, counted, stuck, opened} from './waits.mjs'
import {lookFor, goneTo, paintFound, showSent} from './seek.mjs'
import {folders, way, showGiven} from './compare.mjs'
import {drawFiles} from './review.mjs'
import {goOn} from './send.mjs'
import {enter} from './agents.mjs'
import {consent, sender, join} from './connect.mjs'
import {showPane} from './settings.mjs'

// 메인 대화에서 끝난 일은 맡긴 말과 결과 한 줄로 접는다. 마지막에 한 말, 하는 중이거나 끝내지 못한 일은 펼쳐 둔다.
function folded(now, items) {
  if (ui.current !== MAIN || !items.length) return items
  const groups = []
  const lastSaid = now.messages.findLastIndex(m => m.who === 'teacher')
  now.messages.forEach((m, n) => {
    if (m.who === 'teacher' || !groups.length) groups.push({list: [], items: []})
    // 늦게 온 결과는 맨 아래에 보이다가, 다음 말을 하면 맡긴 말 아래로 간다
    const group =
      (m.who === 'work' &&
        n < lastSaid &&
        groups.findLast(g => g.list.some(o => o.who === 'told' && o.work === m.work))) ||
      groups.at(-1)
    group.list.push(m)
    group.items.push(items[n])
  })
  // 결과가 아직 맨 아래에 보인다. 끼워 넣은 말은 따로 오는 결과가 없어 수로 견주지 않는다
  const late = m =>
    m.who === 'told' &&
    now.messages.findIndex((o, n) => o.who === 'work' && o.work === m.work && n > now.messages.indexOf(m)) > lastSaid
  let date = ''
  // 답한 뒤에 붙은 앱의 말(되돌렸다는 말 따위)은 그 말의 끝이 아니다. 답 없이 앱의 말로 끝났으면 멈춘 것이다.
  return groups.flatMap(({list, items}, n) => {
    const said = list[0]
    const label = day(said.at)
    const head = groups.length > 1 && label !== date ? [el('h2', label, {className: 'by day'})] : []
    date = label
    const reports = list.filter(m => m.who === 'work')
    if (said.who !== 'teacher' || n === groups.length - 1 || list.some(late) || list.some(m => m.open || stuck(m, now)))
      return [...head, ...items]
    const ends = list.filter(m =>
      m.who === 'work'
        ? reports.findLast(o => o.work === m.work) === m
        : m ===
          list.findLast(
            o =>
              o.who === 'agent' ||
              (o.who === 'app' && o.shield === undefined && (o.fail || !list.some(a => a.who === 'agent')))
          )
    )
    const bad = ends.find(m => m.fail)
    // 여기서 새로 만든 문서인지
    const docs = new Map()
    for (const m of reports)
      for (const d of m.documents) {
        const key = m.work + d.name
        docs.set(key, docs.get(key) || d.version === 1)
      }
    const made = [...docs.values()].filter(Boolean).length
    const fixed = docs.size - made
    const asks = ends.reduce((sum, m) => {
      const job = ui.works.find(w => w.id === (m.work || now.id))
      return (
        sum +
        (now.messages.findLast(o => o.who === m.who && o.work === m.work) === m && finalOf(job)?.text === m.text
          ? asksOf(job).length
          : 0)
      )
    }, 0)
    const told = [
      ...(docs.size
        ? [`문서 ${[...(made ? [`${made}개 만듦`] : []), ...(fixed ? [`${fixed}개 고침`] : [])].join(', ')}`]
        : []),
      ...(bad
        ? [el('span', bad.fail.short, {className: 'fail'})]
        : ends.some(m => m.state === 'unsent')
          ? [kept.unsent]
          : ends.some(m => m.state === 'stopped' || m.who === 'app')
            ? [kept.stopped]
            : []),
      ...(asks ? [el('em', `정할 것 ${asks}개`)] : [])
    ]
    const box = el('details', '', {className: 'past', open: opened.has(said.at)})
    const row = el('summary', '', {onclick: () => (opened.has(said.at) ? opened.delete(said.at) : opened.add(said.at))})
    const result = el('span')
    result.append(...(told.length ? told.flatMap((t, k) => (k ? [', ', t] : [t])) : ['답함']))
    row.dataset.at = said.at
    row.append(el('b', said.passed || said.text), result)
    box.append(row, ...items)
    return [...head, box]
  })
}
// 도중에 한 말, 돌린 것과 결과, 연 파일과 주소를 차례대로. 폈을 때만 읽어 오고, 하는 동안에는 펴 둔 사이 이어서 새로
// 읽는다.
const trod = new Map()
function trodRows(rows) {
  return rows.map(({said, head, code, tail, bad, on, cut}) => {
    if (cut) return el('li', `앞의 ${cut}개는 줄였습니다.`)
    if (said) return el('li', said, {className: 'said'})
    const li = el('li', head, {className: on ? 'on' : ''})
    const long = (text, name) => el('pre', text, {ariaLabel: name, tabIndex: 0})
    if (on || bad) li.append(el('small', on ? '하는 중' : '안 됨', {className: bad ? 'bad' : ''}))
    li.append(...(code ? [long(code, '돌린 것')] : []), ...(tail ? [long(tail, '결과')] : []))
    return li
  })
}
// 일하는 동안 지금까지 한 일을 펴 보는 자리. 달라진 때만 다시 그려 읽던 자리와 초점이 남는다.
function trodBox(id) {
  const key = `trod/${id}`
  const box = el('details', '', {className: 'did', open: opened.has(key)})
  const list = el('ul', '', {className: 'steps trod'})
  let drawn = ''
  let timer
  const look = async () => {
    if (!box.open || !box.isConnected) return
    const rows = await agent.do('steps', {id}).catch(() => null)
    const next = JSON.stringify(rows)
    if (rows && next !== drawn) {
      const end = ui.low
      drawn = next
      list.replaceChildren(...(rows.length ? trodRows(rows) : [el('li', '아직 없습니다.')]))
      if (end) scrollTo_(talkBox(), talkBox().scrollHeight)
    }
    clearTimeout(timer)
    timer = setTimeout(look, 1000) // 닫았다 곧 다시 펴도 고리는 하나다
  }
  box.append(el('summary', '지금까지 한 일 보기'), list)
  box.ontoggle = () => {
    if (box.open) {
      opened.add(key)
      look()
    } else opened.delete(key)
  }
  return box
}
// 답을 내기까지 AI가 한 일. 누르면 펴고, 보낸 기록에서 읽어 온다.
const did = new Map()
function didBox(id, sent, took = null) {
  // 도구를 써서 한 일이 있을 때만 보인다. 읽기 전과 한 일이 없을 때는 숨긴다
  if (!took?.sec) took = null // 시작하자마자 거절된 말에는 걸린 시간을 적지 않는다
  const key = `${id}/${sent}`
  const box = el('details', '', {className: 'did', open: opened.has(key), hidden: true})
  const list = el('ul', '', {className: 'steps'})
  const rows = el('ul', '', {className: 'steps trod', hidden: !trod.has(key)})
  rows.append(...trodRows(trod.get(key) || []))
  // 한 일이 없으면 상자를 비워 둔다(찾기에 걸리지 않게). 맨 아래를 보고 있었으면 상자가 생겨도 맨 아래에 둔다
  const fill = steps => {
    const m = $('messages')
    const low = box.isConnected && m.scrollHeight - m.scrollTop - m.clientHeight < 8
    const times = [
      ...(took?.crew || []).map(([label, n, sec]) => [`${titled(label)}${n > 1 ? ` ${n}번` : ''}`, sec]),
      ...(took?.steps || [])
    ]
    box.hidden = !steps.length && !took
    box.replaceChildren(
      ...(steps.length || took ? [el('summary', took ? `${span(took.sec)} 동안 일함` : '일한 과정'), list, rows] : [])
    )
    list.hidden = !times.length && !rows.hidden
    list.replaceChildren(
      ...times.map(([s, sec]) => {
        const li = el('li', s)
        li.append(el('small', span(sec)))
        return li
      }),
      ...(times.length ? [] : steps.map(step => el('li', step)))
    )
    if (low) m.scrollTop = m.scrollHeight
  }
  if (!did.has(key))
    did.set(
      key,
      agent
        .do('did', {id, sent})
        .then(
          steps => steps.filter((step, k) => step !== steps[k - 1]),
          () => []
        )
        .then(steps => {
          did.set(key, steps)
          return steps
        })
    )
  Array.isArray(did.get(key)) ? fill(did.get(key)) : did.get(key).then(fill)
  // 펴서 길어졌으면 다시 그릴 때 맨 아래로 데려가지 않는다
  const stay = () => {
    const m = talkBox()
    if (m.scrollHeight - m.scrollTop - m.clientHeight >= 80) ui.follow = ui.low = false
  }
  let kept = box.open // 펴 둔 채로 다시 그려도 toggle이 한 번 온다. 손으로 편 것이 아니니 따라가던 것을 멈추지 않는다
  box.ontoggle = () => {
    const byHand = !kept
    kept = false
    if (!box.open) return opened.delete(key)
    opened.add(key)
    if (byHand) stay()
    if (!trod.has(key))
      agent.do('steps', {id, sent}).then(found => {
        trod.set(key, found)
        rows.replaceChildren(...trodRows(found))
        rows.hidden = !found.length
        list.hidden = !took && found.length > 0
        if (byHand) stay()
      }, console.error)
  }
  return box
}
// 지금 그려 둔 대화의 내용과, 그 아래에 붙인 것(하는 일, 쓰고 있는 답, 줄 세운 말). 붙인 것은 {key, node}이고 key가
// 같으면 그대로 둔다
let painted = null
let tail = []
export const saying = new Map() // 일마다 AI가 지금 쓰고 있는 답. 다 쓰면 대화의 답이 대신한다
// 답 옆의 그림. 움직이지 않는 첫 칸만
const lookFace = who =>
  (who ? who.drawn : ui.looks?.rest)
    ? [el('span', '', {className: who ? `look at-${who.seat}` : 'look', ariaHidden: 'true'})]
    : []
const live = now => {
  const who = now.id === MAIN ? null : faceOf(now.agent)
  const box = el('div', '', {className: 'message agent live'})
  box.append(...lookFace(who), el('span', who?.name || '아테나', {className: 'by'}))
  box.setAttribute('aria-live', 'off')
  return box
}
// 답 속의 그림. 그 일의 결과에 있는 그림 파일만 보이고, 누르면 문서 자리에 연다. 다시 그려도 깜박이지 않게 한 번 받은
// 것을 쓴다.
const drawn_ = new Map()
const pictures =
  (from, made = []) =>
  (file, label) => {
    const doc = from?.documents.find(d => d.name === file && /\.(png|jpe?g|gif|webp|bmp)$/i.test(file))
    if (!doc) return null
    const n = made.find(d => d.name === file)?.version ?? doc.versions.at(-1)?.n
    const key = [from.id, file, n].join('/')
    const image = el('img', '', {alt: label || file, title: file})
    const button = el('button', '', {
      type: 'button',
      className: 'picture',
      onclick: () => choose(from.id, {name: file, n})
    })
    if (n == null) return null
    const put = url => {
      image.src = url
    }
    const had = drawn_.get(key)
    button.append(image)
    // 맨 아래를 보고 있었으면 그림만큼 더 내려간다
    image.onload = () => {
      const box = talkBox()
      if (ui.low && box === scroller) scrollTo_(box, box.scrollHeight)
    }
    image.onerror = () => {
      drawn_.delete(key)
      button.textContent = label || file
    }
    if (typeof had === 'string') put(had)
    else {
      const got =
        had ||
        agent.do('view', {id: from.id, name: file, version: n}).then(({media: {type, data}}) => {
          const url = URL.createObjectURL(new Blob([data], {type}))
          drawn_.set(key, url)
          return url
        })
      drawn_.set(key, got)
      got.then(put, image.onerror)
    }
    return button
  }
// 앞에서부터 같은 것은 두고 달라진 곳부터 바꾼다. from: 건드리지 않을 앞의 수
const swap = (box, nodes, from = 0) => {
  const old = [...box.childNodes].slice(from)
  const next = document.createDocumentFragment()
  next.append(...nodes)
  while (old[0] && next.firstChild && old[0].isEqualNode(next.firstChild)) {
    old.shift()
    next.firstChild.remove()
  }
  old.forEach(node => node.remove())
  box.append(next)
}
// 표는 머리와 구분 줄이 다 와야 표로 그려진다. 그 전에는 맨 끝의 | 줄을 잠시 빼 기호가 보이지 않게 한다
const sofar = text => {
  const row = text.match(/(?:^|\n)((?:[ \t]*\|[^\n]*(?:\n|$))+)$/)?.[1]
  return row && row.split('\n').length < 3 ? text.slice(0, -row.length) : text
}
// 쓰고 있는 답의 글만 바꾼다
const write = (box, text) =>
  swap(
    box,
    rich(sofar(text), paste, pictures(work())),
    [...box.childNodes].findIndex(node => node.classList?.contains('by')) + 1
  )
// 쓰고 있는 답이 자랄 때. 잇달아 온 글은 화면을 그릴 때 한 번에 바꾸고, 나머지 대화와 꼬리 단추는 건드리지 않는다.
export function drawLive() {
  ui.growing = 0
  const now = work()
  const text = saying.get(ui.current)
  const node = tail.find(t => t.key.startsWith('live/'))?.node
  const box = talkBox()
  if (!text || !node || ui.drawnWork !== ui.current || scroller !== box) return drawMessages(now)
  settle(box)
  write(node, text)
  if (!$('seek').hidden) return lookFor()
  if (ui.low) scrollTo_(box, box.scrollHeight)
  else if (!ui.follow) $('newer').hidden = false
}
// 헤르메스는 반쯤 차면 스스로 앞부분을 줄인다. 그 전에 미리 줄일 수 있게 조금 일찍 보인다.
export const shrink = now => quiet(call('shrink', {id: now.id}))
const longBox = now => {
  const box = el(
    'p',
    `이 대화가 AI가 한 번에 볼 수 있는 길이의 ${Math.round(now.full * 100)}%까지 찼습니다. 더 길어지면 앞부분을 저절로 줄입니다. `,
    {className: 'full'}
  )
  if (now.state === 'done')
    box.append(
      el('button', '앞부분 지금 줄이기', {
        type: 'button',
        className: 'link',
        title: 'AI가 기억하는 앞부분을 요약으로 바꿉니다. 화면의 대화는 그대로 있습니다',
        onclick: event => {
          const {target} = event
          target.disabled = true
          shrink(now).finally(() => {
            target.disabled = false
          })
        }
      })
    )
  return box
}
// 보호를 끈 일에서 뒤에서 도는 명령
function behindBox(now) {
  const box = el('div', '', {className: 'message app'})
  const more = el('details', '', {className: 'did'})
  const list = el('ul')
  list.append(...now.behind.map(command => el('li', command)))
  more.append(
    el('summary', `뒤에서 도는 명령 ${now.behind.length}개`),
    list,
    el('button', '모두 멈추기', {
      type: 'button',
      className: 'go',
      onclick: ({target}) => {
        target.disabled = true
        quiet(call('still', {id: now.id}))
      }
    })
  )
  box.append(more)
  return box
}
// 대화를 그릴 때 보는 것 모두. 이것이 그대로면 그려 둔 대화를 다시 만들지 않는다. 메인 대화에는 맡긴 일의 상태와 결과도
// 보인다.
// 마지막 말은 따로 둔다. 그 말의 글만 바뀌었으면 그 말만 다시 그린다.
const drawnFrom = now => {
  const last = now?.messages.at(-1)
  return {
    last: JSON.stringify(last),
    rest: JSON.stringify([
      ui.current,
      now?.state,
      now?.messages.slice(0, -1),
      last && [last.who, last.work, last.spot, last.fail],
      Boolean(ui.looks?.rest),
      ui.crew.map(f => [f.seat, f.name, f.role, Boolean(f.poses)]),
      now?.fail,
      now?.edits,
      now?.documents,
      ui.ais.map(a => [a.id, a.state, a.backup]),
      new Date().toDateString(),
      workerOf(now),
      ui.works.filter(w => w.fail?.kind === 'login').map(w => [w.id, w.state, w.fail]),
      ...[...new Set(now?.messages.map(m => m.work).filter(Boolean))]
        .map(id => ui.works.find(w => w.id === id))
        .filter(Boolean)
        .map(w => [
          w.id,
          w.title,
          w.ai,
          w.state,
          w.fail,
          w.documents,
          w.messages.map(m => [m.who, m.sent, m.took]),
          w.messages.at(-1),
          latest(w),
          ...(now.messages.some(m => m.open && m.work === w.id) ? [w.status, w.steps, w.todo, w.clocked, w.crew] : [])
        ])
    ])
  }
}
// 일하는 중에 덧붙인 말 가운데 n번째 말 뒤에 한 것. 그사이 메인 대화가 시킨 일이 있으면 그 아래에 보여, 말한 차례대로
// 읽힌다.
function joined(now, n) {
  const list = now.messages
  const asked = list.slice(0, n + 1).findLast(m => m.who === 'teacher')
  const next = list[n + 1]
  return (asked?.added || [])
    .map((text, k) => ({text, via: asked.addedVia?.[k], of: list.indexOf(asked)}))
    .filter((_, k) => {
      const at = asked.addedAt?.[k]
      return at
        ? (list[n] === asked || list[n].at <= at) && (!next || next.who === 'teacher' || next.at > at)
        : list[n] === asked
    })
}
export const joinedAs = via =>
  via === 'ask' ? '물음에 한 답' : via ? '메인 대화에서 전한 말' : '일하는 중에 덧붙인 말'
export function drawMessages(now) {
  // 다른 일을 열었거나 새 말을 따라가는 중이면 새 말로 가고, 위를 읽는 중이면 그대로 두고 "새 답"만 알린다.
  // 읽던 곳에서 다른 일로 갔다가 돌아왔고 그 사이 새 말이 없으면 읽던 자리로 돌아간다.
  const box = talkBox()
  const seen = `${ui.current}/${now?.messages.length}/${now?.state}`
  // moved: 일하는 사이 문서가 생겨 구르는 칸이 바뀌었다
  const switched = ui.drawnWork !== ui.current
  const moved = !switched && scroller !== box
  ui.drawnWork = ui.current
  if (switched) {
    ui.follow = ui.low = true
    $('newer').hidden = true
  } else if (!moved) settle(box)
  const back = switched ? scrolls.get(seen) : undefined
  const turned = box.dataset.seen !== seen
  // 다른 일을 열 때 지난 대화를 통째로 알리지 않고, 새 말이 생기면 다시 알린다
  if (switched || turned) $('messages').ariaLive = switched ? 'off' : 'polite'
  box.dataset.seen = seen
  // 다시 그린 뒤에도 읽던 말이 그 자리에 있게 한다
  const was = !switched && !moved && box.clientHeight ? topmost(box) : null
  const held = $('messages').contains(document.activeElement) && document.activeElement.dataset.at
  const from = drawnFrom(now)
  const tailOnly = from.rest === painted?.rest
  const same = tailOnly && from.last === painted.last
  painted = from
  // 마지막 답을 받은 말
  const turn = now?.messages.findLastIndex((m, n) => m.who === 'teacher' && n < now.messages.indexOf(latest(now)))
  const items = same
    ? []
    : (now?.messages || []).map((m, n) => {
        if (tailOnly && n < now.messages.length - 1) return null
        const isLatest = m === latest(now)
        const item = el('div', '', {
          className: `message ${m.passed ? 'app' : m.who}${m.who === 'app' && m.fail ? ' failed' : ''}${m.via && !m.passed ? ' via' : ''}${isLatest ? ' latest-reply' : ''}`
        })
        item.dataset.n = n // 찾은 말로 갈 때 본다(goFound)
        // 메인 대화에는 시킨 일의 답에만 그 일을 맡은 에이전트가 보인다
        const who =
          m.who === 'work'
            ? faceOf(ui.works.find(w => w.id === m.work)?.agent)
            : now.id === MAIN
              ? null
              : faceOf(now.agent)
        // 올려 둔 모습이 있으면 답 옆에 둔다
        if (['agent', 'work'].includes(m.who) || (m.who === 'app' && m.fail)) item.append(...lookFace(who))
        if ((m.who !== 'app' || m.fail) && m.who !== 'told' && !m.passed && !m.auto)
          item.append(
            el('span', m.who === 'teacher' ? (m.via ? '아테나' : '선생님') : who?.name || '아테나', {className: 'by'})
          )
        if (m.via && !m.passed) item.append(el('span', m.auto || '메인 대화에서 전한 말', {className: 'quote'}))
        if (m.work) {
          const on = ui.works.find(w => w.id === m.work)
          item.append(
            el(
              'button',
              `${m.who === 'told' ? '시킨 일' : m.fail ? '끝내지 못한 일' : m.plan ? '계획을 세운 일' : m.naming ? '이름을 물은 일' : kept[m.state] || '끝난 일'}: ${on?.title || ''}`,
              {type: 'button', className: 'go', onclick: () => choose(m.work)}
            )
          )
          if (m.who === 'told' && m.open)
            item.append(
              on?.state === 'working'
                ? stepBox(on)
                : el('span', '아직 전하지 않고 그 일에서 기다리는 말', {className: 'quote'})
            )
        }
        // 이미 다시 해서 지난 실패와 그때의 말, 마지막 답보다 앞서 주고받은 말. "확인할 것"에서는 뺀다
        if (n < now.messages.indexOf(latest(now)) && (m.fail ? !stuck(m, now) : m.answered === false || n < turn))
          item.classList.add('over')
        // 마지막 답 뒤에 시켰다가 멈춘 말. "확인할 것"에도 보여 앞의 답이 그 말의 답으로 읽히지 않게 한다
        if (now.state === 'stopped' && n > now.messages.indexOf(latest(now))) item.classList.add('halted')
        if (m.fail) item.append(el('h2', m.fail.head))
        for (const p of m.spot ? [m.spot, ...(m.spot.more || [])] : [])
          item.append(el('span', p.text?.trim() || '(빈칸)', {className: 'quote'}))
        const said = ['agent', 'work'].includes(m.who)
        // 다른 일에서 이미 다시 연결했거나 이 일의 AI를 바꿨으면(moved) 다시 하기만 하면 된다
        const job = m.fail?.again && stuck(m, now)
        const moved = job && job.id !== MAIN && (job.ai || 'chatgpt') !== (job.fail.ai || 'chatgpt')
        const cut = m.fail?.kind === 'login' && !job?.fail.joined && !moved
        const text = moved
          ? `이 일은 이제 ${nameOf(job.ai || 'chatgpt')}에서 합니다. "${m.fail.kind === 'login' ? '다시 하기' : m.fail.again}"를 누르면 이어집니다.`
          : job && m.fail.kind === 'login' && !cut
            ? '다시 연결했습니다. 다시 하기를 누르면 이 일을 이어서 합니다.'
            : m.passed || m.text
        if (m.who === 'told' && text.trim()) {
          // 담당에게 시킨 말은 접어 둔다. 무엇을 시켰는지는 위의 일 이름이 말한다
          const key = `told/${m.at}`
          const more = el('details', '', {className: 'did', open: opened.has(key)})
          more.append(el('summary', '에이전트에게 시킨 말'), el('div', text.trim()))
          more.ontoggle = () => (more.open ? opened.add(key) : opened.delete(key))
          item.append(more)
        } else if (text.trim())
          item.append(
            ...(said
              ? rich(text.trim(), paste, pictures(m.work ? ui.works.find(w => w.id === m.work) : now, m.documents))
              : [el('div', text.trim())])
          )
        for (const more of joined(now, n)) {
          const row = el('p', '', {className: 'joined'})
          row.dataset.of = more.of
          row.append(
            el('span', (more.via || m.who === 'teacher' ? '' : '선생님이 ') + joinedAs(more.via), {className: 'quote'}),
            more.text
          )
          item.append(row)
        }
        if (m.files?.length) {
          const row = el('span', '', {className: 'quote'})
          row.append(
            ...m.files.flatMap((name, k) => [
              ...(k ? [', '] : []),
              el('button', name, {
                type: 'button',
                className: 'name',
                title: '넣은 자료 보기',
                onclick: () => showGiven(name, agent.do('viewGiven', {id: now.id, name}))
              })
            ])
          )
          item.append(row)
        }
        if (m.warn) item.classList.add('warn')
        if (m.sent) {
          const count = counted(m)
          if (m.sensitive) {
            item.classList.add('warn')
            item.append(el('span', '민감한 내용이 들어 있습니다. 보낸 내용을 확인해 주세요.', {className: 'quote'}))
          }
          if (m.local && !['off', 'ok'].includes(m.local)) {
            item.classList.add('warn')
            item.append(
              el(
                'span',
                m.local === 'partial'
                  ? '학교 AI가 글의 일부를 확인하지 못했습니다. 그 부분은 기본 방식으로만 확인했습니다.'
                  : `학교 AI로 확인하지 못해 기본 방식으로만 확인했습니다. ${m.local}.`,
                {className: 'quote'}
              )
            )
          }
          item.append(
            el('button', count ? `보낸 내용 보기 (가려 보냄 ${count})` : '보낸 내용 보기', {
              type: 'button',
              className: 'link',
              onclick: () => quiet(showSent(ui.current, [].concat(m.sent)))
            })
          )
          // 교사가 멈췄으면 그렇게만 말한다
          const halt =
            now.messages.find((o, k) => k > n && (o.who === 'teacher' || o.text?.startsWith('일을 멈췄습니다.')))
              ?.who === 'app'
          if (m.answered === false && now.state !== 'working' && !halt) {
            item.classList.add('warn')
            item.append(
              el('span', '보냈지만 답을 끝까지 받지 못했습니다. 내용은 이미 AI에 전달됐을 수 있습니다.', {
                className: 'quote'
              })
            )
          }
        }
        // 메인 대화에 온 결과는 그 일의 답과 뒤에서부터 같은 차례로 짝짓고, 글이 다르면 붙이지 않는다. 선생님 말 바로 다음
        // 답에만 붙인다(되돌리기 안내 같은 것은 AI가 한 일이 아니다).
        const doer = said && (m.work ? ui.works.find(w => w.id === m.work) : now)
        const nth = list => list.filter(o => o.who === (m.work ? 'work' : 'agent') && (!m.work || o.work === m.work))
        const twin =
          doer &&
          (m.work
            ? doer.messages.filter(o => o.who === 'agent').at(nth(now.messages).indexOf(m) - nth(now.messages).length)
            : m)
        const k = twin?.text === m.text ? doer.messages.indexOf(twin) : -1
        const asked = k > 0 && doer.messages.slice(0, k).findLast(o => ['teacher', 'agent'].includes(o.who))
        if (asked?.who === 'teacher' && asked.sent) item.append(didBox(doer.id, [].concat(asked.sent), asked.took))
        // 멈추거나 끝내지 못한 말에도 그때까지 한 일을 붙인다. 뒤에 답이 있으면 답에 붙는다. 사이에 낀 허락한 줄(permit)은
        // 건너뛴다.
        const cutOff =
          m.who === 'app' &&
          !m.permit &&
          (now.state !== 'working' || n < now.messages.length - 1) &&
          now.messages.slice(0, n).findLast(o => !o.permit)
        const after = cutOff && now.messages.slice(n + 1).find(o => ['teacher', 'agent'].includes(o.who))
        if (cutOff?.who === 'teacher' && cutOff.sent && after?.who !== 'agent')
          item.append(didBox(now.id, [].concat(cutOff.sent), cutOff.took))
        const last =
          m.who === 'work'
            ? now.messages.findLast(o => o.work === m.work) === m &&
              finalOf(ui.works.find(w => w.id === m.work))?.text === m.text
            : m === latest(now)
        if (m.differ && !last) item.append(differBox(m.differ))
        if (m.numbers?.length && (!last || !now.documents.length)) item.append(numberBox(m.numbers))
        if (m.asks?.length && !last)
          item.append(...m.asks.map(a => el('span', `정할 것: ${a.ask}`, {className: 'quote'})))
        else if (m.asks?.length && !now.documents.length) item.append(...askBox(m.work || now.id, m.asks))
        for (const d of m.documents || []) {
          const row = el('button', '', {
            type: 'button',
            className: 'file',
            onclick: () => choose(m.work || ui.current, {name: d.name, n: d.version})
          })
          row.append(
            el('b', d.name),
            el(
              'span',
              `버전 ${d.version}${ui.works.find(w => w.id === (m.work || ui.current))?.documents.find(o => o.name === d.name)?.pending?.n === d.version ? ' (적용 전)' : ''} 보기`
            )
          )
          item.append(row)
        }
        if (said && last && !m.fail) {
          const job = m.work ? ui.works.find(w => w.id === m.work) : now
          if (planned(job)) item.append(planBox(job))
        }
        // 이어서 맡길 만한 일. 마지막 답에만 보이고, 누르면 보내지 않고 아래 칸에 적어만 둔다. 메인 대화에서는 그 일을 열어
        // 적는다.
        if (m.next?.length && last && (m.work ? ui.works.find(w => w.id === m.work) : now)?.state === 'done') {
          const row = el('div', '', {className: 'next'})
          row.append(
            el('p', '이어서 맡길 수 있습니다. 누르면 아래 칸에 적히니 고쳐서 보내면 됩니다.'),
            ...m.next.map(text =>
              el('button', text, {
                type: 'button',
                onclick: () => {
                  if (m.work) choose(m.work)
                  jot(text)
                }
              })
            )
          )
          item.append(row)
        }
        const edit = editsAt(now, m)
        if (edit) item.append(...folders.box(now, edit))
        // 답은 통째로 복사하고, 앞에 한 말은 아래 칸에 다시 적어 고쳐 보낸다. 보내면 그 말부터 뒤가 지워지고 그 자리부터
        // 다시 한다.
        if (said && m.text.trim()) {
          const button = el('button', '답 복사', {
            type: 'button',
            className: 'link',
            onclick: () =>
              quiet(
                call('copy', {text: plain(text.trim())}).then(() => {
                  button.textContent = '복사했습니다'
                  setTimeout(() => (button.textContent = '답 복사'), 2000)
                })
              )
          })
          item.append(button)
        }
        if (m.who === 'agent')
          item.append(
            el('button', '여기까지 복사해 새 일 열기', {
              type: 'button',
              className: 'link',
              title: '이 답까지 나눈 대화와 문서로 새 일을 하나 더 엽니다. 이 일은 그대로 있습니다',
              onclick: event => {
                const button = event.currentTarget
                button.disabled = true
                quiet(
                  call('fork', {id: now.id, at: m.at})
                    .then(async id => {
                      const later = work().documents.some(d => d.versions.at(-1).at > m.at)
                      await reload()
                      choose(id)
                      $('input').focus()
                      if (later)
                        notice('이 답을 받은 때의 문서로 새 일을 열었습니다. 그 뒤에 고친 것은 원래 일에만 있습니다.')
                    })
                    .finally(() => {
                      button.disabled = false
                    })
                )
              }
            })
          )
        if (m.who === 'teacher' && !m.via && !m.spot && !m.passed)
          item.append(
            el('button', '고쳐서 다시 보내기', {
              type: 'button',
              className: 'link',
              title: '아래 칸에 다시 적습니다. 고쳐서 보내면 이 말부터 다시 합니다',
              onclick: () => {
                if (ui.redo === m.at) return $('input').focus()
                if (ui.redo) undone()
                setSpot(null)
                ui.aside = $('input').value
                $('input').value = m.text
                ui.redo = m.at
                $('rewind').checked = false
                ui.planNew = m.plan === true
                way.draw()
                ui.called = [...(m.called || []), ...ui.called]
                hint()
                drawFiles()
                $('input').focus()
              }
            })
          )
        if (job)
          item.append(
            el('button', m.fail.kind === 'login' && !cut ? '다시 하기' : m.fail.again, {
              type: 'button',
              className: 'again',
              disabled: !cut && (m.fail.kind === 'login' && !moved ? down(job.fail.ai || 'chatgpt') : lost()),
              onclick: () => (cut ? join(m.fail.ai || 'chatgpt', true) : goOn(job.id, m.fail.again))
            })
          )
        if (job?.fail.kind === 'usage' && !moved) {
          // 정해 둔 AI가 있으면 그것만, 없으면 연결해 둔 다른 AI를 모두 보인다
          const able = ui.ais.filter(a => a.state === 'on' && !down(a.id) && a.id !== (job.fail.ai || 'chatgpt'))
          const set = able.filter(a => a.backup)
          item.append(
            ...(set.length ? set : able).map(a =>
              el('button', `다른 AI로 지금 잇기: ${a.name}`, {
                type: 'button',
                className: 'again',
                title: `이 일에서 나눈 대화와 자료를 받는 곳은 ${sender(a)}입니다.${job.protect ? ' 이름과 연락처는 똑같이 가립니다.' : ''}`,
                onclick: () => consent(a.id, null, () => goOn(job.id, `다른 AI로 지금 잇기: ${a.name}`, a.id))
              })
            )
          )
        }
        if (job?.fail.until)
          item.append(
            el('p', `${when(job.fail.until)}쯤 사용량이 다시 생기면 저절로 다시 합니다. 그때까지 아테나를 켜 두세요.`),
            el('button', '저절로 하지 않기', {
              type: 'button',
              className: 'link',
              onclick: () => quiet(call('unwait', {id: job.id}))
            })
          )
        if (job)
          item.append(
            el('button', '의견 보내기', {
              type: 'button',
              className: 'tell',
              onclick: () => {
                ui.wanted = 'settings'
                enter($('settings'))
                showPane('trouble')
              }
            })
          )
        item.made = JSON.stringify(m)
        return item
      })
  const under = (key, make) => ({key: key + '/' + now?.id, make}) // key에는 그 단추가 쓰는 값이 모두 들어야 한다
  // 메인 대화에는 시킨 일이 기다리는 명령 허락과 물음도 일 이름을 달아 보인다. 보는 일의 물음은 입력칸의 말이 답이
  // 되므로 맨 아래에 둔다
  const named = (w, box) => {
    if (w !== now) box.prepend(el('small', w.title))
    return box
  }
  const asking = [
    ...(now?.id === MAIN ? ui.works.filter(w => w !== now && now.messages.some(m => m.open && m.work === w.id)) : []),
    ...(now ? [now] : [])
  ].flatMap(w => [
    ...(w.permits || []).map(p => under(`permit${w.id}/${p.id}`, () => named(w, permitBox({...w, permits: [p]})[0]))),
    ...(w.question
      ? [
          under('question' + JSON.stringify([w.id, w.question]), () =>
            named(w, questionBox(w, w === now ? null : () => choose(w.id)))
          )
        ]
      : [])
  ])
  const below = [
    ...asking,
    ...(now?.documents.length
      ? []
      : rulesOf(now).map(rule => under('rule' + JSON.stringify(rule), () => ruleBox([rule])[0]))),
    ...(now?.state === 'working' && now.steps?.length ? [under('steps', () => stepBox(now))] : []),
    ...(now?.state === 'working' && now.began ? [under('trod', () => trodBox(now.id))] : []),
    ...(now?.state === 'working' && saying.get(now.id)
      ? [under('live/' + Boolean(ui.looks?.rest), () => live(now))]
      : []),
    ...(now?.behind ? [under('behind' + JSON.stringify(now.behind), () => behindBox(now))] : []),
    // 대화가 꽤 찼을 때만 한 줄 알린다. 반쯤 차면 헤르메스가 스스로 앞부분을 줄여 기억하므로 오래된 내용은 흐려질 수
    // 있다.
    ...(now && now.state !== 'working' && now.full >= 0.3
      ? [under(`full${now.full}/${now.state}`, () => longBox(now))]
      : []),
    // 줄 세운 말. 자료와 짚은 자리도 함께 선다. 전하려던 때 자료나 문서가 달라져 못 전한 말은 까닭과 함께 남고, 입력
    // 칸에 다시 놓아 보낸다.
    ...(now?.queued || []).map((item, n) =>
      under(
        'queued' +
          JSON.stringify([item, n, now.queued[0].held, now.queued.slice(0, n).some(q => q.why), now.paused, now.state]),
        () => {
          const {
            text,
            files: given = [],
            letters: only = [],
            carry: along = [],
            spot: at,
            held,
            soon,
            why,
            called: lent = []
          } = typeof item === 'string' ? {text: item} : item
          const row = el('p', '', {className: 'queued'})
          const spots = at ? 1 + (at.more?.length || 0) : 0
          const out = () => call('unqueue', {id: now.id, n, text})
          const toInput = () =>
            quiet(
              out().then(taken => {
                if (!taken) return
                notReply(now.id)
                drafts.set(now.id, together(writing(now.id), typeof item === 'string' ? {text} : item))
                if (ui.current === now.id) {
                  take(now.id)
                  $('input').focus()
                }
                draw()
              })
            )
          row.append(
            el(
              'small',
              held
                ? `전하지 못한 말 · ${held}`
                : n && now.queued[0].held
                  ? '앞의 말을 다시 보내거나 빼면 전할 말'
                  : now.paused
                    ? n
                      ? '멈춰 둔 말'
                      : '멈춰 둔 말 · 다시 전하기를 누르면 차례로 전합니다'
                    : now.state !== 'working'
                      ? '다음 일이 끝나면 전할 말'
                      : soon
                        ? now.queued.slice(0, n).some(q => q.why)
                          ? '앞의 말 다음에 전할 말'
                          : '곧 전할 말'
                        : `지금 하는 일이 끝나면 전할 말${why ? ` · ${why} 기다립니다` : ''}`
            ),
            text,
            ...(given.length || along.length || spots
              ? [
                  el(
                    'span',
                    [
                      ...along,
                      ...given.map(f => f.split(/[\\/]/).pop() + (only.includes(f) ? ' (글자만)' : '')),
                      ...(spots ? [`선택한 곳 ${spots}곳`] : [])
                    ].join(', ')
                  )
                ]
              : []),
            // 고치기: 줄에서 빼 입력 칸에 다시 놓는다. 고쳐 보내면 다시 줄 끝에 선다.
            ...(held
              ? [el('button', '입력칸에 다시 넣기', {type: 'button', className: 'link', onclick: toInput})]
              : !spots
                ? [el('button', '고치기', {type: 'button', className: 'link', onclick: toInput})]
                : []),
            ...(now.state === 'working' && !held && !why && !given.length && !along.length && !spots && !lent.length
              ? [
                  el('button', soon ? '끝난 뒤에 전하기' : '지금 전하기', {
                    type: 'button',
                    className: 'link',
                    title: soon
                      ? '하는 일에 끼워 넣지 않고 끝난 뒤에 전합니다'
                      : '하는 일을 멈추지 않고 이 말을 전합니다',
                    onclick: () => quiet(call('hurry', {id: now.id, n, text, on: !soon}))
                  })
                ]
              : []),
            el('button', '빼기', {type: 'button', className: 'link', onclick: () => quiet(out())}),
            ...(n === 0 && !held
              ? [
                  el('button', now.paused ? '다시 전하기' : now.state === 'working' ? '잠시 멈추기' : '지금 보내기', {
                    type: 'button',
                    className: 'link',
                    title:
                      now.paused || now.state !== 'working'
                        ? '기다리는 말을 차례로 전합니다'
                        : '일이 끝나도 이 말들을 전하지 않고 기다립니다',
                    onclick: () => quiet(call('holdQueue', {id: now.id, on: now.state === 'working' && !now.paused}))
                  })
                ]
              : [])
          )
          return row
        }
      )
    )
  ]
  // 꼬리에서 달라지지 않은 것은 자리도 옮기지 않는다. 누르고 있던 단추가 사라지면 누른 것이 없던 일이 된다.
  const list = $('messages')
  const old = new Map(tail.filter(t => t.node.parentElement === list).map(t => [t.key, t.node]))
  const next = below.map(({key, make}) => ({key, node: old.get(key) || make()}))
  for (const [key, node] of old) if (!next.some(t => t.key === key)) node.remove()
  let cursor = tail.find(t => t.node.parentElement === list)?.node || null
  if (tailOnly && !same) {
    const last = cursor ? cursor.previousElementSibling : list.lastElementChild
    if (last) last.replaceWith(items.at(-1))
  } else if (!same) {
    // 말을 보내거나 답이 끝나면 앞의 말은 대개 그대로다. 같은 말이고 모양도 같으면 그린 것을 두어 자리를 다시 잡지 않는다
    const nodes = folded(now, items)
    const old = [...list.children].slice(0, cursor ? [...list.children].indexOf(cursor) : undefined)
    while (!switched && old[0]?.made && old[0].made === nodes[0]?.made && old[0].isEqualNode(nodes[0])) {
      old.shift()
      nodes.shift()
    }
    old.forEach(node => node.remove())
    for (const node of nodes) list.insertBefore(node, cursor)
  }
  for (const {node} of next)
    if (node === cursor) cursor = cursor.nextElementSibling
    else list.insertBefore(node, cursor)
  tail = next
  if (goneTo?.id === ui.current && !same) paintFound()
  // 상자째 갈면 대화 전체의 자리를 다시 잡는다
  const doing = tail.find(t => t.key.startsWith('steps/'))
  if (doing) swap(doing.node, stepBox(now).childNodes)
  const grown = tail.find(t => t.key.startsWith('live/'))
  if (grown) write(grown.node, saying.get(now.id))
  // 새로 그려도 고르던 줄에 초점을 남긴다
  if (held) list.querySelector(`[data-at="${held}"]`)?.focus({preventScroll: true})
  // fresh: 물음이나 허락이 새로 오거나 답해서 다음 것이 된 때
  const asks = asksNow(now)
  const fresh = ui.awaited !== asks && (ui.follow || (ui.awaited && asks))
  ui.awaited = asks
  if (!$('seek').hidden) {
    if (was && list.children[was.at]) stand(box, was)
    else scrollTo_(box, box.scrollTop)
    return lookFor()
  }
  if (back && list.children[back.at]) {
    stand(box, back)
    ui.follow = ui.low = box.scrollHeight - placed - box.clientHeight < 80
  } else if ((ui.follow && (switched || turned || moved)) || fresh)
    aim(box, now) // 단추까지 손으로 굴려 답했어도 다음 물음은 첫머리부터 보인다
  else if (ui.low) scrollTo_(box, box.scrollHeight)
  else if (moved) {
    const node = list.children[atop] && realHeight(list.children[atop])
    scrollTo_(
      box,
      node
        ? box.scrollTop +
            node.getBoundingClientRect().top -
            box.getBoundingClientRect().top -
            (box.querySelector('header')?.offsetHeight || 0)
        : 0
    )
  } // 읽던 말을 새 칸의 맨 위에 둔다
  else if (was && list.children[was.at]) stand(box, was)
  else if (scroller === box && box.clientHeight) scrollTo_(box, placed)
  const newest = now?.messages.at(-1) // 문서를 직접 고쳤다는 앱의 알림은 새 답이 아니다
  if (box.scrollHeight - box.clientHeight <= 1)
    $('newer').hidden = true // 굴릴 것이 없으면 다 보인다
  else if (!ui.follow && !switched && ((turned && (newest?.who !== 'app' || newest.fail)) || grown))
    $('newer').hidden = false
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  $('newer').onclick = () => {
    aim(talkBox(), work())
    $('input').focus({preventScroll: true})
  }
}

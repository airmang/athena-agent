// 쓰던 글과 고른 자료를 일마다 옮기고, 짚은 자리를 보인다
import {ui} from './state.mjs'
import {rewinding} from '../folders.mjs'
import {$, el} from './dom.mjs'
import {
  drafts,
  sends,
  sending,
  work,
  lost,
  MAIN,
  firm,
  hush,
  pass,
  notice,
  call,
  quiet,
  earlier,
  isFar,
  sayBox
} from './base.mjs'
import {visit} from './remote.mjs'
import {draw} from './draw.mjs'
import {telling, replyOf, facing, answering, markPicks, WEB, webs} from './asks.mjs'
import {unveil} from './verify.mjs'
import {unsaved, RULE} from './works.mjs'
import {way} from './compare.mjs'
import {drawFiles} from './review.mjs'
import {underline, picks} from './send.mjs'
import {agentDrafts, rewriting} from './agents.mjs'
import {timedNew, retiming} from './timed.mjs'
import {pad} from './board.mjs'
import {calm, touched} from './keys.mjs'

export const draft = () => ({
  text: $('input').value,
  spot: ui.spot,
  files: ui.files,
  carry: ui.carry,
  letters: ui.letters.filter(f => ui.files.includes(f) || earlier().includes(f)),
  hide: ui.hides,
  free: ui.frees,
  ignored: ui.ignored,
  skip: ui.skipNew,
  folders: ui.foldersNew,
  without: ui.withoutNew,
  called: ui.called,
  redo: ui.redo,
  rewind: Boolean(ui.redo) && $('rewind').checked,
  aside: ui.aside,
  project: ui.newProject,
  agent: ui.newAgent,
  ...(ui.emptied && {lost: true}),
  plan: ui.planNew
})
export const writing = seat => (seat === ui.place ? draft() : drafts.get(seat) || {files: []})
// 새 일의 자리에 쓰다 만 것이 있는지
export const filled = d =>
  Boolean(d && [d.text, d.files, d.hide, d.free, d.ignored, d.skip, d.folders, d.without].some(part => part?.length))
const merge = (a, b) => [...new Set([...(a || []), ...(b || [])])]
// 두 묶음을 합친다. 고쳐서 다시 보내던 말(redo)이 있으면 그 글은 그대로 두고, 다른 글은 고치기를 끝낸 뒤 돌아올
// 글(aside)에 둔다.
export function together(a, b) {
  const lines = (...list) => list.filter(Boolean).join('\n')
  const at = a.redo ? a : b.redo ? b : null
  const other = at === a ? b : a
  const out = {
    text: at ? at.text : lines(a.text, b.text),
    spot: at ? null : a.spot || b.spot,
    redo: at?.redo || null,
    rewind: Boolean(at?.rewind),
    aside: at ? lines(at.aside, other.aside, other.text) : '',
    project: a.project || b.project || '',
    agent: a.agent || b.agent || '',
    plan: at ? at.plan : (a.plan ?? b.plan)
  }
  for (const name of ['files', 'letters', 'carry', 'hide', 'free', 'ignored', 'skip', 'folders', 'without', 'called'])
    out[name] = merge(a[name], b[name])
  return out
}
export const saidNow = text => !$('notice').hidden && $('notice').firstChild?.textContent.startsWith(text)
export const LOST = '앱을 껐다 켜서 넣어 두신 자료가 빠졌습니다. 다시 넣어 주세요.'
// 읽을 때까지 두고, 되돌리거나 다른 일로 가면 닫는다
export const MIXED =
  '숫자이던 칸에 글이 들어가, 이 칸을 쓰는 합계나 금액이 틀릴 수 있습니다. 숫자만 적으면 다시 맞게 계산합니다.'
export function sayLost() {
  if (ui.emptied && ui.restored) {
    ui.emptied = false
    notice(LOST, true)
  }
}
export function take(seat) {
  const d = drafts.get(seat) || {}
  $('input').value = d.text || ''
  ui.files = d.files || []
  ui.letters = d.letters || []
  ui.carry = d.carry || []
  ui.hides = d.hide || []
  ui.frees = d.free || []
  ui.ignored = d.ignored || []
  ui.skipNew = d.skip || []
  ui.foldersNew = d.folders || []
  ui.withoutNew = d.without || []
  ui.planNew = d.plan
  ui.called = d.called || []
  ui.redo = d.redo || null
  $('rewind').checked = Boolean(d.rewind)
  ui.aside = d.aside || ''
  ui.newProject = d.project || ''
  ui.newAgent = d.agent || ''
  drafts.delete(seat)
  ui.emptied = Boolean(d.lost)
  sayLost() // 켜는 중에 거쳐 가는 자리에서는 알리지 않고 둔다
  if (d.spot) ui.doc = d.spot.document
  setSpot(d.spot || null)
}
// 고쳐서 다시 보내기를 그만둔다. 그 전에 쓰던 글이 있었으면 돌려놓는다.
// 고쳐 쓴 글이 있으면 그것도 남긴다.
export function undone() {
  if (ui.redo) {
    const own = $('input').value
    const same = own === work()?.messages.find(m => m.at === ui.redo)?.text
    $('input').value = [ui.aside, same ? '' : own].filter(Boolean).join('\n\n')
  }
  ui.redo = null
  ui.aside = ''
  ui.planNew = undefined
  way.draw()
  drawFiles()
}
// project, agent: 새 일을 넣을 프로젝트와 맡을 에이전트. 주지 않으면 그 자리에서 쓰던 글의 것을 잇는다
// hold: 새 일이 막 시작됐다. 살피는 동안 이어 적은 글과 자료를 그 일로 들고 간다
// board: 대화를 보이지 않고 이 화면에 둔다. 원격 대화에 이은 일은 그 대화를 연다
export function choose(id, {name = null, n = null, bare = false, project, agent, hold = false, board} = {}) {
  ui.moved = true
  const to = bare ? 'bare' : id
  const changed = to !== ui.place
  calm()
  if (ui.board || ui.paged) pass()
  const far = isFar(ui.works.find(w => w.id === id))
  const was = ui.board
  ui.board = board ?? (far ? 'remote' : '')
  ui.paged = null
  if (changed) {
    pass()
    if (saidNow(LOST) || saidNow(MIXED)) hush()
    if (!hold) drafts.set(ui.place, draft())
    ui.permitNew = ''
  }
  if (name && !changed) unveil()
  ui.current = id
  ui.place = to
  ui.doc = name || (!changed ? ui.doc : webs.has(id) && work()?.state === 'working' ? WEB : null)
  ui.version = n
  if (id && id !== MAIN && !far && id !== ui.lastWork) {
    ui.lastWork = id
    localStorage.setItem('lastWork', JSON.stringify(id))
  }
  // 앞 일에서 찾던 말은 따라오지 않는다
  if (changed) {
    if (!hold) take(to)
    ui.side = null
  } else sayLost()
  if (changed || (was === 'remote') !== (ui.board === 'remote')) {
    $('seek').hidden = true
    $('seeker').setAttribute('aria-expanded', false)
  }
  if (id == null && project != null) ui.newProject = project
  if (id == null && agent != null) ui.newAgent = agent
  draw()
  if (far) visit(id)
}
const spreads = new Map()
export function setSpot(next) {
  ui.spot = next
  if (next && ui.redo) undone() // 선택한 곳을 고치는 말은 앞의 말을 지우지 않는다
  const note = $('spot').querySelector('small')
  note.textContent = ''
  // 여러 문서에 똑같이 적힌 사실이면 고치기 전에 어디까지 바뀌는지 알린다.
  const all = ui.spot ? [ui.spot, ...(ui.spot.more || [])] : []
  if (!ui.spot) spreads.clear()
  // 이미 물어본 자리는 다시 묻지 않는다. 하나를 알아내지 못해도 나머지는 알린다.
  const asked = p => {
    const text = p.shown || p.text
    const key = `${ui.current}/${ui.spot.document}/${text}`
    if (!spreads.has(key))
      spreads.set(
        key,
        agent.do('spread', {id: ui.current, name: ui.spot.document, text}).catch(() => [])
      )
    return spreads.get(key)
  }
  if (ui.spot)
    Promise.all(all.map(asked)).then(
      lists => {
        const every = lists.flat()
        const list = every.filter((d, k) => every.findIndex(o => o.name === d.name) === k)
        const kinds = [...new Set(every.flatMap(d => d.kinds))].join(', ')
        if (ui.spot === next && list.length)
          note.textContent = `${kinds ? `${kinds} 값은 말로 고치면 다른 문서 ${list.length}개에도 반영됩니다.` : `같은 수가 다른 문서 ${list.length}개에도 있습니다.`} ${list.map(d => d.name).join(', ')}`
      },
      () => {}
    )
  $('spot').hidden = !ui.spot
  // 짚은 자리마다 번호를 붙여 문서와 입력칸에 같이 보인다. 번호를 누르면 그 자리만 뺀다.
  const without = k => {
    const [head, ...more] = all.filter((_, i) => i !== k).map(({more, ...p}) => p)
    setSpot(head ? {document: ui.spot.document, version: ui.spot.version, ...head, more} : null)
    sayBox().focus()
  }
  $('spot')
    .querySelector('span')
    .replaceChildren(
      ...all.map((p, k) => {
        const text = (p.shown || p.text || '').trim() || '(빈칸)'
        const chip = el('button', '', {
          type: 'button',
          title: text + '\n눌러서 이 자리만 빼기',
          onclick: () => without(k)
        })
        chip.append(el('b', k + 1), text.length > 24 ? text.slice(0, 24) + '…' : text)
        chip.setAttribute('aria-label', `${k + 1}번 자리 빼기: ${text}`)
        return chip
      })
    )
  $('spot').querySelector(':scope > button').title = all.length > 1 ? '선택 모두 해제' : '선택 해제'
  showPicks()
  hint()
  drawSpotActs()
}
// 보내지 못한 말을 그 일의 쓰던 글(mixed: 그사이 쓴 것이 있다)에 되돌린 뒤, 함께 보낸 자리도 되돌린다. 두 말이 섞이면
// 어느 말의 자리인지 알 수 없으므로 모두 풀고 알린다.
export function giveBack(seat, spot, mixed) {
  const here = seat === ui.place
  const now = here ? ui.spot : drafts.get(seat)?.spot
  if (!spot && !now) return
  const next = now || mixed ? null : spot
  if (here) setSpot(next)
  else drafts.set(seat, {...drafts.get(seat), spot: next})
  if (!next) notice('보내지 못한 말을 쓰시던 말에 합치며 짚은 자리를 풀었습니다. 다시 눌러 주세요.', true)
}
// 보던 문서나 버전이 바뀌면 짚은 자리를 푼다. 쓰던 말이 있으면 자리 없이 보내지 않게 알린다. 하지 못한 까닭(firm)이 떠
// 있으면 덮지 않는다.
export function dropSpot() {
  if (ui.spot && sayBox().value.trim() && !(firm && !$('notice').hidden))
    notice('보던 문서가 바뀌어 짚은 자리가 풀렸습니다. 다시 눌러 주세요.')
  setSpot(null)
}
// 짚은 자리를 문서에 표시한다. 다른 화면에 다녀와 문서를 다시 열었을 때도 부른다.
export function showPicks() {
  for (const node of $('page').contentDocument?.querySelectorAll('.picked') || []) {
    node.classList.remove('picked')
    delete node.dataset.pick
  }
  // 이전 버전을 보는 중이다
  if (!ui.spot || $('page').dataset.at !== [ui.current, ui.spot.document, ui.spot.version].join('/')) return
  for (const [k, p] of [ui.spot, ...(ui.spot.more || [])].entries()) {
    const nodes = mark(p.spot, 'picked')
    if (nodes[0]) nodes[0].dataset.pick = k + 1
  }
}
// 한 곳만 선택했을 때 말로 시키지 않고 바로 고친다. 새 버전을 만들므로 되돌릴 수 있다. 하는 일이 있거나 적용을 기다리는
// 버전이 있으면 두지 않는다.
export const xlsx = name => /\.xlsx$/i.test(name)
// 자리마다 "글 고치기"에 쓰다 만 글. 다른 일이나 문서를 보고 오거나 앱을 껐다 켜도 남는다
export const rewording = new Map()
export function drawSpotActs() {
  const box = $('spot').querySelector('.spot-acts')
  const at = ui.spot
  const now = work()
  const file = at && now?.documents.find(d => d.name === at.document)
  const can = Boolean(
    file &&
    !at.more?.length &&
    now.state !== 'working' &&
    !sending() &&
    !file.pending &&
    file.versions.at(-1).n === at.version
  )
  const place =
    can &&
    $('page').dataset.at === [ui.current, at.document, at.version].join('/') &&
    $('page').contentDocument?.querySelector(selector(at.spot))
  box.hidden = !place
  // 문서를 여는 동안에는 어느 줄인지 모른다. 적던 칸은 숨겨만 두고, 다 열리면 다시 부른다
  if (can && !place) return
  // 파워포인트는 글만 바로 고친다
  const hwpx = /\.hwpx$/i.test(at?.document)
  const inTable = Boolean(place && place.closest('td, th, [data-cell-spot]'))
  const cell = can && (xlsx(at.document) || (hwpx && inTable))
  const plain = Boolean(place && hwpx && !inTable)
  // seat: 쓰다 만 글을 두는 자리(where)와 그 버전. 새 버전에서는 줄이 밀려 다른 사람의 칸일 수 있어 채우지 않고 보이기만
  // 한다
  const where = can && JSON.stringify([ui.current, at.document, at.spot]).slice(0, -1)
  const seat = can && `${where},${at.version}]`
  const written = op => [...rewording.keys()].filter(k => k.startsWith(`${op}${where},`))
  const forget = op => {
    for (const k of written(op)) rewording.delete(k)
    saveDrafts()
  }
  const key = can ? JSON.stringify([seat, cell, plain]) : ''
  if (box.dataset.key === key) return // 다시 그려도 쓰던 글을 지우지 않는다
  if (at && rewording.has(box.querySelector('textarea')?.name))
    notice('앞에서 적던 글은 아직 적용하지 않았습니다. 그 자리를 다시 누르면 이어 씁니다.')
  box.dataset.key = key
  box.replaceChildren()
  if (!can) return
  const run = async (op, text, told) => {
    const id = ui.current
    const name = at.document
    box.inert = true
    let loose
    // 까닭은 call이 알린다
    try {
      ;({loose} = await call('quickEdit', {id, name, version: at.version, spot: at.spot, op, text}))
    } catch {
      box.inert = false
      return box.querySelector('textarea')?.focus()
    }
    box.inert = false
    forget(op)
    if (ui.current === id && ui.doc === name) {
      ui.version = null
      ui.shown = ''
    }
    if (ui.spot === at) setSpot(null)
    draw()
    notice(loose ? MIXED : told, loose)
    if (ui.current === id) sayBox().focus()
  }
  const close = () => {
    box.querySelector('.spot-edit')?.remove()
    for (const button of box.querySelectorAll('[aria-expanded]')) button.setAttribute('aria-expanded', false)
  }
  // 글을 적는 단추. 누르면 아래에 한 줄 입력칸이 열리고, 다시 누르면 닫힌다.
  const writes = (label, op, first, about, told) => {
    const button = el('button', label, {
      type: 'button',
      ariaExpanded: 'false',
      onclick: event => {
        const open = button.getAttribute('aria-expanded') === 'true'
        close()
        if (open) return
        const edit = el('div', '', {className: 'spot-edit'})
        const area = el('textarea', '', {
          rows: 1,
          name: op + seat,
          value: rewording.get(op + seat) ?? first,
          oninput: () => {
            rewording.set(op + seat, area.value)
            saveDrafts()
          }
        })
        const quit = () => {
          forget(op)
          close()
          button.focus()
        }
        const done = () => (op === 'replace' && area.value === first ? quit() : run(op, area.value, told))
        area.setAttribute('aria-label', label)
        area.onkeydown = event => {
          if (event.isComposing) return
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            if (!event.repeat) done()
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            quit()
          }
        }
        edit.append(
          area,
          el('button', '적용', {type: 'button', onclick: done}),
          el('button', '취소', {type: 'button', onclick: quit}),
          el('p', about)
        )
        for (const old of written(op).filter(k => k !== op + seat)) {
          const before = el('p', `앞에서 적던 글: ${rewording.get(old)} `, {className: 'before'})
          const resume = () => {
            area.value = rewording.get(old)
            rewording.delete(old)
            area.oninput()
            before.remove()
            area.focus()
          }
          before.append(el('button', '이어 쓰기', {type: 'button', onclick: resume}))
          area.before(before)
        }
        // 쓰다 만 글을 다시 보일 때는 쓰던 칸을 옮기지 않는다
        button.setAttribute('aria-expanded', true)
        box.append(edit)
        if (!event) return
        // 긴 문단은 몇 글자만 고치는 일이 많아 통째로 고르지 않는다
        area.focus()
        if (first.length > 20) area.setSelectionRange(first.length, first.length)
        else area.select()
      }
    })
    // 두 번 눌러 이미 열었으면 둔다
    if (rewording.has(op + seat))
      queueMicrotask(() => {
        if (button.isConnected && button.ariaExpanded === 'false') button.onclick()
      })
    return button
  }
  const change = writes(
    '글 고치기',
    'replace',
    at.text || '',
    '이 자리만 고칩니다. 다른 문서까지 함께 고치려면 말로 시켜 주세요.',
    '문서를 바로 고쳤습니다.'
  )
  if (at.text?.startsWith('=') && xlsx(at.document)) {
    change.disabled = true
    change.title = '수식 칸은 말로 고쳐 주세요'
  }
  box.append(
    change,
    ...(cell
      ? [
          el('button', '줄 추가', {
            type: 'button',
            title: '선택한 칸이 있는 줄 옆에 줄을 넣은 새 버전을 만듭니다',
            onclick: () => run('add_row', '', '표에 줄을 넣었습니다.')
          }),
          el('button', '줄 삭제', {
            type: 'button',
            title: '선택한 칸이 있는 줄을 뺀 새 버전을 만듭니다',
            onclick: () => run('delete_row', '', '표에서 줄을 뺐습니다.')
          })
        ]
      : []),
    ...(plain
      ? [
          writes('문단 추가', 'add_paragraph', '', '비워 두면 빈 문단을 넣습니다.', '문단을 넣었습니다.'),
          el('button', '문단 삭제', {
            type: 'button',
            title: '선택한 문단을 뺀 새 버전을 만듭니다',
            onclick: () => run('delete_paragraph', '', '문단을 뺐습니다.')
          })
        ]
      : [])
  )
}
// 쓰다 만 글을 이 PC에 적어 둔다. 창을 닫거나 앱을 껐다 켜도 남는다.
let written_ = ''
export function saveDrafts() {
  if (!ui.restored) return
  // 지운 일의 글은 남기지 않는다.
  const all = new Map(drafts).set(ui.place, draft())
  // 앱을 닫아도 살피던 글은 남긴다
  for (const [seat, send] of sends) if (!send.choice) all.set(seat, together(send.draft, all.get(seat) || {}))
  for (const [name, d] of unsaved) all.set(RULE + name, {...d, files: []})
  // 다른 칸에 쓰다 만 글
  const forms = {
    agents: [...agentDrafts],
    learned: [...rewriting],
    // 열쇠는 하는 일(op) 뒤에 자리를 붙인 것이고, 자리의 첫째가 맡긴 일이다
    reworded: [...rewording].filter(([key]) => ui.every.some(w => w.id === JSON.parse(key.slice(key.indexOf('[')))[0])),
    ...pad.drafts(),
    timed: retiming ? timedNew : $('tdo').value
  }
  if (Object.values(forms).some(v => v?.length)) all.set('forms', {text: JSON.stringify(forms), files: []})
  if (touched.soul) all.set('soul', {text: $('soul').querySelector('textarea').value, files: []})
  const list = [...all].filter(
    ([seat, d]) =>
      (d.text ||
        d.lost ||
        d.aside ||
        d.spot ||
        d.files.length ||
        d.hide?.length ||
        d.free?.length ||
        d.ignored?.length ||
        d.skip?.length ||
        d.folders?.length ||
        d.without?.length) &&
      (seat === null ||
        seat === 'bare' ||
        seat === 'soul' ||
        seat === 'forms' ||
        seat.startsWith(RULE) ||
        ui.works.some(w => w.id === seat))
  )
  const now = JSON.stringify(list)
  if (now !== written_) {
    written_ = now
    agent.do('keepDrafts', {list}).catch(() => {
      written_ = ''
    })
  }
}
// 빈 입력 칸에는 마지막 답이 권한 다음 말을 흐리게 보이고, Tab을 누르면 칸에 채운다. 보내지는 않는다.
export function suggested() {
  const now = work()
  const last = now?.messages.findLast(m => m.who !== 'told')
  return now?.state === 'done' && last?.who === 'agent' && !lost() && !$('input').value && !ui.files.length && !ui.spot
    ? last.next?.[0]?.trim() || ''
    : ''
}
export function hint(event) {
  saveDrafts()
  markPicks()
  underline(event?.type === 'input')
  picks.look(event)
  const working = work()?.state === 'working'
  const along = ui.redo ? earlier().filter(name => !ui.letters.includes(name)).length : 0
  $('redo').hidden = !ui.redo
  $('redo').querySelector('span').textContent =
    `${working ? '하는 일을 멈추고 ' : ''}이 말부터 다시 합니다. 보내면 뒤에 나눈 말은 지워지고, 만든 문서와 넣은 자료는 남습니다.${along ? ` 앞서 넣은 사진 ${along}장도 함께 보냅니다.` : ''}`
  const also = ui.redo ? rewinding(work(), ui.redo, ui.bases[work()?.project]) : ''
  $('rewind').parentNode.hidden = !also
  $('rewind').nextSibling.data = also
  $('send').disabled = sending() || lost() || !$('input').value.trim()
  for (const button of document.querySelectorAll('.ask [data-tell]')) button.hidden = !telling(button.dataset.tell)
  // 칸이 비면 그다음 쓰는 말은 답이다
  if (facing()) {
    const kept = replyOf(work())
    kept.wrote = Boolean($('input').value.trim()) && (kept.wrote ?? true)
  }
  const asked = facing()?.question
  const note = answering()
    ? `위 물음의 답으로 보냅니다.${replyOf(work()).picks.size ? ' 고른 것도 함께 갑니다.' : ''}`
    : ui.redo
      ? `입력칸에 있는 것은 고쳐서 다시 보낼 말입니다. ${asked?.choices.length ? '위에서 고르시거나 ' : ''}×를 눌러 고치기를 그만두셔야 답할 수 있습니다.`
      : `입력칸에 있는 것은 위 물음의 답이 아닙니다. ${asked?.choices.length ? '위에서 고르시거나 ' : ''}입력칸을 비우고 쓰시면 답이 됩니다.`
  $('answering').hidden = !asked
  if ($('answering').textContent !== note) $('answering').textContent = note
  $('send').textContent = answering() ? '답하기' : '보내기'
  // 로그인이 풀려 멈춘 그 일에는 다시 연결하는 단추가 이미 있다
  $('lost').hidden = !lost() || (work()?.state === 'failed' && work().fail?.kind === 'login' && !work().fail.joined)
  $('input').placeholder = lost()
    ? '다시 연결하면 보낼 수 있습니다'
    : answering()
      ? '위 물음의 답을 써 주세요'
      : working
        ? ui.files.length && work().protect
          ? '지금 하는 일이 끝난 뒤에 보낼 말'
          : ui.files.length || ui.spot
            ? '지금 하는 일이 끝나면 전할 말'
            : '하는 일에 바로 덧붙일 말 (끝난 뒤에 전하려면 Ctrl+Enter)'
        : ui.files.length
          ? '넣은 자료로 할 일을 적어 주세요'
          : ui.spot
            ? ui.spot.more?.length
              ? '선택한 곳들을 어떻게 고칠까요?'
              : ui.spot.text?.startsWith('=') && xlsx(ui.spot.document)
                ? '선택한 곳을 어떻게 고칠까요? 수식 칸은 말로만 고칠 수 있습니다.'
                : '선택한 곳을 어떻게 고칠까요? 글자만 바꾸려면 문서에서 두 번 누르세요.'
            : suggested()
              ? `${suggested()}  (Tab을 누르면 채웁니다)`
              : ui.current && ui.current !== MAIN
                ? '이어서 할 말'
                : '맡길 일을 말해 주세요. /로 스킬, @로 자료를 고를 수 있습니다.'
}
// 코드 블록은 기안문처럼 다른 곳에 붙여 넣을 글이다.
export const paste = text => {
  const button = el('button', '복사', {
    type: 'button',
    onclick: () =>
      quiet(
        call('copy', {text}).then(() => {
          button.textContent = '복사했습니다'
          setTimeout(() => (button.textContent = '복사'), 2000)
        })
      )
  })
  const box = el('div', '', {className: 'paste'})
  box.append(el('pre', text), button)
  return box
}
export const selector = key => `[data-spot="${CSS.escape(key)}"], [data-cell-spot="${CSS.escape(key)}"]`
// 줄이 늘거나 준 칸에서 저쪽에 없는 줄만. 가를 수 없으면 null이고 칸 전체를 칠한다
const onlyHere = (text, other) => {
  if (!text || !other || !(text + other).includes('\n')) return null
  const left = other.split('\n').map(l => l.trim())
  return (
    text
      .split('\n')
      .filter(l => {
        const n = left.indexOf(l.trim())
        if (n >= 0) left.splice(n, 1)
        return n < 0
      })
      .join('') || null
  )
}
export const cameLines = c => (c.line == null ? onlyHere(c.after, c.before) : c.after)
export const goneLines = c => (c.line == null ? onlyHere(c.before, c.after) : c.before)
// only: 문단 안의 한 줄만 바뀐 곳이면 그 줄의 글. 화면에서 그 줄에 든 조각만 칠한다.
export function mark(key, name, frame = $('page'), only = null) {
  const inside = frame.contentDocument
  if (!inside) return []
  const lines = [...inside.querySelectorAll(`[data-spot="${CSS.escape(key)}"]`)]
  const found = lines.length ? lines : [...inside.querySelectorAll(selector(key))]
  const bare = text => text.replace(/[\s\u200b]/g, '')
  const line = only == null ? '' : bare(only)
  const part = line ? found.filter(node => bare(node.textContent) && line.includes(bare(node.textContent))) : []
  const hit = part.length ? part : found
  hit.forEach(node => node.classList.add(name))
  return hit
}

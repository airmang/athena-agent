// 넣은 자료를 살피고 보내기 전에 확인하기
import {ui, STEP} from './state.mjs'
import {showPeek} from '../peek.mjs'
import {calledIn} from '../pick.mjs'
import {$, el} from './dom.mjs'
import {
  drafts,
  sends,
  checks,
  panels,
  roster,
  sayBox,
  sending,
  work,
  reaim,
  workerOf,
  notice,
  call,
  quiet
} from './base.mjs'
import {writing, setSpot, showPicks, drawSpotActs, hint, selector, cameLines, goneLines, mark} from './draft.mjs'
import {draw, latest} from './draw.mjs'
import {card, drawSetukView} from './grades.mjs'
import {land, drawSummary, reveal} from './verify.mjs'
import {foldModel} from './model.mjs'
import {drawSide} from './waits.mjs'
import {lookFor} from './seek.mjs'
import {fillable, drawFill, spotAt, flip, flipBoth, grown, grow} from './document.mjs'
import {around, isTool, closeTool, openTool, numberIn, stays} from './kits.mjs'
import {dress, beside, single, dropMedia} from './compare.mjs'
import {drawFiles, review} from './review.mjs'
import {restore, deliver, refused, unveiled, plainFiles, careful} from './send.mjs'
import {escape, hotkey} from './keys.mjs'
import {laid} from './arrive.mjs'

export async function load(id, name, n) {
  const turn = ++ui.loading
  ui.rostered = ''
  dropMedia()
  $('size').hidden = isTool(work().documents.find(d => d.name === name))
  closeTool()
  single()
  $('versus').hidden = true
  ui.went = null
  if (ui.opened_ !== id + '/' + name) ui.versus = false // 다른 문서를 열면 다시 한 판으로 본다
  // 적용을 기다리는 판은 앞 판과 나란히 편다
  if (work()?.documents.find(d => d.name === name)?.pending?.n === n) {
    ui.versus = true
    if (ui.side) {
      ui.wanted = ''
      ui.side = ''
      drawSide(work())
    }
  }
  // 같은 문서의 다른 판을 펴면 보던 자리를 잇는다
  const paper = $('page').dataset.at && ui.opened_ === id + '/' + name && $('page').contentDocument
  const was = paper && {
    sheet: paper.querySelector('.paper:not([hidden])')?.dataset.page,
    top: paper.scrollingElement.scrollTop
  }
  ui.opened_ = id + '/' + name
  ui.pair = null
  $('page').hidden = $('changes').hidden = true
  $('empty').hidden = false
  $('empty').textContent = '문서를 여는 중입니다.'
  delete $('page').dataset.at
  if (!$('seek').hidden) lookFor() // 앞 문서에서 찾은 것은 센 데서 뺀다
  if (ui.setuk && !(ui.setuk.rubric && ui.setuk.id === id && ui.setuk.name === name)) {
    ui.setuk = null
    drawSummary(work())
  }
  let seen
  try {
    seen = await agent.do('view', {id, name, version: n})
  } catch (error) {
    if (turn === ui.loading) {
      if (ui.setuk) {
        ui.setuk = null
        drawSummary(work())
      }
      ui.shown = ''
      $('size').hidden = true
      $('empty').textContent = error.message.startsWith('문서를 처리하지 못했습니다.')
        ? `이 문서를 열지 못했습니다. 파일이 망가졌을 수 있습니다. ${$('versions').hidden ? '' : '이전 버전을 고르거나 '}다시 만들어 달라고 말씀해 주세요.`
        : error.message
    }
    return
  }
  if (turn !== ui.loading) return
  const drafted = seen.setuk || seen.grade
  if (drafted || ui.setuk) {
    ui.setuk = drafted
      ? {
          ...drafted,
          id,
          name,
          n,
          fresh:
            work()
              ?.documents.find(d => d.name === name)
              ?.versions.at(-1).n === n
        }
      : null
    drawSummary(work())
  }
  if (seen.tool)
    return openTool(
      {id, name, version: seen.version},
      seen.tool.about ? `${name.replace(/\.html$/i, '')} · ${seen.tool.about}` : name.replace(/\.html$/i, '')
    )
  if (seen.peek) {
    $('media').hidden = false
    $('empty').hidden = true
    $('size').hidden = ['media', 'none'].includes(seen.peek.kind)
    ui.peeked = showPeek($('media'), seen.peek, {
      name,
      more: ask => agent.do('peekMore', ask),
      ...(!$('open').hidden && {open: () => $('open').click()}),
      hint: $('where').hidden ? '' : ' "폴더에서 보기"를 눌러 알맞은 프로그램으로 열어 주세요.',
      grown,
      grow,
      key: event => {
        hotkey(event)
        escape(event)
      },
      changed: () => {
        if (!$('seek').hidden) lookFor()
      }
    })
    return
  }
  if (fillable(name, seen.spots)) {
    ui.rostered = [id, name, n].join('/')
    drawFill()
  }
  const frame = $('page')
  frame.onload = () => {
    if (turn !== ui.loading) return
    $('empty').hidden = true
    const inside = dress(frame, true)
    for (const change of seen.changes || []) if (change.spot) mark(change.spot, 'changed', frame, cameLines(change))
    const now = work()
    const told =
      now?.id === id && now.state !== 'working' && now.documents.find(d => d.name === name)?.versions.at(-1).n === n
        ? latest(now)?.numbers || []
        : []
    numberIn(inside, told)
    let over = ''
    inside.addEventListener('mouseover', event => {
      const key = event.target.closest('[data-spot]')?.dataset.spot || ''
      if (key === over) return
      over = key
      for (const node of inside.querySelectorAll('.over')) node.classList.remove('over')
      if (key)
        for (const node of inside.querySelectorAll(`[data-spot="${CSS.escape(key)}"]`)) node.classList.add('over')
    })
    let pressed = null // 누르기 시작한 자리
    const pick = key => ({
      spot: key,
      text: seen.spots[key] || '',
      ...(seen.spots[key]?.startsWith('=') ? {shown: inside.querySelector(selector(key)).textContent} : {})
    })
    inside.addEventListener('pointerdown', event => {
      pressed = [event.clientX, event.clientY]
    })
    inside.addEventListener('click', event => {
      event.preventDefault()
      const tab = event.target.closest('[data-sheet]')
      if (tab) return flipBoth(frame, tab)
      // 복사하려고 글자를 끌어 고른 직후에는 자리를 짚어 초점을 옮기지 않는다. 골라 둔 글자 위를 그냥 한 번 누르면(고른
      // 것은 그 뒤에 풀린다) 자리를 짚는다.
      const still =
        event.detail === 1 && pressed && Math.hypot(event.clientX - pressed[0], event.clientY - pressed[1]) < 4
      if (!still && inside.getSelection()?.toString()) return
      const key = spotAt(event)
      if (!key) return // 빈 곳을 눌러도 짚은 자리는 남는다. 다시 누르거나 ×로 지운다
      if (work()?.documents.find(d => d.name === name)?.pending?.n === n)
        return notice('적용 전인 버전입니다. 먼저 적용하거나 버려 주세요.')
      if (
        work()
          ?.documents.find(d => d.name === name)
          ?.versions.at(-1).n !== n
      )
        return notice('이전 버전입니다. 고치려면 최신 버전을 고르거나 이 버전으로 되돌려 주세요.')
      // 누를 때마다 짚은 자리에 더하고, 짚은 자리를 다시 누르면 뺀다. 다른 문서나 지난 판에서 짚은 것은 새로 시작한다.
      const here =
        ui.spot?.document === name && ui.spot.version === n
          ? [ui.spot, ...(ui.spot.more || [])].map(({more, ...p}) => p)
          : []
      const had = here.some(p => p.spot === key)
      if (!had && here.length >= 20) return notice('한 번에 스무 곳까지 선택할 수 있습니다.')
      const [head, ...more] = had ? here.filter(p => p.spot !== key) : [...here, pick(key)]
      setSpot(head ? {document: name, version: n, ...head, more} : null)
      sayBox().focus()
    })
    // 두 번 누르면 그 자리만 골라 글 고치기를 바로 연다. 첫 누름이 이미 고른 자리를 뺐을 수 있어 다시 고른다.
    inside.addEventListener('dblclick', event => {
      const key = spotAt(event)
      const now = work()?.documents.find(d => d.name === name)
      // 낱말 단위로 끌어 고른 것이다
      if (pressed && Math.hypot(event.clientX - pressed[0], event.clientY - pressed[1]) >= 4) return
      if (!key || work().state === 'working' || sending() || now?.pending || now?.versions.at(-1).n !== n) return
      inside.getSelection()?.removeAllRanges()
      setSpot({document: name, version: n, ...pick(key)})
      const change = $('spot').querySelector('.spot-acts > button')
      if (change?.getAttribute('aria-expanded') === 'false') change.click()
      else $('spot').querySelector('.spot-edit textarea')?.focus()
    })
    const first = inside.querySelector('.changed')
    const page = first?.closest('[data-page]')
    if (page?.hidden) flip(frame, page.dataset.page)
    if (first) first.scrollIntoView({block: 'center'})
    else if (was) {
      if (inside.querySelector(`[data-page="${was.sheet}"]`)?.hidden) flip(frame, was.sheet)
      inside.scrollingElement.scrollTop = was.top
    }
    frame.dataset.at = [id, name, n].join('/')
    land()
    ui.goal = null
    showPicks()
    drawSpotActs()
  }
  frame.srcdoc = seen.html
  const compared = Boolean(seen.changes)
  const changes = seen.changes || []
  // 적용을 기다리는 판은 판 목록에 없어 여기서 빠진다
  const versions = work()?.documents.find(d => d.name === name)?.versions || []
  const prior = seen.prior
  const newest = versions.at(-1)?.n === seen.version
  ui.pair = compared && prior != null ? {id, name, prior, n: seen.version, changes, turn} : {id, name}
  $('versus').hidden = !ui.pair.changes
  $('versus').setAttribute('aria-pressed', ui.versus && !$('versus').hidden)
  if (ui.versus && ui.pair.changes) {
    if (card.on) {
      card.on = false
      drawSetukView(null)
    }
    beside(ui.pair)
  }
  $('changes').hidden = compared && !changes.length
  $('changes').open = !compared || $('summary').querySelector('.numbers') === null
  if (ui.spread.at !== ui.opened_) ui.spread = {at: ui.opened_, n: STEP}
  const changeRow = (c, k) => {
    const item = el('button', '', {
      type: 'button',
      onclick: () => {
        const place = c.spot && mark(c.spot, 'changed', $('page'), cameLines(c))[0]
        const was = c.was === undefined ? c.spot : c.was
        const old = !$('before').hidden && was && mark(was, 'gone', $('before'), goneLines(c))[0]
        ui.lead = null
        ui.went = c // 두 쪽을 저마다 제자리로 데려간다
        if (place) reveal(place)
        else if (c.spot) notice('미리보기에 보이지 않는 곳입니다. 문서를 열어 확인해 주세요.')
        if (old) reveal(old)
      }
    })
    const what = el('span')
    const [was, came] = around(c.before, c.after)
    what.append(el('del', was || (c.was === null ? '(새로 넣음)' : '(빈칸)')), ' → ', el('ins', came || '(지움)'))
    item.append(el('b', k + 1), what)
    if (!newest) return item
    // 최신 판에서는 바뀐 곳마다 그대로 둘지 앞 판의 글로 되돌릴지 정한다. 문단을 넣거나 지운 곳과 수식 칸은 따로
    // 되돌리지 못한다.
    // =로 시작하는 보통 글도 있어 수식인지는 엔진이 준 값만 믿는다
    const mark_ = [id, name, seen.prior, c.spot, c.line, c.before, c.after].join('/')
    const gone = c.was === undefined ? c.spot : c.was
    const sheet = /\.xlsx$/i.test(name)
    const formula = sheet && c.revertable === false
    const can = Boolean(c.spot && gone && c.revertable !== false)
    const row = el('div', '', {className: 'change'})
    const acts = el('div', '', {className: 'acts'})
    const keep = el('button', stays.has(mark_) ? '유지함' : '유지', {
      type: 'button',
      disabled: stays.has(mark_),
      onclick: () => {
        stays.add(mark_)
        keep.textContent = '유지함'
        keep.disabled = true
        row.classList.add('kept')
      }
    })
    const back = can
      ? el('button', '되돌리기', {
          type: 'button',
          title: '이 곳만 이전 버전의 글로 되돌린 새 버전을 만듭니다',
          onclick: () => {
            back.disabled = true
            quiet(
              call('undo', {id, name, version: seen.version, index: k}).then(
                () => {
                  if (ui.current === id && ui.doc === name) {
                    ui.version = null
                    ui.shown = ''
                  }
                  draw()
                },
                error => {
                  back.disabled = false
                  notice(error.message, true)
                }
              )
            )
          }
        })
      : el('span', formula ? '수식 칸' : '따로 되돌릴 수 없음', {
          className: 'fixed',
          title:
            '문단이나 표의 줄, 열을 넣거나 지운 곳과 수식 칸은 따로 되돌릴 수 없습니다. 말로 시키거나 버전 전체를 되돌려 주세요.'
        })
    keep.setAttribute('aria-label', `${k + 1}번 바뀐 곳 유지`)
    if (can) back.setAttribute('aria-label', `${k + 1}번 바뀐 곳 되돌리기`)
    row.classList.toggle('kept', stays.has(mark_))
    acts.append(keep, back)
    row.append(item, acts)
    return row
  }
  const count = el('p')
  const more = el('button', '', {
    type: 'button',
    className: 'more',
    onclick: () => {
      const from = ui.spread.n
      ui.spread.n += STEP
      const rows = changes.slice(from, ui.spread.n).map((c, k) => changeRow(c, from + k))
      more.before(...rows)
      tally()
      ;(rows[0].matches('button') ? rows[0] : rows[0].querySelector('button')).focus()
    }
  })
  const tally = () => {
    const rest = changes.length - ui.spread.n
    count.textContent = rest > 0 ? `앞의 ${ui.spread.n}군데를 보입니다.` : '모두 폈습니다.'
    more.hidden = rest <= 0
    more.textContent = `더 보기 (+${Math.min(rest, STEP)}건)`
  }
  tally()
  $('changes').replaceChildren(
    el('summary', compared ? `이 문서에서 바뀐 곳 ${changes.length}군데` : '이전 버전과 비교하지 못했습니다'),
    ...(compared ? [] : [el('p', '바뀐 곳이 없다는 뜻이 아닙니다. 문서를 직접 확인해 주세요.')]),
    ...(changes.length > STEP ? [count] : []),
    ...changes.slice(0, ui.spread.n).map(changeRow),
    ...(changes.length > STEP ? [more] : [])
  )
  reaim()
}

// 일마다 지금 자료로 살핀 값 하나만 둔다. 글은 보내기를 누를 때 따로 가린다.
export function discard(seat) {
  const job = checks.get(seat)
  if (!job) return
  checks.delete(seat)
  if (job.started) quiet(agent.do('uncheck', {at: job.ask.at, back: false}))
}
function changed(seat, send) {
  discard(seat)
  restore(seat, send, new Error('살피는 동안 자료나 프로젝트, 가릴 말, 명단, AI가 바뀌어 보내지 않았습니다.'))
}
// 자료 확인에서 잇달아 고친 것은 모아서 한 번만 다시 살핀다. 닫거나 보내면 기다리지 않고 바로 한다.
export const later = new Map()
export function recheck(seat) {
  clearTimeout(later.get(seat))
  later.set(
    seat,
    setTimeout(() => {
      flush(seat)
      panels.get(seat)?.refresh()
    }, 250)
  )
}
export function flush(seat) {
  if (!later.has(seat)) return
  clearTimeout(later.get(seat))
  later.delete(seat)
  prepare()
  drawFiles()
}
export const picksIn = d => calledIn(d.text || '', d.called || [])
// 이 말과 가릴 말을 나누는 같은 프로젝트와 @로 고른 보호 일들. 들고 나거나 가릴 말이 바뀌거나 한 일이 끝나면 다시
// 살핀다.
// 일하는 동안에는 날짜(updated)가 걸음마다 바뀌므로 넣지 않는다. 넣으면 살피기가 되풀이되고 보내던 말이 그때마다
// 멈춘다.
export function projectPeers(w, d) {
  const name = w ? w.projectChosen && w.project : d.project
  const lent = [...(w?.borrowed || []), ...picksIn(d).map(c => c.work)]
  return name || lent.length
    ? ui.works
        .filter(o => o !== w && o.protect && ((name && o.project === name) || lent.includes(o.id)))
        .map(o => JSON.stringify([o.id, o.hide, o.state !== 'working' && o.updated]))
        .sort()
    : []
}
export function prepare() {
  if (!ui.restored || ui.switching) return
  for (const seat of new Set([ui.place, ...drafts.keys(), ...checks.keys(), ...sends.keys()])) {
    const send = sends.get(seat)
    if ((send && (!send.waiting || send.coming)) || later.has(seat)) continue
    const d = send?.draft || writing(seat)
    const w = seat && ui.works.find(w => w.id === seat)
    if (seat && seat !== 'bare' && !w) {
      discard(seat)
      sends.delete(seat)
      continue
    }
    const docs =
      w &&
      w.state !== 'working' &&
      w.documents.map(doc => {
        const {n, hash, reviewed} = doc.versions.at(-1)
        return [doc.name, n, hash, reviewed]
      })
    if (seat === 'bare' || w?.protect === false || (!d.files.length && !docs?.length)) {
      if (send && checks.has(seat)) return changed(seat, send)
      discard(seat)
      if (send) deliver(seat, send)
      continue
    }
    // 있는 일의 프로젝트는 엔진이 id로 안다
    const ask = {
      id: seat,
      files: d.files,
      hide: d.hide || [],
      free: d.free || [],
      ignored: d.ignored || [],
      called: picksIn(d),
      materials: true,
      at: '자료/' + (seat || '새 일'),
      project: seat ? '' : d.project || '',
      agent: seat ? '' : d.agent || ''
    }
    const key = JSON.stringify([
      ask.files,
      ask.hide,
      ask.free,
      w ? w.project : ask.project,
      projectPeers(w, d),
      w?.hide,
      w?.free,
      w?.ignored,
      docs,
      roster,
      (ask.agent && ui.agents.find(a => a.seat === ask.agent)?.ai) || workerOf(w),
      w?.state === 'working'
    ])
    let job = checks.get(seat)
    if (job?.key !== key) {
      if (send && job) return changed(seat, send)
      discard(seat)
      job = {ask, key, ready: Boolean(ask.files.length)}
      checks.set(seat, job)
      // 고친 판이 있는지 묻는 동안에는 가리개를 쓰지 않는다. 다른 일의 긴 자료 뒤에서 기다리지 않는다.
      if (!job.ready)
        agent
          .do('toSee', ask)
          .then(
            edited => {
              job.ready = edited
              job.done = !edited
            },
            error => {
              job.error = error
              job.done = true
            }
          )
          .then(() => {
            if (checks.get(seat) === job) draw()
          })
    }
    if (send && job.done) deliver(seat, send, job)
  }
  inspect()
}
// 새 일의 자료 확인에 적은 가릴 말이 자료에 없으면, 잘못 적고도 가려진 줄 알지 않게 알린다. 하던 일에서는 앞서 가린
// 말을 여기서 다 알 수 없어 알리지 않는다.
export const ABSENT = '넣은 자료에서 찾지 못한 말입니다'
export const wrote = new Map() // wrote: 자리마다 적어 두고 아직 살피지 않은 말
function absent(seat, out) {
  const bare = text => (text || '').replace(/\s/g, '')
  const texts = [writing(seat).text, ...out.files.map(f => `${f.name}\n${f.text}`)]
  const list = (wrote.get(seat) || []).filter(
    word =>
      writing(seat).hide?.includes(word) &&
      !texts.some(
        text =>
          bare(text).includes(bare(word)) ||
          out.pairs.some(p => bare(p.real).includes(bare(word)) && text.includes(p.fake))
      )
  )
  wrote.delete(seat)
  if (list.length && seat === ui.place) notice(`${ABSENT}: “${list.join('”, “')}”. 적은 글자가 맞는지 봐 주세요.`, true)
}
// 가리개에 줄을 세우기 전에 다음 자리 하나를 고른다.
async function inspect() {
  if (ui.checking || ui.switching) return
  const todo = [...checks].filter(([, job]) => job.ready && !job.done)
  if (!todo.length) return
  const [seat, job] = todo.find(([seat]) => sends.has(seat)) || todo[0]
  const {ask} = job
  ui.checking = true
  try {
    job.started = true
    const out = await agent.do('check', ask)
    if (checks.get(seat) !== job) return
    if (out.gone) {
      if (sends.has(seat)) changed(seat, sends.get(seat))
      else checks.delete(seat)
      return
    }
    if (out.bad) return without(seat, out)
    if (out.refused.length) {
      for (const word of out.refused) {
        if (ask.free.includes(word)) ask.free.splice(ask.free.indexOf(word), 1)
        refused(word)
      }
      discard(seat)
      if (sends.has(seat)) restore(seat, sends.get(seat), new Error('그대로 둘 수 없는 말이 있어 보내지 않았습니다.'))
      return
    }
    job.out = out
    absent(seat, out)
    // 열어 보고서야 가리지 못하는 것으로 드러난 파일. 기다리던 말은 "가리지 못함"을 보기 전에 나가지 않게 한 번
    // 돌려놓는다
    for (const file of ask.files)
      if (plainFiles.get(file) === '형식' && !out.raw?.some(r => r.file === file)) plainFiles.delete(file)
    const late = (out.raw || []).filter(({file}) => !plainFiles.has(file))
    const send = sends.get(seat)
    if (!late.length) return
    careful(late, seat)
    job.done = true
    if (send) restore(seat, send, new Error(unveiled(late)))
  } catch (error) {
    job.error = error
    // 보내기를 기다리던 말은 돌려놓으며 알린다
    if (seat === ui.place && checks.get(seat) === job && !sends.has(seat)) notice(error.message, true)
  } finally {
    ui.checking = false
    job.done = true
    if (checks.get(seat) === job) panels.get(seat)?.refresh(job)
    draw()
  }
}
// 읽지 못한 파일만 빼고 까닭을 알린다. 남은 파일은 다시 그리면서 살핀다. 기다리던 말은 빠진 채로 보내지 않고
// 돌려놓는다.
function without(seat, {bad, why}) {
  const send = sends.get(seat)
  const d = send?.draft || writing(seat)
  const left = d.files.filter(f => !bad.includes(f))
  discard(seat)
  if (send) {
    send.draft = {...d, files: left}
    return restore(seat, send, new Error(`${why}\n아직 보내지 않았습니다. 확인하고 다시 보내 주세요.`))
  }
  // 자료와 함께 적어 둔 말은 자료가 다 빠지면 거두고, 그 앞에 쓰던 글은 남긴다
  const text = laid && laid.say === d.text && !laid.list.some(f => left.includes(f)) ? laid.was : d.text
  if (seat === ui.place) {
    ui.files = left
    if (text !== d.text) $('input').value = text
  } else drafts.set(seat, {...d, text, files: left})
  refuse(why)
}
// 넣자마자 뺀 파일의 까닭이 아직 보이면, 살피다가 뺀 파일의 까닭을 그 아래에 잇는다.
let refusal = ''
export const refusing = () => !$('notice').hidden && refusal && $('notice').firstChild?.textContent === refusal
export function refuse(why) {
  notice((refusal = refusing() ? `${refusal}\n${why}` : why), true)
}
// key: 줄이 갈린 말은 앞뒤 글까지 같아야 같은 물음이다
export const questions = (out, ignored, hide = []) =>
  (out.questions || []).filter(q => !ignored.includes(q.key || q.word) && (q.split || !hide.includes(q.word)))
// 파일에서 실제로 가린 것을 종류별로 센다. 성을 뗀 표시([학생이름1])는 같은 사람이고, 문서에 원래 적힌 [택1]은 세지
// 않는다.
export const KIND = {전화: '연락처', 전자우편: '이메일', 학번자리: '번호', 생년: '생년월일'}
// bared: 그림째 가는 사진. 읽은 글자에서 찾은 것이 그림에서는 가려지지 않는다
export function hidden(out, files, bared = false) {
  const kinds = new Map([['이름', new Set()]])
  for (const mark of files
    .map(file => `${file.name}\n${file.text || ''}`)
    .join('\n')
    .match(/\[[가-힣]+\d+\]/g) || []) {
    if (!out.marks?.includes(mark)) continue
    const [, kind, n] = mark.match(/^\[(.+?)(\d+)\]$/)
    const who = kind.replace(/(.)이름$/, '$1')
    const name = ['학생', '교사', '보호자', '이름'].includes(who) ? '이름' : KIND[kind] || kind
    kinds.set(name, (kinds.get(name) || new Set()).add(who + n))
  }
  const list = [...kinds]
    .map(([name, set]) => [
      name,
      name === '이름' ? Math.max(set.size, ...files.map(file => file.people || 0)) : set.size
    ])
    .filter(([, n]) => n)
  if (bared && list.length) return `사진 속 ${list.map(([name, n]) => `${name} ${n}개`).join(', ')}는 가려지지 않음`
  return (
    (!list.length
      ? '가린 것 없음'
      : list.length === 1
        ? `${list[0][0]} ${list[0][1]}개 가림`
        : list.map(([name, n]) => `${name} ${n}`).join(' · ') + ' 가림') +
    (files.some(file => file.unread) ? ' · 그림이나 개체는 살피지 못함' : '')
  )
}
// 지금 보는 일의 자료 확인을 연다. soon: 다시 살피는 중이어도 열어 두고 끝나면 채운다. file: 펴 둘 자료의 차례, go: 그 자리로 내려간다
export function openCheck(soon = false, file = 0, go = true) {
  const job = checks.get(ui.place)
  if ((!job?.out && !(soon && job?.ready && !job.done)) || panels.has(ui.place)) return
  // 오늘 화면과 내 페이지에서는 자료 확인이 가려진다
  foldModel()
  if (ui.board || ui.paged) {
    ui.board = ''
    ui.paged = null
    draw()
  }
  review(job.ask, {seat: ui.place, hide: ui.hides, free: ui.frees, ignored: ui.ignored, file})
  if (file && go) panels.get(ui.place)?.box.querySelectorAll('.seen > details')[file]?.scrollIntoView()
}
// 사진은 그림째 보낼지 읽은 글자만 보낼지 파일 옆에서 바꾼다
export function how(file) {
  const name = file.split(/[\\/]/).pop()
  const only = ui.letters.includes(file)
  const say = only ? '글자만 보냄' : '그림째 보냄'
  return el('button', say, {
    type: 'button',
    className: only ? 'how' : 'how raw',
    ariaLabel: `${name} ${say}`,
    disabled: sending(),
    title: only
      ? '사진에서 읽은 글자만 이름을 가려 보냅니다. 누르면 그림째 보냅니다.'
      : 'AI가 사진을 눈으로 봅니다. 사진 속 이름과 얼굴은 가려지지 않습니다. 누르면 읽은 글자만 보냅니다.',
    onclick: () => {
      ui.letters = only ? ui.letters.filter(f => f !== file) : [...ui.letters, file]
      hint()
      drawFiles()
      ;[...$('files').querySelectorAll('.how')].find(b => b.ariaLabel.startsWith(name + ' '))?.focus()
    }
  })
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  $('asking').onclick = () => openCheck()
}

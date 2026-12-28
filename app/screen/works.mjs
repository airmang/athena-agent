// 왼쪽의 일 목록과 프로젝트
import {ui} from './state.mjs'
import {planned} from '../plan.mjs'
import {talkOf, wordsOf as talkWords, talkPage} from '../talk.mjs'
import {wordsOf, bodyOf, findIn, excerpt} from '../find.mjs'
import {$, el} from './dom.mjs'
import {
  drafts,
  sends,
  missed,
  anew,
  projects,
  work,
  isNew,
  see,
  MAIN,
  kept,
  when,
  day,
  hush,
  notice,
  call,
  quiet,
  loadProjects,
  reload
} from './base.mjs'
import {choose, saveDrafts} from './draft.mjs'
import {brief, draw, asksOf} from './draw.mjs'
import {MISSED, toCheck} from './asks.mjs'
import {opened} from './waits.mjs'
import {goFound} from './seek.mjs'
import {foundElse, layered, versionBox} from './document.mjs'
import {leave} from './agents.mjs'
import {toolsOnly, showDocs, drawPages, drawPick} from './pages.mjs'
import {renewTimed} from './timed.mjs'
import {pad} from './board.mjs'

export let naming = false // 지난 일의 이름을 고치는 중. 그동안 목록을 다시 그리지 않는다
// 맨 위에 고정한 일. 이 PC의 화면 설정으로 기억한다(영역 넓이와 같은 자리).
// 맨 위의 아테나. 그 아래에 새 일을 여는 줄, 프로젝트에 넣지 않은 일, 프로젝트에 든 일 가운데 아테나가 시킨 것의
// 바로가기를 잇는다. 바로가기의 고정이나 옮기기는 제 묶음에서 한다
const HOME = Symbol('아테나')
// 아테나가 시킨 일 가운데 하는 중이거나 선생님이 처리할 것이 남은 것, 그리고 마지막 말로 시킨 것. 열어 보았다고 자리를
// 바꾸지 않는다
const errandsOf = main => {
  const turn = main.messages.findLast(m => m.who === 'teacher')?.at
  const told = main.messages.filter(m => m.who === 'told')
  const ids = new Set(told.map(m => m.work))
  const fresh = new Set(told.filter(m => m.turn === turn).map(m => m.work))
  return ui.works.filter(
    w =>
      ids.has(w.id) &&
      !w.timed &&
      !stashed(w) &&
      (w.state === 'working' ||
        w.queued?.length ||
        w.documents.some(d => d.pending) ||
        fresh.has(w.id) ||
        ui.held.some(x => x.w.id === w.id))
  )
}
const PINNED = Symbol('고정') // 프로젝트 이름이 "고정"이어도 섞이지 않는다
export const pins = new Set(
  (() => {
    try {
      return [].concat(JSON.parse(localStorage.getItem('pins')) || [])
    } catch {
      return []
    }
  })()
)
const pin = id => {
  pins.has(id)
    ? pins.delete(id)
    : (pins.add(id), stash.delete(id), localStorage.setItem('archived', JSON.stringify([...stash])))
  localStorage.setItem('pins', JSON.stringify([...pins].filter(id => ui.works.some(w => w.id === id))))
  drawWorks()
}
// 보관한 일. 지우지 않고 목록 맨 아래 "보관한 일"에 접어 둔다. 찾으면 함께 나온다. 고정과 같은 자리에 기억한다.
const ARCHIVED = Symbol('보관한 일')
export const stash = new Set(
  (() => {
    try {
      return [].concat(JSON.parse(localStorage.getItem('archived')) || [])
    } catch {
      return []
    }
  })()
)
const archive = id => {
  stash.has(id)
    ? stash.delete(id)
    : (stash.add(id),
      see(ui.works.find(w => w.id === id)),
      pins.delete(id),
      localStorage.setItem('pins', JSON.stringify([...pins])))
  localStorage.setItem('archived', JSON.stringify([...stash].filter(id => ui.works.some(w => w.id === id))))
  drawWorks()
}
// 보는 일이나 하는 중인 일은 제자리에 둔다
const stashed = w => stash.has(w.id) && w.state !== 'working' && w.id !== ui.current
// 메뉴 화면이 열려 있으면 왼쪽 목록에서 그 메뉴를 짚는다. 열린 화면을 돌려준다.
export const DOORS = {
  timed: 'later',
  timetable: 'clock',
  calendar: 'year',
  forms: 'shelf',
  roster: 'names',
  memory: 'learned',
  agentroom: 'agents',
  skillroom: 'skills',
  settings: 'prefs',
  pagepick: 'addpage',
  filesroom: 'browse'
}
export const doors = () => [...$('padtabs').children, ...$('menu').children] // 교무수첩의 탭과 업무 메뉴
export function markMenu() {
  const room = document.querySelector('.room[open]')
  const door = room
    ? room.id === 'docs'
      ? toolsOnly
        ? 'mine'
        : 'made'
      : DOORS[room.id]
    : ui.board === 'pad' && pad.door()
  for (const button of [...doors(), $('prefs'), $('addpage'), $('browse')])
    button.setAttribute('aria-current', button.id === door)
  $('foldmenu').setAttribute('aria-current', Boolean($('menu').querySelector('[aria-current=true]')))
  $('notebook').setAttribute('aria-current', Boolean($('padtabs').querySelector('[aria-current=true]')))
  return room
}
// 만든 문서나 예약, 붙이기 화면을 연 사이에 다 만들거나 지운 것도 맞게 보이게
export const redrawRoom = () => {
  showDocs(true)
  renewTimed()
  if ($('pagepick').open) drawPick()
}
export const visit = (...to) => {
  leave()
  choose(...to)
} // 왼쪽 목록에서 일을 고르면 메뉴 화면을 닫고 그 일로 간다
const groupOf = w => (stashed(w) ? ARCHIVED : pins.has(w.id) ? PINNED : w.project || HOME)
// 이름을 적거나 한 번 확인받는 작은 창. value가 null이면 확인만 받는다. go가 실패하면 까닭(call이 알린다)을 보고 고칠
// 수 있게 창을 그대로 둔다.
export function askProject({
  title,
  about = '',
  value = null,
  label,
  go,
  done,
  most = 40,
  hint = '프로젝트 이름',
  sample = '예: 현장체험학습'
}) {
  const box = $('projectbox')
  const form = box.querySelector('form')
  const input = form.querySelector('input')
  const save = form.querySelector('.row button')
  let busy = false
  form.querySelector('h2').textContent = title
  form.querySelector('p').textContent = about
  form.querySelector('p').hidden = !about
  Object.assign(input, {maxLength: most, ariaLabel: hint, placeholder: sample})
  input.hidden = value == null
  input.value = value || ''
  save.textContent = label
  save.disabled = false
  form.querySelector('.shut').onclick = () => {
    if (!busy) box.close()
  }
  box.oncancel = event => {
    if (busy) event.preventDefault()
  }
  form.onsubmit = async event => {
    event.preventDefault()
    const name = input.value.trim()
    if (busy) return
    if (value != null && !name) return input.focus()
    busy = save.disabled = true
    let out
    try {
      out = await go(name)
    } catch {
      busy = save.disabled = false
      return (input.hidden ? save : input).focus()
    }
    box.close()
    quiet(done(out))
  }
  box.showModal()
  if (input.hidden) save.focus()
  else {
    input.focus()
    input.select()
  }
}
// 프로젝트의 지침을 적는 창. 저장하지 않고 닫은 글은 쓰던 글에 남겨(껐다 켜도 남는다) 다시 열 때 보이고, 취소를 누르면
// 버린다.
export const unsaved = new Map()
export const RULE = '지침/' // 프로젝트 이름: {text, base: 그 글을 쓰기 시작한 때의 지침}
export async function editDirection(name) {
  try {
    ui.directions = (await call('directions')) || {}
  } catch {
    return
  } // 읽지 못한 지침을 빈 것으로 보이고 덮지 않는다
  if ($('directionbox').open) return
  const box = $('directionbox')
  const form = box.querySelector('form')
  const area = form.querySelector('textarea')
  const about = form.querySelector('small')
  const save = form.querySelector('.row button')
  const now = ui.directions[name] || ''
  const kept = unsaved.get(name)
  // 쓰다 만 글이 있는 사이 대화에서 지침이 바뀌었으면 뺀 줄은 빼고 더한 줄은 뒤에 붙여, 저장할 때 그 바뀜을 덮지 않게
  // 한다
  const met = kept && kept.base !== now
  if (met) {
    const [was, next, text] = [kept.base, now, kept.text].map(all => all.split('\n'))
    unsaved.set(name, {
      text: [
        ...text.filter(line => !was.includes(line) || next.includes(line)),
        ...next.filter(line => !was.includes(line) && !text.includes(line))
      ].join('\n'),
      base: now
    })
  }
  const count = () => {
    about.textContent = `${area.value.trim().length.toLocaleString('ko-KR')} / 4,000자${unsaved.has(name) ? `. 아직 저장하지 않은 글입니다.${met ? ' 그사이 대화에서 바뀐 줄을 함께 넣었습니다.' : ''}` : ''}`
  }
  form.querySelector('h2').textContent = `"${name}" 프로젝트의 지침`
  area.value = unsaved.get(name)?.text ?? now
  save.disabled = area.readOnly = false
  count()
  area.oninput = () => {
    unsaved.set(name, {text: area.value, base: now})
    count()
    saveDrafts()
  }
  form.querySelector('.shut').onclick = () => {
    unsaved.delete(name)
    saveDrafts()
    box.close()
  }
  form.onsubmit = async event => {
    event.preventDefault()
    if (save.disabled) return
    save.disabled = area.readOnly = true
    try {
      await call('saveDirection', {project: name, text: area.value})
    } catch {
      save.disabled = area.readOnly = false
      return area.focus()
    }
    unsaved.delete(name)
    saveDrafts()
    box.close()
    await loadProjects()
    draw()
    notice(ui.directions[name] ? '지침을 저장했습니다. 이 프로젝트의 일은 다음 말부터 따릅니다.' : '지침을 비웠습니다.')
  }
  box.showModal()
  area.focus()
}
const plusOf = name => [...$('works').querySelectorAll('h3 > button')].find(b => b.dataset.project === name)
const seeProject = name => {
  const plus = plusOf(name)
  plus?.scrollIntoView({block: 'nearest'})
  plus?.focus()
}
const newIn = project => {
  leave()
  anew(null, d => d.project === project && !d.agent)
  choose(null, {project, agent: ''})
  $('protect').checked = true
  draw()
  $('input').focus()
}
// 이름을 바꾸거나 없앤 프로젝트를 쓰던 글과 살피는 말, 펴 둔 목록에도 맞춘다.
export function retarget(from, to) {
  if (ui.newProject === from) ui.newProject = to
  for (const d of [...drafts.values(), ...[...sends.values()].map(s => s.draft)]) if (d.project === from) d.project = to
  if (opened.delete(from) && to) opened.add(to)
  if (unsaved.has(from)) {
    if (to) unsaved.set(to, unsaved.get(from))
    unsaved.delete(from)
  }
}
async function moveWork(id, project) {
  const name = await call('moveProject', {id, project})
  await reload()
  draw()
  redrawRoom()
  return name
}
const tellMoved = name => notice(name ? `"${name}" 프로젝트로 옮겼습니다.` : '프로젝트에서 뺐습니다.')
// 일을 지운다. 보고 있던 일이 지워지면 메인 대화로 간다.
const removeWorks = ids =>
  call('remove', {ids})
    .then(
      gone => gone.length,
      () => 0
    )
    .then(async gone => {
      await reload()
      if (ui.current != null && !work()) choose(MAIN)
      else draw()
      redrawRoom()
      if (gone) notice(gone > 1 ? `일 ${gone}개를 지웠습니다.` : '지웠습니다.')
    })
// 프로젝트의 폴더를 고른다
export async function pickBase(name) {
  const old = ui.bases[name]
  const next = (await call('pickBase', {project: name}))?.[name]
  if (next === old) return
  await reload()
  draw()
  notice(
    next
      ? `"${name}" 프로젝트의 폴더를 정했습니다. 보호를 끈 일은 이 폴더의 파일을 바로 ${ui.places[name] === next ? '고치고, 보호를 켠 일은 완성한 문서의 사본을 여기에 둡니다.' : '고칩니다. 완성한 문서의 사본은 따로 정해 두신 대로 합니다.'}`
      : `"${name}" 프로젝트에서 폴더를 뺐습니다. 안의 파일은 그대로 있습니다.`
  )
}
async function projectMenu(name) {
  const pick = await call('projectMenu', {name}).catch(() => '')
  const refresh = async to => {
    retarget(name, to)
    await reload()
    draw()
    redrawRoom()
  }
  if (pick === 'new') return newIn(name)
  if (pick === 'direction') return editDirection(name)
  if (pick === 'base') return pickBase(name)
  if (pick === 'rename')
    return askProject({
      title: '프로젝트 이름 바꾸기',
      value: name,
      label: '바꾸기',
      go: to => call('renameProject', {from: name, to}),
      done: async to => {
        await refresh(to)
        seeProject(to)
      }
    })
  // 묻는 창은 앱이 띄운다
  if (pick === 'empty')
    return quiet(removeWorks(ui.works.filter(w => w.id !== MAIN && w.project === name).map(w => w.id)))
  if (pick !== 'drop') return
  const n = ui.works.filter(w => w.id !== MAIN && w.project === name).length
  const led = Boolean(ui.directions[name])
  const drop = () => call('dropProject', {name})
  const done = async () => {
    await refresh('')
    notice(n ? `프로젝트를 없앴습니다. 일 ${n}개는 그대로 있습니다.` : '프로젝트를 없앴습니다.')
  }
  if (!n && !led) return drop().then(done)
  askProject({
    title: `"${name}" 프로젝트를 없앨까요?`,
    about: [n && `안에 있는 일 ${n}개는 지우지 않고 묶음만 풉니다.`, led && '적어 둔 지침도 지워집니다.']
      .filter(Boolean)
      .join(' '),
    label: '없애기',
    go: drop,
    done
  })
}
// 오른쪽 단추 메뉴를 눌러서도 여는 단추
export const dots = (name, title, onclick) =>
  el('button', '⋯', {type: 'button', className: 'dots', title, ariaLabel: `${name} 메뉴`, onclick})
// 대화를 파일 하나로 저장한다. 가려서 저장하면 제목과 파일 이름도 가린다.
async function keepTalk(id, masked) {
  const now = ui.works.find(w => w.id === id)
  let talk = talkOf(now)
  if (masked) {
    notice('이름을 가리는 중입니다.')
    talk = talkOf(now, await call('veil', {id, texts: talkWords(talk)}))
  }
  const done = await call('saveTalk', {
    name: talk.title,
    masked,
    html: '<!doctype html>\n' + talkPage(talk, masked).outerHTML
  })
  if (!done) return hush()
  notice(
    masked
      ? '이름을 가려 대화를 저장했습니다. 놓친 것이 있을 수 있으니 건네기 전에 살펴봐 주세요.'
      : '대화를 저장했습니다. 실명이 그대로 들어 있으니 건네기 전에 살펴봐 주세요.'
  )
}
// 묶음의 제목. 프로젝트에는 새 일 단추와 오른쪽 단추 메뉴가 붙는다. 키보드로는 + 단추에서 메뉴 키(Shift+F10)로 연다.
function groupHead(name) {
  if (typeof name === 'symbol') return el('h3', name.description)
  const head = el('h3', '', {
    title: '오른쪽 단추로 지침을 적거나 폴더를 정하거나 이름을 바꿉니다',
    oncontextmenu: event => {
      event.preventDefault()
      quiet(projectMenu(name))
    }
  })
  const more = dots(`${name} 프로젝트`, '지침, 폴더, 이름 바꾸기, 없애기 등', () => quiet(projectMenu(name)))
  const plus = el('button', '+', {
    type: 'button',
    title: '이 프로젝트에서 새 일 시작',
    ariaLabel: `${name} 프로젝트에서 새 일 시작`,
    onclick: () => newIn(name)
  })
  plus.dataset.project = name
  head.append(
    el('span', name),
    ...(ui.directions[name]
      ? [
          el('button', '지침', {
            type: 'button',
            className: 'direction',
            title: ui.directions[name],
            ariaLabel: `${name} 프로젝트의 지침 보기`,
            onclick: () => editDirection(name)
          })
        ]
      : []),
    plus,
    more
  )
  return head
}
let wide = null // 찾은 일을 모두 펴 보기로 한 찾는 말
// 목록을 누르고 있는 동안 다시 그리면 누른 단추가 없어져 누른 것이 먹지 않는다. 떼고 나서 그린다.
export let pressing = false
let sat = {} // 보는 일이 든 묶음. 첫 답에 프로젝트가 정해져 아래로 내려가면, 보이던 줄일 때만 따라간다
const inList = row => {
  if (!row) return false
  const at = row.getBoundingClientRect()
  const all = [$('works'), $('history')].map(box => box.getBoundingClientRect())
  return at.height > 0 && all.every(box => at.bottom > box.top && at.top < box.bottom)
}
export function drawWorks() {
  if (pressing) return void (ui.stale = true)
  drawPages() // 도구를 만든 일을 지웠거나 보고 있는 도구가 바뀌었을 수 있다
  if (naming) return
  // hitOf: 찾은 일마다 맞은 말과 그 말에 든 낱말
  const groups = new Map()
  const words = wordsOf($('find').value.toLowerCase())
  const hitOf = new Map()
  // 학년도는 3월에 시작한다
  const yearOf = w => {
    const d = new Date(w.updated)
    return d.getFullYear() - (d.getMonth() < 2 ? 1 : 0)
  }
  const thisYear = yearOf({updated: Date.now()})
  const has = w => {
    if (!words.length) return true
    const {all, hits} = findIn(
      [w.title, w.project, `${yearOf(w)}학년도`, ...w.documents.map(d => d.name)].join('\n'),
      w.messages,
      words
    )
    if (all === words.length && hits[0]) hitOf.set(w.id, hits[0])
    return all === words.length
  }
  const go = id => {
    const hit = hitOf.get(id)
    hit ? goFound(id, hit.n, hit.found) : visit(id)
  }
  // 맞은 말이 있으면 그 말을 한 때
  const dated = w => day(hitOf.has(w.id) ? w.messages[hitOf.get(w.id).n].at : w.updated)
  const passage = w => {
    const hit = hitOf.get(w.id)
    if (!hit) return []
    const line = el('small', '', {className: 'passage'})
    line.append(...excerpt(bodyOf(w.messages[hit.n]), hit.found).map(([part, on]) => (on ? el('strong', part) : part)))
    return [line]
  }
  const main = ui.works.find(w => w.id === MAIN)
  const room = markMenu()
  if (!room && !ui.board && !ui.paged) missed.delete(ui.place)
  $('main').setAttribute('aria-current', !room && ui.current === MAIN && !ui.board && !ui.paged)
  $('today').setAttribute('aria-current', !room && ui.board === 'today')
  $('remotes').setAttribute('aria-current', !room && ui.board === 'remote')
  for (const id of ['new', 'newtop']) $(id).setAttribute('aria-current', !room && ui.current == null)
  const fresh = $('new')
  const held = document.activeElement === fresh
  fresh.hidden = words.length > 0
  fresh.replaceChildren(
    '+ 새 일',
    ...(toCheck(null) && ui.place !== null
      ? [el('small', '살피는 중', {title: toCheck(null)})]
      : missed.has(null) || missed.has('bare')
        ? [el('small', '못 보냄', {className: 'fail'})]
        : [])
  )
  // 메뉴와 목록의 아테나에 함께 보인다
  const mainMark = () =>
    toCheck(MAIN)
      ? [el('small', '살피는 중', {title: toCheck(MAIN), className: 'new'})]
      : missed.has(MAIN)
        ? [el('small', '못 보냄', {className: 'fail'})]
        : main?.state === 'working'
          ? [el('small', kept.working)]
          : main && isNew(main)
            ? [el('small', '새 답', {className: 'new'})]
            : main?.protect === false
              ? [el('small', '보호 끔')]
              : []
  $('main').replaceChildren('아테나', ...mainMark())
  // 흔한 말로 수백 개가 맞으면 다 그리느라 타자가 밀린다
  const every = ui.works.filter(w => w !== main && !w.remote && has(w))
  const found = words.length && wide !== $('find').value ? every.slice(0, 60) : every
  const rest = every.slice(found.length)
  const mainHit = words.length > 0 && main && has(main)
  const errands = main && !words.length ? errandsOf(main) : []
  const home = found.filter(w => groupOf(w) === HOME || errands.includes(w))
  if (home.length || !words.length || mainHit) groups.set(HOME, home)
  if (found.some(w => groupOf(w) === PINNED)) groups.set(PINNED, [])
  for (const w of found) {
    const key = groupOf(w)
    if (key !== HOME) groups.set(key, [...(groups.get(key) || []), w])
  }
  // 여기에 보일 일이 없는 프로젝트
  for (const name of projects)
    if (
      !groups.has(name) &&
      words.every(word => name.toLowerCase().includes(word)) &&
      !rest.some(w => w.project === name)
    )
      groups.set(name, [])
  // 보관한 일은 늘 맨 아래
  if (groups.has(ARCHIVED)) {
    const list = groups.get(ARCHIVED)
    groups.delete(ARCHIVED)
    groups.set(ARCHIVED, list)
  }
  const mainRow = () => {
    const b = el('button', '', {type: 'button', title: when(main.updated), onclick: () => go(MAIN)})
    b.setAttribute('aria-current', !room && ui.current === MAIN && !ui.board && !ui.paged)
    b.dataset.id = MAIN
    b.append(
      el('b', '아테나'),
      el('span', main.messages.length ? dated(main) : ''),
      ...passage(main),
      ...(words.length ? [] : mainMark())
    )
    return b
  }
  const markOf = w => {
    const asks = asksOf(w).length
    return toCheck(w.id)
      ? [el('small', toCheck(w.id), {className: 'new'})]
      : missed.has(w.id)
        ? [el('small', MISSED, {className: 'fail'})]
        : kept[w.state]
          ? [
              el(
                'small',
                w.state === 'working' ? brief(w.status) : (w.state === 'failed' && w.fail?.short) || kept[w.state],
                {className: w.state === 'failed' ? 'fail' : ''}
              )
            ]
          : asks
            ? [el('small', `정할 것 ${asks}개`, {className: 'ask-left'})]
            : planned(w)
              ? [el('small', '계획을 세웠습니다', {className: 'ask-left'})]
              : isNew(w)
                ? [el('small', '새 답', {className: 'new'})]
                : []
  }
  // short: 아테나 아래의 바로가기. 보는 일이면 제 묶음의 줄 대신 이 줄을 짚는다
  const shortcut = (w, name) => name === HOME && groupOf(w) !== HOME
  const workRow = (w, name) => {
    const short = shortcut(w, name)
    const button = el('button', '', {
      type: 'button',
      title: `${w.title}\n${when(w.updated)}`,
      className: name === HOME ? 'errand' : '',
      onclick: () => go(w.id)
    })
    button.setAttribute('aria-current', !room && w.id === ui.current && (name === HOME || !errands.includes(w)))
    button.dataset[short ? 'errand' : 'id'] = w.id
    button.append(
      el('b', w.title),
      el('span', `${w.protect === false ? '보호 끔 · ' : ''}${dated(w)}`),
      ...passage(w),
      ...markOf(w)
    )
    return button
  }
  const mine = ui.works.find(w => w.id === ui.current)
  const group = mine && groupOf(mine)
  const row = () => $('works').querySelector('[aria-current=true]')
  const followed = sat.id === ui.current && sat.group !== group && inList(row())
  $('works').replaceChildren(
    ...(words.length && !groups.size ? [el('p', '찾는 말이 들어간 일이 없습니다.')] : []),
    ...[...groups].flatMap(([name, list]) => {
      // 프로젝트마다 최근 3개, 아테나 아래에는 5개만 보인다. 보고 있는 일, 하는 중이거나 끝내지 못한 일은 늘 보이고, 아테나 아래에서는
      // 처리할 것이 남은 일과 바로가기도 늘 보인다. 보관한 일은 아직 보지
      // 않은 답이나 실패가 있을 때만 보인다.
      const most = name === HOME ? 5 : 3
      const all = words.length > 0 || opened.has(name) || name === PINNED
      const recent = list.filter(w => !shortcut(w, name)).slice(0, most)
      const seen = list.filter(
        w =>
          all ||
          missed.has(w.id) ||
          (name === HOME && (errands.includes(w) || ui.held.some(x => x.w.id === w.id))) ||
          (name === ARCHIVED
            ? isNew(w)
            : recent.includes(w) || w.id === ui.current || ['working', 'failed'].includes(w.state))
      )
      const rest = list.filter(w => !seen.includes(w))
      const left = rest.reduce((sum, w) => sum + asksOf(w).length, 0)
      let year = thisYear
      const label = typeof name === 'symbol' ? name.description : name
      return [
        name === HOME && main && (mainHit || !words.length) ? mainRow() : groupHead(name),
        ...(name === HOME && !words.length ? [fresh] : []),
        ...(list.length || name === HOME
          ? []
          : [
              el(
                'p',
                ui.works.some(w => w !== main && w.project === name)
                  ? '고정하거나 보관한 일만 있습니다.'
                  : '아직 일이 없습니다.',
                {className: 'none'}
              )
            ]),
        ...seen.flatMap(w => {
          const button = workRow(w, name)
          if (shortcut(w, name)) return [button]
          // 오른쪽 단추: 이름 바꾸기와 지우기. 이름은 그 자리에서 고치고 Enter로 정한다.
          const menu = async () => {
            const pick = await call('workMenu', {id: w.id, pinned: pins.has(w.id), archived: stash.has(w.id)}).catch(
              () => ''
            )
            if (pick === 'pin') return pin(w.id)
            if (pick === 'archive') {
              archive(w.id)
              return notice(
                !stash.has(w.id)
                  ? '보관한 일에서 꺼냈습니다.'
                  : w.id === ui.current
                    ? '보관했습니다. 다른 일을 열면 목록 맨 아래 "보관한 일"로 옮겨집니다.'
                    : ui.works.find(x => x.id === w.id)?.state === 'working'
                      ? '보관했습니다. 일이 끝나면 목록 맨 아래 "보관한 일"로 옮겨집니다.'
                      : '보관했습니다. 목록 맨 아래 "보관한 일"에 있습니다.',
                false
              )
            }
            if (pick?.save) return quiet(keepTalk(w.id, pick.save === 'masked'))
            // ''이면 프로젝트에서 뺀다
            if (pick && typeof pick === 'object' && 'move' in pick)
              return quiet(moveWork(w.id, pick.move).then(tellMoved))
            if (pick === 'move:new')
              return askProject({
                title: '새 프로젝트로 옮기기',
                about: `"${w.title}" 일을 새 프로젝트로 옮깁니다.`,
                value: '',
                label: '옮기기',
                go: name => moveWork(w.id, name),
                done: async name => tellMoved(name)
              })
            if (pick === 'remove') {
              button.disabled = true
              quiet(removeWorks([w.id]))
            }
            // 메뉴가 떠 있는 사이 목록을 다시 그렸을 수 있다
            const live = [...$('works').querySelectorAll('button')].find(b => b.dataset.id === w.id)
            if (pick !== 'rename' || !live) return
            // stay: Enter·Esc로 끝냈으면 그 줄에 초점을 둔다
            const name = live.querySelector('b')
            const end = (keep, stay) => {
              if (!naming) return
              naming = false
              name.contentEditable = 'false'
              const title = name.textContent.trim()
              ;(keep && title && title !== w.title ? call('rename', {id: w.id, title}) : Promise.resolve())
                .catch(() => {})
                .finally(async () => {
                  await reload()
                  draw()
                  if (stay && document.activeElement === document.body)
                    $('works').querySelector(`[data-id="${w.id}"]`)?.focus()
                })
            }
            naming = true
            name.contentEditable = 'plaintext-only'
            name.focus()
            getSelection().selectAllChildren(name)
            name.onkeydown = e => {
              e.stopPropagation()
              if ((e.key === 'Enter' || e.key === 'Escape') && !e.isComposing) {
                e.preventDefault()
                end(e.key === 'Enter', true)
              }
            }
            name.onkeyup = e => e.preventDefault()
            name.onclick = e => e.stopPropagation()
            name.onblur = () => end(true)
          }
          button.oncontextmenu = event => {
            event.preventDefault()
            menu()
          }
          // 지난 학년도의 일은 그 학년도 이름 아래에 둔다. 올해 일만 있으면 아무것도 붙지 않는다.
          const turned = yearOf(w) !== year
          year = yearOf(w)
          return [
            ...(turned ? [el('small', `${yearOf(w)}학년도`, {className: 'year'})] : []),
            button,
            ...(w.id === ui.current && !room ? [dots(w.title, '이름 바꾸기, 옮기기, 지우기 등', menu)] : []),
            ...(w.id === ui.current && w.documents.some(layered) ? [versionBox(w)] : [])
          ]
        }),
        ...(name === HOME && groups.size === 1 && !list.length && !words.length
          ? [el('p', '맡기신 일이 프로젝트별로 여기에 쌓입니다.')]
          : []),
        ...(rest.length || (all && !words.length && (list.length > most || name === ARCHIVED) && name !== PINNED)
          ? [
              el(
                'button',
                rest.length
                  ? `${name === ARCHIVED ? '펴기' : '그 밖의'} ${rest.length}개${left ? `, 정할 것 ${left}개` : ''}`
                  : name === ARCHIVED
                    ? '접기'
                    : '최근 것만 보기',
                {
                  type: 'button',
                  className: name === HOME ? 'rest errand' : 'rest',
                  onclick: () => {
                    all ? opened.delete(name) : opened.add(name)
                    drawWorks()
                    ;[...$('works').querySelectorAll('.rest')].find(b => b.title === label)?.focus()
                  },
                  title: label
                }
              )
            ]
          : [])
      ]
    })
  )
  if (rest.length)
    $('works').append(
      el('button', `그 밖에 찾은 일 ${rest.length}개`, {
        type: 'button',
        className: 'rest',
        onclick: () => {
          wide = $('find').value
          drawWorks()
          $('find').focus()
        }
      })
    )
  // 찾는 동안에는 감추되 단축키로 누를 수 있게 남긴다
  if (words.length) $('works').append(...foundElse(words), fresh)
  if (held) fresh.focus({preventScroll: true})
  sat = {id: ui.current, group}
  if (followed) row()?.scrollIntoView({block: 'nearest'})
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  $('addproject').onclick = () =>
    askProject({
      title: '새 프로젝트',
      value: '',
      label: '만들기',
      go: name => call('addProject', {name}),
      done: async name => {
        await loadProjects()
        $('find').value = ''
        drawWorks()
        seeProject(name)
      }
    })
  $('side').addEventListener(
    'pointerdown',
    event => {
      pressing = event.button === 0
    },
    true
  )
  addEventListener(
    'click',
    () => {
      pressing = false
    },
    true
  ) // 누른 것이 정해졌다
  for (const end of ['pointerup', 'pointercancel'])
    addEventListener(
      end,
      () =>
        setTimeout(() => {
          pressing = false
          if (ui.stale) {
            ui.stale = false
            drawWorks()
          }
        }),
      true
    )
}

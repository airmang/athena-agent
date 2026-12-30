// 가운데에 여는 방의 틀, 스킬, 에이전트, 기억한 것
import {ui} from './state.mjs'
import {rich} from '../rich.mjs'
import {grouped} from '../skills.mjs'
import {$, el} from './dom.mjs'
import {
  anew,
  before,
  work,
  nameOf,
  on,
  workerOf,
  MAIN,
  raised,
  hush,
  pass,
  seatNotice,
  notice,
  turnAway,
  call,
  quiet
} from './base.mjs'
import {writing, filled, choose, saveDrafts} from './draft.mjs'
import {show} from './faces.mjs'
import {draw} from './draw.mjs'
import {jot} from './verify.mjs'
import {drawNudge, openly, foldModel} from './model.mjs'
import {drawSide} from './waits.mjs'
import {DOORS, drawWorks} from './works.mjs'
import {historyList} from './pages.mjs'
import {loadBoard} from './board.mjs'
import {consent} from './connect.mjs'
import {calm} from './keys.mjs'
import {drawLooks} from './plugins.mjs'
import {showPane} from './settings.mjs'

// 메뉴에서 여는 화면. 왼쪽에 목록, 오른쪽에 고른 것을 크게 보인다.
export const roomRow = (label, note, on, onclick) => {
  const row = el('button', '', {
    type: 'button',
    onclick: () => {
      turnAway()
      onclick()
    }
  })
  row.append(el('b', label), ...(note ? [el('small', note)] : []))
  row.setAttribute('aria-current', on)
  return row
}
// 목록을 새로 그려도 키보드 초점은 고른 줄에 남긴다. 지우기를 눌러 초점이 사라졌을 때도 그렇다.
export const fill = (list, rows) => {
  const at = document.activeElement
  const held = at === document.body || at.disabled || list.contains(at)
  list.replaceChildren(...rows)
  if (held) (list.querySelector('[aria-current=true]') || list.closest('.room').querySelector('.back')).focus()
}
let opener = null // 화면 전체를 연 단추. 닫으면 초점이 돌아간다
export const leave = () => {
  foldModel()
  const room = document.querySelector('.room[open]')
  ui.wanted = ''
  if (!room) return
  pass()
  room.close()
  $('pad').prepend($('padhead'))
  if (raised === room) hush()
  seatNotice()
  ui.known = ui.learning = null
  drawNudge() // 학사일정, 명단, 말투를 정하고 돌아왔을 수 있다
  drawSide(work())
  drawWorks()
  if (ui.board) quiet(loadBoard()) // 시간표, 맡은 일, 학사일정을 바꾸고 돌아왔을 수 있다
}
export const enter = box => {
  if (box.open || ui.wanted !== box.id) return
  opener = $('works').contains(document.activeElement) ? $('find') : document.activeElement
  calm()
  pass()
  const old = document.querySelector('.room[open]')
  old?.close()
  if (old && raised === old) hush()
  ;(['clock', 'year', 'names'].includes(DOORS[box.id]) ? box : $('pad')).prepend($('padhead')) // 교무수첩의 탭 줄은 하나를 옮겨 쓴다
  box.show()
  seatNotice()
  drawSide(work())
  drawWorks()
}
// 나가는 길은 둘이다. 화면 전체는 대화로 돌아가고, 옆자리는 닫는다. 초점은 연 단추로 돌아간다.
// 내 페이지 목록은 그사이 다시 그렸을 수 있어 같은 페이지 줄로 돌아간다
export const back = () => {
  leave()
  const again =
    !opener?.isConnected && opener?.dataset.id && $('mypages').querySelector(`[data-id="${opener.dataset.id}"]`)
  ;(again || (opener?.checkVisibility() ? opener : $('input'))).focus()
}
// 기다리는 것과 개인정보 보호를 닫으면 목록으로 돌아가고, 목록을 닫으면 접힌다. all이면 한 번에 접는다.
export const shut = all => {
  const panel = !$('history').hidden ? '' : before
  ui.wanted = ''
  ui.side = all === true ? '' : panel
  drawSide(work())
  ;(ui.side === '' && !ui.from?.closest('#rail, #form')
    ? document.querySelector('[data-side=history]')
    : ui.from?.checkVisibility()
      ? ui.from
      : $('main')
  ).focus()
  ui.from = null
}
// 스킬. 처음부터 든 것은 묶음으로, 교사와 만들거나 받은 것은 맨 위에 보인다. 끄기와 내보내기는 기억한 것에서 한다.
// 에이전트의 글(role-)은 에이전트 화면에서 본다.
export const skillGroups = (list, learned) => [
  ...((learned = learned.filter(s => !s.text.startsWith('role-'))).length
    ? [
        [
          '함께 익힌 것',
          learned.map(s => ({
            id: s.id,
            name: s.text,
            about: s.about || '',
            own: s,
            say: `‘${s.text}’ 스킬대로 해 주세요.`
          }))
        ]
      ]
    : []),
  ...grouped(list)
]
let skill = ''
export async function showSkills() {
  ui.wanted = 'skillroom'
  const [list, {skills}] = await Promise.all([call('skills'), call('learned')])
  const box = $('skillroom')
  const article = box.querySelector('article')
  const groups = skillGroups(list, skills)
  const all = groups.flatMap(([, skills]) => skills)
  const show = chosen => {
    fill(
      box.querySelector('.list'),
      groups.flatMap(([name, skills]) => [
        el('h2', name),
        ...skills.map(s =>
          roomRow(s.name, s.about, s === chosen, () => {
            skill = s.id
            show(s)
          })
        )
      ])
    )
    box.querySelector('header').hidden = article.hidden = !chosen
    if (!chosen) return
    box.querySelector('header b').textContent = chosen.name
    article.replaceChildren(
      el('p', chosen.about),
      ...(chosen.needs ? [el('h3', '있으면 좋은 자료'), el('p', chosen.needs)] : []),
      el('h3', '이렇게 맡깁니다'),
      el('p', openly(chosen.say)),
      el('button', '맡기기', {
        type: 'button',
        onclick: () => {
          leave()
          $('new').onclick()
          jot(chosen.say)
        }
      }),
      ...(chosen.own
        ? [
            el('button', '읽고 고치기', {
              type: 'button',
              className: 'folder',
              onclick: () => {
                ui.reading = learnedKey(chosen.own)
                quiet(showLearned())
              }
            })
          ]
        : [el('small', '맡기기를 누르면 이 말이 새 일의 입력칸에 적힙니다. 고쳐서 자료와 함께 보내세요.')])
    )
  }
  show(all.find(s => s.id === skill) || all[0])
  enter(box)
}
export const agentDrafts = new Map() // 저장하지 않은 글. 다른 에이전트나 화면에 다녀와도 남는다
// 에이전트. 이름, 맡길 일, 말투, 일하는 방법, 쓰는 스킬, AI를 한 자리에서 정한다. 큰일을 나눠 맡는 담당과 같은 것이다.
export async function showAgents() {
  ui.wanted = 'agentroom'
  const [team, list, {skills}, faces] = await Promise.all([
    call('agents'),
    call('skills'),
    call('learned'),
    call('faces')
  ])
  const box = $('agentroom')
  const article = box.querySelector('article')
  ui.agents = team
  ui.crew = faces // 대화로 막 만든 에이전트의 이름도 새 일의 제목 아래에 보이게 함께 받는다
  const [head, talk, give, drop] = box.querySelector('header').children
  const made = team.filter(a => a.made)
  const base = team.filter(a => !a.made)
  const called = a => ui.crew.find(f => f.seat === a.seat)?.name || a.title
  // 처음부터 함께하는 기본 에이전트. 정하는 곳은 설정이라 여기서는 그리로 잇는다
  const me = {seat: 'athena', title: '아테나', does: '선생님과 이야기하고, 맞는 에이전트에게 일을 시킵니다.'}
  const chosen = ui.picked_ === '' ? null : team.find(a => a.seat === ui.picked_) || me
  ui.picked_ = chosen?.seat || ''
  const row = a => {
    const line = roomRow(called(a), a.does, a === chosen, () => {
      ui.picked_ = a.seat
      quiet(showAgents())
    })
    line.prepend(portrait(a.seat, called(a)))
    return line
  }
  fill(box.querySelector('.list'), [
    el('h2', '기본 에이전트'),
    row(me),
    ...(made.length ? [el('h2', '내 에이전트'), ...made.map(row)] : []),
    el('h2', '처음부터 있는 에이전트'),
    ...base.map(row)
  ])
  $('addagent').setAttribute('aria-current', !chosen)
  head.textContent = chosen ? called(chosen) : '새 에이전트'
  talk.hidden = !chosen
  talk.textContent = chosen === me ? '아테나와 대화하기' : '대화 시작'
  talk.onclick = () => {
    leave()
    if (chosen === me) return choose(MAIN)
    anew(null, d => d.agent === chosen.seat)
    choose(null, {project: filled(writing(null)) ? null : '', agent: chosen.seat})
    $('protect').checked = true
    draw()
    $('input').focus()
  }
  give.hidden = !chosen?.item
  give.onclick = () =>
    quiet(
      call('giveSkill', chosen.item).then(done => {
        if (done) notice('내보냈습니다.')
      })
    )
  drop.hidden = !chosen?.item
  drop.textContent = chosen?.made ? '지우기' : '처음대로'
  drop.onclick = () =>
    quiet(
      call('dropAgent', {seat: chosen.seat, title: called(chosen)}).then(done => {
        if (!done) return
        agentDrafts.delete(chosen.seat)
        if (ui.newAgent === chosen.seat && chosen.made) ui.newAgent = ''
        if (chosen.made) ui.picked_ = 'athena'
        return drawLooks().then(showAgents)
      })
    )

  if (chosen === me) {
    const go = (label, about, pane) =>
      roomRow(label, about, false, () => {
        ui.wanted = 'settings'
        enter($('settings'))
        showPane(pane)
      })
    const links = el('div', '', {className: 'list'})
    const ai = on() && nameOf(workerOf())
    links.append(
      go('캐릭터와 이름', '그림과 부르는 이름을 바꿉니다.', 'looks'),
      go('말투와 태도', '아테나가 늘 지키는 말투와 일하는 방법을 고칩니다.', 'soul'),
      go('쓰는 AI', `${ai ? `지금은 ${ai}입니다. ` : ''}모델은 입력칸 아래에서 고릅니다.`, 'ais')
    )
    article.replaceChildren(el('p', me.does), links)
    article.scrollTop = 0
    article.dataset.seat = 'athena'
    return enter(box)
  }
  const now = agentDrafts.get(ui.picked_) || {
    title: chosen?.title || '',
    does: chosen?.does || '',
    tone: chosen?.tone || '',
    how: chosen?.how || '',
    uses: chosen?.uses || [],
    ai: chosen?.ai || '',
    name: ui.crew.find(f => f.seat === ui.picked_)?.name || ''
  }
  const form = el('form', '', {className: 'agentform'})
  const field = (name, about, input) => {
    const label = el('label', name)
    if (about) label.append(el('small', about))
    label.append(input)
    return label
  }
  const title = el('input', '', {
    name: 'title',
    defaultValue: chosen && !chosen.made ? now.name : now.title,
    maxLength: 12,
    required: !chosen || chosen.made,
    placeholder: chosen && !chosen.made ? chosen.title : '예: 통계 도우미',
    autocomplete: 'off'
  })
  const area = (name, rows, maxLength, placeholder) =>
    el('textarea', '', {name, defaultValue: now[name], rows, maxLength, placeholder})
  const does = area('does', 2, 200, '예: 설문과 성적 자료를 집계해 표와 짧은 해설로 정리한다')
  does.required = true
  const tone = area('tone', 2, 1000, '예: 짧고 또박또박하게, 결론부터 말한다')
  const how = area(
    'how',
    6,
    8000,
    '예: 먼저 빠진 값과 이상한 값을 알린다. 반별 평균과 표준편차부터 낸다. 순위는 매기지 않는다.'
  )
  // 스킬은 이름으로 적어 둔다. 지금은 없는 스킬도 고른 채로 남겨 저장하며 말없이 빠지지 않게 한다
  const known = [
    ...skills.filter(s => !s.text.startsWith('role-')).map(s => ({id: s.text, name: s.text, about: s.about})),
    ...grouped(list).flatMap(([, all]) => all)
  ]
  const all = [
    ...known,
    ...now.uses
      .filter(id => !known.some(s => s.id === id))
      .map(id => ({id, name: id, about: '지금은 없거나 꺼 둔 스킬입니다'}))
  ]
  const uses = el('details', '', {className: 'uses'})
  const count = el('summary')
  const tell = () => {
    const n = uses.querySelectorAll(':checked').length
    count.textContent = n ? `쓰는 스킬 ${n}개` : '쓰는 스킬 고르기'
  }
  uses.append(
    count,
    el('small', '고르지 않아도 일에 맞는 스킬을 알아서 찾습니다. 꼭 따르게 할 것만 고르세요.'),
    ...all
      .sort((a, b) => now.uses.includes(b.id) - now.uses.includes(a.id))
      .map(s => {
        const label = el('label')
        label.append(
          el('input', '', {type: 'checkbox', value: s.id, checked: now.uses.includes(s.id)}),
          el('b', s.name),
          el('small', s.about)
        )
        return label
      })
  )
  tell()
  const ai = el('select', '', {name: 'ai'})
  const others = ui.ais.filter(a => a.state === 'on')
  ai.append(
    new Option('지금 고른 AI', ''),
    ...others.map(a => new Option(a.name, a.id)),
    ...(now.ai && !others.some(a => a.id === now.ai) ? [new Option(`${nameOf(now.ai)} (연결이 끊김)`, now.ai)] : [])
  )
  ai.value = now.ai
  const lines = el('div', '', {className: 'row'})
  const save = el('button', chosen ? '저장하기' : '에이전트 추가하기')
  const stop = el('button', chosen ? '고치지 않기' : '그만두기', {
    type: 'button',
    className: 'folder',
    hidden: !agentDrafts.has(ui.picked_),
    onclick: () => {
      agentDrafts.delete(ui.picked_)
      saveDrafts()
      quiet(showAgents())
    }
  })
  lines.append(save, stop)
  const base_ = Boolean(chosen && !chosen.made)
  const read = () => ({
    title: base_ ? chosen.title : title.value,
    name: base_ ? title.value : '',
    does: does.value,
    tone: tone.value,
    how: how.value,
    uses: [...uses.querySelectorAll(':checked')].map(c => c.value),
    ai: ai.value
  })
  form.append(
    ...(chosen ? [drawFaceRow(chosen.seat, called(chosen))] : []),
    field(base_ ? '부르는 이름' : '이름', '', title),
    field('맡길 일', '아테나가 이것을 보고 어느 일을 시킬지 정합니다.', does),
    field('말투', '', tone),
    field('일하는 방법', '순서, 꼭 지킬 것, 하지 말 것을 적습니다.', how),
    uses,
    field('쓸 AI', '', ai),
    ...(chosen?.lost
      ? [
          el('p', '정해 둔 AI의 연결이 끊겨 있습니다. 다시 연결하거나 다른 AI를 골라 저장해 주세요.', {
            className: 'warn'
          })
        ]
      : []),
    el('small', '적은 글은 AI에 보냅니다. 학생 이름이나 연락처는 적지 마세요. 기억은 아테나와 함께 씁니다.'),
    lines
  )
  const mine = ui.picked_ // 다른 에이전트를 누른 뒤 새 폼이 뜨기 전에 적은 것도 제 자리에 남는다
  form.oninput = () => {
    agentDrafts.set(mine, read())
    saveDrafts()
    stop.hidden = false
    tell()
  }
  form.onsubmit = event => {
    event.preventDefault()
    const next = read()
    const seat = mine
    const go = () => {
      save.disabled = true
      save.textContent = '살피는 중'
      return quiet(
        call('keepAgent', {...next, seat})
          .then(async at => {
            if (base_) await call('nameFace', {seat, name: next.name})
            agentDrafts.delete(seat)
            saveDrafts()
            if (ui.picked_ === seat) ui.picked_ = at
            notice(
              seat
                ? '저장했습니다. 다음에 하는 말부터 따릅니다.'
                : '에이전트를 추가했습니다. "대화 시작"을 눌러 바로 맡겨 보세요.'
            )
            await drawLooks()
            if (box.open) await showAgents()
          })
          .finally(() => {
            save.disabled = false
            save.textContent = seat ? '저장하기' : '에이전트 추가하기'
          })
      )
    }
    // 처음 쓰는 AI면 보낼 곳을 확인받는 화면이 대화 자리에 뜬다
    if (next.ai && next.ai !== chosen?.ai) {
      consent(next.ai, null, go)
      if (ui.joining === 'agree') leave()
    } else go()
  }
  // 다른 에이전트를 고르면 맨 위부터 보인다
  article.replaceChildren(form)
  if (article.dataset.seat !== ui.picked_) article.scrollTop = 0
  article.dataset.seat = ui.picked_
  enter(box)
}
// 작은 얼굴 하나. 그림이 없으면 이름 첫 글자를 둔다.
function portrait(seat, name) {
  const face = ui.crew.find(f => f.seat === seat)
  const box = el('i', face?.poses ? '' : name.slice(0, 1), {
    className: face?.pick ? 'portrait plain' : 'portrait',
    ariaHidden: 'true'
  })
  if (face?.poses) {
    const inner = el('span')
    show(inner, face.poses.rest)
    box.append(inner)
  }
  return box
}
// 고를 수 있는 캐릭터. 넣어 둔 그림이 있으면 맨 앞에 두어 언제든 돌아간다
let kinds
// 줄을 새로 그려 누르던 단추가 사라졌으면 고른 캐릭터에, 없으면 묶음에 초점을 둔다. 그사이 글을 적고 있었으면 두지
// 않는다
export const holdKind = async redraw => {
  const typing = document.activeElement.matches('input, textarea')
  await redraw()
  if (typing || document.activeElement !== document.body) return
  const box = document.querySelector('.room[open] .kinds')
  ;(box?.querySelector('[aria-pressed=true]') || box)?.focus()
}
export function drawKinds(face, again) {
  const box = el('div', '', {className: 'kinds'})
  box.role = 'group'
  box.ariaLabel = '캐릭터 고르기'
  box.tabIndex = -1
  const fill = () =>
    box.replaceChildren(
      ...[...(face.own ? [{id: '', title: '내 그림', look: face.own}] : []), ...kinds].map(kind => {
        const pic = el('span', '', {className: 'look', ariaHidden: 'true'})
        const item = el('button', '', {
          type: 'button',
          onclick: () => quiet(call('pickFace', {seat: face.seat, id: kind.id}).then(again))
        })
        pic.style.setProperty('--src', `url(${kind.look.src})`)
        pic.style.setProperty('--n', kind.look.n)
        item.ariaPressed = String(Boolean(face.poses) && face.pick === kind.id)
        item.append(pic, kind.title)
        return item
      })
    )
  if (kinds) fill()
  else
    quiet(
      call('faceKinds').then(list => {
        kinds = list
        fill()
      })
    )
  return box
}
function drawFaceRow(seat, name) {
  const face = ui.crew.find(f => f.seat === seat)
  const row = el('div', '', {className: 'row facerow'})
  const pick = el('button', '내 그림 고르기', {type: 'button'})
  const again = () => holdKind(() => drawLooks().then(() => $('agentroom').open && showAgents()))
  pick.onclick = () => {
    pick.disabled = true
    pick.textContent = '그림을 나누는 중'
    quiet(call('drawFace', {seat}).finally(again))
  }
  row.append(
    portrait(seat, name),
    pick,
    ...(face?.pick && !face.own
      ? [
          el('button', '캐릭터 빼기', {
            type: 'button',
            onclick: () => quiet(call('pickFace', {seat, id: ''}).then(again))
          })
        ]
      : face?.own && !face.pick
        ? [el('button', '그림 빼기', {type: 'button', onclick: () => quiet(call('clearFace', {seat}).then(again))})]
        : []),
    drawKinds({...face, seat}, again)
  )
  return row
}
export const rewriting = new Map() // 기억한 것을 고쳐 쓰다 만 글(항목마다). 다른 줄을 보거나 화면을 닫아도 남는다
// 쓰는 사이 AI가 스킬을 고쳐도 쓴 글을 찾는다
const rewriteKey = item => (item.kind === 'skill' ? 'skill/' + item.id : learnedKey(item))
const learnedKey = item => [item.kind, item.id, item.text, item.mark, item.off].join('/')
export async function showLearned(again) {
  // again: 열려 있을 때만 다시 그린다
  if (!again) ui.wanted = 'memory'
  const {on, memory, skills, changed, off, history} = await call('learned')
  const box = $('memory')
  const [head, use, give, allow, fix, turn, button] = box.querySelector('header').children
  if (again && !box.open) return
  for (const item of off) (item.kind === 'skill' ? skills : memory).push(item) // 꺼 둔 것은 목록 끝에 둔다
  const log = {kind: 'history', id: '', text: '기억이 바뀐 내역', about: `최근 ${history.length}건`}
  // role-로 시작하는 이름은 앱이 붙인 것이다
  const items = [...memory, ...skills, ...changed, ...(history.length ? [log] : [])]
  const key = learnedKey
  const label = item => (item.kind === 'memory' && item.text.match(/^\[(담당|취향|학교 규칙)\]\s*/)) || ['', '']
  const name = item => (item.kind === 'skill' && item.about) || item.text.slice(label(item)[0].length)
  const id = item => (item.text.startsWith('role-') ? '에이전트' : item.text)
  const chosen = items.find(item => key(item) === ui.reading) || items[0]
  ui.reading = chosen ? key(chosen) : ''
  const rows = list =>
    list.map(item =>
      roomRow(
        name(item),
        [item.off && '꺼 둠', label(item)[1], item.kind === 'skill' ? item.about && id(item) : item.about]
          .filter(Boolean)
          .join(' · '),
        item === chosen,
        () => {
          ui.reading = key(item)
          quiet(showLearned(true))
        }
      )
    )
  fill(box.querySelector('.list'), [
    ...(on ? [] : [el('p', '학생 정보를 거르는 기능이 켜져 있지 않아 지금은 새로 기억하지 않습니다.')]),
    el('h2', '기억'),
    ...(memory.length ? rows(memory) : [el('p', '아직 없습니다. 올해 맡은 업무를 말씀해 주시면 기억합니다.')]),
    el('h2', '스킬'),
    ...(skills.length ? rows(skills) : [el('p', '함께 익히거나 받은 스킬이 아직 없습니다.')]),
    el('button', '처음부터 있는 스킬 보기', {type: 'button', className: 'folder', onclick: () => $('skills').click()}),
    ...(changed.length ? [el('h2', '처음부터 있던 스킬에서 바뀐 것'), ...rows(changed)] : []),
    ...(history.length ? [el('h2', '바뀐 내역'), ...rows([log])] : [])
  ])
  box.querySelector('header').hidden = box.querySelector('article').hidden = !chosen
  if (chosen?.kind === 'history') {
    head.textContent = '기억이 바뀐 내역'
    for (const b of [use, give, allow, fix, turn, button]) b.hidden = true
    box
      .querySelector('article')
      .replaceChildren(
        el(
          'p',
          '누가 언제 기억을 더하거나 뺐는지입니다. 매주 하는 기억 정리도 여기에 남습니다. AI가 뺀 기억은 다시 넣을 수 있습니다.'
        ),
        historyList(history, memory)
      )
  } else if (chosen) {
    button.hidden = false
    head.textContent = {memory: '기억', skill: '스킬', changed: '처음부터 있던 스킬에서 바뀐 것'}[chosen.kind]
    button.textContent = chosen.kind === 'changed' ? '처음으로 되돌리기' : '지우기'
    button.disabled = false
    button.onclick = () => {
      button.disabled = true
      quiet(
        call('forget', chosen)
          .then(gone => {
            if (gone) {
              rewriting.delete(rewriteKey(chosen))
              saveDrafts()
            }
          })
          .finally(() => showLearned(true))
      )
    }
    use.hidden = chosen.kind !== 'skill' || Boolean(chosen.off)
    use.onclick = () => {
      leave()
      $('new').onclick()
      $('input').value = `‘${chosen.text}’ 스킬대로 해 주세요. ${$('input').value}`
      $('input').dispatchEvent(new Event('input'))
    }
    give.hidden = chosen.kind === 'memory' || Boolean(chosen.off)
    give.onclick = () =>
      quiet(
        call('giveSkill', chosen).then(done => {
          if (done) notice('내보냈습니다.')
        })
      )
    // 스크립트가 든 스킬은 교사가 따로 허락해야 AI가 그 스크립트를 돌린다. 스킬이 바뀌면 허락이 사라진다.
    allow.hidden = chosen.kind !== 'skill' || Boolean(chosen.off) || !chosen.scripts?.length
    allow.textContent = chosen.allowed ? '스크립트 허락 취소' : '스크립트 허락하기'
    allow.disabled = false
    allow.onclick = () => {
      allow.disabled = true
      if (!chosen.allowed && chosen.parts?.length) allow.textContent = '필요한 것을 받는 중'
      quiet(call('allowScripts', {item: chosen, on: !chosen.allowed}).finally(() => showLearned(true)))
    }
    turn.hidden = chosen.kind === 'changed'
    turn.textContent = chosen.off ? '켜기' : '끄기'
    turn.disabled = false
    turn.onclick = () => {
      turn.disabled = true
      quiet(
        call('turn', {item: chosen, on: Boolean(chosen.off)})
          .then(done => {
            if (done !== false) ui.reading = key({...chosen, off: chosen.off ? undefined : true})
          })
          .finally(() => showLearned(true))
      )
    }
    const read = () =>
      box
        .querySelector('article')
        .replaceChildren(
          el('p', name(chosen)),
          ...(chosen.about ? [el('small', chosen.kind === 'skill' ? id(chosen) : chosen.about)] : []),
          ...(chosen.body ? rich(chosen.body) : [])
        )
    // 기억은 그 자리에서 고쳐 쓴다. [담당] 같은 갈래는 그대로 두고 글만 고친다.
    // 스킬은 설명 한 줄과 하는 방법을 고친다.
    fix.hidden = chosen.kind === 'changed' || Boolean(chosen.off)
    fix.disabled = false
    fix.onclick = event => {
      if (chosen.kind === 'skill') return fixSkill(event)
      const form = el('form', '', {className: 'rewrite'})
      const input = el('textarea', '', {
        value: rewriting.get(rewriteKey(chosen))?.[0] ?? name(chosen),
        maxLength: 900,
        ariaLabel: '고쳐 쓸 기억'
      })
      const row = el('div', '', {className: 'row'})
      const save = el('button', '저장하기')
      row.append(save, el('button', '그만두기', {type: 'button', onclick: drop}))
      form.append(input, el('small', '다음에 맡기는 일부터 고친 대로 따릅니다. 학생 정보는 적지 마세요.'), row)
      note(form, [input])
      form.onsubmit = event => {
        event.preventDefault()
        if (!input.value.trim()) return notice('비워 둘 수는 없습니다. 필요 없는 기억은 지우기를 눌러 주세요.')
        const text = label(chosen)[0] + input.value.trim()
        save.disabled = true
        call('rewrite', {item: chosen, text}).then(
          () => {
            rewriting.delete(rewriteKey(chosen))
            saveDrafts()
            ui.reading = key({...chosen, text})
            notice('고쳐 썼습니다.')
            return showLearned(true)
          },
          () => {
            save.disabled = false
          }
        )
      }
      box.querySelector('article').replaceChildren(form)
      fix.disabled = true
      if (event) input.focus()
    }
    // 쓰는 대로 적어 두고, 되살릴 때는 초점을 옮기지 않는다(event가 없다).
    const note = (form, fields) => {
      form.oninput = () => {
        rewriting.set(rewriteKey(chosen), [
          ...fields.map(f => f.value),
          ...(chosen.kind === 'skill' ? [chosen.mark] : [])
        ])
        saveDrafts()
      }
    }
    const drop = () => {
      rewriting.delete(rewriteKey(chosen))
      saveDrafts()
      read()
      fix.disabled = false
      fix.focus()
    }
    const fixSkill = event => {
      const form = el('form', '', {className: 'rewrite'})
      const [was, own, mark = chosen.mark] = rewriting.get(rewriteKey(chosen)) || [chosen.about, chosen.own]
      const about = el('textarea', '', {value: was, rows: 2, maxLength: 1000, disabled: !chosen.about})
      const body = el('textarea', '', {value: own, maxLength: 90000})
      const since = el(
        'p',
        '이 글을 쓰는 사이 스킬이 바뀌었습니다. 저장하면 바뀐 내용 대신 이 글이 들어갑니다. 바뀐 내용은 그만두기를 누르면 보입니다.',
        {className: 'warn', hidden: mark === chosen.mark}
      )
      const row = el('div', '', {className: 'row'})
      const save = el('button', '저장하기')
      const field = (name, input) => {
        const label = el('label', name)
        label.append(input)
        return label
      }
      row.append(save, el('button', '그만두기', {type: 'button', onclick: drop}))
      form.append(
        since,
        field('언제 쓰는 스킬인지', about),
        field('하는 방법', body),
        el(
          'small',
          `다음에 맡기는 일부터 고친 대로 따릅니다. 학생 정보는 적지 마세요.${chosen.body !== chosen.own ? ' 딸린 파일은 그대로 둡니다.' : ''}${chosen.allowed ? ' 고치면 스크립트 허락을 다시 받습니다.' : ''}`
        ),
        row
      )
      note(form, [about, body])
      form.onsubmit = event => {
        event.preventDefault()
        save.disabled = true
        call('rewriteSkill', {item: chosen, about: about.value, body: body.value}).then(
          mark => {
            rewriting.delete(rewriteKey(chosen))
            saveDrafts()
            ui.reading = key({...chosen, mark})
            notice('고쳐 썼습니다.')
            return showLearned(true)
          },
          () => {
            save.disabled = false
          }
        )
      }
      box.querySelector('article').replaceChildren(form)
      fix.disabled = true
      body.setSelectionRange(0, 0)
      if (event) body.focus({preventScroll: true})
    }
    if (rewriting.has(rewriteKey(chosen)) && !fix.hidden) fix.onclick()
    else read()
  }
  enter(box)
  // 스킬 화면에서 고른 것으로 왔을 때
  if (!again) box.querySelector('.list [aria-current=true]')?.scrollIntoView({block: 'nearest'})
}

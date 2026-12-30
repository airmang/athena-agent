// AI와 생각의 깊이 고르기, 처음 쓰는 안내
import {ui} from './state.mjs'
import {dayKey, nudges} from '../today.mjs'
import {examples} from '../skills.mjs'
import {$, el} from './dom.mjs'
import {
  newcomer,
  sends,
  work,
  down,
  standIn,
  chosen,
  settled,
  chosenAi,
  worker,
  MAIN,
  when,
  call,
  quiet
} from './base.mjs'
import {draw} from './draw.mjs'
import {jot, SETUP} from './verify.mjs'
import {enter} from './agents.mjs'
import {handOver, dateText} from './board.mjs'
import {consent} from './connect.mjs'
import {showPane} from './settings.mjs'

const learn = () => {
  if (ui.learning) return
  const mine = (ui.learning = {})
  quiet(
    Promise.all([call('today'), call('roster'), call('soul')])
      .then(([{year, duties}, {lists}, soul]) => {
        if (ui.learning === mine) ui.known = {year, duties, lists, mine: soul.mine}
      })
      .finally(() => {
        if (ui.learning === mine) {
          ui.learning = null
          if (ui.known) drawNudge()
        }
      })
  )
}
export function drawNudge() {
  const box = $('nudge')
  const gone = () => {
    box.hidden = true
    delete box.dataset.key
  }
  if (ui.current !== MAIN || $('first').hidden || newcomer()) return gone()
  if (!ui.known) return learn()
  const shut = JSON.parse(localStorage.getItem('nudgeShut') || '[]')
  const {setup, duty, event} = nudges(ui.known, shut)
  const today = dayKey(new Date())
  const key = JSON.stringify([setup, duty, event, today])
  if (box.dataset.key === key) return // 같은 것이면 다시 그리지 않아 초점이 남는다
  const row = (name, about, onclick) => {
    const button = el('button', '', {type: 'button', onclick})
    button.append(el('b', name), el('span', about))
    return button
  }
  const rows = setup
    ? setup.map(id =>
        row(...SETUP[id], () => {
          if (id === 'soul') {
            ui.wanted = 'settings'
            enter($('settings'))
            showPane('soul')
          } else $(id).click()
        })
      )
    : [
        ...(duty
          ? [
              row(duty.due < today ? '지난 마감' : '다가온 마감', `${duty.text} · ${dateText(duty.due)}까지`, () =>
                handOver(duty)
              )
            ]
          : []),
        ...(event
          ? [
              row('다가온 행사', `${event.name} · ${dateText(event.day)}`, () =>
                jot(`${dateText(event.day)} ${event.name} 준비에 필요한 서류를 만들어 줘.`)
              )
            ]
          : [])
      ]
  if (!rows.length) return gone()
  const head = el('h2', setup ? '먼저 해 두면 좋은 것' : '지금 해 볼 만한 일')
  head.append(
    el('button', '닫기', {
      type: 'button',
      title: setup ? '다시 보이지 않습니다. 메뉴와 설정에서 언제든 정할 수 있습니다' : '오늘은 보이지 않습니다',
      onclick: () => {
        localStorage.setItem(
          'nudgeShut',
          JSON.stringify([...shut.filter(s => s === 'setup'), setup ? 'setup' : dayKey(new Date())])
        )
        drawNudge()
        $('input').focus()
      }
    })
  )
  box.setAttribute('aria-label', head.firstChild.data)
  box.replaceChildren(head, ...rows)
  box.dataset.key = key
  box.hidden = false
}
export const openly = say => (say.endsWith(' ') ? `${say}…` : say) // 뒤를 이어 적는 본보기는 잘린 글로 보이지 않게 한다
export function drawHints() {
  $('hints').dataset.day = dayKey(new Date())
  $('hints').replaceChildren(
    el('h2', '예시'),
    ...examples().map(({name, say}) => {
      const row = el('button', '', {type: 'button', onclick: () => jot(say)})
      row.append(el('b', name), el('span', openly(say)))
      return row
    }),
    el('button', '스킬 모두 보기', {type: 'button', className: 'all', onclick: () => $('skills').click()})
  )
}
// 입력칸의 AI와 모델. 메인 대화와 새 일에서 고르면 앞으로 쓸 AI가 바뀌고, 맡긴 일에서 고르면 그 일만 바뀐다. 모델
// 목록은 헤르메스가 준 것뿐이다.
// 제공자 이름을 뗀 모델 이름
const bare = (a, model) =>
  a?.picked && model.startsWith(a.id + ':') ? model.slice(a.id.length + 1) : model.split(':').slice(1).join(':')
export const standing = () =>
  `${ui.ais.find(a => a.now).name} 사용량이 ${standIn().unsure ? '언제 다시 생기는지 몰라' : '다시 생기는'} ${when(standIn().until)}쯤까지 정해 두신 AI(${standIn().name})로 합니다.`
const DEPTHS = [
  ['default', '알아서'],
  ['low', '얕게'],
  ['medium', '보통'],
  ['high', '깊게'],
  ['xhigh', '아주 깊게']
]
export function drawModel() {
  const now = work()
  const own = chosenAi()
  const task = now && now.id !== MAIN ? now : null
  const busy = task?.state === 'working'
  const at = now?.state === 'working' ? now.ai || 'chatgpt' : worker()
  // 연결을 끊은 AI로 하던 일도 여기서 다른 AI로 바꾼다
  const me = ui.ais.find(a => a.id === at) || (task && ui.ais.length && {id: at, name: task.aiName || 'AI', gone: true})
  const model = task?.model && !me.gone ? bare(me, task.model) : me?.model
  $('brain').hidden = !me || Boolean(ui.joining)
  $('brain').textContent = me
    ? [me.name, model, ui.effort !== 'default' && DEPTHS.find(d => d[0] === ui.effort)?.[1]].filter(Boolean).join(' · ')
    : ''
  $('brain').disabled = ui.switching || sends.size > 0
  $('brain').title = $('brain').disabled
    ? '말을 보내고 나면 바꿀 수 있습니다.'
    : own
      ? '이 에이전트에 정해 둔 AI로 합니다. 에이전트 화면에서 바꿉니다.'
      : task
        ? '이 일의 AI와 모델, 생각하는 깊이 고르기'
        : standIn()
          ? standing()
          : 'AI와 모델, 생각하는 깊이 고르기'
  if ($('brain').hidden || $('brain').disabled) $('brains').hidden = true
  $('brain').setAttribute('aria-expanded', !$('brains').hidden)
  if ($('brains').hidden) return
  const held = $('brains').contains(document.activeElement)
  // 바꾸는 동안에는 보내지 못한다. 열어 둔 대화를 닫고 새 모델로 다시 여는 사이에 보낸 말이 옛 AI로 가지 않게 한다.
  const turn = async (a, m) => {
    ui.switching = true
    draw()
    try {
      if (task) await call('move', {id: task.id, ai: a.id, model: m})
      else {
        if (m && m !== a.model) await call('setModel', {ai: a.id, model: m})
        if (!settled(a)) await call('use', {ai: a.id})
        ui.ais = await call('ais', {})
      }
    } catch {
    } finally {
      ui.switching = false
      draw()
      $('input').focus()
    }
  }
  const pick = (a, m) => {
    const mine = a === (task ? me : chosen()) && m === (task ? model : a.model)
    const row = el('button', m || a.name, {
      type: 'button',
      role: 'menuitemradio',
      onclick: () => {
        foldModel()
        if (mine && (task || settled(a))) return
        if (!task && settled(a)) turn(a, m)
        else consent(a.id, null, () => turn(a, m))
      }
    })
    row.setAttribute('aria-checked', mine)
    return row
  }
  const depth = ([key, name]) => {
    const row = el('button', name, {
      type: 'button',
      role: 'menuitemradio',
      onclick: () => {
        foldModel()
        if (key !== ui.effort)
          quiet(
            call('setEffort', {effort: key}).then(() => {
              ui.effort = key
              drawModel()
            })
          )
      }
    })
    row.setAttribute('aria-checked', key === ui.effort)
    return row
  }
  const deep = [
    el('h3', '생각하는 깊이'),
    ...DEPTHS.map(depth),
    el('p', '깊을수록 어려운 일을 잘하지만 오래 걸리고 사용량이 많이 듭니다. 모든 일에서 다음 말부터 바뀝니다.')
  ]
  const say = task
    ? `이 일만 다음 말부터 바뀝니다. 다른 AI로 바꾸면 이 일에서 나눈 대화와 자료가 그 AI로 갑니다.${task.protect ? ' 이름과 연락처는 똑같이 가립니다.' : ''}`
    : '바꾸면 아테나와 나누는 다음 말과 새로 맡기는 일부터 그 AI와 모델을 씁니다.'
  const choices = () => [
    ...ui.ais
      .filter(a => a.state === 'on' && !down(a.id))
      .flatMap(a => [
        el('h3', a.name),
        ...[...new Set([...(task && a === me ? [model] : []), a.model, ...(a.models || [])])].map(m => pick(a, m))
      ]),
    ...(standIn() && !task ? [el('p', standing())] : []),
    el('p', say)
  ]
  if (own) $('brains').replaceChildren(...deep)
  else
    $('brains').replaceChildren(
      ...(busy ? [el('p', '이 일의 AI와 모델은 하는 일이 끝나거나 멈춘 뒤에 바꿀 수 있습니다.')] : choices()),
      ...deep,
      el('button', '다른 AI 연결하기', {
        type: 'button',
        role: 'menuitem',
        className: 'link',
        onclick: () => {
          foldModel()
          $('prefs').click()
        }
      })
    )
  if (held) ($('brains').querySelector('[aria-checked=true]') || $('brains').querySelector('button')).focus()
}
export const foldModel = back => {
  if ($('brains').hidden) return
  $('brains').hidden = true
  drawModel()
  if (back) $('brain').focus()
}
// 캐릭터와 하는 일은 왼쪽 목록의 머리에 있다. 목록이 보이지 않는 동안(접었을 때, 연결 화면, 좁은 창의 메뉴 화면)에는 위
// 줄로 온다.
export const narrow = matchMedia('(max-width: 64rem)')
export function placeFace(inside) {
  const face = $('athena').parentElement
  const head = $('logo').parentElement
  const home = inside ? head : $('top')
  if (face.parentElement === home) return
  const at = document.activeElement
  if (inside) {
    head.prepend(face)
    head.after($('seats'))
  } else $('status').before(face, $('seats'))
  if (face.contains(at)) at.focus() // 옮기면 초점이 풀린다
}
export let leaks = [] // 켜져 있는, 이 PC에서 프로그램을 돌리는 플러그인
export const drawLeaks = () =>
  quiet(
    call('runningPlugins').then(list => {
      leaks = list
      draw()
    })
  )

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  quiet(
    call('effort').then(now => {
      ui.effort = now
      drawModel()
    })
  )
  $('brain').onclick = async () => {
    if (!$('brains').hidden) return foldModel()
    $('brains').hidden = false
    drawModel()
    $('brains').querySelector('[aria-checked=true]')?.focus()
    // 대화를 연 뒤에야 헤르메스가 모델을 알려 주므로 펼 때 다시 받는다. 따로 연결한 AI의 모델도 헤르메스에 묻는다.
    const next = await call('ais', {}).catch(() => null)
    if (!next) return
    for (const a of next) if (a.picked && a.state === 'on') a.models = await call('models', {ai: a.id}).catch(() => [])
    ui.ais = next
    drawModel()
  }
  $('brains').onkeydown = event => {
    const rows = [...$('brains').querySelectorAll('button')]
    const at = rows.indexOf(document.activeElement)
    const step = {ArrowDown: 1, ArrowUp: -1}[event.key]
    if (step) {
      event.preventDefault()
      rows[(at + step + rows.length) % rows.length].focus()
    } else if (event.key === 'Tab') foldModel()
  }
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('.end')) foldModel()
  })
  narrow.onchange = () => draw()
}

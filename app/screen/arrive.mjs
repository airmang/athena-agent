// 메뉴의 단추, 앱이 보내 온 소식, 칸의 넓이
import {ui} from './state.mjs'
import {$} from './dom.mjs'
import {
  sending,
  anew,
  before,
  lookIn,
  work,
  on,
  MAIN,
  notice,
  call,
  quiet,
  loadProjects,
  reload,
  seeWorks
} from './base.mjs'
import {writing, filled, choose, hint} from './draft.mjs'
import {draw} from './draw.mjs'
import {toStudents} from './grades.mjs'
import {jot} from './verify.mjs'
import {narrow, drawNudge, drawModel, drawLeaks} from './model.mjs'
import {drawSide, nameIn} from './waits.mjs'
import {saying, drawLive} from './talk.mjs'
import {naming, pins, stash, doors, redrawRoom, retarget, pickBase, drawWorks} from './works.mjs'
import {tooled, webChanged, openTool} from './kits.mjs'
import {way} from './compare.mjs'
import {versionBox} from './document.mjs'
import {hideWord, underline, add} from './send.mjs'
import {leave, shut, showSkills, agentDrafts, showAgents, showLearned} from './agents.mjs'
import {renewTimed} from './timed.mjs'
import {showForms, openWing} from './forms.mjs'
import {loadBoard} from './board.mjs'
import {plugged, drawPlugins, drawLooks, drawSoul} from './plugins.mjs'
import {showPane, drawLinks, showLinks, SIGN, showSigning, moveOut, moveIn} from './settings.mjs'

async function moving(form, work) {
  const fields = [...form.elements]
  const go = form.querySelector('button')
  const label = go.textContent
  for (const field of fields) field.disabled = true
  go.textContent = '하는 중'
  let done // 고르지 않았으면 false. 옮길 파일을 만들 때는 앱이 도구를 닫으므로 다시 띄운다
  try {
    done = await work()
    form.reset()
  } finally {
    for (const field of fields) field.disabled = false
    go.textContent = label
    if (form === moveOut && done !== false && tooled) {
      const {label, ...ask} = tooled
      openTool(ask, label).catch(() => {})
    }
  }
}
export let quickText = [] // 큰 창이 준비되기 전에 누른 알림과 작은 창에서 넘긴 글
export function showWork(id, text) {
  ui.noted = id
  if (!ui.ready) {
    if (text) quickText.push(text)
    return
  }
  if (!ui.works.some(w => w.id === id)) return
  $('sent').close()
  leave()
  choose(id)
  if (text) {
    $('input').value = [$('input').value, text].filter(Boolean).join('\n')
    hint()
    $('input').focus()
  }
}
// 탐색기의 "보내기"로 넘어온 파일은 지금 보는 일의 자료로 넣기만 한다. 보내는 것은 선생님이 한다.
export let arrived = []
// say: 기본 도구에서 넘긴 기록이면 새 일을 열고 할 말도 적어 둔다. hide: 새 일에서도 가릴 말
export let laid = null // 자료와 함께 적어 둔 할 말
export function handed(list, say, hide = []) {
  if (!ui.ready) return arrived.push(...list)
  if (sending() || ui.joining || document.querySelector('dialog:modal'))
    return notice('보내는 중이거나 확인하는 창이 열려 있어 파일을 넣지 않았습니다. 끝난 뒤에 다시 보내 주세요.', true)
  $('sent').close()
  leave()
  if (say) $('new').onclick()
  for (const word of hide) hideWord(word, ui.hides, ui.frees)
  const seat = ui.place
  const put = add(Promise.resolve(list))
  $('input').focus()
  // 다른 일로 가면 함께 닫힌다
  notice(
    `${list.length > 1 ? `파일 ${list.length}개를` : `${list[0].split(/[\\/]/).pop()} 파일을`} "${work() ? nameIn(work()) : '새 일'}"의 자료로 넣었습니다. 아직 보내지 않았고 보내기 전에 뺄 수 있습니다.`,
    false
  )
  // 자료가 모두 거절됐으면 할 말만 남기지 않는다. 열어 보고 나서야 거절되는 것은 without이 거둔다.
  // got: 압축 파일이면 풀어 넣은 파일들
  return put.then((got = []) => {
    const ok = seat === ui.place && got.some(f => ui.files.includes(f))
    if (ok && say) {
      const was = $('input').value
      jot(say)
      laid = {was, say: $('input').value, list: got}
    }
    return ok
  })
}
// AI가 말을 듣고 화면을 연다. 이름은 설정의 칸이나 왼쪽 메뉴의 단추다. 쓰던 것이 사라질 수 있으면 열지 않고 어디서
// 여는지 알린다.
// 설정의 다른 칸은 다시 열어도 쓰던 글이 남고, 옮기기의 암호만 지워진다.
const midway = () => {
  const room = document.querySelector('.room[open]') || (ui.board === 'pad' && $('pad'))
  return (
    room &&
    [
      ...room.querySelectorAll(
        room.id === 'settings' ? '#move input' : 'input:not([type=checkbox], [type=radio], [type=search]), textarea'
      )
    ].some(f => f.checkVisibility() && f.value !== f.defaultValue)
  )
}
export let calling = '' // 화면이 다 켜지기 전에 받은 이름
export const openPane = asked => {
  if (!ui.ready) return (calling = asked)
  if (asked.startsWith('base ')) return quiet(pickBase(asked.slice(5)))
  const [name, paper] = asked.split(' ') // 새로 만든 서식은 "shelf 번호"로 온다
  // 옆자리나 따로 뜨는 창이라 쓰던 것을 가리지 않는다
  if (name === 'float') return quiet(call('float'))
  if (name === 'shield') {
    if ($('privacy').hidden) $('shield').click()
    return
  }
  const pane = [...document.querySelectorAll('#settings .panes > section')].find(
    p => p.id === name && (name !== 'beta' || ui.testing)
  )
  const button = [...doors(), $('today'), $('browse')].find(b => b.id === name && !b.hidden)
  if (!pane && !button) return
  if (ui.joining || naming || ui.naming2 || document.querySelector('dialog:modal') || midway())
    return notice(
      `쓰시던 것이 있어 "${(pane?.querySelector('h2') || button).textContent}" 화면을 열지 않았습니다. 다 하신 뒤 왼쪽 ${pane ? '"설정"' : $('menu').contains(button) ? '"더 보기"' : $('padtabs').contains(button) ? '"교무수첩"' : '메뉴 줄'}에서 열어 주세요.`,
      true
    )
  if (paper) return quiet(showForms().then(() => openWing('mine', paper)))
  if (button) return button.click()
  if (!$('settings').open) $('prefs').click()
  showPane(name)
}
// 설정이나 맡은 일, 예약, 기억한 것이 이 화면 밖(대화, 보기 메뉴)에서 바뀌었다. 보이는 것과 갖고 있던 것만 새로 읽고 쓰던
// 글은 그대로 둔다. 화면 모양과 일반은 prefs.mjs가 맡는다.
async function renew() {
  ui.known = ui.learning = null
  drawNudge()
  if (ui.board) quiet(loadBoard())
  // 지운 일과 바뀐 프로젝트
  quiet(
    reload().then(() => {
      if (ui.current != null && !work()) choose(MAIN)
      else drawWorks()
    })
  )
  quiet(drawLooks().then(() => $('agentroom').open && !agentDrafts.has(ui.picked_) && showAgents()))
  quiet(drawSoul())
  drawLeaks()
  if ($('settings').open && !plugged.hidden && !plugged.querySelector('.shelf').hidden) quiet(drawPlugins())
  loadProjects().then(() => draw())
  quiet(
    call('prefs').then(now => {
      ui.agreed = now.agreed || []
      way.draw(now.confirm)
    })
  )
  quiet(
    call('effort').then(now => {
      ui.effort = now
      drawModel()
    })
  )
  // Claude Code를 켜 보지 않고 빨리 받는다. 그래서 지금 쓰지 않는 Claude의 연결과 따로 연결한 AI의 모델은 알던 것을
  // 쓴다. 바꾸는 중이면 그쪽이 끝나고 새로 받는다
  quiet(
    call('ais', {all: false}).then(next => {
      if (ui.switching) return
      ui.ais = next.map(a => {
        const old = ui.ais.find(b => b.id === a.id)
        return {...a, models: a.models || old?.models, ...(a.id === 'claude' && !a.now && old && {state: old.state})}
      })
      draw(true)
    })
  )
  if ($('settings').open && !$('links').hidden && !ui.linking) quiet(drawLinks())
  renewTimed()
  if (!$('memory').querySelector('form.rewrite')) quiet(showLearned(true))
  if ($('skillroom').open) quiet(showSkills())
}
let renewing = 0
let soon = 0
// 영역 사이 경계. 정한 넓이는 이 PC에 기억한다. 보이는 넓이는 창에 맞춰 style.css가 더 줄인다.
const grips = {side: [160, 1400], talk: [200, 2400], list: [200, 2400], air: [160, 1400], board: [200, 2400]}
function setWidth(name, value) {
  const [min, max] = grips[name]
  const width = value != null && Math.round(Math.min(max, Math.max(min, value)))
  if (width) {
    document.documentElement.style.setProperty(`--${name}`, `${width}px`)
    localStorage.setItem(name, width)
  } else {
    document.documentElement.style.removeProperty(`--${name}`)
    localStorage.removeItem(name)
  }
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  moveOut.onsubmit = event => {
    event.preventDefault()
    if ($('lock').value !== $('lock2').value) return notice('두 암호가 서로 다릅니다.')
    quiet(
      moving(moveOut, async () => {
        const done = await call('moveOut', {password: $('lock').value, marks: {pins: [...pins], archived: [...stash]}})
        if (done)
          notice(
            '옮길 파일을 만들었습니다. 새 PC의 아테나 설정에서 이 파일을 가져와 주세요.' + done.more,
            done.more && 'here'
          )
        return done
      })
    )
  }
  moveIn.onsubmit = event => {
    event.preventDefault()
    quiet(moving(moveIn, () => call('moveIn', {password: $('unlock').value})))
  }
  $('learned').onclick = () => quiet(showLearned())
  $('skills').onclick = () => quiet(showSkills())
  $('agents').onclick = () => quiet(showAgents())
  // 아테나의 것은 여기서 정하니 다른 에이전트를 편다
  $('toagents').onclick = () => {
    if (ui.picked_ === 'athena') ui.picked_ = (ui.agents.find(a => a.made) || ui.agents[0])?.seat || ui.picked_
    $('agents').click()
  }
  $('addagent').onclick = () => {
    ui.picked_ = ''
    quiet(showAgents().then(() => $('agentroom').querySelector('[name=title]').focus()))
  }
  $('sent').querySelector('button').onclick = () => $('sent').close()
  $('main').onclick =
    $('athena').onclick =
    $('logo').onclick =
      () => {
        leave()
        if (on() && ['pick', 'more', 'form', 'agree'].includes(ui.joining)) {
          ui.joins++
          ui.joining = ''
        }
        choose(MAIN)
        $('input').focus()
      }
  for (const button of document.querySelectorAll('[data-side]'))
    button.onclick = () => {
      const shown =
        button.getAttribute('aria-expanded') === 'true' && $('side').checkVisibility({visibilityProperty: true})
      const stay =
        button.dataset.side === 'history' &&
        !narrow.matches &&
        Boolean(document.querySelector('.room[open]:not(#findroom)')) // 찾기는 왼쪽 목록이 있어야 쓴다
      ui.from = document.activeElement // 입력칸 아래 단추도 이리로 온다
      if (!stay) leave()
      if (button.dataset.side === 'history') ui.side = shown ? '' : 'history'
      else if (shown) ui.side = before
      else lookIn(button.dataset.side)
      drawSide(work())
      if (!ui.from.checkVisibility()) $('close').focus() // 목록에서 열었으면 초점이 있던 줄이 숨는다
    }
  $('shield').onclick = event => {
    document.querySelector('[data-side=privacy]').click()
    // 자판으로 열었으면 다음 Tab이 연 곳으로 이어지게 한다
    if (!event.detail && ui.side === 'privacy') $('close').focus()
  }
  $('close').onclick = shut
  $('bare').onclick = () => {
    anew('bare')
    choose(null, {bare: true, ...(!filled(writing('bare')) && {project: '', agent: ''})})
    $('protect').checked = false
    lookIn('privacy')
    draw()
    $('input').focus()
  }
  $('new').onclick = () => {
    leave()
    $('find').value = '' // 찾던 말이 남아 있으면 새로 맡긴 일이 목록에 안 보인다
    anew(null) // 쓰다 만 글이 있으면 그 프로젝트도 그대로 둔다
    choose(null, filled(writing(null)) ? {} : {project: '', agent: ''})
    $('protect').checked = true
    draw()
    $('input').focus()
  }
  $('newtop').onclick = () => $('new').click()
  $('howto').onclick = () => {
    $('main').click()
    // 고쳐서 다시 보내던 말에 붙이면 그 뒤의 대화가 잘린다. 쓰던 것이 있으면 그대로 둔다
    const ask = '아테나 사용법이 궁금해. '
    if (filled(writing(ui.place)) && !$('input').value.startsWith(ask.trim()))
      notice('아테나에게 쓰시던 것이 있어 그대로 두었습니다. 보내거나 지운 뒤 "사용법"을 다시 눌러 주세요.', true)
    else jot(ask)
  }
  $('edithint').querySelector('button').onclick = () => {
    localStorage.setItem('editTold', '1')
    draw()
  }
  // 판은 이력에서 고른다
  $('versions').onclick = () => {
    // 원격 대화를 보는 동안은 왼쪽 목록이 없어 단추 아래에 편다
    if (ui.board === 'remote') {
      $('versionlist').replaceChildren(versionBox(work()))
      return $('versionlist').showPopover({source: $('versions')})
    }
    leave()
    ui.side = 'history'
    $('find').value = ''
    draw()
    $('works').querySelector('.versions [aria-current=true]')?.focus()
  }
  $('versionlist').onclick = event => event.target.closest('button') && $('versionlist').hidePopover()
  $('restore').onclick = () =>
    quiet(
      call('restore', {id: ui.current, name: ui.doc, version: ui.version}).then(() => {
        ui.version = null
        draw()
      })
    )
  $('open').onclick = () => quiet(call('open', {id: ui.current, name: ui.doc}))
  $('saveas').onclick = () => {
    const at = {id: ui.current, name: ui.doc}
    quiet(
      call('saveAs', at).then(
        done => {
          if (done)
            notice(`저장했습니다. ${done.folder} · 이후 아테나에서 고친 내용은 저장한 파일에 들어가지 않습니다.`, false)
        },
        () => toStudents(at)
      )
    )
  }
  $('where').onclick = () => quiet(call('reveal', {id: ui.current, name: ui.doc}))
  $('wipe').onclick = () => quiet(call('wipe'))
  window.addEventListener('focus', () => {
    if (document.activeElement === document.body) $('input').focus({preventScroll: true})
    quiet(call('refresh'))
    if (ui.board) quiet(loadBoard())
  })
  // 한글이 잡고 있던 파일은 놓을 때까지 다시 본다.
  setInterval(() => {
    if (ui.works.some(w => w.waiting?.length)) quiet(agent.do('refresh'))
  }, 3000)
  agent.onShow(showWork)
  agent.onFiles(handed)
  agent.onWeb(webChanged)
  // 도구가 떠 있으면 알림이 도구 창에 가리므로 도구 머리 줄 아래에 둔다
  agent.onNotice(text => {
    if (tooled) {
      $('toolwarn').textContent = text
      $('toolwarn').hidden = false
    } else notice(text, true)
  })
  // 로그인 없이 이으려다 브라우저 로그인으로 넘어간 때에도 안내와 단추가 보이게 한다
  agent.onSigning(() => {
    if (ui.linking) {
      ui.linking = SIGN
      showLinks()
      showSigning(true)
    }
  })
  agent.onPane(openPane)
  // 잇달아 온 것은 한 번에 읽는다
  agent.onPrefs(moved => {
    if (moved) retarget(moved.from, moved.to)
    clearTimeout(renewing)
    if (ui.ready) renewing = setTimeout(renew, 80)
  })
  agent.onChange(next => {
    // 일이 시작되거나 끝나면 바로 그린다. 앞 말의 멈추기 단추가 다음 말을 멈추지 않게 한다
    const turned = next.id === ui.current && work()?.state !== next.state
    // AI가 나누거나 옮긴 일
    if ((ui.works.find(w => w.id === next.id)?.project || '') !== (next.project || '')) loadProjects().then(drawWorks)
    // 첫 문서가 나왔으면 옆에 열어 둔 것보다 문서를 먼저 보인다
    if (next.id === ui.current && ui.doc === ui.kit && next.documents.length && !work()?.documents.length) {
      ui.doc = null
      ui.version = null
    }
    seeWorks([next, ...ui.every.filter(w => w.id !== next.id)].sort((a, b) => b.updated.localeCompare(a.updated)))
    if (next.id === ui.current) underline()
    if (next.id === ui.current && next.messages.at(-1)?.documents?.length && next.state === 'done') ui.version = null
    if (next.state !== 'working') saying.delete(next.id)
    if (turned) return (draw(), redrawRoom())
    soon ||= setTimeout(() => {
      soon = 0
      draw()
      redrawRoom()
    }, 50) // 잇달아 온 소식은 한 번에 그린다
  })
  agent.onAis(() =>
    quiet(
      call('ais', {}).then(next => {
        ui.ais = next
        draw()
      })
    )
  )
  agent.onSaying((id, text) => {
    if (ui.works.find(w => w.id === id)?.state !== 'working') return
    saying.set(id, text)
    if (id === ui.current) ui.growing ||= requestAnimationFrame(drawLive)
  })
  for (const room of document.querySelectorAll('.room')) {
    const grip = document.querySelector('#work > .grip').cloneNode()
    grip.dataset.grip = 'list'
    grip.ariaLabel = '왼쪽 넓이'
    grip.removeAttribute('title')
    room.append(grip)
  }
  const board = $('board')
  if (board) {
    const grip = document.querySelector('#work > .grip').cloneNode()
    grip.dataset.grip = 'board'
    grip.ariaLabel = '왼쪽 넓이'
    grip.removeAttribute('title')
    board.append(grip)
  }
  for (const grip of document.querySelectorAll('.grip')) {
    grip.removeAttribute('title')
    const name = grip.dataset.grip
    const way = 1
    const area = () =>
      name === 'side'
        ? $('side')
        : name === 'air'
          ? $('remote').querySelector('aside')
          : name === 'list'
            ? grip.parentElement.querySelector('section')
            : name === 'board'
              ? $('board').querySelector('.aside')
              : $($('remote').hidden ? 'talk' : 'remote') // 원격 대화는 대화 자리에 온다
    grip.setAttribute('role', 'separator')
    const now = () => area().getBoundingClientRect().width
    // 창이 좁아 더 넓어지지 않으면 정해 둔 넓이를 그대로 둔다.
    const pull = value => {
      const was = now()
      const kept = localStorage.getItem(name)
      setWidth(name, value)
      setWidth(name, value > was && now() <= was ? kept && Number(kept) : now())
    }
    const tell = () => {
      const [min, max] = grips[name]
      for (const [key, value] of [
        ['min', min],
        ['max', max],
        ['now', Math.round(now())]
      ])
        grip.setAttribute(`aria-value${key}`, value)
    }
    tell()
    grip.onfocus = tell
    grip.onpointerdown = event => {
      if (event.button) return
      const from = event.clientX
      const width = now()
      let moved = false
      grip.setPointerCapture(event.pointerId)
      grip.classList.add('held') // 문서 미리보기 위를 지나도 놓치지 않는다
      grip.onpointermove = move => {
        moved ||= Math.abs(move.clientX - from) > 2
        if (moved) pull(width + way * (move.clientX - from))
      }
      event.preventDefault() // 글이 선택되지 않게 한다
    }
    grip.onlostpointercapture = () => {
      grip.onpointermove = null
      grip.classList.remove('held')
    }
    grip.ondblclick = () => {
      setWidth(name)
      tell()
    }
    grip.onkeydown = event => {
      if (event.key === 'Home' || event.key === 'Enter') {
        event.preventDefault()
        setWidth(name)
        tell()
        return
      }
      const step = {ArrowLeft: -16, ArrowRight: 16}[event.key]
      if (!step) return
      event.preventDefault()
      pull(now() + way * step)
      tell()
    }
  }
  for (const name in grips) {
    const kept = Number(localStorage.getItem(name))
    if (kept) setWidth(name, kept)
  }
}

// 단축키와 멈추기, 찾기, 설정의 칸
import {ui} from './state.mjs'
import {drawSpent} from '../spent.mjs'
import {$, el} from './dom.mjs'
import {MAIN, panels, work, hush, notice, call, quiet} from './base.mjs'
import {undone, setSpot, hint} from './draft.mjs'
import {draw} from './draw.mjs'
import {foldModel} from './model.mjs'
import {drawSide} from './waits.mjs'
import {seekBar} from './seek.mjs'
import {naming, drawWorks} from './works.mjs'
import {drawShelf, folders, way, puts, permits} from './compare.mjs'
import {leave, back, shut} from './agents.mjs'
import {pad} from './board.mjs'
import {farSeat, findTalk, seatNow, undo} from './remote.mjs'
import {drawPlugins, closeLook, found, shelving, findPlugins, drawLooks, drawSoul} from './plugins.mjs'
import {drawUsage, showPane, drawCampus, drawLinks} from './settings.mjs'

export function escape(event) {
  // 열린 것 하나만 닫는다. 작은 창은 브라우저가 닫는다.
  if (
    event.key !== 'Escape' ||
    event.isComposing ||
    ui.joining ||
    document.querySelector('dialog:modal, [popover=""]:popover-open')
  )
    return
  if (
    document.body.classList.contains('checking') &&
    !document.querySelector('.room[open]') &&
    $('brains').hidden &&
    $('ways').hidden &&
    !$('puts').matches('.open') &&
    $('permissions').hidden &&
    $('plan').hidden
  ) {
    event.preventDefault()
    return panels.get(ui.place).close()
  }
  if (!$('brains').hidden) foldModel(true)
  else if (way.fold(true)) return
  else if (puts.fold(true)) return
  else if (permits.fold(true)) return
  else if (!$('shelfmenu').hidden) {
    const inside = $('shelfmenu').contains(document.activeElement)
    $('shelfmenu').hidden = true
    drawShelf()
    if (inside) ($('shelfpick').checkVisibility() ? $('shelfpick') : $('put')).focus()
  } else if (!$('foldermenu').hidden) folders.close(true)
  else if (!$('rosterpick').hidden) $('rosterpick').hidden = true
  else if (!$('plan').hidden) $('peek').click()
  else if (document.querySelector('.room[open]')) back()
  else if (!$('seek').hidden) seekBar(false)
  else if (ui.board === 'remote') {
    // 메인 대화에서 고치던 말과 짚은 곳은 그대로 둔다
    if (undo()) $('airsay').focus()
    else if (ui.spot && farSeat() !== MAIN) setSpot(null)
    else if (!$('airstop').hidden && !event.repeat) halt()
    else return
  } else if (ui.redo) {
    undone()
    hint()
    $('input').focus()
  } else if (ui.spot) setSpot(null)
  else if (!$('side').hidden && ($('history').hidden || document.body.classList.contains('result'))) shut()
  else if (work()?.state === 'working' && !event.repeat) halt()
  else return
  event.preventDefault() // 찾기 칸에 쓴 글을 지우지 않는다
}
// 닫을 것이 없을 때 Esc를 두 번 누르면 보고 있는 일을 멈춘다. 몇 분 걸린 일을 잘못 눌러 멈추지 않게 한 번은 묻는다.
// 한 번 누른 것은 그 일에서 5초 동안만 친다. 다른 일이나 다른 화면으로 가면 잊는다.
let halting = null
let cooling
export const calm = () => {
  clearTimeout(cooling)
  if (halting && $('notice').firstChild?.textContent === HALT) hush()
  halting = null
}
const HALT = 'Esc를 한 번 더 누르면 이 일을 멈춥니다.'
function halt() {
  const far = ui.board === 'remote'
  const at = far ? seatNow() : ui.current
  if (halting !== at) {
    calm()
    halting = at
    notice(HALT)
    cooling = setTimeout(calm, 5000)
    return
  }
  calm()
  $(far ? 'airstop' : 'stop').click()
}
let findroom = null
let findInput = null

function closeFindbox(clear = true) {
  if (!findroom?.open) return
  findroom.close()
  $('seekall').setAttribute('aria-current', 'false')
  if (clear) {
    $('find').value = ''
    drawWorks()
  }
}

// 찾은 것은 화살표로 오가고 Enter로 맨 위의 것을 연다. Esc는 닫기 전에 찾는 말부터 지운다.
function pick(event) {
  if (event.isComposing || !$('find').value.trim()) return
  const box = findroom?.open ? findInput : $('find')
  const rows = [box, ...$('works').querySelectorAll(':scope > button:not(.dots, .rest, [hidden])')]
  const at = rows.indexOf(event.target)
  const step = {ArrowDown: 1, ArrowUp: -1}[event.key]
  if (at < 0) return
  if (event.key === 'Escape') {
    box.value = $('find').value = ''
    drawWorks()
    box.focus()
  } else if (event.key === 'Enter' && !at) {
    if (rows[1]) closeFindbox(false)
    rows[1]?.focus()
    rows[1]?.click()
  } else if (step) rows[at + step]?.focus()
  else return
  event.preventDefault()
  event.stopPropagation()
}
function openFindbox() {
  if (!findroom) {
    findroom = el('dialog', '', {id: 'findroom', className: 'room', ariaLabel: '찾기'})
    const wrap = el('div', '', {className: 'findroom-wrap'})
    const bar = el('div', '', {className: 'findbox-bar'})
    findInput = el('input', '', {
      type: 'search',
      id: 'findbox-input',
      placeholder: '일, 문서, 메모, 메뉴 찾기',
      ariaLabel: '일, 문서, 메모, 메뉴 찾기'
    })
    bar.append(findInput)
    wrap.append(bar, el('p', '찾은 것은 왼쪽 목록에 나옵니다.', {className: 'findbox-hint', id: 'findbox-hint'}))
    findInput.setAttribute('aria-describedby', 'findbox-hint')
    findroom.append(wrap)
    document.body.append(findroom)
    findInput.oninput = () => {
      $('find').value = findInput.value
      drawWorks()
    }
    findroom.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || findInput.value) return pick(event)
      event.preventDefault()
      event.stopPropagation()
      closeFindbox(true)
      $('seekall').focus()
    })
    findroom.addEventListener('close', () => {
      $('seekall').setAttribute('aria-current', 'false')
      if ($('find').value) {
        $('find').value = ''
        drawWorks()
      }
    })
  }
  if (findroom.open) {
    findInput.focus()
    findInput.select()
    return
  }
  leave()
  ui.side = 'history'
  findInput.value = $('find').value
  quiet(pad.load().then(() => findroom.open && drawWorks()))
  findroom.show()
  drawSide(work())
  drawWorks()
  for (const b of document.querySelectorAll('#rail > [aria-current=true]')) b.setAttribute('aria-current', 'false')
  $('seekall').setAttribute('aria-current', 'true')
  findInput.focus()
  findInput.select()
}

// 아테나 안에서 쓰는 단축키. 목록은 설정의 단축키에 있다.
function seekAll() {
  if (ui.board === 'remote' && !document.querySelector('.room[open]')) return findTalk()
  openFindbox()
}
export const keys = {
  KeyF: () => seekBar(true),
  KeyN: () => $(ui.board === 'remote' ? 'airnew' : 'new').click(),
  KeyK: seekAll,
  Comma: () => {
    if (!$('settings').open) $('prefs').click()
  },
  Slash: () => {
    if (!$('settings').open) $('prefs').click()
    showPane('keys')
    $('settings').querySelector('[aria-current=true]').focus()
  }
}
export function hotkey(event) {
  if (
    event.isComposing ||
    !event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    event.metaKey ||
    event.repeat ||
    !keys[event.code] ||
    ui.joining ||
    (document.querySelector('dialog:modal') && !($('given').open && event.code === 'KeyF')) ||
    naming ||
    ui.naming2
  )
    return
  if (document.querySelector('.room[open]') && !$('given').open && !['KeyK', 'Comma', 'Slash'].includes(event.code))
    return
  event.preventDefault()
  $('menu').hidePopover()
  keys[event.code]()
}
// 인터넷이 끊긴 것으로 보이면 맡기기 전에 알린다. 학교 망에서는 이 판정이 틀릴 수 있어 보내기를 막지는 않는다.
export const OFF = '인터넷이 끊긴 것으로 보입니다. 지금 맡기면 끝내지 못할 수 있습니다.'
export const touched = {} // 학교 AI 칸이나 오류 글에 쓰다 만 것이 있는지. 다시 열어도 지우지 않는다
// 설정. 왼쪽에서 고른 것을 오른쪽에 연다.
export const panes = {
  ais: async () => {
    ui.ais = await call('ais', {})
    draw()
    quiet(drawUsage())
    quiet(
      agent
        .do('spent')
        .catch(() => null)
        .then(list => drawSpent($('spent'), list, el))
    )
  },
  server: async () => {
    const now = await drawCampus()
    if (touched.server) return
    $('url').value = now.url
    $('model').value = now.model
    $('pass').value = ''
    $('pass').placeholder = now.key ? '넣어 둔 키를 바꿀 때만 적어 주세요' : '없으면 비워 두세요'
  },
  move: async () => {},
  links: drawLinks,
  plugins: () => {
    closeLook()
    if (!found && !shelving) findPlugins('')
    return drawPlugins()
  },
  looks: drawLooks,
  soul: drawSoul,
  tools: async () => {
    $('tools').querySelector('pre').textContent = (await call('attach')).join('\n\n')
  },
  beta: async () => {
    const now = await call('beta')
    const box = $('beta')
    if (!now) return
    const line = body => JSON.stringify(body)
    box.querySelector('.end').textContent =
      `${now.end}까지만 모으고 정식 버전에는 이 기능이 없습니다.${now.sending ? '' : ' 아직 받는 곳이 없어 보내지 않고 이 PC에서 세기만 합니다.'}`
    box.querySelector('pre').textContent = [
      now.sent.length ? '보낸 것' : '보낸 것이 아직 없습니다.',
      ...now.sent.map(line),
      '',
      now.waiting.length ? '보낼 것' : '',
      ...now.waiting.map(line)
    ]
      .join('\n')
      .trim()
  },
  trouble: async () => {
    const {text, place} = await call('trouble')
    const box = $('trouble')
    if (!touched.trouble) {
      box.querySelector('.say').value = ''
      box.querySelector('textarea:not(.say)').value = text
    }
    box.querySelector('.go').hidden = !place
    box.querySelector('.how').textContent = place
      ? '글을 복사하고 보낼 곳을 브라우저에서 엽니다. 붙여 넣고 보내 주세요.'
      : '복사한 글을 아테나를 만든 사람에게 보내 주세요.'
  }
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  document.addEventListener('keydown', escape)
  document.addEventListener('keydown', hotkey)
  $('seekall').onclick = seekAll
  $('find').oninput = drawWorks
  $('find').addEventListener('focus', () => quiet(pad.load())) // 할 일과 메모도 찾는다
  $('find').onkeydown = $('works').onkeydown = pick
  window.addEventListener('offline', () => {
    notice(OFF, true)
    draw()
  })
  window.addEventListener('online', () => {
    if ($('notice').firstChild?.textContent === OFF) hush()
    draw()
  })
}

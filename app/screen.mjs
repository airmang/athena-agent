// 화면을 켠다. 자리마다의 코드는 screen/에 있다
import {ui} from './screen/state.mjs'
import {prefs} from './prefs.mjs'
import {$, el} from './screen/dom.mjs'
import {drafts, newcomer, on, MAIN, notice, call, quiet, reload} from './screen/base.mjs'
import {saidNow, LOST, sayLost, take, choose, rewording} from './screen/draft.mjs'
import {draw} from './screen/draw.mjs'
import {sureBusy} from './screen/grades.mjs'
import {drawLeaks} from './screen/model.mjs'
import {pins, stash, unsaved, RULE, drawWorks} from './screen/works.mjs'
import {agentDrafts, rewriting} from './screen/agents.mjs'
import {showRoster} from './screen/roster.mjs'
import {showBoard, pad} from './screen/board.mjs'
import {touched, panes} from './screen/keys.mjs'
import {drawCampus} from './screen/settings.mjs'
import {quickText, showWork, arrived, handed, calling, openPane} from './screen/arrive.mjs'
import {rolling} from './screen/faces.mjs'
import {faced} from './screen/plugins.mjs'
import {start as startBase} from './screen/base.mjs'
import {start as startDraw} from './screen/draw.mjs'
import {start as startGrades} from './screen/grades.mjs'
import {start as startVerify} from './screen/verify.mjs'
import {start as startModel} from './screen/model.mjs'
import {start as startWaits} from './screen/waits.mjs'
import {start as startTalk} from './screen/talk.mjs'
import {start as startSeek} from './screen/seek.mjs'
import {start as startWorks} from './screen/works.mjs'
import {start as startDocument} from './screen/document.mjs'
import {start as startKits} from './screen/kits.mjs'
import {start as startCompare} from './screen/compare.mjs'
import {start as startAttach} from './screen/attach.mjs'
import {start as startSend} from './screen/send.mjs'
import {start as startPages} from './screen/pages.mjs'
import {start as startTimed} from './screen/timed.mjs'
import {start as startForms} from './screen/forms.mjs'
import {start as startRoster} from './screen/roster.mjs'
import {start as startBoard} from './screen/board.mjs'
import {start as startCalendar} from './screen/calendar.mjs'
import {start as startConnect} from './screen/connect.mjs'
import {start as startKeys} from './screen/keys.mjs'
import {start as startPlugins} from './screen/plugins.mjs'
import {start as startSettings} from './screen/settings.mjs'
import {start as startArrive} from './screen/arrive.mjs'
import {start as startRemote} from './screen/remote.mjs'
import {start as startTooltip} from './screen/tooltip.mjs'
import {start as startDatepicker} from './screen/datepicker.mjs'

// 아직 보이지 않는 화면이 글쇠를 받으면, 되살린 글이 보지도 못한 채 Enter로 보내질 수 있다
addEventListener(
  'keydown',
  event => {
    if (getComputedStyle(document.body).opacity !== '0') return
    event.preventDefault()
    event.stopImmediatePropagation()
  },
  true
)
// 단추와 창의 소식을 잇는다. 같은 누름을 여럿이 들으므로 차례를 지킨다
for (const start of [
  startBase,
  startDraw,
  startGrades,
  startVerify,
  startModel,
  startWaits,
  startTalk,
  startSeek,
  startWorks,
  startDocument,
  startKits,
  startCompare,
  startAttach,
  startSend,
  startPages,
  startTimed,
  startForms,
  startRoster,
  startBoard,
  startCalendar,
  startConnect,
  startKeys,
  startPlugins,
  startSettings,
  startArrive,
  startRemote,
  startTooltip,
  startDatepicker
])
  start()

const drawPrefs = prefs(call)
const dressed = quiet(drawPrefs())
await reload()
// 다른 PC에서 가져온 고정과 보관 표시. 가져온 뒤 처음 켤 때 한 번만 온다.
const brought = await call('marks').catch(() => null)
for (const [name, set] of brought
  ? [
      ['pins', pins],
      ['archived', stash]
    ]
  : []) {
  set.clear()
  for (const id of brought[name] || []) set.add(id)
  localStorage.setItem(name, JSON.stringify([...set]))
}
if (brought) drawWorks()
// 지난번에 쓰다 만 글을 되살린다. 그새 알림을 눌러 다른 일을 보고 있거나 벌써 쓴 글이 있으면 그것은 건드리지 않는다.
for (const [seat, draft] of await call('drafts').catch(() => [])) if (!drafts.has(seat)) drafts.set(seat, draft)
for (const [seat, {text, base = ''}] of [...drafts])
  if (seat?.startsWith(RULE)) {
    unsaved.set(seat.slice(RULE.length), {text, base})
    drafts.delete(seat)
  }
if (drafts.has('forms')) {
  try {
    const kept = JSON.parse(drafts.get('forms').text)
    for (const [map, list] of [
      [agentDrafts, kept.agents],
      [rewriting, kept.learned],
      [rewording, kept.reworded]
    ])
      for (const [key, value] of list || []) if (!map.has(key)) map.set(key, value)
    pad.restore(kept)
    $('tdo').value ||= kept.timed
  } catch (error) {
    console.error(error)
  }
  drafts.delete('forms')
}
if (drafts.has('soul')) {
  if (!touched.soul) {
    $('soul').querySelector('textarea').value = drafts.get('soul').text
    touched.soul = true
    $('soul').querySelector('.now').textContent = '아직 저장하지 않은 글입니다.'
  }
  drafts.delete('soul')
}
if (drafts.has(ui.place) && !$('input').value && !ui.files.length) take(ui.place)
ui.restored = true
// 첫 화면은 AI 상태보다 먼저 정한다. Claude는 답이 몇 초 걸려, 나중에 옮기면 그새 쓰던 글이 입력칸에서 사라진다.
let boarded = null
if (ui.works.some(w => w.id === ui.noted)) {
  choose(ui.noted)
  ui.noted = null
} else if (!ui.moved) {
  // 아직 아무 일도 맡기지 않았으면 거의 빈 오늘 화면 대신 맡기는 법이 적힌 대화를 연다
  if (newcomer()) choose(MAIN)
  else boarded = showBoard(false)
}
if (ui.moved) sayLost() // 켜는 사이 이미 이 자리를 골라 두었다
// 색과 글씨체, 캐릭터, 오늘 화면을 모두 갖춘 뒤에 한 번에 보인다. 하나씩 보이면 옛 모습이 비쳤다 사라진다.
// 오늘 화면의 시간표는 읽는 데 오래 걸릴 수 있어 0.7초까지만 기다리고, 늦으면 나중에 채운다
const reveal = async () => {
  await Promise.all([dressed, faced, Promise.race([boarded, new Promise(done => setTimeout(done, 700))])])
  await rolling
  delete document.documentElement.dataset.wait
}
// 처음 쓰는 PC에서는 AI를 연결하는 화면이 먼저라 AI 상태까지 본다
const used = !newcomer()
if (used) reveal()
// 켤 때 알릴 말. 알림은 한 자리라 따로 띄우면 뒤의 것(새 버전, 베타)이 깨진 파일 이야기를 가린다
const opening = []
let first = null
const greet = (text, go = null) => {
  opening.push(text)
  first ||= go
  const all = opening.join('\n\n')
  notice(all, all.length > 40, first)
}
quiet(
  call('broken').then(({n, stuck, unread = [], lost, roster}) => {
    const said = []
    if (roster)
      said.push(
        '학생 명단 파일이 깨져 읽지 못했습니다. 이름을 가릴 수 없어, 명단을 다시 넣을 때까지 보호를 켠 일은 보내지 않습니다.'
      )
    if (lost?.length)
      said.push(
        `파일이 깨져 처음 상태로 돌아간 것이 있습니다: ${lost.join(', ')}. 다시 넣거나 골라 주세요. 깨진 파일은 지우지 않고 따로 옮겨 두었습니다.`
      )
    if (lost?.some(name => ['학교 양식 목록', '공통 자료 목록'].includes(name)))
      said.push(
        '양식이나 공통 자료를 넣을 때 더 가리기로 한 말도 사라져, 이제 다른 일에서 저절로 가려지지 않습니다. 자료를 다시 넣을 때 가리기로 한 말을 다시 넣어 주세요.'
      )
    if (n)
      said.push(
        `읽지 못한 일 기록이 ${n}개 있어 목록에서 뺐습니다. 자료와 문서는 지우지 않고 ${stuck ? (stuck < n ? `따로 옮겨 두었고(${stuck}개는 옮기지 못해 제자리에 두었습니다)` : '제자리에 그대로 두었고') : '따로 옮겨 두었고'}, 다른 일은 그대로 쓸 수 있습니다. 만든 문서는 이 폴더에 있습니다.\n${unread.join('\n')}`
      )
    if (said.length) greet(said.join('\n\n'), roster ? () => quiet(showRoster()) : null)
  })
)
// 멈춘 일을 이을 다른 AI가 있는지 본다
ui.ais = await call('ais', {all: ui.works.some(w => w.state === 'failed' && w.fail?.kind === 'usage')})
const chosen = await call('prefs')
ui.agreed = chosen.agreed || []
if (!on()) {
  ui.joining = chosen.theme ? 'pick' : 'look' // 처음 켰으면 화면 색부터 고른다
  if (ui.board) choose(MAIN)
} // 처음 AI를 연결할 때는 연결한 뒤 메인 대화로 간다
draw()
if (!used) reveal()
quiet(
  call('beta').then(now => {
    // 답이 오기 전에 이 갈래를 열어 두었으면 지금 보인다
    ui.testing = Boolean(now)
    if (!$('trouble').hidden) $('beta').hidden = !ui.testing
    // 묻지는 않지만 처음 한 번은 알린다.
    if (now && !now.told) {
      greet(
        '베타 동안 기능을 쓴 횟수와 실패 종류를 숫자로 모읍니다. 설정의 "의견·오류와 정보"에서 확인하거나 끌 수 있습니다.'
      )
      return call('setPrefs', {told: true})
    }
  })
)
$('beta').onchange = () => setTimeout(() => quiet(panes.beta()), 300) // 끄면 지운 뒤의 모습을 다시 그린다
for (const name of ['general', 'alerts', 'keys', 'font', 'storage', 'about']) panes[name] = drawPrefs
drawLeaks()
quiet(drawCampus())
if (ui.works.some(w => w.id === ui.noted)) choose(ui.noted) // AI 상태를 읽는 사이 누른 알림
for (const id of ['due', 'tdate', 'tend']) $(id).max = '9999-12-31' // 이어 친 연도가 여섯 자리까지 들어가지 않게 한다
// 자판으로 누른 단추가 다시 그려져 사라지거나 꺼지면 초점도 사라져 다음 Tab이 화면 맨 앞으로 간다. 갈 만한 자리로
// 돌려준다.
let keyed = null // 자판으로 마지막에 초점을 둔 자리. 마우스로 누르면 비운다
const signOf = x => x.dataset.id || x.ariaLabel || x.textContent
// 같은 이름이 여럿이면 다른 것일 수 있어 가지 않는다. 되돌리기에는 이어 누른 Enter가 또 되돌리므로 가지 않는다
const only = sign => {
  const same = [...$('works').querySelectorAll('button')].filter(b => signOf(b) === sign)
  return same.length === 1 && !same[0].matches('.versions .link') ? same[0] : null
}
addEventListener('focusin', ({target}) => {
  const at = target.closest('#works button') || target // 이름을 바꾸는 칸은 그 일의 줄로 본다
  keyed = target.matches(':focus-visible')
    ? {
        target,
        from: at.closest('.ask') && !at.closest('#waits') ? 'ask' : at.closest('#works, #tabs, #board, #waits')?.id,
        sign: only(signOf(at)) && signOf(at)
      }
    : null
})
addEventListener(
  'pointerdown',
  () => {
    keyed = null
  },
  true
)
addEventListener('focusout', event => {
  if (!event.relatedTarget) setTimeout(refocus)
})
function refocus() {
  // 세특의 확인을 적는 동안은 그 단추로 돌아갈 것이라 옮기지 않는다
  if (!keyed || sureBusy.size || document.activeElement !== document.body) return
  const {target, from, sign} = keyed
  // 저장하는 동안만 꺼 둔 단추다. 켜지면 돌아간다
  if (target.disabled && target.closest('.room') && target.checkVisibility())
    return new MutationObserver((_, seen) => {
      seen.disconnect()
      if (document.activeElement === document.body && target.checkVisibility()) target.focus({focusVisible: true})
    }).observe(target, {attributeFilter: ['disabled']})
  if (document.querySelector('dialog[open]')) return
  if (target.isConnected && !target.disabled && target.checkVisibility()) return
  const go = (to, scroll) => {
    if (!to?.checkVisibility() || to.disabled) return false
    to.focus({focusVisible: true, preventScroll: !scroll})
    return true
  }
  if (
    from === 'works' &&
    (go(only(sign)) || go($('works').querySelector('[aria-current=true]'), true) || go($('find'), true))
  )
    return
  if (from === 'tabs' && go($('tabs').querySelector('[aria-selected=true]'))) return
  if (from === 'board' && (go($('board').querySelector('.adddue')) || go($('board').querySelector('h1')))) return
  // 정할 것을 열었거나 하나를 답했으면 남은 물음으로 간다. 답 단추에 바로 두면 이어 누른 Enter가 답이 된다.
  const ask =
    ['ask', 'waits'].includes(from) &&
    [...document.querySelectorAll('#talk .ask')]
      .find(box => box.checkVisibility() && box.querySelector('button'))
      ?.querySelector('h2')
  if (ask) {
    ask.tabIndex = -1
    return go(ask, true)
  }
  // 쓰다 만 글이 있으면 이어 누른 Enter가 그 글을 보내므로 대화에 둔다
  if ($('input').value.trim() && target !== $('send')) {
    $('messages').tabIndex = -1
    if (go($('messages'))) return
  }
  go($('input'))
}
ui.ready = true
if (quickText.length) showWork(MAIN, quickText.splice(0).join('\n'))
if (arrived.length) handed(arrived)
if (calling) openPane(calling)
// 새 판으로 바뀐 뒤 처음 켰을 때 한 번 알린다. 바뀐 것은 설정의 정보에 늘 있다.
quiet(
  call('news').then(({fresh, list}) => {
    $('news').hidden = !list.length
    $('news')
      .querySelector('ul')
      .replaceChildren(...list.map(line => el('li', line)))
    if (fresh && !arrived.length && !saidNow(LOST))
      greet(
        `아테나가 새 버전(${fresh})으로 바뀌었습니다.${list.length ? ' 바뀐 것은 설정의 "의견·오류와 정보"에서 볼 수 있습니다.' : ''}`
      )
  })
)

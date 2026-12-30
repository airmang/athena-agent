// 대화 옆의 브라우저, 터미널, 화면 도구
import {ui} from './state.mjs'
import {$, el} from './dom.mjs'
import {newcomer, shownDialog, notice, call, quiet} from './base.mjs'
import {choose} from './draft.mjs'
import {draw, widened} from './draw.mjs'
import {WEB, OWNWEB, TERM, MINE, webs} from './asks.mjs'
import {exactly, jot} from './verify.mjs'
import {leave} from './agents.mjs'
import {openPage} from './pages.mjs'

// 긴 문단은 달라진 곳 둘레만 보인다.
export function around(a, b, room = 8) {
  let start = 0
  let end = 0
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++
  const from = Math.max(0, start - room)
  return [a, b].map(t => {
    const to = Math.min(t.length, t.length - end + room)
    return (
      t && (from ? '…' : '') + t.slice(from, Math.min(to, from + 48)) + (to < t.length || to > from + 48 ? '…' : '')
    )
  })
}
// 화면 도구. 코드는 따로 둔 창(tool.cjs)에서 돌고, 여기서는 그 창이 놓일 자리만 알린다. 다른 화면이나 창이 위에 뜨면
// 감춘다.
// 화면 도구로 거둔 판에만 uses가 있다(results.cjs와 같게)
export const isTool = d => /\.html$/i.test(d.name) && Array.isArray(d.versions.at(-1).uses)
export const isOffice = name => /\.(hwpx|xlsx|pptx)$/i.test(name)
// 눌러 열어도 돌지 않는 것(results.cjs와 같게)
export const OPENS =
  /\.(hwpx?|docx|xlsx|pptx|pdf|txt|md|csv|tsv|json|xml|html?|svg|png|jpe?g|gif|webp|bmp|mp4|webm|mp3|wav|m4a|zip|srt|vtt|ics|log)$/i
export let tooled = null
let seated = ''
function seatTool() {
  if (!tooled) return
  const rect = room($('toolseat'))
  const key = JSON.stringify(rect)
  if (key !== seated) {
    seated = key
    quiet(agent.do('toolSeat', {rect}))
  }
}
// 따로 둔 창(도구, 웹 화면)이 놓일 자리. 감춰야 하면 null
function room(box) {
  const r = box.getBoundingClientRect()
  // 그 창은 앱 화면 위에 덮여 뜬다. 자리의 네 귀와 왼쪽 끝, 가운데에 다른 것(펼친 목록, 다른 화면)이 올라와 있으면
  // 감춘다
  const clear = () =>
    [
      [0.5, 0.5],
      [0.02, 0.5],
      [0.02, 0.02],
      [0.98, 0.02],
      [0.02, 0.98],
      [0.98, 0.98]
    ].every(([x, y]) => box.contains(document.elementFromPoint(r.x + r.width * x, r.y + r.height * y)))
  return box.offsetParent &&
    !shownDialog() &&
    !document.querySelector('[popover=""]:popover-open') &&
    r.width > 0 &&
    clear()
    ? {x: r.x, y: r.y, width: r.width, height: r.height}
    : null
}
// 앱 안의 웹 화면. 페이지는 따로 둔 창에 뜨고, 여기서는 주소 줄과 그 창이 놓일 자리만 그린다. 제목과 주소는 사이트가
// 정한 글이라 글자로만 적는다.
let webbed = 'null'
// 웹 칸에 보이는 자리. 교사의 브라우저이거나 이 일에서 AI가 연 것이다
const webOf = () => (ui.doc === OWNWEB ? MINE : ui.current)
const onWeb = (what, value) => quiet(call('web', {id: webOf(), what, value}))
function seatWeb() {
  const rect = room($('webseat'))
  const key = JSON.stringify(rect && [webOf(), rect])
  if (key !== webbed) {
    webbed = key
    quiet(agent.do('webSeat', {id: webOf(), rect}))
  }
}
export function drawWeb() {
  const own = ui.doc === OWNWEB
  const web = webs.get(webOf()) || (own && {said: '', tabs: []})
  const box = $('webaddress')
  if (!web) return
  $('webnew').hidden = $('webtell').hidden = !own
  $('webclose').textContent = own ? '로그인 지우고 끝내기' : '닫기'
  $('webclose').title = own ? '연 사이트를 모두 닫고 로그인을 지웁니다. 옆 칸은 그대로 둡니다' : '웹 화면을 닫습니다'
  $('webnone').hidden = Boolean(web.open)
  $('webseat').hidden = !web.open
  $('webnew').disabled = $('webclose').disabled = $('webagain').disabled = !web.open
  $('webtell').disabled = !/^https?:/.test(web.url || '')
  if (document.activeElement !== box) box.value = web.url === 'about:blank' ? '' : web.url || ''
  $('webback').disabled = !web.back
  $('webbox').querySelector('header').classList.toggle('busy', Boolean(web.loading))
  {
    const [text, folder] = $('websaid').children
    text.textContent = web.said
    folder.hidden = !web.folder
    $('websaid').hidden = !web.said
  }
  $('webask').hidden = !web.ask
  if (web.ask) {
    const [text, , no] = $('webask').children
    text.textContent = `이 사이트의 알림: ${web.ask.text}`
    no.hidden = !web.ask.choose
  }
  $('webtabs').hidden = web.tabs.length < 2
  $('webtabs').replaceChildren(
    ...web.tabs.flatMap(({title, on}, k) => [
      el('button', title, {
        type: 'button',
        role: 'tab',
        title,
        ariaSelected: String(on),
        onclick: () => onWeb('pick', k)
      }),
      el('button', '×', {type: 'button', ariaLabel: `${title} 닫기`, onclick: () => onWeb('shut', k)})
    ])
  )
  seatWeb()
}
export function webChanged(state) {
  const fresh = !webs.has(state.id)
  const own = state.id === MINE
  if (state.open) webs.set(state.id, state)
  else webs.delete(state.id)
  if (own) {
    if (ui.doc === OWNWEB && !$('webbox').hidden) {
      if (state.focused) $('webaddress').blur()
      drawWeb()
    }
    return
  }
  if (state.id !== ui.current) return
  if (state.focused) $('webaddress').blur() // 페이지는 따로 둔 창이라 거기를 눌러도 주소 칸의 초점이 남는다
  if (state.open && !fresh) {
    if (!$('webbox').hidden) drawWeb()
    return
  }
  // AI가 막 열었으면 그것부터 보인다
  if (fresh && !ui.paged && !ui.board && !(ui.kit && ui.doc === ui.kit)) {
    ui.doc = WEB
    ui.version = null
  }
  draw()
}
// 터미널도 따로 둔 창(term.cjs)이라 자리만 알린다.
let termed = 'null'
let entering = false
function seatTerm() {
  const rect = room($('termseat'))
  const key = JSON.stringify(rect)
  if (key === termed) return
  termed = key
  quiet(
    agent.do('termSeat', {id: ui.current, rect}).then(() => {
      if (rect && entering) {
        entering = false
        return agent.do('termFocus')
      }
    })
  )
}
const leaveKit = () => {
  entering = false
  $('input').focus()
}
// 브라우저, 파일, 터미널을 고르는 "옆에 열기". 옆 칸이 닫혀 있으면 맨 위 줄에, 열려 있으면 문서 탭과 한 줄에 늘 있다.
export function drawKits(now) {
  const box = $('kits')
  const home = widened(now) && !ui.board && !ui.paged ? $('bar') : $('top')
  const held = box.contains(document.activeElement) && document.activeElement
  if (box.parentElement !== home) {
    home === $('bar') ? $('tabs').after(box) : home.append(box)
    if (held) held.focus()
  }
  box.hidden = ui.board || Boolean(ui.paged) || Boolean(ui.joining) || (newcomer() && !ui.kit)
  // 문서가 없는 일에서 닫으면 탭(drawTabs)을 다시 그리지 않는다
  box.querySelector('.shut').hidden = !ui.kit
  if (!ui.kit) for (const button of box.querySelectorAll('[data-kit]')) button.setAttribute('aria-pressed', false)
}
export function closeTool() {
  $('toolbox').hidden = true
  if (!tooled) return
  tooled = null
  seated = ''
  quiet(agent.do('toolClose'))
}
// ask: 일의 도구는 {id, name, version}, 내 페이지는 {page}. label은 머리 줄에 앱이 적는 이름이다.
export async function openTool(ask, label) {
  $('toolbox').querySelector('span').textContent = label
  $('toolwork').hidden = !(ask.page && ask.work) // 페이지로 띄운 도구도 만든 일이 남아 있으면 그 일에서 말로 고친다
  $('empty').hidden = $('toolsave').hidden = true
  $('toolbox').hidden = false
  $('toolwarn').hidden = true
  tooled = {...ask, label}
  seated = ''
  const mine = tooled
  try {
    const {web, savable} = await agent.do(
      'toolOpen',
      ask.page ? {page: ask.page} : {id: ask.id, name: ask.name, version: ask.version}
    )
    if (tooled === mine) {
      if (web) $('toolbox').querySelector('span').textContent = `${label} · 인터넷을 쓰는 도구`
      $('toolsave').hidden = !savable
    }
    seatTool()
  } catch (error) {
    if (tooled !== mine) return
    closeTool()
    ui.shown = ''
    tooled = mine // 다시 띄우기를 누르면 다시 해 본다
    // shown을 비워 같은 도구를 다시 누르면 다시 해 본다
    if (ui.paged) {
      $('toolbox').hidden = false
      $('toolwarn').textContent = error.message
      $('toolwarn').hidden = false
    } else {
      $('empty').hidden = false
      $('empty').textContent = error.message
    }
  }
}
// 숫자의 근거 목록의 번호를 문서 속 그 값에 붙인다. 글과 자리는 그대로 두고 값만 감싸 밑줄을 긋고, 올리면 번호가
// 보인다. 더 긴 수의 일부(1,406,000원 속 406,000원)에는 붙이지 않는다.
export function numberIn(inside, list) {
  list.forEach((n, k) => {
    // twice: 한 글 안에 또 있다
    const value = exactly(n.after)
    const bare = /^\d{1,3}$/.test(n.after)
    const walk = inside.createTreeWalker(inside.body, NodeFilter.SHOW_TEXT)
    const found = []
    const twice = text => value.test(text.replace(value, ''))
    for (let node; found.length < 8 && (node = walk.nextNode());)
      if (
        node.parentElement.closest('[data-spot], [data-cell-spot]') &&
        !node.parentElement.closest('.no') &&
        value.test(node.data)
      )
        found.push(node)
    // 단위 없는 작은 수는 문항 번호나 식에도 있어, 여러 곳에 있으면 어느 것이 그 값인지 모른다
    if (bare && (found.length > 1 || found.some(node => twice(node.data)))) return
    for (const node of found) {
      const at = node.data.search(value)
      const range = inside.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + n.after.length)
      const wrap = inside.createElement('span')
      wrap.className = 'no'
      wrap.dataset.no = k + 1
      range.surroundContents(wrap)
    }
  })
}
export const stays = new Set() // 그대로 두기로 한 바뀐 곳. 앱을 켜 둔 동안만 기억한다

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  $('webnew').onclick = () => {
    onWeb('new')
    $('webaddress').value = ''
    $('webaddress').focus()
  }
  $('webtell').onclick = () => {
    jot(webs.get(MINE).url)
    $('input').focus()
  }
  $('webback').onclick = () => onWeb('back')
  $('webagain').onclick = () => onWeb('reload')
  $('webclose').onclick = () => {
    const own = ui.doc === OWNWEB
    onWeb('close')
    if (own) {
      $('webaddress').value = ''
      $('webaddress').focus()
    }
  }
  $('webbox').querySelector('form').onsubmit = event => {
    event.preventDefault()
    const text = $('webaddress').value.trim()
    $('webaddress').blur()
    if (text) onWeb('open', text)
  }
  // 적다 만 주소를 지금 주소로 되돌린다
  $('webaddress').onkeydown = event => {
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      event.target.blur()
      drawWeb()
    }
  }
  $('websaid').querySelector('button').onclick = () => onWeb('folder')
  {
    const [, yes, no] = $('webask').children
    yes.onclick = () => onWeb('answer', true)
    no.onclick = () => onWeb('answer', false)
  }
  $('webforget').onclick = () =>
    quiet(
      call('forgetWeb').then(done => {
        if (done) notice('웹 사이트의 로그인을 지웠습니다.')
      })
    )
  // 화면만 다시 띄웠을 때
  quiet(agent.do('webSeat', {id: null, rect: null}))
  quiet(
    agent.do('webs').then(list => {
      for (const state of list) webs.set(state.id, state)
      if (list.length) draw()
    })
  )
  $('termagain').onclick = () => quiet(call('termAgain', {id: ui.current}))
  // 웹 쪽과 터미널 안의 F6은 본체가 알려 주고, 그 둘레의 주소 칸과 단추에서는 여기서 받는다
  agent.onTermOut(leaveKit)
  for (const id of ['webbox', 'termbox'])
    $(id).addEventListener('keydown', event => {
      if (event.key === 'F6') {
        event.preventDefault()
        leaveKit()
      }
    })
  quiet(agent.do('termSeat', {id: null, rect: null}))
  for (const button of $('kits').querySelectorAll('[data-kit]'))
    button.onclick = () => {
      $('kitlist').hidePopover()
      const there = button.dataset.kit === TERM && termed !== 'null' // 이미 떠 있으면 자리가 바뀌지 않으니 바로 들어간다
      ui.kit = button.dataset.kit
      entering = ui.kit === TERM && !there
      choose(ui.current, {name: ui.kit, bare: ui.place === 'bare'})
      if (there) quiet(agent.do('termFocus'))
      if (ui.kit === OWNWEB && !webs.has(MINE)) $('webaddress').focus()
    }
  $('kits').querySelector('.shut').onclick = () => {
    if (ui.doc === ui.kit) ui.doc = null
    ui.kit = ''
    draw()
    $('input').focus()
  }
  // 페이지는 처음 띄우듯 다시(만든 일이 그새 없어졌을 수 있다)
  $('toolagain').onclick = () => {
    if (ui.paged) return openPage(ui.paged)
    if (tooled) {
      const {label, ...ask} = tooled
      openTool(ask, label).catch(() => {})
    }
  }
  $('toolsave').onclick = async () => {
    const mine = tooled
    const told = text => {
      if (text && tooled === mine) {
        $('toolwarn').textContent = text
        $('toolwarn').hidden = false
      }
    }
    if (mine)
      await agent
        .do('toolSave', mine.page ? {page: mine.page} : {id: mine.id, name: mine.name, version: mine.version})
        .then(told, error => told(error.message))
  }
  $('toolwork').onclick = () => {
    const page = ui.paged
    if (page?.kind === 'tool') {
      leave()
      choose(page.key.work, {name: page.key.name})
    }
  }
  {
    let waiting = 0
    const soon = () => {
      cancelAnimationFrame(waiting)
      waiting = requestAnimationFrame(() => {
        seatTool()
        seatWeb()
        seatTerm()
      })
    }
    for (const id of ['toolseat', 'webseat', 'termseat']) new ResizeObserver(soon).observe($(id))
    addEventListener('resize', soon)
    document.addEventListener('toggle', soon, true) // 펼친 목록
    new MutationObserver(soon).observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'hidden', 'class', 'style']
    })
  }
  quiet(agent.do('toolClose')) // 화면만 다시 띄웠을 때 앞에 떠 있던 도구를 걷는다
}

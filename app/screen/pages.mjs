// 이력, 만든 문서, 내 페이지
import {ui} from './state.mjs'
import {$, el} from './dom.mjs'
import {MAIN, day, notice, call, quiet} from './base.mjs'
import {choose} from './draft.mjs'
import {draw} from './draw.mjs'
import {doors, markMenu, dots, pressing} from './works.mjs'
import {isTool, closeTool, openTool} from './kits.mjs'
import {roomRow, leave, enter, showLearned} from './agents.mjs'

// 기억이 바뀐 내역. 새것부터. 검사가 뺀 것은 학생 정보이거나 선생님이 저장을 누르지 않은 학교 규칙이라 다시 넣지
// 않는다.
export function historyList(history, memory) {
  const who = h =>
    h.by === '검사'
      ? '학생 정보나 저장을 누르지 않은 학교 규칙이라 앱이 뺌'
      : `${h.by === 'AI' ? 'AI가' : '선생님이'} ${h.add ? '더함' : '뺌'}`
  const list = el('ol', '', {className: 'history'})
  list.append(
    ...history.map(h => {
      const item = el('li')
      const back =
        !h.add && h.by === 'AI' && !memory.some(m => m.text === h.text) && history.find(o => o.text === h.text) === h
      item.append(
        el(
          'small',
          `${new Date(h.at).toLocaleString('ko-KR', {month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit'})} · ${who(h)}`
        ),
        el('p', h.add ? h.text : ''),
        ...(back
          ? [
              el('button', '다시 넣기', {
                type: 'button',
                onclick: () =>
                  quiet(
                    call('restoreMemory', {text: h.text}).then(() => {
                      notice('다시 넣었습니다.')
                      return showLearned(true)
                    })
                  )
              })
            ]
          : [])
      )
      // 뺀 것은 줄을 그어 보인다. 검사가 뺀 것은 글을 남기지 않는다
      if (!h.add && h.text) item.querySelector('p').append(el('del', h.text))
      return item
    })
  )
  return list
}
// 여러 일에서 만든 문서를 한곳에 모은다. 프로젝트별로, 새로 고친 것부터 보인다. 누르면 그 일에서 문서를 연다.
export let toolsOnly = false // 메뉴의 "내 도구"로 열면 도구만 보인다
export function showDocs(again) {
  const box = $('docs')
  const words = box.querySelector('.find').value.toLowerCase().split(/\s+/).filter(Boolean)
  const groups = new Map()
  if (again && !box.open) return
  const what = toolsOnly ? '도구' : '문서'
  box.querySelector('.find').placeholder = `${what}, 일, 프로젝트 이름으로 찾기`
  box.ariaLabel = toolsOnly ? '내 도구' : '만든 문서'
  box.querySelector('.find').ariaLabel = `${box.ariaLabel}에서 찾기`
  box.querySelector('h1').textContent = toolsOnly ? '내 도구' : '만든 문서'
  box.querySelector('section > p').textContent = toolsOnly
    ? '필요한 화면을 말로 만들어 씁니다. 누르면 만든 일에서 열리고 거기서 말로 고칩니다. 자주 쓰는 도구는 왼쪽 "+ 페이지 붙이기"로 붙여 둡니다.' +
      (ui.gots.length ? ' 받은 도구는 바로 열리고, 말로 고칠 수는 없습니다.' : '')
    : '여러 일에서 만든 문서입니다. 누르면 그 일에서 문서를 엽니다.'
  const all = ui.works
    .flatMap(w => w.documents.filter(d => !toolsOnly || isTool(d)).map(d => ({w, d, at: d.versions.at(-1).at})))
    .sort((a, b) => b.at.localeCompare(a.at))
  const has = names => words.every(word => names.join('\n').toLowerCase().includes(word))
  const found = all.filter(({w, d}) => has([d.name, w.title, w.project]))
  const allGot = toolsOnly ? ui.gots : []
  const gots = allGot.filter(p => has([p.name, '받은 도구']))
  for (const item of found) {
    const key = item.w.project || '프로젝트 없음'
    groups.set(key, [...(groups.get(key) || []), item])
  }
  box.querySelector('header b').textContent = words.length
    ? `${what} ${all.length + allGot.length}개 가운데 ${found.length + gots.length}개`
    : `${what} ${all.length + allGot.length}개`
  // 다른 일이 바뀌어 다시 그려도 보던 줄에 초점을 남긴다
  const list = box.querySelector('.list')
  const held = [...list.querySelectorAll('button')].indexOf(document.activeElement)
  list.replaceChildren(
    ...(toolsOnly && !words.length ? [makeRow(), takeRow()] : []),
    ...(gots.length
      ? [
          el('h2', '받은 도구'),
          ...gots.map(page => {
            const row = el('div', '', {className: 'row'})
            row.append(
              roomRow(page.name, page.about || '화면 도구', false, () => {
                leave()
                openPage(page)
              }),
              el('button', '지우기', {
                type: 'button',
                ariaLabel: `${page.name} 지우기`,
                title: '받은 도구와 거기에 적어 둔 것을 지웁니다',
                onclick: () => dropPage(page)
              })
            )
            return row
          })
        ]
      : []),
    ...(found.length || gots.length
      ? [...groups].flatMap(([name, list]) => [
          el('h2', name),
          ...list.map(({w, d, at}) => {
            const open = roomRow(
              isTool(d) ? d.name.replace(/\.html$/i, '') : d.name,
              [
                isTool(d) && (d.versions.at(-1).about || '화면 도구'),
                w.title,
                day(at),
                d.versions.length > 1 && `버전 ${d.versions.at(-1).n}`
              ]
                .filter(Boolean)
                .join(' · '),
              false,
              () => {
                leave()
                choose(w.id, {name: d.name})
              }
            )
            if (!w.savedTo?.[d.name]) return open
            const row = el('div', '', {className: 'row'})
            row.append(
              open,
              el('button', '저장한 곳 열기', {
                type: 'button',
                title: '"다른 곳에 저장"으로 둔 파일을 탐색기에서 봅니다',
                onclick: () => quiet(call('savedAt', {id: w.id, name: d.name}))
              })
            )
            return row
          })
        ])
      : [
          el(
            'p',
            all.length || (words.length && toolsOnly)
              ? `찾는 말이 들어간 ${what}가 없습니다.`
              : toolsOnly
                ? '아직 만든 도구가 없습니다. "모둠을 짜고 자리를 바꿔 보는 화면 만들어 줘"처럼 맡기면 여기에 모입니다.'
                : '아직 만든 문서가 없습니다. 일을 맡기면 만든 문서가 여기에 모입니다.'
          )
        ])
  )
  if (held >= 0) (list.querySelectorAll('button')[held] || box.querySelector('.back')).focus()
}
// 내 페이지. 기본 메뉴나 내 도구를 왼쪽 목록에 붙여 두고 바로 연다. 붙인 것과 차례는 이 PC의 페이지.json에
// 둔다(school.cjs pages).
const baseOf = key => doors().find(b => b.id === key)
const toolOf = page => ui.works.find(w => w.id === page.key.work)?.documents.find(d => d.name === page.key.name)
const samePage = (a, b) =>
  a.kind === b.kind && (a.kind === 'tool' ? a.key.work === b.key.work && a.key.name === b.key.name : a.key === b.key)
// 저장했으면 true. 못 했으면 알림을 띄우고 목록은 그대로 둔다.
async function keepPages(list, focus) {
  const done = await call('keepPages', {list}).then(
    kept => {
      ui.pages = kept
      if (ui.gots.length) quiet(readGots()) // 받은 도구의 이름을 바꿨을 수 있다
      return true
    },
    () => false
  )
  drawPages()
  if (focus) $('mypages').querySelector(`[data-id="${focus}"]`)?.focus()
  // 방금 뗀 것도 "떼어 둔 페이지"에 바로 보이게
  if ($('pagepick').open) {
    detached = await call('detachedPages').catch(() => detached)
    drawPick()
  }
  return done
}
// 기본 메뉴는 그 화면을 열고, 도구와 견본은 가운데에 페이지로 띄운다. 페이지는 메인 대화 위에 얹혀, 입력창에 쓰면 메인
// 대화로 간다.
export function openPage(page) {
  if (page.kind === 'base') return baseOf(page.key).click()
  closeTool()
  leave()
  choose(MAIN)
  ui.paged = page
  draw()
  drawPages()
  return openTool({page: page.id, work: page.kind === 'tool' && toolOf(page) ? page.key.work : null}, page.name)
}
const readGots = () =>
  call('gots').then(list => {
    ui.gots = list
    showDocs(true)
    if ($('pagepick').open) drawPick()
  })
// 다른 선생님에게서 파일로 받은 도구를 연다(send.mjs의 bringIn)
export function gotTools(list) {
  quiet(readGots())
  openPage(list.at(-1))
  $('toolwarn').textContent =
    `받은 도구${list.length > 1 ? ` ${list.length}개` : ''}를 "더 보기"의 "내 도구"에 넣었습니다. 이 도구는 인터넷과 PC의 다른 파일에 닿지 못합니다.`
  $('toolwarn').hidden = false
}
// 페이지를 떼고 적어 둔 기록까지, 받은 도구면 도구까지 지운다. 닫고 마지막 것을 적은 뒤 지우는 것은 앱이 차례로 한다
async function dropPage(page) {
  const left = await call('dropPage', {id: page.id, name: page.name}).catch(() => null)
  if (!left) return false
  if (ui.paged?.id === page.id) {
    closeTool()
    ui.paged = null
    draw()
  }
  ui.pages = left
  drawPages()
  if (page.kind === 'got') quiet(readGots())
  notice(page.kind === 'got' ? '받은 도구를 지웠습니다.' : '페이지를 떼고 기록을 지웠습니다.')
  return true
}
export function drawPages() {
  if (ui.naming2) return
  if (pressing) return void (ui.stale = true)
  // 다시 그려도 보던 줄에 초점을 남긴다
  const list = $('mypages')
  const held = list.contains(document.activeElement) && document.activeElement.closest('[data-id]')?.dataset.id
  const dotted = held && document.activeElement.className === 'dots'
  list.replaceChildren(
    ...ui.pages.flatMap((page, n) => {
      const gone = page.kind === 'tool' && !toolOf(page) && ui.works.length
      const row = el('button', '', {type: 'button', onclick: () => openPage(page), draggable: true})
      row.dataset.id = page.id
      row.append(el('b', page.name), ...(gone ? [el('small', '만든 일을 지움 · 말로 고칠 수 없음')] : []))
      row.setAttribute(
        'aria-current',
        !document.querySelector('.room[open]') &&
          (ui.paged?.id === page.id ||
            (page.kind === 'tool' &&
              !ui.board &&
              !ui.paged &&
              ui.current === page.key.work &&
              ui.doc === page.key.name))
      )
      row.title = '끌어서 차례를 바꿉니다. 오른쪽 단추로 이름을 바꾸거나 뗍니다'
      // 오른쪽 단추: 위로·아래로·이름 바꾸기·떼기. 키보드로는 메뉴 키(Shift+F10)로 연다.
      const menu = async () => {
        const pick = await call('pageMenu', {
          first: n === 0,
          last: n === ui.pages.length - 1,
          kept: page.kind !== 'base',
          got: page.kind === 'got'
        }).catch(() => '')
        const at = ui.pages.findIndex(p => p.id === page.id)
        if (at < 0) return
        if (pick === 'up' || pick === 'down') {
          const next = [...ui.pages]
          const to = at + (pick === 'up' ? -1 : 1)
          ;[next[at], next[to]] = [next[to], next[at]]
          return keepPages(next, page.id)
        }
        // 띄워 둔 그 페이지를 떼면 메인 대화로 돌아간다. 다른 페이지는 그대로 둔다
        const off = () => {
          if (ui.paged?.id === page.id) {
            closeTool()
            ui.paged = null
            draw()
          }
        }
        if (pick === 'remove') {
          off()
          return keepPages(ui.pages.filter(p => p.id !== page.id)).then(() => $('addpage').focus())
        }
        if (pick === 'erase') {
          if (await dropPage(page)) {
            $('addpage').focus()
            // 일에서 같은 도구를 띄워 두었으면 빈 기록으로 다시 띄운다
            if (!ui.paged && page.kind === 'tool' && ui.current === page.key.work && ui.doc === page.key.name) {
              ui.shown = ''
              draw()
            }
          }
          return
        }
        if (pick !== 'rename') return
        const live = list.querySelector(`[data-id="${page.id}"]`)
        const name = live?.querySelector('b')
        if (!name) return
        // Enter·Esc로 끝내면 그 줄에 초점을 두고, 다른 곳을 눌러 끝내면 초점을 끌어오지 않는다
        const end = (keep, stay) => {
          if (!ui.naming2) return
          ui.naming2 = false
          name.contentEditable = 'false'
          const text = name.textContent.trim()
          if (keep && text && text !== page.name)
            keepPages(
              ui.pages.map(p => (p.id === page.id ? {...p, name: text} : p)),
              stay && page.id
            )
          else {
            name.textContent = page.name
            drawPages()
            if (stay) list.querySelector(`[data-id="${page.id}"]`)?.focus()
          }
        }
        ui.naming2 = true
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
      row.oncontextmenu = event => {
        event.preventDefault()
        menu()
      }
      row.ondragstart = event => {
        event.dataTransfer.setData('text/x-page', page.id)
        event.dataTransfer.effectAllowed = 'move'
      }
      const more = dots(page.name, '위로, 아래로, 이름 바꾸기, 떼기 등', menu)
      more.dataset.id = page.id
      return [row, more]
    })
  )
  if (held) (list.querySelector(`${dotted ? '.dots' : ''}[data-id="${held}"]`) || $('addpage')).focus()
  if (ui.paged?.kind === 'tool') $('toolwork').hidden = !toolOf(ui.paged) // 띄운 사이 만든 일을 지웠으면 고치러 갈 곳이 없다
}
// 붙일 수 있는 것 한 줄. 이미 붙인 것은 누르면 그 페이지를 열고, 아니면 붙이고 연다.
const keyOf = page => (typeof page.key === 'string' ? `${page.kind}:${page.key}` : `${page.key.work}/${page.key.name}`)
const pageRow = (page, note) => {
  const on = ui.pages.find(p => samePage(p, page))
  const r = roomRow(page.name, on ? '붙어 있음 · 누르면 엽니다' : note, false, () =>
    on
      ? (leave(), openPage(on))
      : keepPages([...ui.pages, page]).then(done => {
          const added = done && ui.pages.find(p => samePage(p, page))
          if (added) {
            leave()
            openPage(added)
          }
        })
  )
  r.dataset.at = keyOf(page)
  return r
}
// 말로 새로 만들기. 내 도구와 붙이기 화면에 함께 보인다. 쓰던 글이나 넣은 자료가 있으면 덮지 않는다.
const makeRow = () => {
  const make = el('button', '', {
    type: 'button',
    onclick: () => {
      leave()
      $('new').click()
      const input = $('input')
      if (input.value.trim() || ui.files.length) return
      input.value = '화면 도구 만들어 줘. '
      input.dispatchEvent(new Event('input'))
      input.setSelectionRange(input.value.length, input.value.length)
    }
  })
  make.dataset.at = 'new'
  make.append(el('b', '말로 새로 만들기'), el('small', '새 일에서 어떤 화면이 필요한지 말하면 도구를 만듭니다.'))
  return make
}
// 다른 선생님이 보낸 도구 파일 넣기. 입력칸의 "자료 넣기"와 같은 길이라, 도구 파일이면 바로 열린다(gotTools)
const takeRow = () =>
  roomRow(
    '받은 도구 넣기',
    '다른 선생님이 아테나에서 저장해 보내 준 "도구.json" 파일을 고릅니다. 파일을 아테나 창에 끌어다 놓아도 됩니다.',
    false,
    () => {
      leave()
      $('attach').click()
    }
  )
// 붙이기 화면: 내 도구, 말로 새로 만들기, 기본 메뉴.
export function drawPick() {
  const box = $('pagepick')
  const list = box.querySelector('.list')
  const row = pageRow
  const bases = doors().map(b => row({kind: 'base', key: b.id, name: b.textContent}, b.title || b.dataset.about))
  const tools = ui.works
    .flatMap(w => w.documents.filter(d => isTool(d)).map(d => ({w, d})))
    .sort((a, b) => b.d.versions.at(-1).at.localeCompare(a.d.versions.at(-1).at))
    .map(({w, d}) =>
      row(
        {kind: 'tool', key: {work: w.id, name: d.name}, name: d.name.replace(/\.html$/i, '')},
        [d.versions.at(-1).about, w.title].filter(Boolean).join(' · ')
      )
    )
  const parked = detached
    .filter(p => !ui.pages.some(q => q.id === p.id))
    .map(p => row(p, '뗀 페이지입니다. 적어 둔 기록이 그대로 남아 있습니다.'))
  box.querySelector('header b').textContent = `붙인 페이지 ${ui.pages.length}개`
  // 다시 그려도 보던 줄에 초점을 남긴다. 줄이 늘어도 같은 것에
  const held = list.contains(document.activeElement) && document.activeElement.dataset.at
  list.replaceChildren(
    ...[
      ...(parked.length ? [el('h2', '떼어 둔 페이지'), ...parked] : []),
      el('h2', '내 도구'),
      ...tools,
      ...ui.gots.map(({about, ...p}) => row(p, [about, '받은 도구'].filter(Boolean).join(' · '))),
      makeRow(),
      el('h2', '기본 메뉴'),
      ...bases
    ]
  )
  if (held) (list.querySelector(`[data-at="${CSS.escape(held)}"]`) || box.querySelector('.back')).focus()
}
let detached = [] // 떼었지만 기록이 남은 페이지. 붙이기 화면을 열 때 읽는다
// 새로 적던 것을 두고 적어 둔 것을 고치러 갔다가, 마치거나 그만두면 적던 것을 돌려놓는다
export const setAside = form => {
  const kept = [...form.elements].map(n => [n, n.value, n.checked])
  return () => {
    for (const [n, value, checked] of kept) Object.assign(n, {value, checked})
  }
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  // 스킬과 기억한 것 어디에서 넣어도, 넣은 스킬을 읽고 켤 수 있는 기억한 것을 연다. 알림은 열린 화면에 붙으므로 연 다음에
  // 띄운다
  for (const button of document.querySelectorAll('.take'))
    button.onclick = () =>
      quiet(
        call('takeSkill').then(async item => {
          if (!item) return
          ui.reading = [item.kind, item.id, item.text, item.mark, true].join('/')
          await showLearned()
          notice(
            `꺼 둔 채로 넣었습니다. 읽어 보고 켜기를 누르면 씁니다.${item.found.length ? ` 사람 이름일 수 있는 말: ${item.found.slice(0, 8).join(', ')}` : ''}`
          )
        })
      )
  $('docs').querySelector('.find').oninput = () => showDocs(true)
  // 학교 업무의 메뉴를 고르면 띄운 창부터 닫는다. 메뉴 화면이 연 곳을 기억하기 전이어야 돌아올 때 초점이 메뉴 줄로 간다
  for (const button of $('menu').children) button.addEventListener('click', () => $('menu').hidePopover())
  // Tab으로 지나가면 닫아 뒤의 단추를 가리지 않는다
  $('menu').addEventListener('focusout', ({relatedTarget: to}) => {
    if (to && to !== $('foldmenu') && !$('menu').contains(to)) $('menu').hidePopover()
  })
  $('made').onclick = () => {
    ui.wanted = 'docs'
    toolsOnly = false
    $('docs').querySelector('.find').value = ''
    showDocs()
    enter($('docs'))
    markMenu()
  }
  $('mine').onclick = () => {
    ui.wanted = 'docs'
    toolsOnly = true
    $('docs').querySelector('.find').value = ''
    showDocs()
    quiet(readGots()) // 작은 창에서 받았을 수 있다
    enter($('docs'))
    markMenu()
  }
  // 끌어 놓은 자리의 위아래 절반으로 앞에 놓을지 뒤에 놓을지 정한다.
  $('mypages').ondragover = event => {
    if (event.dataTransfer.types.includes('text/x-page')) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
    }
  }
  $('mypages').ondrop = event => {
    const id = event.dataTransfer.getData('text/x-page')
    const moving = ui.pages.find(p => p.id === id)
    const over = event.target.closest('[data-id]')
    if (!moving || !over || over.dataset.id === id) return
    event.preventDefault()
    const r = over.getBoundingClientRect()
    const rest = ui.pages.filter(p => p !== moving)
    const at = rest.findIndex(p => p.id === over.dataset.id) + (event.clientY > r.y + r.height / 2 ? 1 : 0)
    keepPages([...rest.slice(0, at), moving, ...rest.slice(at)], id)
  }
  $('addpage').onclick = async () => {
    ui.wanted = 'pagepick'
    quiet(readGots())
    detached = await call('detachedPages').catch(() => [])
    if (ui.wanted !== 'pagepick') return
    drawPick()
    enter($('pagepick'))
  }
  quiet(readGots())
  quiet(
    call('pages').then(list => {
      ui.pages = list
      drawPages()
    })
  )
}

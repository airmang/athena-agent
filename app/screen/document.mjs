// 결과 문서의 미리보기와 탭
import {ui} from './state.mjs'
import {fit, scale, step} from '../fit.mjs'
import {paging} from '../pages.mjs'
import {$, el} from './dom.mjs'
import {work, when, notice, call, quiet} from './base.mjs'
import {choose, setSpot, dropSpot, xlsx} from './draft.mjs'
import {draw} from './draw.mjs'
import {DRAFT, WEB, OWNWEB, FILES, TERM, webs, draftOf, papered} from './asks.mjs'
import {drawSummary} from './verify.mjs'
import {nameIn} from './waits.mjs'
import {doors, visit} from './works.mjs'
import {isTool, isOffice, OPENS, drawWeb, closeTool} from './kits.mjs'
import {single, accepting, dropMedia} from './compare.mjs'
import {load} from './attach.mjs'
import {folderRow} from './send.mjs'
import {rosterName} from './roster.mjs'
import {pad, sidefiles} from './board.mjs'
import {showPane} from './settings.mjs'

// Ctrl+K로 찾을 때 일 말고도 만든 문서, 메뉴, 설정 자리가 함께 나온다. 누르면 그 자리로 간다.
export function foundElse(words) {
  const hit = text => words.every(word => text.toLowerCase().includes(word))
  const row = (title, about, go) => {
    const button = el('button', '', {type: 'button', onclick: go})
    button.append(el('b', title), el('span', about))
    return button
  }
  const docs = ui.works
    .flatMap(w => w.documents.map(d => ({w, d})))
    .filter(({d}) => hit(d.name))
    .slice(0, 8)
    .map(({w, d}) =>
      row(isTool(d) ? d.name.replace(/\.html$/i, '') : d.name, nameIn(w), () => visit(w.id, {name: d.name}))
    )
  const notes = pad
    .found(hit)
    .slice(0, 8)
    .map(({text, about, go}) => row(text, about, go))
  const menus = [$('browse'), ...doors()]
    .filter(b => !b.hidden && hit(`${b.textContent}\n${b.title || b.dataset.about}`))
    .map(b => row(b.textContent, '메뉴', () => b.click()))
  const place = folderRow()
  if (hit(`${place.name} ${place.about}`)) menus.push(row(place.name, place.about, place.run))
  const panes = [...document.querySelectorAll('#settings .panes > section')]
    .filter(
      p =>
        (p.id !== 'beta' || ui.testing) &&
        (p.id !== 'dev' || !$('remotes').hidden) &&
        hit([...p.querySelectorAll('h2, h3, p, label, option, button b')].map(x => x.textContent).join('\n'))
    )
    .map(p =>
      row(p.querySelector('h2').textContent, '설정', () => {
        if (!$('settings').open) $('prefs').click()
        showPane(p.id)
        ;[...p.querySelectorAll('label')].find(l => hit(l.textContent))?.control?.focus()
      })
    )
  return [
    [notes, '교무수첩'],
    [docs, '만든 문서'],
    [[...menus, ...panes], '메뉴와 설정']
  ].flatMap(([list, head]) => (list.length ? [el('h3', head), ...list] : []))
}
// 보고 있는 일의 문서와 판. 문서 이름은 문서 탭에 있으니 고를 판이 있는 문서만 보인다. 문서를 누르면 그 문서의 판이
// 펴지고, 판을 누르면 그 판을 본다. 되돌리기는 앞 판의 내용으로 새 판을 만든다.
export const layered = d => d.versions.length + (d.pending ? 1 : 0) > 1
export function versionBox(w) {
  const box = el('div', '', {className: 'versions'})
  const busy = w.state === 'working'
  for (const d of w.documents.filter(layered)) {
    const last = d.versions.at(-1).n
    const on = d.name === ui.doc
    const row = el('div')
    const name = el('button', d.name, {type: 'button', title: d.name, onclick: () => visit(w.id, {name: d.name})})
    name.setAttribute('aria-expanded', on)
    row.append(
      name,
      ...(d.versions.length > 1
        ? [
            el('button', '되돌리기', {
              type: 'button',
              className: 'link',
              disabled: busy,
              ariaLabel: `${d.name} 되돌리기`,
              title: `버전 ${d.versions.at(-2)?.n}의 내용으로 되돌립니다`,
              onclick: () =>
                quiet(
                  call('restore', {id: w.id, name: d.name, version: d.versions.at(-2).n}).then(() =>
                    choose(w.id, {name: d.name})
                  )
                )
            })
          ]
        : [])
    )
    box.append(row)
    // 적용을 기다리는 판은 맨 위에 따로 보인다
    if (on)
      box.appendChild(el('ol')).append(
        ...[...(d.pending ? [d.pending] : []), ...d.versions.toReversed()].map(v => {
          const item = el('li')
          const seen = v.n === (ui.version ?? d.pending?.n ?? last)
          const pick = el('button', '', {
            type: 'button',
            onclick: () => visit(w.id, {name: d.name, n: v.n === (d.pending?.n ?? last) ? null : v.n})
          })
          pick.setAttribute('aria-current', seen)
          pick.append(
            el('b', `버전 ${v.n}${v === d.pending ? ' (적용 전)' : v.n === last ? ' (최신)' : ''}`),
            el('span', when(v.at)),
            ...(v.note ? [el('small', v.note)] : [])
          )
          item.append(pick)
          if (seen && v.n !== last && v !== d.pending)
            item.append(
              el('button', '이 버전으로 되돌리기', {
                type: 'button',
                className: 'link',
                disabled: busy,
                onclick: () =>
                  quiet(
                    call('restore', {id: w.id, name: d.name, version: v.n}).then(() => choose(w.id, {name: d.name}))
                  )
              })
            )
          return item
        })
      )
  }
  return box
}
const WAITING = $('waiting').textContent
const HOLD = $('hold').querySelector('span').textContent
// 문서가 아닌 것(기안문, 웹 화면)을 보일 때. 파일에 쓰는 단추는 모두 감춘다.
function apart(what) {
  const key = ui.current + '/' + what
  if (ui.shown !== key) {
    ui.shown = key
    ui.loading++
    dropMedia()
    ui.rostered = ''
    ui.went = ui.pair = null
    closeTool()
    single()
    if (ui.spot) dropSpot()
    // 감춘 문서에서 숫자의 자리를 찾지 않게 비운다
    $('page').hidden = true
    $('page').removeAttribute('srcdoc')
    delete $('page').dataset.at
    if (ui.setuk) {
      ui.setuk = null
      drawSummary(work())
    }
  }
  for (const id of [
    'empty',
    'edithint',
    'changes',
    'hold',
    'open',
    'saveas',
    'savebundle',
    'where',
    'copyto',
    'versions',
    'restore',
    'versus',
    'size'
  ])
    $(id).hidden = true
  drawFill()
}
// 기안문 탭
function drawDraft({title, body}) {
  const box = $('draftbox')
  apart(DRAFT)
  box.hidden = false
  // 그대로면 누르던 단추와 읽던 자리를 남긴다
  const now = JSON.stringify([ui.current, title, body])
  if (box.dataset.key === now) return
  box.dataset.key = now
  const copy = (label, text) => {
    const button = el('button', label, {
      type: 'button',
      onclick: () =>
        quiet(
          call('copy', {text}).then(() => {
            button.textContent = '복사했습니다'
            setTimeout(() => (button.textContent = label), 2000)
          })
        )
    })
    return button
  }
  const part = (head, text) => {
    const section = el('section')
    section.append(el('h2', head), el('pre', text), copy(`${head} 복사`, text))
    return section
  }
  box.replaceChildren(
    el('p', '에듀파인에 복사해 붙일 글입니다. 파일로는 만들지 않습니다.'),
    ...(title ? [part('제목', title)] : []),
    part('본문', body),
    ...(title ? [copy('제목·본문 함께 복사', `${title}\n\n${body}`)] : [])
  )
  box.scrollTop = 0
}
export function drawDocument(now) {
  if (ui.paged) return // 페이지를 보는 동안 도구 자리는 페이지 것이다
  // 기안문만 있으면 고르지 않아도 그것을 보인다
  const docs = now?.documents || []
  const draft = papered(now) ? draftOf(now) : null
  const web = webs.get(now?.id)
  const own = ui.kit && (ui.doc === ui.kit || (!docs.length && !draft && !web)) ? ui.kit : ''
  const webbing = Boolean(!own && web && (ui.doc === WEB || (!docs.length && ui.doc !== DRAFT)))
  const drafting = Boolean(draft && !own && !webbing && (ui.doc === DRAFT || !docs.length))
  if (own) {
    ui.doc = own
    ui.version = null
  } else if (!(drafting && ui.doc === DRAFT) && !(webbing && ui.doc === WEB) && !docs.some(d => d.name === ui.doc)) {
    ui.doc = (docs.find(d => /\.hwpx$/i.test(d.name)) || docs[0])?.name || null
    ui.version = null
  }
  const chosen = docs.find(d => d.name === ui.doc)
  $('waiting').hidden = !now?.waiting?.length
  $('waiting').textContent = now?.locked?.length
    ? `"${now.locked.join('", "')}" 문서에 암호가 걸려 있거나 형식이 달라 새로 저장한 내용을 읽지 못합니다. 암호를 풀고 원래 형식으로 다시 저장해 주세요.`
    : now?.waiting?.length
      ? `"${now.waiting.join('", "')}" 문서에 ${WAITING}`
      : ''
  for (const button of $('kits').querySelectorAll('[data-kit]')) button.ariaPressed = button.dataset.kit === own
  if (docs.length || draft || web || ui.kit) drawTabs(docs, draft, drafting ? DRAFT : webbing ? WEB : ui.doc, web)
  else $('doclist').hidePopover()
  $('draftbox').hidden = !drafting
  $('webbox').hidden = !webbing && own !== OWNWEB
  $('termbox').hidden = own !== TERM
  {
    const fresh = $('filespane').hidden
    $('filespane').hidden = own !== FILES
    if (fresh && own === FILES) quiet(sidefiles.show())
  }
  if (own) {
    apart(own)
    if (own === OWNWEB) drawWeb()
    return
  }
  if (webbing) {
    apart(WEB)
    return drawWeb()
  }
  if (drafting) return drawDraft(draft)
  if (!chosen) {
    ui.shown = ''
    ui.loading++
    dropMedia()
    $('changes').hidden = true
    closeTool()
    return
  }
  // 버렸거나 없어진 판을 보고 있었으면 지금 것으로 돌아간다
  if (ui.version != null && ui.version !== chosen.pending?.n && !chosen.versions.some(v => v.n === ui.version))
    ui.version = null
  // held: 고치기 전에 묻기로 적용을 기다리는 판. 판 목록에는 없다
  const held = chosen.pending || null
  const last = chosen.versions.at(-1).n
  const n = ui.version ?? held?.n ?? last
  $('versions').hidden = chosen.versions.length + (held ? 1 : 0) < 2
  $('versions').textContent =
    n === held?.n ? `버전 ${n} (적용 전)` : n === last ? `버전 ${last}` : `버전 ${n} 보는 중 (최신은 버전 ${last})`
  // 파일이 열려 있어 넣지 못한 판. 닫고 적용만 누르면 된다
  const locked =
    (held?.reason === 'locked' || (!held?.reason && held?.locked)) &&
    (/\.hwpx?$/i.test(ui.doc)
      ? '한글에서 파일을 닫은 뒤 적용해 주세요'
      : '열어 둔 프로그램에서 파일을 닫은 뒤 적용해 주세요')
  // 공간 부족처럼 다른 까닭으로 넣지 못한 판
  const blocked =
    held?.reason && held.reason !== 'locked' && (held.why || '저장 위치나 여유 공간을 확인한 뒤 적용을 눌러 주세요.')
  $('hold').querySelector('span').textContent = locked
    ? `${locked}. 고친 내용은 보관해 두었${held.script ? '습니다' : '고, 닫고 아테나로 돌아오시면 저절로 들어갑니다'}. 닫으면서 새로 저장하시면 저장하신 문서를 쓰고 고친 내용은 버립니다.`
    : blocked ||
      (isOffice(ui.doc)
        ? HOLD
        : `적용하면 이 버전으로 바뀝니다. 지금 문서는 위의 "${$('versions').textContent}" 단추에서 골라 볼 수 있습니다. 선생님 파일은 아직 그대로입니다.`)
  $('accept').title = locked || blocked || ''
  $('hold').hidden = n !== held?.n
  $('accept').disabled = $('reject').disabled = $('acceptall').disabled = now.state === 'working' || accepting
  {
    const count = docs.filter(d => d.pending).length
    $('acceptall').hidden = count < 2
    $('acceptall').textContent = `문서 ${count}개 모두 적용`
  }
  if (ui.spot && (ui.spot.document !== ui.doc || ui.spot.version !== last)) dropSpot()
  $('restore').hidden = n === last || n === held?.n
  $('restore').disabled = now.state === 'working'
  if (n !== last) $('checked').hidden = true // 검산은 적용된 최신 판을 본 것이다
  // missing: 폴더를 정한 뒤 아직 적용된 적이 없어 거기 없는 문서
  {
    const folder = now.project && ui.places[now.project]
    $('copyto').hidden = n !== last || isTool(chosen) || !now.project
    const here = folder?.split(/[\\/]/).filter(Boolean).at(-1)
    const missing =
      folder && !(now.copied?.at === folder && (ui.doc in now.copied.files || now.copied.aside?.includes(ui.doc)))
    $('copyto').dataset.missing = missing || ''
    $('copyto').textContent = missing
      ? `이 문서도 함께 저장: ${here}`
      : folder
        ? `함께 저장: ${here}`
        : '함께 저장할 폴더 정하기'
    $('copyto').title = missing
      ? `${folder}\n이 문서는 아직 이 폴더에 없습니다. 누르면 지금 넣습니다`
      : folder
        ? `${folder}\n"${now.project}"의 문서가 적용될 때마다 이 폴더에 사본을 함께 둡니다`
        : `"${now.project}"의 문서가 적용될 때마다 사본을 함께 둘 폴더를 고릅니다`
  }
  // 도구는 앱 안에서만 띄우고, 윈도가 실행할 수 있는 파일은 폴더에서만 보인다
  $('saveas').hidden = $('where').hidden = n !== last || isTool(chosen)
  $('open').hidden = $('where').hidden || !OPENS.test(ui.doc)
  $('savebundle').hidden = n !== last || isTool(chosen) || docs.filter(d => !isTool(d)).length < 2
  // 처음 만든 문서를 볼 때 한 번만 고치는 법을 알린다
  $('edithint').hidden =
    Boolean(localStorage.getItem('editTold')) || now.state !== 'done' || n !== last || !/\.(hwpx|xlsx)$/i.test(ui.doc)
  $('size').hidden = isTool(chosen) || Boolean(ui.peeked && !ui.peeked.frame)
  $('open').textContent = $('open').title = /\.hwpx$/i.test(ui.doc) ? '한글에서 열기' : '열기'
  // 도구는 연결한 엑셀이 새 판이 되어도 다시 띄워 새 값을 읽게 한다
  const day = /\.xlsx$/i.test(ui.doc) ? [new Date().toDateString()] : [] // 오늘을 셈하는 칸은 날이 바뀌면 다르다
  const key = [
    ui.current,
    ui.doc,
    n + (n === held?.n ? ' 적용 전' : ''), // 적용되면 번호는 같아도 되돌리기와 채점이 나와야 한다
    ...day,
    ...(isTool(chosen) ? docs.map(d => d.name + d.versions.at(-1).n) : [])
  ].join('/')
  if (ui.shown !== key) {
    ui.shown = key
    if (ui.spot?.document !== ui.doc) setSpot(null)
    load(ui.current, ui.doc, n)
  }
  drawFill()
}
// 문서 탭. 답에 기안문이 있으면 맨 끝에 붙인다. 긴 이름은 가운데를 줄인다. 서로 다른 끝말과 확장자는 늘 남는다.
// 끝말까지 같은 문서끼리는 똑같은 앞부분(same)을 먼저 줄여 서로 다른 곳이 보이게 한다.
function drawTabs(docs, draft, seen, web) {
  const tailOf = ({name}) => {
    const last = name.match(/\S{1,10}$/u)?.[0] || ''
    return name.length - last.length > 2 ? last : name
  }
  const sameIn = d => {
    const kin = docs
      .filter(o => tailOf(o) === tailOf(d))
      .map(o => o.name)
      .sort()
    const last = kin.at(-1)
    let n = 0
    while (kin[0] !== last && kin[0][n] === last[n]) n++
    return d.name.lastIndexOf(' ', n - 1) + 1
  }
  // 문서가 많으면 모두에 똑같은 앞부분은 탭에서 빼고, 온전한 이름은 옆의 목록에서 고른다
  const many = docs.length > 3
  const names = docs.map(d => d.name).sort()
  let common = 0
  while (many && names[0][common] && names[0][common] === names.at(-1)[common]) common++
  common = names[0]?.slice(0, common).match(/^.*[ _]/u)?.[0].length || 0
  $('tabs').classList.toggle('many', many)
  $('alldocs').hidden = !many
  const waits = docs.filter(d => d.pending).length
  $('alldocs').textContent = `문서 ${docs.length}개${waits ? ` · 적용 전 ${waits}` : ''}`
  listDocs(docs, many && seen)
  $('tabs').style.setProperty('--count', docs.length + (draft ? 1 : 0) + (web ? 1 : 0))
  $('tabs').replaceChildren(
    ...docs.map(d => {
      const tail = d.name.slice(Math.max(common, d.name.length - tailOf(d).length)) // 뺀 앞부분이 끝말에 다시 붙지 않게
      const same = Math.max(sameIn(d), common)
      const tab = el('button', '', {
        type: 'button',
        role: 'tab',
        title: d.name,
        onclick: () => choose(ui.current, {name: d.name})
      })
      tab.append(
        ...(same > common ? [el('span', d.name.slice(common, same), {className: 'same'})] : []),
        el('span', d.name.slice(same, d.name.length - tail.length)),
        isTool(d) ? tail.replace(/\.html$/i, '') : tail
      )
      if (d.pending) tab.append(' (적용 전)')
      tab.setAttribute('aria-label', d.name + (d.pending ? ' (적용 전)' : ''))
      tab.setAttribute('aria-selected', d.name === seen)
      return tab
    }),
    ...(draft
      ? [
          el('button', '기안문', {
            type: 'button',
            role: 'tab',
            title: '에듀파인에 붙일 제목과 본문',
            ariaSelected: String(seen === DRAFT),
            onclick: () => choose(ui.current, {name: DRAFT})
          })
        ]
      : []),
    ...(web
      ? [
          el('button', 'AI 웹 화면', {
            type: 'button',
            role: 'tab',
            title: 'AI와 함께 보는 웹 화면',
            ariaSelected: String(seen === WEB),
            onclick: () => choose(ui.current, {name: WEB})
          })
        ]
      : [])
  )
  stops($('tabs'))
  // 고른 문서나 칸의 폭이 바뀌었을 때만 보이는 자리로 민다
  if ($('tabs').dataset.at !== ui.current + '/' + seen) {
    $('tabs').dataset.at = ui.current + '/' + seen
    seeTab()
  }
}
// 펼친 목록은 달라진 것이 있을 때만 다시 채우고 고르던 줄을 지킨다. 다른 일로 옮기면 접는다.
function listDocs(docs, seen) {
  const box = $('doclist')
  if (box.matches(':popover-open') && (!seen || box.dataset.work !== ui.current)) box.hidePopover()
  const rows = JSON.stringify([seen, ...docs.map(d => [d.name, Boolean(d.pending)])])
  if (box.dataset.work === ui.current && box.dataset.rows === rows) return
  const at = box.contains(document.activeElement) && document.activeElement.dataset.name
  Object.assign(box.dataset, {work: ui.current, rows})
  box.replaceChildren(
    ...docs.map(d => {
      const row = el('button', '', {
        type: 'button',
        onclick: () => {
          box.hidePopover()
          choose(ui.current, {name: d.name})
        }
      })
      row.dataset.name = d.name
      row.append(el('span', d.name), ...(d.pending ? [el('small', '적용 전')] : []))
      row.setAttribute('aria-current', d.name === seen)
      return row
    })
  )
  if (at) [...box.children].find(row => row.dataset.name === at)?.focus()
}
const seeTab = () =>
  $('tabs').querySelector('[aria-selected=true]')?.scrollIntoView({block: 'nearest', inline: 'nearest'})
// 화살표, Home, End로 옆 탭을 연다. Tab은 고른 탭에만 서고 묶음을 한 번에 지나간다(옆 창의 탭과 같다).
export const stops = box => {
  for (const tab of box.children) tab.tabIndex = tab.ariaSelected === 'true' ? 0 : -1
}
// 명단 자리([명단:이름])가 있는 문서를 넣어 둔 학생 명단으로 채운다. rostered: 그런 자리가 있는 것으로 확인한 문서와
// 버전
// 채울 수 있는 것만 본다(roster.py와 같게). 한글과 엑셀 문서의 이름, 성명, 학번, 번호 자리이고 엑셀 수식 속 자리는
// 뺀다.
export const fillable = (name, spots) =>
  /\.(hwpx|xlsx)$/i.test(name) &&
  Object.values(spots || {}).some(
    text => /\[명단:(?:이름|성명|학번|번호)\]/.test(text) && !(xlsx(name) && String(text).startsWith('='))
  )
export function drawFill() {
  const now = work()
  const file = now?.documents.find(d => d.name === ui.doc)
  const on = Boolean(
    ui.rostered &&
    file &&
    !file.pending &&
    now.state !== 'working' &&
    !isTool(file) &&
    ui.rostered === [ui.current, ui.doc, file.versions.at(-1).n].join('/')
  )
  $('fillroster').hidden = !on
  if (!on) $('rosterpick').hidden = true
}
// 줄을 누르면 그 줄, 칸의 빈 곳을 누르면 그 칸에서 가장 가까운 줄, 빈칸이면 그 칸을 고른다.
export function spotAt(event) {
  const target = event.target.closest('[data-spot], [data-cell-spot]')
  if (!target || target.dataset.spot) return target?.dataset.spot
  const gap = line => {
    const box = line.getBoundingClientRect()
    return Math.max(box.top - event.clientY, event.clientY - box.bottom, 0)
  }
  const lines = [...target.querySelectorAll('[data-spot]')].sort((a, b) => gap(a) - gap(b))
  return lines[0]?.dataset.spot || target.dataset.cellSpot
}
// 엑셀의 시트를 바꿔 본다.
export function flip(frame, number) {
  const inside = frame.contentDocument
  for (const page of inside.querySelectorAll('[data-page]')) page.hidden = page.dataset.page !== number
  for (const tab of inside.querySelectorAll('[data-sheet]'))
    tab.setAttribute('aria-current', tab.dataset.sheet === number)
  zoom(frame)
  // 이름 줄이 한 줄이라 옆에 숨어 있을 수 있다
  inside.querySelector('[data-sheet][aria-current=true]')?.scrollIntoView({block: 'nearest', inline: 'nearest'})
}
// 시트 탭을 누르면 나란히 편 다른 판도 같은 이름의 시트로 넘긴다.
export function flipBoth(frame, tab) {
  flip(frame, tab.dataset.sheet)
  const other = frame === $('page') ? $('before') : $('page')
  const same =
    !other.hidden &&
    [...(other.contentDocument?.querySelectorAll('[data-sheet]') || [])].find(t => t.textContent === tab.textContent)
  if (same) flip(other, same.dataset.sheet)
}
// 새 문서를 다 읽은 뒤에 틀을 보이고 창에 맞춘다. 먼저 보이면 앞 문서의 자리를 한 번 더 잡느라 기다린다.
export function fitFrame(frame) {
  const inside = frame.contentDocument
  frame.hidden = false
  inside.body.style.padding = '12px'
  fit(inside)
  zoom(frame)
  paging(inside)
}
// 종이 폭을 창에 맞춘다. 배율을 바꾸며 자리를 되돌린 것은 손으로 굴린 것이 아니다. 나란히 볼 때 두 쪽이 저마다 보던
// 곳에 남는다
function zoom(frame = $('page')) {
  if (scale(frame.contentDocument, frame === $('page') || frame === $('before') ? grown : 1)) {
    widths.set(frame, frame.clientWidth)
    ui.lead = null
  }
  for (const page of frame.contentDocument?.querySelectorAll('.broad, .paper[data-page]:not([hidden])') || [])
    page.style.setProperty('--over', page.scrollWidth + 'px')
}
// 창에 맞춘 크기에서 손으로 더 키우거나 줄인다. 문서를 바꿔도 그대로 두고, "맞춤"을 누르면 돌아간다.
export let grown = 1
export function grow(way) {
  grown = way ? step(grown, way) : 1
  const [less, fitted, more] = $('size').children
  fitted.textContent = grown === 1 ? '맞춤' : `${Math.round(grown * 100)}%`
  less.disabled = grown <= 0.5
  more.disabled = grown >= 3
  zoom()
  if (!$('before').hidden) zoom($('before'))
  ui.peeked?.size(grown)
}
// 폭이 그대로면 맞출 것도 그대로다. 감췄다 다시 보일 때와 높이만 바뀔 때 긴 문서의 자리를 새로 잡지 않는다.
const widths = new WeakMap()
const fitting = new ResizeObserver(list =>
  list.forEach(({target}) => {
    if (target.clientWidth && widths.get(target) !== target.clientWidth) zoom(target)
  })
)

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  // 탭이 넘치면 휠로 옆으로 민다
  $('tabs').onwheel = event => {
    const tabs = $('tabs')
    if (event.deltaX || event.ctrlKey || tabs.scrollWidth <= tabs.clientWidth) return
    event.preventDefault()
    tabs.scrollLeft += event.deltaY
  }
  new ResizeObserver(seeTab).observe($('tabs'))
  for (const box of [$('tabs'), $('talktabs')])
    box.onkeydown = event => {
      const all = [...box.children]
      const at = all.indexOf(event.target)
      const to = {ArrowRight: (at + 1) % all.length, ArrowLeft: at - 1, Home: 0, End: -1}[event.key]
      if (to == null) return
      event.preventDefault()
      all.at(to).click()
      box.querySelector('[aria-selected=true]')?.focus()
    }
  $('fillroster').onclick = () => {
    const id = ui.current
    const name = ui.doc
    quiet(
      call('roster').then(({lists}) => {
        if (ui.current !== id || ui.doc !== name) return // 그새 다른 문서로 갔다
        if (!lists?.length) return notice('왼쪽 "교무수첩"의 학생 명단에서 명단을 먼저 넣어 주세요.')
        const box = $('rosterpick')
        const fill = list => {
          box.hidden = true
          $('fillroster').disabled = true
          quiet(
            call('fillRoster', {id, name, listId: list.id})
              .then(({filled}) => {
                if (ui.current === id && ui.doc === name) {
                  ui.version = null
                  ui.shown = ''
                }
                draw()
                notice(`학생 ${filled}명으로 채웠습니다.`)
              })
              .finally(() => {
                $('fillroster').disabled = false
              })
          )
        }
        if (lists.length === 1) return fill(lists[0])
        // 명단이 여럿이면 다른 반으로 채우지 않게 고르게 한다
        box.replaceChildren(
          '어느 명단으로 채울까요?',
          ...lists.map(list =>
            el('button', `${rosterName(list)} (${list.people?.length || 0}명)`, {
              type: 'button',
              onclick: () => fill(list)
            })
          ),
          el('button', '취소', {
            type: 'button',
            onclick: () => {
              box.hidden = true
              $('fillroster').focus()
            }
          })
        )
        box.hidden = $('fillroster').hidden
        box.querySelector('button').focus()
      })
    )
  }
  {
    const [less, fitted, more] = $('size').children
    less.onclick = () => grow(-1)
    fitted.onclick = () => grow(0)
    more.onclick = () => grow(1)
  }
  fitting.observe($('page'))
  fitting.observe($('before'))
  fitting.observe($('forms').querySelector('iframe'))
}

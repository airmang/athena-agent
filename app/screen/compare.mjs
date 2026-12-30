// 두 판을 나란히 견주고 받아들이기, 저장할 곳, 진행 방식
import {ui} from './state.mjs'
import {ways} from '../way.mjs'
import {putting} from '../put.mjs'
import {planOf} from '../plan.mjs'
import {permission} from '../permit.mjs'
import {showPeek} from '../peek.mjs'
import {folding, foldersOf, refolder} from '../folders.mjs'
import {$, el} from './dom.mjs'
import {sending, work, MAIN, hush, notice, call, quiet, reload, seeWorks} from './base.mjs'
import {choose, saveDrafts, hint, cameLines, goneLines, mark} from './draft.mjs'
import {draw} from './draw.mjs'
import {card} from './grades.mjs'
import {drawSummary} from './verify.mjs'
import {drawSide, opened} from './waits.mjs'
import {lookFor, seekBar} from './seek.mjs'
import {flip, flipBoth, fitFrame, grow} from './document.mjs'
import {escape, hotkey} from './keys.mjs'

// 틀은 앱의 색을 모르므로 종이 밖에 놓인 글(안내, 시트 이름, 장 번호)의 색을 옮겨 적는다. 화면 밝기를 바꾸면 따라
// 바뀐다
const tint = () => {
  for (const frame of [$('before'), $('page')])
    for (const color of ['--ink', '--soft', '--sheet', '--shell'])
      frame.contentDocument?.documentElement?.style.setProperty(
        color,
        getComputedStyle(document.documentElement).getPropertyValue(color)
      )
}
// 미리보기 틀을 꾸민다: 바뀐 곳 색, 창에 맞추기, Ctrl+휠, 단축키, 두 판 함께 굴리기. pick: 눌러 짚을 수 있는 쪽인지.
export function dress(frame, pick) {
  const inside = frame.contentDocument
  // 엔진이 모두 mm로 적는다
  for (const one of inside.querySelectorAll('.hwpx-engine-canvas > *')) {
    const page = one.parentElement.parentElement
    if (parseFloat(one.style.left) + parseFloat(one.style.width) > parseFloat(page.style.width))
      page.classList.add('broad')
  }
  inside.head.append(
    Object.assign(inside.createElement('style'), {
      textContent: `
    * { scrollbar-width: thin; scrollbar-color: #838b88 transparent; } html, body { background: transparent !important; } /* 종이 둘레는 앱의 바탕이 비친다 */
    :is(.broad, .paper[data-page]) { position: relative; } :is(.broad, .paper[data-page])::before { content: ''; position: absolute; inset: 0 auto 0 0; z-index: -1; width: var(--over); background: #fff; } /* 종이 밖으로 넘친 글과 표에도 흰 종이를 댄다 */
    body::before, nav button, .note, .n { color: var(--soft) !important; } nav { background: var(--shell) !important; } nav [aria-current=true] { background: var(--sheet) !important; } nav [aria-current=true], .n b { color: var(--ink) !important; }
    .hwpx-preview-page:not(:last-of-type, .broad) > .hwpx-engine-canvas { content-visibility: auto; overflow-clip-margin: 300mm; } /* 안 보이는 쪽은 그리지 않는다. 종이 높이가 적혀 있어 굴려도 자리가 튀지 않는다. 종이보다 넓은 쪽은 옆으로 굴려 봐야 해서 뺀다 */
    ${pick ? '[data-spot], [data-cell-spot] { cursor: pointer; pointer-events: auto; } [data-cell-spot]:hover { box-shadow: inset 0 0 0 1px rgba(28,27,25,.45); }' : ''}
    .no { position: relative; text-decoration: underline 2px #1c1b19; text-underline-offset: 3px; } .no::after { content: attr(data-no); position: absolute; left: 100%; top: -11px; margin-left: -4px; z-index: 1; min-width: 14px; height: 14px; border-radius: 7px; background: #1c1b19; color: #fff; font: 700 9px/14px sans-serif; text-align: center; text-indent: 0; text-decoration: none; } .no:not(:hover)::after { display: none; } /* 늘 얹어 두면 촘촘한 표에서 어디에 두어도 견줄 숫자를 가린다. 밑줄 그은 값에 마우스를 올렸을 때만 근거 번호를 보인다 */
    .changed { background: rgba(184,123,26,.2) !important; } .picked { background: rgba(28,27,25,.16) !important; }
    [data-pick] { position: relative; } [data-pick]::before { content: attr(data-pick); text-align-last: center; position: absolute; left: -9px; top: -9px; z-index: 1; width: 18px; height: 18px; border-radius: 50%; background: #1c1b19; color: #fff; font: 700 11px/18px sans-serif; text-align: center; text-indent: 0; text-decoration: none; } td[data-pick]:not(.o) { overflow: clip; overflow-clip-margin: 9px; } .over { background: rgba(28,27,25,.08); }
    .gone { background: rgba(181,52,42,.14) !important; }
    @media (forced-colors: active) { .changed, .picked { outline: 2px solid; } .gone { outline: 2px dashed; } } /* 고대비에서는 바탕색이 지워져 테두리로 가른다 */
    ::highlight(found) { background-color: #f3dcae; } ::highlight(here) { background-color: #1c1b19; color: #fff; }`
    })
  )
  tint()
  fitFrame(frame)
  // Ctrl을 누른 채 휠을 굴리면 키우고 줄인다. 문서 안에서 누른 단축키도 앱이 받는다.
  inside.addEventListener(
    'wheel',
    event => {
      ui.lead = frame
      if (event.ctrlKey) {
        event.preventDefault()
        grow(-event.deltaY)
      }
    },
    {passive: false}
  )
  inside.addEventListener('keydown', event => {
    if (/^(Arrow|Page|Home|End| $)/.test(event.key)) ui.lead = frame
    hotkey(event)
    escape(event)
  })
  inside.addEventListener('pointerdown', () => {
    ui.lead = frame
  })
  // 나란히 볼 때는 손으로 굴리는 쪽을 따라 다른 쪽도 같은 비율만큼 굴린다.
  inside.addEventListener('scroll', () => {
    const other = frame === $('page') ? $('before') : $('page')
    const mine = inside.scrollingElement
    const yours = !other.hidden && other.contentDocument?.scrollingElement
    if (ui.lead === frame && yours)
      yours.scrollTop =
        (mine.scrollTop / Math.max(1, mine.scrollHeight - mine.clientHeight)) *
        (yours.scrollHeight - yours.clientHeight)
  })
  return inside
}
// 앞 판을 왼쪽에 펴고 바뀌기 전의 자리를 칠한다.
export async function beside({id, name, prior, n, changes, turn}) {
  const old = await agent.do('view', {id, name, version: prior}).catch(() => null)
  if (turn !== ui.loading || !ui.versus) return
  if (!old?.html) {
    ui.versus = false
    $('versus').setAttribute('aria-pressed', false)
    return notice('이전 버전을 열지 못했습니다.', true)
  }
  const frame = $('before')
  frame.onload = () => {
    if (turn !== ui.loading) return
    const inside = dress(frame)
    inside.addEventListener('click', event => {
      event.preventDefault()
      const tab = event.target.closest('[data-sheet]')
      if (tab) flipBoth(frame, tab)
    })
    for (const c of changes) {
      const key = c.was === undefined ? c.spot : c.was
      if (key) mark(key, 'gone', frame, goneLines(c))
    }
    // 기다리는 사이 목록에서 누른 곳이 있으면 거기로 간다
    const key = ui.went && (ui.went.was === undefined ? ui.went.spot : ui.went.was)
    const first = (key && mark(key, 'gone', frame, goneLines(ui.went))[0]) || inside.querySelector('.gone')
    const page = first?.closest('[data-page]')
    if (page?.hidden) flip(frame, page.dataset.page)
    // 폭이 반으로 줄며 크기가 다시 맞춰진 뒤에 두 쪽을 같은 바뀐 곳으로 데려간다.
    // 바뀐 곳이 없으면 오른쪽에서 보던 자리에 맞춘다
    setTimeout(() => {
      if (turn !== ui.loading) return
      $('pages').classList.remove('settling')
      ui.lead = null
      first?.scrollIntoView({block: 'center'})
      const mine = ui.went?.spot
        ? mark(ui.went.spot, 'changed', $('page'), cameLines(ui.went))[0]
        : $('page').contentDocument?.querySelector('.changed')
      mine?.scrollIntoView({block: 'center'})
      if (!ui.went) level()
      if (!first && !mine) {
        ui.lead = $('page')
        $('page').contentDocument?.dispatchEvent(new Event('scroll'))
      }
    }, 150)
  }
  const file = work()?.documents.find(d => d.name === name)
  // 두 쪽을 바뀐 곳에 맞춘 뒤에 보인다
  $('pages').classList.add('settling')
  frame.srcdoc = old.html
  frame.hidden = false
  $('sides').replaceChildren(
    el('span', `이전 버전 ${prior}`),
    el(
      'span',
      `${file?.pending?.n === n ? '적용할 버전' : file?.versions.at(-1).n === n ? '지금 버전' : '고른 버전'} ${n}`
    )
  )
  $('sides').hidden = false
  document.body.classList.add('versus')
}
// 바뀐 곳이 하나라도 옆으로 밀지 않고 보이면 두 쪽 모두 왼쪽 끝에서 시작한다. 엑셀의 항목 이름이 밀려나지 않는다.
function level() {
  const boxes = [$('before'), $('page')].map(f => f.contentDocument.scrollingElement)
  if (
    boxes.some(box =>
      [...box.querySelectorAll('.changed, .gone')].some(
        node => node.checkVisibility() && node.getBoundingClientRect().right + box.scrollLeft <= box.clientWidth
      )
    )
  )
    for (const box of boxes) box.scrollLeft = 0
}
// 오른쪽 문서와 짚은 자리는 그대로 두고 앞 판만 펴거나 접는다. 견줄 때는 목록을 접어 문서를 넓게 본다.
export function single() {
  $('before').onload = null
  $('before').hidden = $('sides').hidden = true
  $('before').removeAttribute('srcdoc')
  document.body.classList.remove('versus')
  $('pages').classList.remove('settling')
  ui.lead = null
}
// 적용을 기다리는 문서를 한꺼번에 적용한다. 넣지 못한 것은 그대로 기다리고 까닭을 알린다.
export let accepting = false
const sum = done => (Array.isArray(done) ? done.length : done || 0) // 이름 목록으로 와도 개수로 와도 센다
// 되지 않은 문서와 까닭. 까닭이 같으면 묶어 한 번만 적고 이름은 셋까지 적는다
const whys = list =>
  [...Map.groupBy(list, ([, why]) => why)]
    .map(
      ([why, all]) =>
        `${all
          .slice(0, 3)
          .map(([name]) => name)
          .join(', ')}${all.length > 3 ? ` 외 ${all.length - 3}개` : ''} (${why})`
    )
    .join(', ')
// 이번 일에 함께 볼 학교 양식과 공통 자료. 기본은 모두 보고, 여기서 뺀 것은 이 일에만 놓지 않는다. 새 일은 보낼 때 함께
// 전한다.
export let shelf = []
// PDF와 워드는 읽을 수 있게 바꾸어 끝에 .md를 붙여 둔다. 보일 때는 선생님이 넣은 이름으로 보인다.
export const shownName = name => name.replace(/(\.(?:pdf|docx))\.md$/i, '$1')
export const skipped = () => (work() ? work().skip || [] : ui.skipNew)
export async function drawShelf(fresh) {
  if (fresh)
    shelf = (await call('forms').catch(() => []))
      .filter(f => !f.kit)
      .map(f => ({key: f.shared ? `공통/${f.name}` : f.name, name: f.name, shared: Boolean(f.shared)}))
  const now = work()
  const off = skipped().filter(k => shelf.some(f => f.key === k))
  const used = shelf.length - off.length
  const busy = now?.state === 'working' || sending()
  $('shelfpick').hidden = !shelf.length || Boolean(ui.joining)
  $('shelfpick').textContent = `양식·자료 ${used}개 함께 봄`
  $('shelfpick').title = '이번 일에 함께 볼 학교 양식과 공통 자료를 고릅니다'
  if ($('shelfpick').hidden) $('shelfmenu').hidden = true
  $('shelfpick').setAttribute('aria-expanded', !$('shelfmenu').hidden)
  if ($('shelfmenu').hidden) return
  const row = f => {
    const box = el('input', '', {
      type: 'checkbox',
      checked: !off.includes(f.key),
      disabled: busy,
      onchange: () => {
        const next = box.checked ? skipped().filter(k => k !== f.key) : [...skipped(), f.key]
        if (work())
          quiet(
            call('skipForms', {id: work().id, skip: next}).then(
              async () => {
                seeWorks(await call('list'))
                drawShelf()
              },
              error => {
                notice(error.message, true)
                drawShelf()
              }
            )
          )
        else {
          ui.skipNew = next
          saveDrafts()
          drawShelf()
        }
      }
    })
    const label = el('label')
    label.append(box, shownName(f.name))
    return label
  }
  const part = (title, list) => (list.length ? [el('h3', title), ...list.map(row)] : [])
  const boxes = () => [...$('shelfmenu').querySelectorAll('input')]
  const at = boxes().indexOf(document.activeElement)
  $('shelfmenu').replaceChildren(
    ...part(
      '학교 양식',
      shelf.filter(f => !f.shared)
    ),
    ...part(
      '공통 자료',
      shelf.filter(f => f.shared)
    ),
    el(
      'p',
      busy
        ? '지금 하는 일이 끝나면 바꿀 수 있습니다.'
        : '이 일에만 해당합니다. 양식을 넣거나 빼려면 왼쪽 "더 보기"의 학교 양식에서 하면 됩니다.'
    )
  )
  boxes()[at]?.focus() // 고르면 다시 그리므로 누른 칸에 초점을 남긴다
}
// 이번 일에서 빼 둔 양식을 다시 함께 본다.
export function useForm(key) {
  if (!skipped().includes(key)) return
  const next = skipped().filter(k => k !== key)
  if (work())
    quiet(
      call('skipForms', {id: work().id, skip: next}).then(async () => {
        seeWorks(await call('list'))
        drawShelf()
      })
    )
  else {
    ui.skipNew = next
    saveDrafts()
    drawShelf()
  }
}
export let folders
export let way
export let puts
export let permits
export function dropMedia() {
  ui.peeked?.drop()
  ui.peeked = null
  $('media').hidden = true
}
// 넣은 자료. 결과 문서와 섞이지 않게 따로 띄우고, 고치거나 되돌리는 단추를 두지 않는다.
let giving = 0
export let given = null
export async function showGiven(name, reading, title = '넣은 자료') {
  const box = $('given')
  const turn = ++giving
  const seat = box.lastElementChild
  let seen
  box.ariaLabel = box.querySelector('strong').textContent = title
  box.querySelector('span').textContent = name
  seat.replaceChildren(el('p', '자료를 여는 중입니다.'))
  if (!box.open) box.showModal()
  try {
    seen = await reading
  } catch (error) {
    seen = {kind: 'none', why: error.message}
  }
  if (turn === giving && box.open)
    given = showPeek(seat, seen, {
      name,
      more: ask => agent.do('peekMore', ask),
      key: event => {
        hotkey(event)
        if (event.key === 'Escape') box.close()
      },
      changed: () => {
        if (box.contains($('seek')) && !$('seek').hidden) lookFor()
      }
    })
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  new MutationObserver(tint).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-mode', 'data-theme']
  })
  for (const [button, command] of [
    [$('accept'), 'accept'],
    [$('reject'), 'reject']
  ])
    button.onclick = () => {
      const id = ui.current
      const name = ui.doc
      $('accept').disabled = $('reject').disabled = accepting = true // 두 번 눌러도 한 번만 듣는다
      const answered = call(command, {id, name}).finally(() => {
        accepting = false
      })
      quiet(
        answered.then(
          () => {
            hush()
            ui.version = null
            ui.shown = ''
            if (command === 'reject') {
              ui.versus = false
              notice('버렸습니다. 문서는 그대로입니다.')
            }
            // 정할 문서가 더 있으면 알린다. 저절로 넘기면 두 번 누른 것이 보지 않은 문서에 듣는다
            const left = (ui.current === id && work()?.documents.filter(d => d.pending && d.name !== name)) || []
            if (left.length)
              notice(
                `${command === 'reject' ? '버렸습니다' : '적용했습니다'}. 정하실 문서가 ${left.length}개 더 있습니다.`,
                true,
                () => choose(id, {name: left[0].name}),
                '다음 문서 열기'
              )
            draw()
          },
          error => {
            notice(error.message, true)
            draw()
          }
        )
      )
    }
  $('acceptall').onclick = () => {
    const id = ui.current
    accepting = true
    draw()
    quiet(
      call('acceptAll', {id})
        .then(({applied, failed}) => {
          if (ui.current === id) {
            ui.version = null
            ui.shown = ''
          }
          failed.length
            ? notice(
                `${sum(applied) ? `문서 ${sum(applied)}개를 적용했습니다. ` : ''}적용하지 못한 문서 ${failed.length}개: ${whys(failed.map(f => [f.name, f.error]))}`,
                true
              )
            : notice(`문서 ${sum(applied)}개를 모두 적용했습니다.`)
        })
        .finally(() => {
          accepting = false
          draw()
        })
    )
  }
  $('savebundle').onclick = () => {
    $('savebundle').disabled = true
    const waiting = work()
      .documents.filter(d => d.pending)
      .map(d => d.name)
    quiet(
      call('saveBundle', {id: ui.current})
        .then(out => {
          if (!out) return // 폴더를 고르지 않았다
          const {saved, renamed = [], updated = [], skipped, folder} = out
          notice(
            `${sum(saved) ? `문서 ${sum(saved)}개를 저장했습니다. ${folder}` : '저장한 문서가 없습니다.'}${updated.length ? ` · 앞서 저장한 것을 새것으로 바꾼 파일: ${updated.join(', ')}` : ''}${renamed.length ? ` · 같은 이름의 파일이 있어 새것은 다른 이름으로 두었습니다: ${renamed.join(', ')}` : ''}${skipped.length ? ` · 저장하지 못한 문서 ${skipped.length}개: ${whys(skipped.map(s => [s.name, s.reason]))}` : ''}${waiting.length ? ` · 적용하지 않은 변경은 넣지 않았습니다: ${waiting.join(', ')}` : ''}`,
            skipped.length > 0 || waiting.length > 0
          )
        })
        .finally(() => {
          $('savebundle').disabled = false
        })
    )
  }
  // detail: 마우스로 누른 횟수. 키보드로 열면 첫 칸에 선다
  $('shelfpick').onclick = ({detail}) => {
    $('shelfmenu').hidden = !$('shelfmenu').hidden
    quiet(
      drawShelf(true).then(() => {
        if (!detail) $('shelfmenu').querySelector('input')?.focus()
      })
    )
  }
  // 칸을 지나가면 닫는다
  $('shelfmenu').addEventListener('focusout', ({relatedTarget: to}) => {
    if (to && to !== $('shelfpick') && !$('shelfmenu').contains(to)) {
      $('shelfmenu').hidden = true
      drawShelf()
    }
  })
  document.addEventListener('pointerdown', event => {
    if (!$('shelfmenu').hidden && !event.target.closest('.start')) {
      $('shelfmenu').hidden = true
      drawShelf()
    }
    if (!$('rosterpick').hidden && !event.target.closest('#rosterpick, #fillroster')) $('rosterpick').hidden = true
  })
  quiet(drawShelf(true))
  // 보호를 끈 일에서 AI가 바로 일할 폴더(folders.mjs)
  const fresh = () => ({folders: ui.foldersNew, without: ui.withoutNew})
  folders = folding({
    $,
    el,
    call,
    quiet,
    notice,
    opened,
    now: work,
    foldersIn: now => (now ? foldersOf(now, ui.bases[now.project]) : foldersOf(fresh(), ui.bases[ui.newProject])),
    setFolders: next => {
      const {folders, without} = refolder(fresh(), ui.bases[ui.newProject], next)
      Object.assign(ui, {foldersNew: folders, withoutNew: without})
      saveDrafts()
    },
    bare: () => ui.place === 'bare',
    hidden: () => Boolean(ui.joining) || (ui.current === MAIN && work()?.protect !== false),
    busy: () => work()?.state === 'working' || sending(),
    reload: () => reload().then(() => draw()),
    permission: () => (work() ? work().permission || '' : ui.permitNew),
    count: n => puts.draw(n)
  })
  $('copyto').onclick = () => {
    const id = ui.current
    const name = ui.doc
    const project = work()?.project
    const had = ui.places[project]
    const pick = () =>
      quiet(
        call('pickPlace', {project}).then(async now => {
          ui.places = now || {}
          draw()
          if (ui.places[project] && ui.places[project] !== had) {
            if (await call('copyNow', {id, name})) notice('이 문서를 폴더에 넣었습니다. 지금부터 여기에도 저장합니다.')
            else notice('이 문서는 함께 저장하지 않았습니다. 다른 문서는 고칠 때마다 이 폴더에도 저장합니다.', true)
          }
        })
      )
    if ($('copyto').dataset.missing)
      return quiet(
        call('copyNow', {id, name}).then(put =>
          put
            ? notice('이 문서도 폴더에 저장했습니다.')
            : notice(
                `"${name}" 문서를 함께 저장하지 못했습니다. 폴더(${had})가 그대로 있는지 확인해 주세요.${/\.xlsx$/i.test(name) ? ' 세특과 채점표 초안은 함께 저장하지 않습니다.' : ''}`,
                'here',
                pick,
                '다른 폴더 고르기'
              )
        )
      )
    if (project) pick()
  }
  // 진행 방식(way.mjs). 고치기 전에 묻기는 설정의 것과 같은 값을 쓴다.
  way = ways({
    plan: () => ui.planNew ?? planOf(work()),
    setPlan: on => {
      ui.planNew = on
      hint()
    },
    setConfirm: confirm =>
      call('setPrefs', {confirm}).then(now => {
        const box = document.querySelector('[data-pref=confirm]')
        if (box) box.checked = now.confirm === true
        return now.confirm
      })
  })
  document.querySelector('[data-pref=confirm]')?.addEventListener('change', event => way.draw(event.target.checked))
  quiet(call('prefs').then(now => way.draw(now.confirm)))
  puts = putting() // 좁을 때 묶는 넣기 메뉴(put.mjs)
  // PC 명령 허락 방식(permit.mjs). 보호를 끈 일에만 보인다. 새 일에서 고른 것은 보낼 때 함께 넘긴다.
  permits = permission({
    at: () => {
      const w = work()
      return w
        ? w.protect === false && !w.timed
          ? w.permission || ''
          : null
        : ui.place === 'bare'
          ? ui.permitNew
          : null
    },
    set: async way => {
      const id = work()?.id
      if (id) await call('setPermission', {id, way})
      else ui.permitNew = way
    }
  })
  $('versus').onclick = () => {
    if (!ui.pair) return
    ui.versus = !ui.versus
    $('versus').setAttribute('aria-pressed', ui.versus)
    if (!ui.versus) return single()
    if (card.on) {
      card.on = false
      drawSummary(work())
    }
    if (ui.side) {
      ui.wanted = ''
      ui.side = ''
      drawSide(work())
    }
    beside(ui.pair)
  }
  $('given').querySelector('button').onclick = () => $('given').close()
  $('given').onclose = () => {
    giving++
    if ($('given').contains($('seek'))) seekBar(false)
    given = null
    showPeek($('given').lastElementChild, {kind: 'none'}).drop()
  }
}

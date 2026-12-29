// 대화 안에서 찾기와 보낸 것 보기
import {ui} from './state.mjs'
import {rule} from '../find.mjs'
import {$, el} from './dom.mjs'
import {work, scroller, talkBox, scrollTo_, realHeight, settle, reaim, call, quiet, sayBox} from './base.mjs'
import {talkTab, drawTalkTabs, draw} from './draw.mjs'
import {unveil, reveal} from './verify.mjs'
import {joinedAs} from './talk.mjs'
import {visit} from './works.mjs'
import {given} from './compare.mjs'
import {leave} from './agents.mjs'

// 이 대화에서 찾기(Ctrl+F). 찾은 말에 색을 입히고 Enter로 다음 곳, Shift+Enter로 앞 곳에 간다. 접어 둔 지난 일 속이면
// 펴서 보인다.
const far = () => ui.board === 'remote'
let hits = []
let hit = 0
export function lookFor(step) {
  // step: 옮길 칸. 없으면 색만 다시 입힌다
  const word = $('seek').hidden ? '' : $('seekword').value.trim().toLowerCase()
  const [count, prev, next] = $('seek').querySelectorAll('span, button')
  // 대화 다음에 열어 둔 문서를 찾는다. 문서는 다른 시트에 있는 글도 찾고, 그 자리로 갈 때 시트를 바꾼다.
  // 넣은 자료 창에서 부르면 찾기 칸을 그 창으로 옮겨 그 자료에서만 찾는다.
  const inGiven = $('given').contains($('seek'))
  const leaf = (inGiven ? given : ui.peeked)?.frame || $('page')
  const paper = !(inGiven && !given?.frame) && !leaf.hidden && leaf.checkVisibility() && leaf.contentDocument?.body
  hits = []
  for (const root of [...(inGiven ? [] : [far() ? $('airtalk') : $('messages')]), ...(paper ? [paper] : [])]) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const view = root.ownerDocument.defaultView
    for (let node; word && (node = walk.nextNode());) {
      // 쓰는 답이 자랄 때마다 찾으므로, 오래 걸리는 모양 보기는 그 말이 든 글에만 한다
      const text = node.data.toLowerCase()
      if (!text.includes(word)) continue
      // 접힌 줄에서 감춘 글은 세지 않는다
      if (
        root === paper
          ? node.parentElement.closest('style, script, [data-sheet], .hwpx-engine-page-status')
          : getComputedStyle(node.parentElement).display === 'none' || node.parentElement.closest('[hidden]')
      )
        continue
      for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) {
        const range = new view.Range()
        range.setStart(node, at)
        range.setEnd(node, at + word.length)
        hits.push(range)
      }
    }
  }
  hit = hits.length ? (Math.min(hit, hits.length - 1) + (step || 0) + hits.length) % hits.length : 0
  // 색은 글이 든 문서마다 따로 입힌다
  for (const view of [window, ...(paper ? [paper.ownerDocument.defaultView] : [])]) {
    const mine = range => range.startContainer.ownerDocument === view.document
    view.CSS.highlights.set('found', new view.Highlight(...hits.filter(mine)))
    view.CSS.highlights.set('here', new view.Highlight(...hits.slice(hit, hit + 1).filter(mine)))
  }
  count.textContent = !word ? '' : hits.length ? `${hit + 1} / ${hits.length}` : '없습니다'
  prev.disabled = next.disabled = hits.length < 2
  const place = step != null && hits[hit]?.startContainer.parentElement
  if (!place) return
  if (place.ownerDocument !== document) return reveal(place)
  bring(hits[hit], place)
}
// 대화의 글 한 곳을 보인다. 접힌 것 안이면 편다. 긴 문단에서도 찾은 글자가 보이게, 글자의 자리로 맞춘다.
function bring(range, place) {
  for (let fold; (fold = place.closest('details:not([open])'));) fold.open = true
  if (!far()) realHeight(place)
  const box = far() ? $('airtalk') : talkBox()
  const at = range.getBoundingClientRect()
  const room = box.getBoundingClientRect()
  if (at.top < room.top + 64 || at.bottom > room.bottom - 16) box.scrollTop += at.top - room.top - box.clientHeight / 2
}
// 목록에서 찾은 말로 간다. 그 일을 열어 그 말을 보이고, 찾은 낱말에 잠깐 색을 입힌다.
export let goneTo = null // 방금 찾아간 말. 그사이 대화를 다시 그려도 색과 초점을 잇는다
export function goFound(id, n, words) {
  talkTab.set(id, 'chat')
  goneTo = null
  visit(id)
  const went = (goneTo = {id, n, words})
  paintFound(true)
  settle(talkBox())
  ui.follow = ui.low = false // 새 말을 따라가 맨 아래로 돌아가지 않게 한다
  setTimeout(() => {
    if (goneTo === went) {
      goneTo = null
      CSS.highlights.delete('landed')
    }
  }, 3000)
}
export function paintFound(go) {
  const said = $('messages').querySelector(`[data-n="${goneTo.n}"]`)
  const item = said?.dataset.to ? $('messages').querySelector(`[data-n="${said.dataset.to}"]`) : said // 결과와 합쳐 보이는 시킨 말
  if (!item) return
  const find = root => {
    // 글마다 든 낱말의 자리
    const out = []
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node; (node = walk.nextNode());) {
      if (getComputedStyle(node.parentElement).display === 'none') continue
      const list = goneTo.words.flatMap(word => {
        const hit = node.data.match(rule(word))
        if (!hit) return []
        const range = new Range()
        range.setStart(node, hit.index)
        range.setEnd(node, hit.index + hit[0].length)
        return [range]
      })
      if (list.length) out.push(list)
    }
    return out
  }
  // 일하는 중에 덧붙인 말은 뒤의 말 아래에 보일 수 있다.
  let lists = [item, ...$('messages').querySelectorAll(`.joined[data-of="${goneTo.n}"]`)].flatMap(find)
  // 꾸민 글자에 걸쳐 갈린 말은 그 말 전체를 짚는다
  if (!lists.length) {
    const all = new Range()
    all.setStart(item.firstChild.firstChild || item.firstChild, 0)
    all.setEndAfter(item.lastChild)
    lists = [[all]]
  }
  CSS.highlights.set('landed', new Highlight(...lists.flat()))
  // 낱말이 가장 많이 함께 든 글로 간다
  if (go) {
    const [at] = lists.reduce((a, b) => (b.length > a.length ? b : a))
    bring(at, at.startContainer.nodeType === 3 ? at.startContainer.parentElement : item)
  }
  // 처음 갈 때와, 다시 그리느라 초점을 잃었을 때만 옮긴다. 그사이 입력칸을 눌렀으면 뺏지 않는다.
  item.tabIndex = -1
  if (go || document.activeElement === document.body) item.focus({preventScroll: true})
}
export function seekBar(on) {
  const inGiven = $('given').open
  if (on && !inGiven && !far() && $('seeker').hidden) return
  if (inGiven && on) $('given').querySelector('header').after($('seek'))
  else if (!on && $('given').contains($('seek'))) {
    $('seek').hidden = true
    lookFor()
    $('messages').before($('seek'))
  }
  if (on && !inGiven) {
    if (ui.paged) {
      ui.paged = null
      draw()
    } // 내 페이지에서는 보던 대화로 돌아가 찾는다
    if (document.body.classList.contains('tab-check') && work()) {
      talkTab.set(work().id, 'chat')
      drawTalkTabs(work())
    }
    // 원격 대화에서는 그 대화의 말 위에 칸을 둔다
    $(far() ? 'airtalk' : 'messages').before($('seek'))
    $('remote').classList.remove('listing')
    leave()
    unveil() // 좁은 창에서 옆자리가 문서 칸에 서 있으면 닫아, 찾는 문서가 보이게 한다
  }
  $('seek').hidden = !on
  $('seeker').setAttribute('aria-expanded', on)
  hit = 0
  if (on) {
    $('seekword').focus()
    $('seekword').select()
  } else (inGiven ? $('given').querySelector('header button') : sayBox()).focus()
  lookFor(on ? 0 : undefined)
}
export async function showSent(id, all) {
  const items = await Promise.all(
    all.map(async n => {
      const item = await call('sent', {id, n})
      return {...item, shots: item.pictures?.length ? await call('sentPictures', {id, n}) : []}
    })
  )
  const body = $('sent').querySelector('div')
  const plain = value => (typeof value === 'string' ? value : JSON.stringify(value, null, 1))
  const part = ([name, value]) => [el('h3', name), el('pre', value)]
  const fold = (name, rows, note) => {
    if (!rows.length) return []
    const box = el('details')
    box.append(el('summary', name), ...(note ? [el('p', note)] : []), ...rows)
    return [box]
  }
  // 이번에 보낸 말(선생님 말, 메인 대화가 전한 말, 짚어 고친 뒤 앱이 이어 시킨 말)만 펴 보인다. 놓아 둔 자료, 앱이 붙인
  // 안내, 도구 기록도 나간 것이라 빼지 않고 접어 둔다. 보낸 말을 따로 적지 않던 때의 기록은 전체 글을 편다.
  body.replaceChildren(
    ...items.flatMap(
      ({text, said, files, used = [], added = [], addedVia = [], guide, pictures = [], shots = [], blind, to}) => [
        ...part(
          typeof said === 'string'
            ? [`이번에 보낸 말${to ? ` (받은 AI: ${to})` : ''}`, said]
            : ['AI에 보낸 글 전체', text]
        ),
        ...added.flatMap((more, k) => part([joinedAs(addedVia[k]), more])),
        ...(pictures.length
          ? part([
              `${blind ? 'AI가 그림을 보지 못해 글자만 보낸' : '그림째 보낸'} 사진 ${pictures.length}장`,
              pictures.join(', ')
            ])
          : []),
        ...shots.map((src, k) => el('img', '', {src, alt: `AI에 보낸 ${pictures[k] || '그림'}`})),
        ...fold(
          `AI가 열 수 있게 놓은 자료 ${files.length}개 (${files
            .slice(0, 3)
            .map(f => f.name)
            .join(', ')}${files.length > 3 ? ' 등' : ''})`,
          files.flatMap(f =>
            part([f.name + (f.unread ? ' (그림이나 끼워 넣은 개체는 살피지 못했습니다)' : ''), f.text])
          ),
          used.length
            ? '일하는 데 필요하면 AI가 열어 봅니다. 열어 본 것은 아래 AI가 한 일에 나옵니다.'
            : '일하는 데 필요하면 AI가 열어 봅니다. 이번에 열어 본 기록은 없습니다.'
        ),
        ...fold(
          `AI가 한 일 ${used.length}가지`,
          used.flatMap(u => part([u.label, `${plain(u.args)}\n\n${plain(u.result)}`]))
        ),
        ...(typeof said === 'string'
          ? fold(
              'AI에 보낸 글 전체',
              part(['', text]).slice(1),
              typeof guide === 'string'
                ? '선생님 말씀 뒤에 오늘 날짜처럼 이번에 필요한 것을 아테나가 덧붙입니다.'
                : '선생님 말씀 뒤의 긴 글은 아테나가 일하는 방법을 적은 안내입니다.'
            )
          : []),
        ...(guide
          ? fold(
              '아테나가 일하는 방법',
              part(['', guide]).slice(1),
              '대화를 시작할 때 AI에게 한 번만 준 안내입니다. 어느 일에나 같고, 선생님 자료나 학생 정보는 들어 있지 않습니다.'
            )
          : [])
      ]
    )
  )
  if (ui.current !== id || document.querySelector('.room[open]')) return // 그새 다른 일이나 화면으로 갔다
  $('sent').dataset.work = id
  $('sent').showModal()
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  $('seeker').onclick = () => seekBar($('seek').hidden)
  $('beside').onclick = () => quiet(call('beside', {id: ui.current}))
  $('seekword').oninput = () => {
    hit = 0
    lookFor(0)
  }
  $('seekword').onkeydown = event => {
    if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Enter') lookFor(event.shiftKey ? -1 : 1)
    else seekBar(false)
  }
  {
    const [prev, next, close] = $('seek').querySelectorAll('button')
    prev.onclick = () => lookFor(-1)
    next.onclick = () => lookFor(1)
    close.onclick = () => seekBar(false)
  }
  // 바뀐 곳 목록이나 옆자리가 열려 대화 칸이 줄어도 맨 아래를 보고 있었으면 그대로 맨 아래를 보인다.
  for (const box of [$('messages'), $('talk')]) {
    box.addEventListener('scroll', () => {
      if (box === talkBox()) settle(box)
    })
    let tall = box.clientHeight
    new ResizeObserver(() => {
      const back = !tall && box.clientHeight
      tall = box.clientHeight
      if (box !== talkBox()) return
      // 다른 화면을 보는 사이 온 물음이나 답의 첫머리로 간다
      if (ui.low && box === scroller) scrollTo_(box, box.scrollHeight)
      else if (back) reaim()
    }).observe(box)
  }
}

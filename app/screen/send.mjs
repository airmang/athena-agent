// 말을 보내기, 입력칸의 밑줄과 파일 넣기
import {ui} from './state.mjs'
import {planOf} from '../plan.mjs'
import {callable, picker} from '../pick.mjs'
import {$, el} from './dom.mjs'
import {tell} from './remote.mjs'
import {
  drafts,
  sends,
  checks,
  missed,
  roster,
  sending,
  shownDialog,
  fresh,
  lookIn,
  work,
  talkBox,
  settle,
  worker,
  isFar,
  MAIN,
  day,
  hush,
  notice,
  call,
  quiet,
  reload
} from './base.mjs'
import {
  draft,
  writing,
  filled,
  together,
  saidNow,
  LOST,
  take,
  undone,
  choose,
  setSpot,
  saveDrafts,
  suggested,
  hint
} from './draft.mjs'
import {draw, again} from './draw.mjs'
import {replyOf, answering, notReply} from './asks.mjs'
import {shrink} from './talk.mjs'
import {gotTools} from './pages.mjs'
import {shelf, skipped, drawShelf, useForm} from './compare.mjs'
import {discard, flush, picksIn, projectPeers, prepare, refusing, refuse, openCheck} from './attach.mjs'
import {leave, skillGroups} from './agents.mjs'
import {join} from './connect.mjs'
import {keys} from './keys.mjs'

// 살피는 말은 입력칸에서 꺼내 둔다. 거두거나 보내지 못하면 누른 자리로 돌려놓는다.
// check: 자료에 남은 말을 보이도록 자료 확인을 연다. 다른 화면을 보고 있으면 알림의 열기를 누를 때 연다.
export function restore(seat, send, error, check = false) {
  if (sends.get(seat) !== send || (!send.waiting && !error)) return
  sends.delete(seat)
  if (!send.choice) {
    notReply(seat)
    drafts.set(seat, together(send.draft, writing(seat)))
    if (seat === ui.place) {
      take(seat)
      ui.permitNew = send.permission
    }
  }
  const away = error && (seat !== ui.place || ui.board || ui.paged || document.querySelector('.room[open]'))
  const w = ui.works.find(w => w.id === seat)
  if (away) missed.add(seat)
  draw()
  if (check && !away) openCheck(true) // 알림이 그 창 안에 보이도록 먼저 연다
  if (away)
    notice(
      `${seat === MAIN ? '아테나에게 하신' : w ? `${w.title} 일의` : '새 일의'} 말을 보내지 못했습니다. ${error.message}`,
      true,
      () => {
        $('sent').close()
        leave()
        choose(w ? seat : null, {bare: seat === 'bare'})
        $('input').focus()
        if (check) openCheck(true)
      }
    )
  else if (error) {
    // 고친 내용을 넣을지 정하지 않아 막혔으면 그 문서를 바로 열 수 있게 한다
    const held = w?.documents.find(d => d.pending && error.message.startsWith(`"${d.name}"`))
    notice(error.message, true, held && (() => choose(seat, {name: held.name})), '문서 열기')
  }
}
// refuse: 이 말과 함께 거절할 허락 물음, coming: 아직 넣고 있는 자료(adding). 다 들어온 뒤에 살핀다
export function submit(seat, given, choice = false, after = false, refuse = '', coming = null) {
  if (isFar(ui.works.find(w => w.id === seat))) return tell(given.text)
  const d = {...given, called: picksIn(given)}
  const send = {
    after,
    refuse,
    coming,
    draft: d,
    choice,
    guarded: guarded(seat),
    turn: fresh,
    waiting: true,
    permission: ui.permitNew
  }
  if ((choice && checks.get(seat)?.ask.files.length) || checks.get(seat)?.error) discard(seat)
  flush(seat) // 미뤄 둔 다시 살피기를 먼저 시작해, 그 결과를 기다렸다가 보낸다
  hush() // 앞서 보내지 못했다는 알림은 다시 보내면 거둔다
  missed.delete(seat)
  // 내가 한 말은 따라가서 보인다
  if (seat === ui.place) {
    settle(talkBox())
    ui.follow = ui.low = true
    $('newer').hidden = true
  }
  sends.set(seat, send)
  ui.permitNew = ''
  // 고치기 전에 쓰던 글은 바로 돌려놓는다
  if (!choice) {
    ui.board = ''
    ui.paged = null
    if (d.aside) drafts.set(seat, {text: d.aside, called: given.called})
    d.aside = ''
    take(seat)
  }
  draw()
  const shown = new Set(d.files.filter(f => plainFiles.has(f))) // 누를 때 이 말에 이미 보인 것
  coming?.then(ok => {
    if (sends.get(seat) !== send) return // 그새 거뒀다
    send.coming = null
    discard(seat) // 앞서 살피던 것에는 새 자료가 없다
    // 누른 뒤에 들어온 가리지 못하는 자료
    const bare = send.guarded
      ? send.draft.files
          .filter(f => plainFiles.has(f) && !shown.has(f))
          .map(file => ({file, what: plainFiles.get(file)}))
      : []
    const why =
      ok && !refusing()
        ? lacking(seat, send.draft) || (bare.length && unveiled(bare))
        : `${$('notice').firstChild.textContent}\n아직 보내지 않았습니다. 확인하고 다시 보내 주세요.`
    if (why) restore(seat, send, new Error(why))
    else draw()
  })
}
// 넣은 자료를 보고 이 말을 지금 보내지 못하는 까닭
function lacking(seat, d) {
  const w = ui.works.find(w => w.id === seat)
  const picked = picksIn(d)
  if (w?.protect && w.state === 'working' && d.files.length)
    return (
      '자료를 넣은 말은 지금 하는 일이 끝난 뒤에 보내 주세요. 쓰신 글과 자료는 그대로 두었습니다.' +
      (w.question ? ' 먼저 위 물음에 답하거나 “알아서 해 주세요”를 눌러 주세요.' : '')
    )
  // 선택한 곳을 고치는 말은 넣은 자료의 글만 함께 보낸다. 다른 것을 골라 둔 채 보내면 AI가 보지 못한 것을 교사가
  // 모른다.
  const blind = d.spot && picked.find(c => !d.files.includes(c.file))
  if (blind)
    return `선택한 곳을 고칠 때는 이번에 넣은 자료만 함께 봅니다. “@${blind.call}” 부분을 지우거나 선택을 해제하고 보내 주세요.`
  // 앱을 껐다 켜거나 자료만 빼면 이름은 글에 남는다. as는 앞의 말에서 이미 이 일에 놓인 자료다.
  const gone = picked.find(c => ['draft', 'workdoc'].includes(c.kind) && !c.as && !d.files.includes(c.file))
  if (gone) return `“@${gone.call}” 자료가 빠져 있습니다. @로 다시 고르거나 그 부분을 지우고 보내 주세요.`
}
// 멈춘 일을 잇는다. 그새 한글에서 고친 문서가 있으면 입력칸에서 보낼 때처럼 먼저 살핀다. ai: 대신 이을 AI
export async function goOn(id, text, ai) {
  await quiet(agent.do('toSee', {id})) // 막 저장해 화면이 아직 모르는 판을 먼저 받아 온다
  prepare() // 그 전에 살핀 것이 남아 있으면 바뀌었다며 보내지 않는다
  // 살피는 동안 또 눌렀거나 그 일에서 보내던 말이 있다
  if (sends.has(id) || ui.works.find(w => w.id === id)?.state !== 'failed') return
  const {hide = [], free = [], ignored = []} = writing(id)
  submit(id, {text, files: [], hide, free, ignored, resume: {ai}}, true)
}
export async function deliver(seat, send, job) {
  if (job?.error) return restore(seat, send, job.error)
  // 가리라고 한 말이 남은 자료는 보내지 않는다. 답하지 않은 이름 물음(questions)은 막지 않는다.
  if (job?.out?.remaining?.length)
    return restore(
      seat,
      send,
      new Error(
        `가리라고 하신 “${job.out.remaining.join('”, “')}”을 다 가리지 못해 보내지 않았습니다. 자료 확인에서 남은 곳을 봐 주세요.`
      ),
      true
    )
  send.waiting = false
  sends.tell()
  checks.delete(seat) // 이 봉인은 이 말에 한 번만 쓴다
  const d = send.draft
  const id = seat === 'bare' ? null : seat
  const ask = {
    id,
    text: d.text.trim(),
    files: d.files,
    spot: d.spot,
    protect: send.guarded,
    skip: d.skip,
    redo: d.redo,
    rewind: d.rewind,
    plan: d.plan ?? planOf(ui.works.find(w => w.id === id)),
    ...(d.carry?.length && {carry: d.carry}),
    called: d.called,
    after: send.after
  }
  if (!id)
    Object.assign(ask, {
      project: d.project || '',
      agent: d.agent || '',
      folders: seat === 'bare' ? d.folders || [] : [],
      without: d.without || []
    })
  if (seat === 'bare') ask.permission = send.permission
  if (send.guarded) Object.assign(ask, {hide: d.hide, free: d.free, ignored: d.ignored, letters: d.letters || []})
  if (job?.out) Object.assign(ask, {at: job.ask.at, seal: job.out.seal, materials: true, unsure: job.unsure})
  let started
  try {
    started = await (d.resume
      ? agent.do(d.resume.ai ? 'handoff' : 'retry', {...ask, ...d.resume})
      : agent.do(id ? 'say' : 'start', ask))
  } catch (error) {
    return restore(seat, send, error)
  }
  // 그새 끝난 물음이면 말만 줄에 남는다
  if (send.refuse) agent.do('permit', {id, ask: send.refuse, answer: 'no', said: ask.text}).catch(() => {})
  sends.delete(seat)
  saveDrafts()
  if (!id) {
    // 시작한 일은 소식(onChange)으로 먼저 온다. 지난 일이 많으면 목록을 다 받느라 새 일로 늦게 넘어간다
    if (!ui.works.some(w => w.id === started))
      try {
        await reload()
      } catch {
        draw()
        return
      }
    if (ui.place === seat && send.turn === fresh) return choose(started, {hold: true})
  }
  draw()
}
let lastly = false // Ctrl+Enter로 보냈다. 하는 일에 끼워 넣지 않고 끝난 뒤에 전한다
// 입력 칸에 쓴 말로 물음에 답한다. 상자에서 고른 것도 함께 보낸다. 받지 못하면 쓴 글을 돌려놓는다.
export function replyTo(w, d) {
  const {ask, picks} = replyOf(w)
  const [called] = picksIn(d)
  // 답은 하던 차례에서 바로 가려 보내므로, 고른 일이 아는 이름을 함께 가리지 못한다.
  if (called)
    return notice(`물음의 답에는 @로 고른 것을 함께 보낼 수 없습니다. “@${called.call}” 부분을 지우고 보내 주세요.`)
  take(w.id)
  draw()
  call('reply', {
    id: w.id,
    ask,
    picks: [...picks].sort(),
    text: d.text,
    ...(w.protect && {hide: d.hide, free: d.free, ignored: d.ignored})
  }).catch(() => {
    drafts.set(w.id, together(d, writing(w.id)))
    if (ui.place === w.id) take(w.id)
    draw()
  })
}
const input = $('input')
const under = $('under')
const wordButton = $('word')
const limit = 2048
let composing = false
let underlining = false
let pending
let previous
let spans = []
export const refused = word =>
  notice('이미 가려 보냈거나 다른 일에서 개인정보로 본 말이라 그대로 둘 수 없습니다. “' + word + '”')
export function hideWord(word, hide, free) {
  if (free.includes(word)) free.splice(free.indexOf(word), 1)
  if (!hide.includes(word)) hide.push(word)
}
export function underline(force = false, keep = false) {
  const w = work()
  const text = input.value
  const job = checks.get(ui.place)
  const key = force
    ? previous?.key
    : JSON.stringify([
        ui.place,
        w ? w.project : ui.newProject,
        projectPeers(w, draft()),
        roster,
        w?.protect,
        w?.hide,
        w?.free,
        ui.hides,
        ui.frees,
        ui.files,
        sending(),
        job?.done
      ])
  if (!force && previous?.text === text && previous.key === key) return
  const turn = (previous = {text, key})
  clearTimeout(pending)
  if (!keep) {
    spans = []
    under.hidden = wordButton.hidden = true
    wordButton.onclick = null
    if (under.firstChild) under.replaceChildren()
  }
  input.title = ''
  if (composing || !text || ui.place === 'bare' || w?.protect === false || sending()) {
    if (keep) {
      under.hidden = wordButton.hidden = true
    }
    return
  }
  const look = async () => {
    if (turn !== previous) return
    if (underlining || ui.checking || sends.size) return (pending = setTimeout(look, 100))
    underlining = true
    try {
      let offset = 0
      under.hidden = false
      under.style.width = input.clientWidth + 'px'
      if (text.length > limit) {
        // 긴 글은 맨 위에 보이는 줄을 찾아 그 앞뒤만 가리개에 준다.
        under.textContent = text
        under.scrollTop = input.scrollTop
        const range = document.createRange()
        const top = under.getBoundingClientRect().top
        let end = text.length
        while (offset < end) {
          const mid = Math.floor((offset + end) / 2)
          range.setStart(under.firstChild, mid)
          range.collapse(true)
          if (range.getBoundingClientRect().bottom < top) offset = mid + 1
          else end = mid
        }
        offset = Math.max(0, Math.min(text.length - limit, offset - 128))
      }
      const out = await agent.do('underline', {
        id: ui.place,
        text: text.slice(offset, offset + limit).toWellFormed(),
        hide: ui.hides,
        free: ui.frees,
        called: picksIn(draft()),
        at: checks.get(ui.place)?.ask.at,
        project: ui.place ? '' : ui.newProject
      })
      if (turn !== previous || text !== input.value) return
      if (out.busy) return (pending = setTimeout(look, 100))
      spans = out.spans.map(([a, b, word]) => [a + offset, b + offset, word])
      const parts = []
      let at = 0
      for (const [a, b] of spans) {
        parts.push(text.slice(at, a), el('u', text.slice(a, b)))
        at = b
      }
      under.replaceChildren(...parts, text.slice(at) + '\u200b')
      under.scrollTop = input.scrollTop
    } catch {
      if (turn === previous) under.hidden = true
    } finally {
      underlining = false
    }
  }
  pending = setTimeout(look, 300)
}
const pointed = ({clientX: x, clientY: y}) =>
  spans.length &&
  spans[
    [...under.children].findIndex(node =>
      [...node.getClientRects()].some(r => r.left <= x && r.right >= x && r.top <= y && r.bottom >= y)
    )
  ]
// 이 자리에서 보낼 말이 가려져 갈지. 하던 말이 끝나면 켜기로 했으면(shieldNext) 다음 말은 켠 뒤에 간다.
// 고르는 사이 다른 일로 옮겼으면 고를 때 보던 일의 쓰다 만 글에 넣는다. 앞서 넣다가 뺀 파일의 알림은 지운다. 보호를
// 끄고 다시 넣으면 그 파일도 들어간다.
export const guarded = seat => {
  const now = ui.works.find(w => w.id === seat)
  return seat !== 'bare' && (now?.protect !== false || now.shieldNext === true)
}
// 가리지 못한 채 가는 자료. 파일마다 까닭을 두어 이름 옆에 보이고, 경고 창은 자리마다 까닭 하나에 한 번만 띄운다.
export const PHOTO = /\.(png|jpe?g|webp|bmp|gif|tiff?)$/i // work/common.cjs의 PHOTO와 같다
// quick.cjs와 같은 글
export const unveiled = list =>
  `${list
    .slice(0, 3)
    .map(({file}) => file.split(/[\\/]/).pop())
    .join(
      ', '
    )}${list.length > 3 ? ` 외 ${list.length - 3}개` : ''}: ${list.every(({what}) => what === '사진') ? '사진 속 얼굴과 읽지 못한 글자는 가리지 못합니다' : '읽지 못해 가리지 못합니다'}. 아직 보내지 않았습니다. 원본 그대로 보내려면 보내기를 다시 눌러 주세요.`
// folderOf: 폴더나 압축 파일째 넣은 파일 → 그 이름. unfolded: 자리마다 목록을 편 폴더
export const plainFiles = new Map()
const cautioned = new Set()
export const folderOf = new Map()
export const unfolded = new Set()
export function careful(raw, seat) {
  // 넣은 파일이 모두 빠졌거나 보낸 자리에서는 새로 센다
  if (!(seat === ui.place ? ui.files : drafts.get(seat)?.files || []).length)
    for (const key of cautioned) if (key.startsWith(seat + '/')) cautioned.delete(key)
  for (const {file, what} of raw) plainFiles.set(file, what)
  const what = [...new Set(raw.map(r => r.what))].filter(w => !cautioned.has(seat + '/' + w))
  for (const w of what) cautioned.add(seat + '/' + w)
  if (what.length) quiet(agent.do('caution', {what}))
}
const adding = new Map() // 자리마다 넣고 있는 자료. 보내기는 이것이 끝나기를 기다린다
export function add(job, seat = ui.place) {
  // 넣지 못했으면 거짓
  const got = bringIn(job, seat)
  const all = Promise.all([adding.get(seat) ?? true, got]).then(list => list.every(Boolean))
  adding.set(seat, all)
  all.then(() => {
    if (adding.get(seat) === all) adding.delete(seat)
  })
  return got
}
const bringIn = (job, seat) =>
  quiet(
    job
      .then(list => (list.length ? call('sift', {files: list, protect: guarded(seat)}) : {files: []}))
      .then(({files: list, why, raw = [], folders = {}, tools = []}) => {
        for (const file of list) plainFiles.delete(file)
        careful(raw, seat)
        for (const [file, name] of Object.entries(folders)) folderOf.set(file, name)
        for (const {file} of raw) if (folders[file]) unfolded.add(seat + '/' + folders[file])
        /* 경고가 말하는 파일 옆의 단추가 보이게 편다 */ if ((list.length || why) && refusing()) hush()
        if (why) refuse(why)
        if (list.length && seat === ui.place) {
          ui.emptied = false
          if (saidNow(LOST)) hush()
        }
        const send = sends.get(seat)
        const kept = send?.coming
          ? send.draft
          : seat === ui.place
            ? {files: ui.files}
            : drafts.get(seat) || {text: '', files: []}
        const all = [...new Set([...kept.files, ...list])]
        if (list.some(file => kept.files.includes(file)) && !sends.has(seat)) discard(seat)
        /* 고쳐서 다시 넣은 파일은 새로 살핀다 */ if (send?.coming)
          send.draft.files = all /* 자료를 기다리는 말에 넣는다 */
        else if (seat === ui.place) ui.files = all
        else drafts.set(seat, {...kept, files: all})
        draw()
        if (tools.length) gotTools(tools)
        return list
      })
  )
// 입력칸의 "/"와 "@" 목록(pick.mjs). 이미 있는 단추와 화면을 부르기만 하고, 지금 할 수 없는 것은 내지 않는다.
let taught = [] // 스킬 화면과 같은 묶음. 목록이 뜰 때마다 새로 받는다
// 작업 폴더 단추는 보호를 끈 일에만 있다. 이름으로 찾았을 때는 어디서 켜는지로 데려간다
export const folderRow = () =>
  (work() ? !work().protect : !guarded(ui.place))
    ? {
        name: '작업 폴더 고르기',
        about: '원본을 바로 고칠 폴더를 고릅니다',
        run: () => {
          leave()
          $('folderpick').click()
        }
      }
    : {
        name: '작업 폴더 고르기',
        about: '개인정보 보호를 끈 일에서만 씁니다. 누르면 켜고 끄는 곳을 엽니다',
        run: () => $('shield').click()
      }
export let picks
// 파일을 창에 끌어다 놓거나 붙여 넣어도 넣는다. 화면을 찍은 그림은 붙여 넣으면 파일이 된다.
export const dropped = data => [...(data?.files || [])].map(file => agent.pathOf(file)).filter(Boolean)
let plainly = false
// 쓰던 글은 그대로 들고 간다. 쓴 것이 없거나 가는 자리에 쓰다 만 글이 있으면 자리를 바꿔 둘 다 남긴다. 하던 대화는 자리
// 그대로 상태만 바꾼다.
// 보호를 켜면 입력 칸에 있던 압축 파일을 풀고 가리지 못하는 파일을 알린다
const careFor = () => {
  if (!ui.files.length) return
  const list = ui.files
  ui.files = ui.files.filter(f => !/\.zip$/i.test(f))
  add(Promise.resolve(list))
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  $('form').onsubmit = event => {
    event.preventDefault()
    const after = lastly
    lastly = false
    if (!$('input').value.trim() || $('send').disabled) return
    const coming = adding.get(ui.place)
    // 압축 파일은 푸는 데 1초쯤 걸린다. 누른 때의 말을 바로 꺼내 두고 자료를 기다린다
    if (coming) return submit(ui.place, draft(), false, after, '', coming)
    if (answering()) return replyTo(work(), draft())
    const why = lacking(ui.place, draft())
    if (why) return notice(why, true)
    submit(ui.place, draft(), false, after)
  }
  new ResizeObserver(() => {
    if (!under.hidden && !composing) under.style.width = input.clientWidth + 'px'
  }).observe(input)
  input.addEventListener('compositionstart', () => {
    composing = true
    clearTimeout(pending)
  })
  input.addEventListener('compositionend', () => {
    composing = false
    underline(true)
  })
  input.onscroll = () => {
    if (under.hidden) return
    under.scrollTop = input.scrollTop
    if (input.value.length > limit) underline(true, true)
  }
  input.onmousemove = event => {
    input.title = pointed(event) ? '가려질 것으로 보입니다. 밑줄이 없어도 안전하다는 뜻은 아닙니다.' : ''
  }
  input.onmouseup = input.onkeyup = event => {
    wordButton.hidden = true
    if (composing || ui.place === 'bare' || work()?.protect === false || sending()) return
    const at = input.selectionStart
    const selected = input.value.slice(at, input.selectionEnd).trim()
    const hit = event.type === 'mouseup' ? pointed(event) : spans.find(([a, b]) => a <= at && at < b)
    if (selected ? !/^.{2,40}$/.test(selected) : !hit || at < hit[0] || at > hit[1]) return
    wordButton.hidden = false
    wordButton.textContent = selected ? '가리기' : '그대로 두기'
    wordButton.onclick = () => {
      wordButton.hidden = true
      input.focus({preventScroll: true})
      if (selected) hideWord(selected, ui.hides, ui.frees)
      else if (!hit[2]) return refused(input.value.slice(hit[0], hit[1]))
      else if (!ui.frees.includes(hit[2])) ui.frees.push(hit[2])
      draw()
    }
  }
  input.addEventListener('input', hint)
  // 연결만 한다. 멈춘 일은 그 일의 단추로 다시 보낸다
  $('lost').querySelector('button').onclick = () => join(worker(), 'hold')
  $('input').onkeydown = event => {
    if (picks.key(event)) return // "/"와 "@" 목록이 떠 있으면 그 글쇠는 목록이 쓴다
    // 다른 단추에서 누르고 있던 Enter로는 보내지 않는다
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      if (!event.repeat) {
        lastly = event.ctrlKey || event.metaKey
        $('form').requestSubmit()
      }
    }
    // 빈 칸에서 ↑를 누르면 이 대화에서 앞에 한 말을 다시 적는다. 보내지는 않는다.
    const said = event.key === 'ArrowUp' && !$('input').value && !event.isComposing && again(work())
    if (said) {
      event.preventDefault()
      $('input').value = said.text
      ui.called = said.called || []
      hint()
    }
    // 흐리게 보이는 다음 말이 있을 때만 Tab을 받는다. 없으면 평소처럼 다음 단추로 간다.
    const next =
      event.key === 'Tab' &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.metaKey &&
      !event.isComposing &&
      suggested()
    if (next) {
      event.preventDefault()
      $('input').value = next
      hint()
    }
  }
  // 넣은 뒤 바로 말을 적을 수 있게 입력칸으로 간다. 그사이 다른 곳을 눌렀으면 그대로 둔다
  const bring = async what => {
    const from = document.activeElement
    const got = await add(call(what))
    if (got?.length && [from, $('put'), document.body].includes(document.activeElement)) $('input').focus()
  }
  $('attach').onclick = () => bring('pick')
  $('attachfolder').onclick = () => bring('pickFolder')
  picks = picker({
    input: $('input'),
    box: $('picks'),
    source: (kind, fresh) => {
      const now = work()
      if (kind === '/') {
        if (fresh)
          Promise.all([agent.do('skills'), agent.do('learned')])
            .then(([list, {skills}]) => {
              taught = skillGroups(list, skills)
              picks.look()
            })
            .catch(() => {})
        return [
          {
            title: '화면에서 하기',
            rows: [
              ...(now?.state === 'working'
                ? [{name: '멈추기', about: '지금 하는 일을 멈춥니다', run: () => $('stop').click()}]
                : []),
              ...(now ? [{name: '새 일 시작', about: '쓰던 글은 이 일에 남습니다', run: keys.KeyN}] : []),
              {name: '자료 넣기', about: '이 PC에서 파일을 고릅니다', run: () => $('attach').click()},
              ...(now?.state === 'done' && now.full >= 0.5
                ? [
                    {
                      name: '앞부분 지금 줄이기',
                      about: 'AI가 기억하는 앞부분을 요약으로 바꿉니다',
                      run: () => shrink(now)
                    }
                  ]
                : []),
              ...(now?.messages.length ? [{name: '찾기', about: '대화와 문서에서 찾습니다', run: keys.KeyF}] : []),
              ...($('brain').hidden || $('brain').disabled
                ? []
                : [{name: 'AI와 모델 고르기', about: $('brain').textContent, run: () => $('brain').click()}]),
              folderRow(),
              ...($('ask').hidden
                ? []
                : [{name: '진행 방식 고르기', about: $('ask').title, run: () => $('ask').click()}])
            ]
          },
          ...taught.map(([title, list]) => ({
            title: `스킬 · ${title}`,
            rows: list.map(s => ({name: s.name, about: s.about, text: s.say.trimEnd() + ' '}))
          }))
        ]
      }
      // 대화로 막 더한 에이전트도 보이게 다시 받는다
      if (fresh)
        quiet(
          Promise.all([
            drawShelf(true),
            agent.do('faces').then(list => {
              ui.crew = list
            })
          ]).then(() => picks.look())
        )
      // full: 보호를 켠 일은 하는 중에 자료를 받지 않는다
      const main = now?.id === MAIN
      const busy = now?.state === 'working'
      const full = busy && now.protect
      const seat = ui.place
      const from = id => ui.works.find(w => w.id === id)
      const base = file => file.split(/[\\/]/).pop()
      const all = callable(now || {id: null, protect: guarded(ui.place), documents: [], messages: []}, ui.works, {
        drafts: ui.files.map(file => ({name: base(file), file})),
        forms: shelf.filter(f => !busy || !skipped().includes(f.key)),
        // 이 일을 맡은 에이전트는 자기를 부르지 않게 뺀다
        roles: ui.crew.filter(f => !['athena', now?.agent || ui.newAgent].includes(f.seat)).map(f => f.role)
      })
      const rows = {
        doc: () => ({about: '만든 문서'}),
        source: () => ({about: '넣은 자료'}),
        draft: () => ({about: '이번에 넣는 자료'}),
        work: item => {
          const w = from(item.work)
          return {about: [w.project, day(w.updated)].filter(Boolean).join(' · ')}
        },
        workdoc: item => {
          const w = from(item.work)
          return {
            name: item.name,
            about: w.title,
            run: () =>
              add(
                call('lend', {id: item.work, name: item.name}).then(list => {
                  ;[item.file] = list
                  return list
                }),
                seat
              )
          }
        },
        form: item => ({about: item.shared ? '공통 자료' : '학교 양식', run: () => useForm(item.key)}),
        role: item => ({about: ui.crew.find(f => f.role === item.call)?.name || ''})
      }
      const file = {title: '파일', rows: [{name: '이 PC에서 고르기…', run: () => $('attach').click()}]}
      const group = (title, ...kinds) => ({
        title,
        rows: all
          .filter(item => kinds.includes(item.kind))
          .map(item => {
            const row = {name: item.call, call: item.call, text: `@${item.call} `, ...rows[item.kind](item)}
            return {
              ...row,
              run: () => {
                ui.called = [item, ...ui.called.filter(c => c.call !== item.call)]
                hint()
                row.run?.()
                draw()
              }
            }
          })
      })
      const past = group('지난 일', 'work')
      const mine = group('이 일의 문서와 자료', 'doc', 'source', 'draft')
      // 선택한 곳을 고치는 말에는 자료로 들어가는 것만 낸다(submit)
      if (ui.spot) return [group('넣은 자료', 'draft'), ...(full ? [] : [group('다른 일의 문서', 'workdoc'), file])]
      return [
        ...(main ? [past, mine] : [mine]),
        group('학교 양식과 공통 자료', 'form'),
        ...(main ? [] : [past]),
        ...(full ? [] : [group('다른 일의 문서', 'workdoc')]),
        group('에이전트', 'role'),
        ...(full ? [] : [file])
      ]
    }
  })
  document.addEventListener('dragover', event => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault()
      event.dataTransfer.dropEffect = !$('timed').open && (ui.joining || shownDialog()) ? 'none' : 'copy'
    }
  })
  document.addEventListener('drop', event => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    const list = dropped(event.dataTransfer)
    if (!list.length || ui.joining || shownDialog()) return
    if (sending()) return notice('앞의 말을 보내는 중이라 파일을 넣지 않았습니다. 보낸 뒤에 다시 넣어 주세요.', true)
    add(call('drop', {files: list}))
  })
  $('input').addEventListener('paste', event => {
    // 엑셀에서 복사한 칸에는 글과 그 모습을 찍은 그림이 함께 온다. 그림으로 넣으면 그 속의 이름을 가리지 못하므로 글이
    // 있으면 글로 받는다.
    const text = event.clipboardData?.getData('text/plain') || ''
    const list = dropped(event.clipboardData)
    const image =
      !text.trim() &&
      [...(event.clipboardData?.items || [])].some(item => item.kind === 'file' && item.type.startsWith('image/'))
    if (list.length || image) {
      event.preventDefault()
      return add(list.length ? call('drop', {files: list}) : call('paste'))
    }
    // 긴 글(헤르메스 데스크톱과 같은 3,000자)은 자료로 바꾼다. Ctrl+Shift+V는 그대로 적는다. 일하는 중에는 자료를 받지
    // 못하므로 그대로 적는다.
    if (text.length <= 3000 || plainly || work()?.state === 'working') return
    event.preventDefault()
    add(
      call('pasteText', {text}).then(files => {
        notice('붙여 넣은 글이 길어 자료로 넣었습니다. 입력칸에 그대로 적으려면 Ctrl+Shift+V로 붙여 넣으세요.', false)
        return files
      })
    )
  })
  document.addEventListener(
    'keydown',
    event => {
      plainly = event.shiftKey && (event.ctrlKey || event.metaKey) && event.code === 'KeyV'
    },
    true
  )
  document.addEventListener(
    'keyup',
    () => {
      plainly = false
    },
    true
  )
  $('redo').querySelector('button').onclick = () => {
    undone()
    hint()
    $('input').focus()
  }
  $('spot').querySelector('button').onclick = () => setSpot(null)
  $('stop').onclick = () => quiet(call('stop', {id: ui.current}))
  $('protect').onchange = () => {
    if (work()) {
      const id = ui.current
      const on = $('protect').checked
      return quiet(
        call('shield', {id, on})
          .finally(() => reload().then(draw))
          .then(() => {
            if (on && ui.current === id && ui.place === id) careFor()
          })
      )
    }
    const bare = !$('protect').checked
    const to = bare ? 'bare' : null
    const taken = filled(drafts.get(to)) || sends.has(to)
    // 가는 자리에 쓰다 만 글이나 보내던 말이 있으면 그 프로젝트를 그대로 둔다. 비었을 때만 지금 프로젝트를 들고 간다.
    // 자리를 바꾸면 자료 목록도 바뀌므로 앞 목록에서 뺀 파일의 알림을 지운다. 글을 들고 가면 뺀 것도 그대로라 남긴다.
    if (filled(draft()) && !taken) {
      ui.place = to
      ui.permitNew = ''
      if (!bare) careFor()
    } else {
      if (refusing()) hush()
      choose(null, {bare, ...(!taken && {project: ui.newProject, agent: ui.newAgent})})
      lookIn('privacy')
    }
    draw()
  }
  $('sent').querySelector('form').onsubmit = event => {
    event.preventDefault()
    const input = event.target.querySelector('input')
    const word = input.value.trim()
    const id = $('sent').dataset.work
    const always = event.target.querySelector('[type=checkbox]')
    if (word)
      quiet(
        call('hide', {id, word})
          .then(() => always.checked && call('rosterWord', {word}))
          .then(() => {
            input.value = ''
            always.checked = false
            $('sent').close()
            notice(
              `${ui.works.find(w => w.id === id).protect ? `다음에 보낼 때부터 "${word}"도 가려 보냅니다.` : `보호를 끈 일이라 "${word}"도 가리지 않고 그대로 보냅니다.`} 이미 보낸 내용은 되돌릴 수 없습니다.`
            )
          })
      )
  }
}

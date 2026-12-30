// 자료 확인 창과 넣은 자료의 줄
import {ui} from './state.mjs'
import {$, el} from './dom.mjs'
import {sends, checks, panels, sending, hush, seatNotice, notice, call, quiet, earlier} from './base.mjs'
import {saidNow, saveDrafts, hint} from './draft.mjs'
import {draw, drawChecks} from './draw.mjs'
import {toCheck} from './asks.mjs'
import {tell} from './waits.mjs'
import {showGiven} from './compare.mjs'
import {
  discard,
  later,
  recheck,
  flush,
  prepare,
  ABSENT,
  wrote,
  questions,
  KIND,
  hidden,
  openCheck,
  how
} from './attach.mjs'
import {restore, hideWord, underline, guarded, PHOTO, plainFiles, folderOf, unfolded} from './send.mjs'
import {showRoster} from './roster.mjs'

export function drawFiles() {
  const send = sends.get(ui.place)
  const seat = ui.place
  const job = checks.get(seat)
  const out = job?.out
  const asking = !send && out ? questions(out, ui.ignored, ui.hides) : []
  // 물음은 그 말이 든 파일에만 센다
  const within = n => asking.filter(q => out.files.length === 1 || out.files[n].text?.includes(q.word)).length
  // 한 파일에 다 들어 있으면 그 파일 이름 옆에 같은 수가 보인다
  $('asking').hidden = !asking.length || out.files.some((_, n) => within(n) === asking.length)
  tell($('asking'), `확인할 이름 ${asking.length}개 · 보기`) // 알리기만 하고 보내기는 막지 않는다
  $('delicate').hidden = Boolean(send) || !out?.sensitive
  $('awaiting').hidden = !send?.waiting
  if (send?.waiting)
    $('awaiting').replaceChildren(
      el('small', toCheck(seat)),
      el('span', send.draft.text),
      el('button', '거두기', {type: 'button', onclick: () => restore(seat, send)})
    )
  const rows = []
  const given = send ? [] : [...ui.files]
  const folders = new Map()
  const plain = file =>
    guarded(seat) &&
    !ui.letters.includes(file) &&
    (PHOTO.test(file) || plainFiles.has(file) || out?.raw?.some(r => r.file === file))
  // 물음은 그 말이 든 파일에만 센다. 모두 몇 개인지는 보내기 옆에서 한 번 알린다.
  const asks = list => asking.filter(q => out.files.length === 1 || list.some(f => f.text?.includes(q.word))).length
  const state = (list, name) => {
    const n = out && asks(list)
    if (!out && !job.error) return el('span', '살피는 중', {className: 'mask-status'})
    if (job.error)
      return el('button', '살피지 못함 · 다시 살피기', {
        type: 'button',
        className: 'mask-review',
        title: job.error.message || name,
        onclick: () => {
          notice(job.error.message, true)
          discard(seat)
          draw()
        }
      })
    const row = document.createDocumentFragment()
    const label = n ? `확인할 말 ${n}개 보기` : '보낼 글 확인'
    row.append(
      el('span', hidden(out, list), {className: 'mask-status'}),
      el('button', label, {
        type: 'button',
        className: 'mask-review',
        ariaLabel: `${name} ${label}`,
        title: '보낼 글을 보고 더 가리거나 풀 수 있습니다',
        onclick: () => openCheck(false, out.files.indexOf(list[0]), !n) // 확인할 말은 맨 위에 모여 있다
      })
    )
    return row
  }
  const drop = (name, gone) =>
    el('button', '×', {
      type: 'button',
      title: name + ' 빼기',
      ariaLabel: name + ' 빼기',
      disabled: sending(),
      onclick: () => {
        ui.files = ui.files.filter(f => !gone.includes(f))
        ui.letters = ui.letters.filter(f => !gone.includes(f))
        draw()
        $('input').focus()
      }
    })
  if (!send && out) given.push(...out.files.slice(ui.files.length).map(f => f.name))
  if (!send && !given.length && job && (!job.done || job.error)) given.push('결과 문서')
  given.forEach((file, n) => {
    // 폴더째 넣은 것은 한 줄로 접고, 누르면 안의 파일을 하나씩 뺄 수 있게 편다.
    const from = !send && n < ui.files.length && folderOf.get(file)
    const key = seat + '/' + from
    const open = from && unfolded.has(key)
    if (from && !folders.has(from)) {
      const all = ui.files.filter(f => folderOf.get(f) === from)
      const label = /\.zip$/i.test(from) ? from : from + ' 폴더'
      const row = el('span', '', {className: 'folder'})
      const bare = all.filter(plain)
      const seen = out && ui.files.flatMap((f, k) => (folderOf.get(f) === from && !plain(f) ? [out.files[k]] : []))
      row.append(
        el('button', `${label} · ${all.length}개`, {
          type: 'button',
          className: 'name',
          ariaExpanded: String(open),
          title: open ? '파일 목록 접기' : '파일 목록 펴기',
          onclick: () => {
            if (!unfolded.delete(key)) unfolded.add(key)
            drawFiles()
            $('files').querySelectorAll('.folder > .name')[[...folders.keys()].indexOf(from)]?.focus()
          }
        })
      )
      if (job && (!seen || seen.length)) row.append(state(seen, label))
      if (bare.length)
        row.append(el('em', `가리지 못함 ${bare.length}개`, {title: bare.map(f => f.split(/[\\/]/).pop()).join(', ')}))
      row.append(drop(label, all))
      folders.set(from, row)
      rows.push(row)
    }
    if (from && !open) return
    const name = file.split(/[\\/]/).pop()
    const item = el('span', n < ui.files.length ? '' : name)
    if (n < ui.files.length)
      item.append(
        el('button', name, {
          type: 'button',
          className: 'name',
          title: '넣은 자료 보기',
          onclick: () => showGiven(name, agent.do('viewPicked', {file}))
        })
      )
    if (job && !out?.files[n].raw) item.append(state(out && [out.files[n]], name))
    if (n < ui.files.length && guarded(seat) && PHOTO.test(name)) item.append(how(file))
    else if (n < ui.files.length && plain(file))
      item.append(el('em', '가리지 못함', {title: '이 파일은 이름과 개인정보를 다 가리지 못하고 AI에게 갑니다.'}))
    if (n < ui.files.length) item.append(drop(name, [file]))
    if (from) folders.get(from).append(item)
    else rows.push(item)
  })
  if (!send && guarded(seat))
    for (const file of earlier()) {
      // 앞말에 넣어 함께 가는 사진
      const item = el('span', file, {title: '앞서 넣은 사진입니다.'})
      item.append(how(file))
      if (ui.carry.includes(file))
        item.append(
          el('button', '×', {
            type: 'button',
            title: file + ' 빼기',
            ariaLabel: file + ' 빼기',
            disabled: sending(),
            onclick: () => {
              ui.carry = ui.carry.filter(f => f !== file)
              ui.letters = ui.letters.filter(f => f !== file)
              hint()
              drawFiles()
              $('input').focus()
            }
          })
        )
      rows.push(item)
    }
  if (job && ui.files.length && !send && !ui.prompted) {
    ui.prompted = true
    quiet(
      agent.do('roster').then(({lists}) => {
        if (lists.length) return
        if (seat !== ui.place || !ui.files.length || sending()) {
          ui.prompted = false
          return
        }
        localStorage.setItem('rosterTip', 'true')
        ui.tip = seat
        drawFiles()
      })
    )
  }
  if (ui.tip === ui.place && (!job || !ui.files.length || send)) ui.tip = undefined
  if (ui.tip === ui.place) {
    const close = () => {
      ui.tip = undefined
      drawFiles()
    }
    const line = el('span')
    line.append(
      el('button', '학생 명단을 넣어 두면 덜 놓칩니다', {
        type: 'button',
        onclick: () => {
          close()
          quiet(showRoster())
        }
      }),
      el('button', '닫기', {type: 'button', onclick: close})
    )
    rows.push(line)
  }
  $('files').replaceChildren(...rows)
}
// 가리라고 했는데 남은 말이 있는 곳. 긴 자료는 앞부분만 펴 두므로 파일 이름과 둘레 글을 따로 보인다.
function leftovers(out, most = 10) {
  const list = []
  for (const {name, text = ''} of out.files)
    for (const word of new Set(out.remaining))
      for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) {
        list.push(`${name}: …${text.slice(Math.max(0, at - 15), at + word.length + 15).replace(/\s+/g, ' ')}…`)
      }
  return list.length > most ? [...list.slice(0, most), `이 밖에 ${list.length - most}곳`] : list
}
// 가린 말이 처음 나온 곳의 둘레 글. 이름인지 가늠하게 그 말만 실제 말로 보인다
function around(out, {real, fake}) {
  for (const {text = ''} of out.files) {
    const at = text.indexOf(fake)
    if (at < 0) continue
    const end = at + fake.length
    // 끝에서 잘린 다른 표시는 뺀다
    const before = text.slice(Math.max(0, at - 15), at).replace(/^[^[\]]*\]/, '')
    const after = text.slice(end, end + 15).replace(/\[[^\]]*$/, '')
    return `${before}${real}${after}`.replace(/\s+/g, ' ').trim()
  }
  return ''
}
// 예약과 공통 자료는 이 창에서 확정한다. 일반 자료는 이미 살핀 값을 펴서 본다.
export function review(
  ask,
  {keep = false, scheduled = false, bound = false, hide = [], free = [], ignored = [], seat, file = 0} = {}
) {
  const own = !keep && !scheduled
  const at = ask.at || ''
  const box = $('check').cloneNode(true)
  const LINES = 200
  let closed = false
  const spread = new Set([file]) // 자료가 여럿이면 하나씩 접어 두고, 편 것은 다시 살펴도 펴 둔다
  box.removeAttribute('id')
  // freeable: 여기서 풀 수 있는 가명. unsure: 이름인지 애매한 말의 가명. 글에서 노랗게 보인다. tally: 베타 기록에 셀
  // 애매한 말의 수
  let unsure = new Set()
  let freeable = new Set()
  const tally = {seen: new Set()}
  const typed = mark => ask.text?.includes(mark) // 교사가 직접 적은 [학번20315] 꼴은 가린 것이 아니다
  const marked = (text, own) => {
    const pre = el('pre')
    let at = 0
    for (const m of text.matchAll(/\[[가-힣]+\d+\]/g)) {
      if (own && typed(m[0])) continue
      pre.append(
        text.slice(at, m.index),
        el('mark', m[0], {
          className: [unsure.has(m[0]) && 'unsure', freeable.has(m[0]) && 'loose'].filter(Boolean).join(' ')
        })
      )
      at = m.index + m[0].length
    }
    pre.append(text.slice(at))
    return pre
  }
  // 긴 자료는 앞부분만 펴 두고, 누르면 모두 보인다.
  const shown = text => {
    const lines = text.split('\n')
    if (lines.length <= LINES) return [marked(text)]
    const part = marked(lines.slice(0, LINES).join('\n'))
    const all = el('button', `앞 ${LINES}줄만 보입니다. 모두 ${lines.length.toLocaleString()}줄 보기`, {
      type: 'button',
      onclick: () => {
        part.replaceWith(marked(text))
        all.remove()
      }
    })
    return [part, all]
  }
  return new Promise(resolve => {
    let seal = null
    let last = null // last: 방금 풀기 전에 바꾸던 말들
    // 이 창에서 직접 적어 더한 말. 풀면 적기 전으로 돌아갈 뿐이고, 다른 까닭으로 가려지던 말이면 계속 가려진다
    const added = new Set()
    // 다시 그리기 전에 비운다
    const clear = () => {
      box.querySelector('.seen').replaceChildren()
      box.querySelector('table').replaceChildren()
      box.querySelector('.doubt').hidden = true
      box.querySelector('.historic').hidden = true
      box.querySelector('.find').value = ''
    }
    const done = (value, back = true) => {
      if (closed) return
      closed = true
      box.onclose = null
      if (box.open) box.close()
      box.hidden = true
      if (box.contains($('notice'))) {
        seatNotice()
        hush()
      }
      box.remove()
      if (own) {
        panels.delete(seat)
        flush(seat)
        drawChecks()
        if (seat === ui.place) $('input').focus()
      } else if (!value?.seal) quiet(call('uncheck', {at, back: !value && back}))
      resolve(value)
    }
    // 이름인지 묻는 말과 줄이 갈려 가리지 못한 말. 이름 물음은 답한 줄을 자리에 남겨 두어, 잇달아 누르는 사이 줄이 밀려
    // 다른 말을 누르지 않게 한다.
    const asked = new Map()
    let found = new Set()
    let splits = []
    const left = () =>
      [...asked.keys()].filter(word => found.has(word) && !hide.includes(word) && !ignored.includes(word))
    const openSplits = () => splits.filter(q => !ignored.includes(q.key || q.word))
    // 이름이 아니라고 한 말. 물음만 거두고, 다른 자리에서 이미 가린 같은 말은 풀지 않는다
    const dismiss = words => {
      ignored.push(...words)
      if (later.has(seat) || !checks.get(seat)?.out) {
        saveDrafts()
        drawFiles()
        drawQuestions()
      } else look()
    }
    // 남은 물음에 한꺼번에 답한다. 이미 가린 말은 풀지 않고, 되돌리기는 이번에 더한 답만 거둔다.
    const answerAll = (words, masking) => {
      if (masking) addWords(words)
      else dismiss(words)
      const list = masking ? hide : ignored
      notice(
        masking
          ? `${words.length}개를 모두 가리기로 했습니다.`
          : `${words.length}개를 모두 이름이 아닌 것으로 두었습니다.`,
        'here',
        () => {
          for (const word of words) {
            if (list.includes(word)) list.splice(list.indexOf(word), 1)
            if (masking) added.delete(word)
          }
          discard(seat) // 답한 말을 빼고 살핀 결과를 그대로 쓰면 물음이 돌아오지 않는다
          flush(seat)
          look()
        },
        '되돌리기'
      )
    }
    // 역사 인물로 보여 모아 둔 이름. 같은 이름의 학생일 수 있어 처음에는 아무것도 고르지 않고, 고른 것만 푼다.
    const picked = new Set()
    const drawHistoric = pairs => {
      const list = box.querySelector('.historic')
      const people = pairs.filter(p => p.historic)
      for (const word of picked) if (!people.some(p => p.real === word)) picked.delete(word)
      list.hidden = !people.length
      const go = el('button', '', {
        type: 'button',
        onclick: () => {
          // 다시 살피는 동안 또 눌러도 같은 이름을 두 번 풀지 않는다
          const words = [...picked].filter(word => !free.includes(word))
          picked.clear()
          free.push(...words)
          const undo = () => {
            for (const word of words) if (free.includes(word)) free.splice(free.indexOf(word), 1)
            discard(seat)
            flush(seat)
            look()
          }
          last = {words, reals: pairs.map(p => p.real), undo}
          drawHistoric(pairs.filter(p => !free.includes(p.real)))
          notice(`${words.length}개를 가리지 않기로 했습니다.`, 'here', undo, '되돌리기')
          look()
        }
      })
      const every = el('button', '', {
        type: 'button',
        onclick: () => {
          const all = picked.size < people.length
          for (const p of people) all ? picked.add(p.real) : picked.delete(p.real)
          for (const input of list.querySelectorAll('input')) input.checked = all
          count()
        }
      })
      const count = () => {
        go.textContent = picked.size ? `고른 ${picked.size}개 가리지 않기` : '고른 이름 가리지 않기'
        go.disabled = !picked.size
        every.textContent = picked.size < people.length ? '모두 고르기' : '모두 고르지 않기'
      }
      const names = el('ul')
      names.append(
        ...people.map(({real, historic}) => {
          const row = el('li')
          const label = el('label')
          const line = el('span')
          line.append(
            el('b', real),
            ...(historic.count > 1 ? [` ${historic.count}곳`] : []),
            ...historic.contexts.map(text => el('small', text))
          )
          label.append(
            el('input', '', {
              type: 'checkbox',
              checked: picked.has(real),
              onchange: event => {
                event.target.checked ? picked.add(real) : picked.delete(real)
                count()
              }
            }),
            line
          )
          row.append(label)
          return row
        })
      )
      const row = el('div', '', {className: 'row'})
      row.append(go, ...(people.length > 1 ? [every] : []))
      count()
      list.replaceChildren(
        el('h3', '역사 인물로 보이는 이름'),
        el(
          'p',
          '지금은 모두 가려서 보냅니다. 같은 이름의 학생이나 교직원일 수도 있으니 앞뒤 글을 보고 역사 인물만 고르세요. 고른 이름은 이 일의 모든 자료에서 가리지 않습니다.'
        ),
        names,
        row
      )
    }
    const drawQuestions = () => {
      const list = box.querySelector('.questions')
      const open = left()
      const broken = openSplits()
      const at = list.contains(document.activeElement) && document.activeElement.dataset
      const rows = [...asked.values()].filter(
        ({word}) => open.includes(word) || hide.includes(word) || ignored.includes(word)
      )
      list.hidden = !open.length && !broken.length
      const bulk = el('p', '', {className: 'all'})
      bulk.append(
        el('button', `남은 ${open.length}개 모두 가리기`, {type: 'button', onclick: () => answerAll(open, true)}),
        el('button', `남은 ${open.length}개 모두 이름 아님`, {type: 'button', onclick: () => answerAll(open, false)})
      )
      list.replaceChildren(
        ...(open.length
          ? [
              el('h3', `아직 가리지 않은 말 ${open.length}개`),
              el('p', '이름이면 가려 주세요. 그대로 두면 가리지 않고 보냅니다.'),
              ...(open.length > 1 ? [bulk] : []),
              ...rows.map(({word, context}) => {
                const row = el('div')
                const line = el('span')
                const button = (label, go) => {
                  const b = el('button', label, {type: 'button', onclick: go})
                  Object.assign(b.dataset, {word, label})
                  return b
                }
                line.append(el('b', word), el('small', context))
                row.append(
                  line,
                  ...(open.includes(word)
                    ? [button('가리기', () => addWords([word])), button('이름 아님', () => dismiss([word]))]
                    : [el('em', hide.includes(word) ? '가리기로 함' : '이름 아님으로 둠')])
                )
                return row
              })
            ]
          : []),
        ...(broken.length
          ? [
              el('h3', '줄이 갈려 가리지 못했습니다'),
              el(
                'p',
                '이대로 보내면 이 말의 일부나 전부가 AI에 그대로 갑니다. 가리려면 문서에서 한 줄로 이어 적고, 넣은 자료를 ×로 뺀 뒤 다시 넣어 주세요.'
              ),
              ...broken.map(q => {
                const row = el('div')
                const line = el('span')
                line.append(el('b', q.word), el('small', q.context))
                row.append(
                  line,
                  el('button', '괜찮음', {
                    type: 'button',
                    onclick: () => {
                      ignored.push(q.key || q.word)
                      if (later.has(seat) || !checks.get(seat)?.out) {
                        saveDrafts()
                        drawFiles()
                        drawQuestions()
                      } else look()
                    }
                  })
                )
                return row
              })
            ]
          : [])
      )
      // 키보드로 답하던 중이면 같은 단추나, 답한 말 다음 말의 같은 단추로 옮긴다.
      if (at) {
        const same = [...list.querySelectorAll('button')].filter(b => b.dataset.label === at.label)
        const order = [...asked.keys()]
        ;(same.find(b => order.indexOf(b.dataset.word) >= order.indexOf(at.word)) || same[0] || box).focus({
          preventScroll: true
        })
      }
    }
    let round = 0
    const look = async job => {
      const turn = ++round
      seal = null
      box.setAttribute('aria-busy', 'true')
      box.querySelector('.go').disabled = !own
      box.querySelector('.count').textContent = '이 PC에서 확인하는 중입니다.'
      let out
      if (own) {
        saveDrafts()
        underline()
        if (!job) {
          prepare()
          drawFiles()
          job = checks.get(seat)
        }
        if (!job || job.error || (job.done && !job.out)) {
          done(null)
          if (job?.error) notice(job.error.message, true)
          return
        }
        if (!job.out) return // 다시 살피는 동안에도 앞서 본 것을 두어 이어서 답할 수 있다
        out = job.out
      } else
        try {
          out = await agent.do(ask.kit ? 'checkKit' : 'check', {...ask, hide, free, at})
          if (out.bad) throw new Error(out.why)
        } catch (error) {
          if (turn === round && !closed) {
            done(null, false)
            notice(error.message, true)
          }
          return
        }
      if (turn !== round || closed) return // 그새 닫았거나 다시 살피는 중이다
      if (out.gone) return look() // 살피는 사이 학생 명단이 바뀌었다
      for (const word of out.refused) {
        free.splice(free.indexOf(word), 1)
        notice(`그대로 둘 수 없는 말입니다: "${word}". 이미 가려 보냈거나 다른 일에서 개인정보로 본 말입니다.`)
      }
      if (out.refused.length) return look()
      seal = out.seal
      // 이름을 풀면 그 이름에 딸려 바꾸던 번호도 함께 풀린다. 긴 자료에서는 눈에 안 띄니 알린다.
      const loose = last
        ? last.reals.filter(real => !last.words.includes(real) && !out.pairs.some(p => p.real === real))
        : []
      if (loose.length)
        notice(
          `${last.words.length > 1 ? `고른 ${last.words.length}개` : `"${last.words[0]}"`}도 그대로 두기로 해서 ${loose
            .slice(0, 5)
            .map(real => `"${real}"`)
            .join(
              ', '
            )}${loose.length > 5 ? ` 외 ${loose.length - 5}개` : ''}도 가리지 않게 됐습니다. 가려야 하면 아래에 적어 주세요.`,
          'here',
          last.undo,
          '되돌리기'
        )
      last = null
      // 나가는 글에 든 표시를 종류별로 센다. 문서에 원래 적힌 [택1]은 세지 않는다. 이번에 새로 찾은 것만이 아니라 전에
      // 알던 이름도 바뀌어 나간다. 성을 뗀 표시([학생이름1])는 같은 사람이라 세지 않는다
      const kinds = {}
      for (const fake of [
        ...new Set([
          ...(out.text.match(/\[[가-힣]+\d+\]/g) || []).filter(mark => !typed(mark)),
          ...(out.files
            .map(f => f.text)
            .join('\n')
            .match(/\[[가-힣]+\d+\]/g) || [])
        ])
      ].filter(mark => out.marks.includes(mark))) {
        const kind = fake.slice(1).replace(/\d+\]$/, '')
        if (!kind.endsWith('이름') || kind === '이름') kinds[kind] = (kinds[kind] || 0) + 1
      }
      const counted = Object.entries(kinds)
        .map(([kind, n]) => `${KIND[kind] || kind} ${n}개`)
        .join(', ')
      const total = Object.values(kinds).reduce((a, b) => a + b, 0)
      const release = real => {
        if (added.delete(real)) hide.splice(hide.indexOf(real), 1)
        else {
          free.push(real)
          last = {words: [real], reals: out.pairs.map(q => q.real)}
        }
        box.querySelector('.find').value = ''
        look()
      }
      freeable = new Set(keep ? [] : out.pairs.map(p => p.fake))
      box.querySelector('.hide').hidden = true
      unsure = new Set(out.pairs.filter(p => p.unsure).map(p => p.fake))
      for (const p of out.pairs) if (p.unsure) tally.seen.add(p.real)
      box.querySelector('.to').textContent =
        (keep
          ? `${keep}에 넣어 둡니다. 원래 글은 이 PC에만 두고 앞으로 맡기는 일마다 아래처럼 이름과 연락처를 가린 사본을 그 일의 AI가 봅니다. 개인정보 보호를 끈 일에는 원래 글을 그대로 보냅니다. [학생1] 같은 표시는 일마다 달라질 수 있습니다.`
          : scheduled
            ? `예약한 시간에 ${out.ai}에 보냅니다. 그때는 다시 확인하지 않습니다.${bound ? ' 붙인 자료는 그때 들어 있는 파일의 이름과 연락처를 찾아 가려서 보냅니다. 자동으로 찾는 것이라 놓칠 수 있고, 사진이나 읽지 못하는 형식은 가리지 못한 채 보내고 답에서 알립니다.' : ''}`
            : `${out.ai}에 보낼 글입니다. ${total ? '찾은 이름과 번호는 [학생1]처럼 가렸습니다.' : '글에서 가린 것은 없습니다.'}`) +
        (out.sensitive ? ' 상담, 학교폭력, 건강처럼 민감한 내용이 있습니다.' : '')
      const going = scheduled ? '하신 말' : '자료 ' + out.files.length + '개'
      if (own) {
        const words = out.questions || []
        for (const q of words) if (!q.split) asked.set(q.word, q)
        found = new Set(words.filter(q => !q.split).map(q => q.word))
        splits = words.filter(q => q.split)
        drawQuestions()
        drawHistoric(out.pairs)
      }
      const count = box.querySelector('.count')
      count.textContent = own
        ? counted && `가린 것: ${counted}.`
        : (counted
            ? `${going}에서 ${total}개를 가려 ${keep ? '넣어 둡니다' : '보냅니다'}: ${counted}.`
            : `${going}에서 가린 것이 없습니다. 이름이나 연락처가 그대로 보이면 아래에 적어 주세요.`) +
          (unsure.size ? ` 이름인지 확실하지 않은 ${unsure.size}개는 노랗게 표시했습니다.` : '')
      if (own && out.remaining?.length)
        count.append(
          ' “' + out.remaining.join('”, “') + '”을 가리지 못한 곳이 있습니다. 자료를 확인해 주세요.',
          ...leftovers(out).flatMap(line => [el('br'), el('small', line)])
        )
      const yellow = p => p.unsure && !(own && p.historic) // 역사 인물 묶음에 있는 이름은 거기서 고른다
      // 애매한 것은 접지 않고 먼저 보인다. 이름이 아니면 여기서 바로 풀 수 있다
      const doubts = out.pairs.filter(yellow)
      const list = el('ul', '', {className: 'unsure', ariaLabel: '이름인지 확실하지 않은 말'})
      list.append(
        ...doubts.map(p => {
          const item = el('li')
          const line = el('span')
          line.append(`${p.real} → `, el('mark', p.fake, {className: 'unsure'}))
          if (own) line.append(el('small', around(out, p)))
          item.append(line)
          if (!keep)
            item.append(
              el('button', own ? '가리지 않기' : '이름 아님, 그대로 두기', {
                type: 'button',
                onclick: () => {
                  release(p.real)
                }
              })
            )
          return item
        })
      )
      box
        .querySelector('.doubt')
        .replaceChildren(
          ...(own
            ? [
                el('h3', `이미 가린 말 ${doubts.length}개`),
                el('p', '이름이 아니면 풀어 주세요. 그대로 두면 가려서 보냅니다.')
              ]
            : []),
          list
        )
      box.querySelector('.doubt').hidden = !doubts.length
      box.querySelector('.seen').replaceChildren(
        ...(scheduled ? [el('h3', '하신 말'), marked(out.text, true)] : []),
        ...out.files.flatMap((f, n) => {
          const name = `자료: ${f.name.replace(/(\.\w+)\.md$/, '$1')}${out.scanned.some(name => f.name.startsWith(name)) ? ' (그림에서 읽은 글이라 이름을 틀리게 읽어 놓쳤을 수 있습니다)' : ''}${f.raw ? ' (가리지 못함. 원본 그대로 갑니다)' : f.unread ? ' (그림이나 끼워 넣은 개체는 살피지 못했습니다)' : ''}`
          if (out.files.length === 1) return [el('h3', name), ...shown(f.text)]
          const fold = el('details', '', {open: spread.has(n)})
          const title = el('summary')
          title.append(el('h3', name))
          if (!f.raw) title.append(el('small', hidden(out, [f])))
          fold.ontoggle = () => (fold.open ? spread.add(n) : spread.delete(n))
          fold.append(title, ...shown(f.text))
          return [fold]
        })
      )
      // 가려진 표시를 누르면 아래에 그 말을 풀 단추를 띄운다. 앞서 가려 보낸 표시는 여기서 풀 수 없어 눌리지 않는다
      box.querySelector('.seen').onclick = event => {
        if (!getSelection().isCollapsed) return // 끌어서 고른 말은 '이 말 가리기'가 받는다
        const mark = event.target.closest('mark.loose')
        const pair = mark && out.pairs.find(p => p.fake === mark.textContent)
        const button = box.querySelector('.hide')
        button.hidden = !pair
        if (pair) {
          button.textContent = `“${pair.real}” 가리지 않기`
          button.onclick = () => {
            button.hidden = true
            release(pair.real)
          }
        }
      }
      // 잘못 바꾸기 쉬운 것은 이름이라 이름을 앞에 둔다
      const digits = p => (/\d/.test(p.real) ? 1 : 0)
      box.querySelector('table').replaceChildren(
        ...[...out.pairs]
          .sort((a, b) => digits(a) - digits(b))
          .map(p => {
            const row = el('tr')
            const cell = el('td')
            if (!keep)
              cell.append(
                el('button', '가리지 않기', {
                  type: 'button',
                  onclick: () => {
                    release(p.real)
                  }
                })
              )
            row.append(el('td', p.real), el('td', p.sent || p.fake), cell)
            return row
          })
      )
      box.querySelector('.body > details').hidden = !out.pairs.length
      box.querySelector('.find').hidden = out.pairs.length < 10
      box.querySelector('.find').oninput()
      if (!later.has(seat)) box.removeAttribute('aria-busy')
      box.querySelector('.go').disabled = false
      if (own) job.unsure = {shown: tally.seen.size, freed: [...tally.seen].filter(real => free.includes(real)).length}
      // 보고 나서 Enter로 보낸다. 더 가릴 말을 적는 중이면 그대로 둔다
      if (
        !box.hidden &&
        (box.contains(document.activeElement) || document.activeElement === document.body) &&
        !box.querySelector('form').contains(document.activeElement) &&
        !box.querySelector('.questions').contains(document.activeElement) &&
        !box.querySelector('.historic').contains(document.activeElement)
      )
        box.querySelector(own ? '.back-to-input' : '.go').focus({preventScroll: true})
    }
    box.querySelector('.find').oninput = () => {
      const word = box.querySelector('.find').value.trim()
      for (const row of box.querySelectorAll('tr')) row.hidden = Boolean(word) && !row.textContent.includes(word)
    }
    box.querySelector('.body > details').ontoggle = () => {
      if (box.querySelector('.body > details').open)
        box.querySelector('.body > details > summary').scrollIntoView({block: 'start'})
    }
    box.querySelector('.body > details').open = false
    box.querySelector('form input').value = ''
    clear()
    // 답한 것은 바로 보이고 다시 살피기는 잠깐 모은다. 더 물을 것이 없으면 기다릴 까닭이 없어 바로 살핀다.
    const addWords = words => {
      for (const word of words) {
        if (!hide.includes(word)) added.add(word)
        hideWord(word, hide, free)
      }
      if (!own) return look()
      box.setAttribute('aria-busy', 'true')
      box.querySelector('.count').textContent =
        `${words.length > 1 ? words.length + '개를 더' : `“${words[0]}”도`} 가려 다시 살피는 중입니다. 이어서 고르셔도 됩니다.`
      drawQuestions()
      recheck(seat)
      saveDrafts()
      underline()
      drawFiles()
      if (!left().length) {
        flush(seat)
        look()
      }
    }
    box.querySelector('form').onsubmit = event => {
      event.preventDefault()
      const input = box.querySelector('form input')
      const word = input.value.trim()
      if (!word) return box.querySelector(own ? '.back-to-input' : '.go').focus()
      if (word.length < 2) return notice('두 글자 이상으로 적어 주세요.')
      input.value = ''
      if (saidNow(ABSENT)) hush()
      if (own && !ui.works.some(w => w.id === seat)) wrote.set(seat, [...(wrote.get(seat) || []), word])
      addWords([word])
    }
    box.querySelector('.back').onclick = () => done(null)
    const backToInput = box.querySelector('.back-to-input')
    backToInput.hidden = !own
    backToInput.onclick = () => box.querySelector('.go').click()
    // 입력 칸에서 누르고 있던 Enter로는 보내지 않는다
    for (const go of [box.querySelector('.go'), backToInput])
      go.onkeydown = event => {
        if (event.repeat) event.preventDefault()
      }
    box.querySelector('.go').onclick = () => {
      // 적어 두고 아직 누르지 않은 말까지 살핀 뒤 닫거나 확정한다. 적은 말 없이 닫으려면 Esc를 누른다.
      if (box.querySelector('form input').value.trim()) {
        notice(`적어 두신 말을 먼저 바꿨습니다. 바뀐 모습을 보고 다시 ${own ? '닫아' : '눌러'} 주세요.`)
        box.querySelector('form').requestSubmit()
        return own && flush(seat)
      }
      if (own) return done(null)
      if (seal)
        done({
          at,
          hide,
          free,
          seal,
          unsure: {shown: tally.seen.size, freed: [...tally.seen].filter(real => free.includes(real)).length}
        })
    }
    box.onclose = () => done(null)
    const title = keep ? '넣기 전 확인' : scheduled ? '예약 전 확인' : '자료 확인'
    box.querySelector('header strong').textContent = title
    box.setAttribute('aria-label', title)
    box.querySelector('.go').textContent = keep ? '넣어 두기' : scheduled ? '예약하기' : '닫기'
    box.querySelector('.to').textContent = ''
    box.tabIndex = -1
    if (own) {
      box.querySelector('.back').hidden = true
      const seen = box.querySelector('.seen')
      box.querySelector('.miss').textContent =
        '실제 이름이나 연락처가 남아 있으면 더 가려 주세요. 확인하지 않고 보내셔도 됩니다.'
      box.querySelector('.to').after(box.querySelector('.miss'))
      seen.before(box.querySelector('form'))
      box.querySelector('.saved').hidden = box.querySelector('.how').hidden = false
      const button = box.querySelector('.hide')
      seen.onmouseup = seen.onkeyup = () => {
        const selection = getSelection()
        const word = selection.toString().trim()
        button.textContent = '이 말 가리기'
        button.hidden = !seen.contains(selection.anchorNode) || !seen.contains(selection.focusNode) || !word
        button.onclick = () => {
          if (word.length < 2 || word.length > 40) return notice('두 글자 이상, 40자까지 골라 주세요.')
          if (word.includes('\n'))
            return notice('한 줄 안에서 골라 주세요. 여러 줄을 함께 가리면 다른 자료의 줄까지 합쳐질 수 있습니다.')
          button.hidden = true
          addWords([word])
        }
      }
      box.classList.add('own')
      $('work').append(box)
      box.show()
      panels.set(seat, {box, refresh: look, close: () => done(null)})
      drawChecks()
    } else {
      document.body.append(box)
      box.showModal()
    }
    box.focus()
    look()
  })
}

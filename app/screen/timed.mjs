// 예약한 일
import {ui} from './state.mjs'
import {dayKey} from '../today.mjs'
import {$, el} from './dom.mjs'
import {notice, call, quiet} from './base.mjs'
import {choose, saveDrafts} from './draft.mjs'
import {faceOf} from './draw.mjs'
import {review} from './review.mjs'
import {dropped} from './send.mjs'
import {leave, enter} from './agents.mjs'
import {setAside} from './pages.mjs'

let timedBack
export let timedNew = '' // timedNew: 다른 예약을 고치는 동안 옆에 둔 새 예약의 글
// 예약한 일. 때는 엔진의 예약이 재고, 때가 되면 적어 둔 글로 새 일을 연다.
let timed = []
export let retiming = ''
let unarmed = false
let binding = [] // binding: 지금 적는 예약에 붙인 파일과 폴더의 경로
const tailOf = p => p.split(/[\\/]/).filter(Boolean).at(-1) || p
// 목록에 보이는 것이 달라졌는지 견준다
const timedKey = () =>
  JSON.stringify([
    timed,
    unarmed,
    ui.works
      .filter(w => w.timed)
      .map(w => w.id)
      .sort()
  ])
function drawTimed() {
  const box = $('timed')
  const form = box.querySelector('form')
  const [save, stop] = form.querySelectorAll('.end button')
  const kind = $('tkind').value
  const show = (id, on) => {
    $(id).hidden = !on
    const label = form.querySelector(`label[for=${id}]`)
    if (label) label.hidden = !on
  }
  const every = kind === 'every'
  $('tdays').hidden = !['weekly', 'every'].includes(kind)
  $('tgap').hidden = !every
  $('tevery').required = $('tuntil').required = every
  $('tpass').hidden = !every
  show('tday', kind === 'monthly')
  show('tuntil', every)
  show('tend', kind !== 'once')
  $('tshort').hidden = kind !== 'monthly' || !['29', '30'].includes($('tday').value)
  form.querySelector('label[for=ttime]').textContent = every ? '시작 시각' : '시각'
  $('tpaths').replaceChildren(
    ...binding.map(p => {
      const item = el('li', tailOf(p), {title: p})
      item.append(
        el('button', '빼기', {
          type: 'button',
          ariaLabel: `${tailOf(p)} 빼기`,
          onclick: () => {
            binding = binding.filter(x => x !== p)
            drawTimed()
            $('tfiles').focus()
          }
        })
      )
      return item
    })
  )
  // 몇 분마다 같은 파일을 다시 넣지 않는다
  $('tfreshly').hidden = !binding.length || kind === 'once'
  $('tfresh').disabled = every
  if (every) $('tfresh').checked = true
  $('tdate').hidden = $('tdate').previousElementSibling.hidden = kind !== 'once'
  $('tdate').required = kind === 'once'
  save.textContent = retiming ? '고쳐 두기' : '예약하기'
  stop.hidden = !retiming
  const on = timed.filter(s => s.on && (s.next || s.kind === 'once'))
  const act = (text, s, onclick) => {
    const button = el('button', text, {type: 'button', onclick, ariaLabel: `${s.name} ${text}`})
    button.dataset.at = `${s.id}/${text}`
    return button
  }
  const change = job => quiet(job.catch(() => {}).then(showTimed))
  const when = at =>
    new Date(at).toLocaleString('ko-KR', {
      month: 'long',
      day: 'numeric',
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit'
    })
  const edit = s => {
    if (!retiming) {
      timedNew = $('tdo').value
      const back = setAside(form)
      const paths = binding
      timedBack = () => {
        back()
        binding = paths
      }
    }
    retiming = s.id
    $('tdo').value = s.text
    $('tagent').value = s.agent || ''
    $('tkind').value = s.kind
    $('ttime').value = s.time
    $('tdate').value = s.date
    $('tday').value = s.day || 1
    $('tunit').value = s.every && s.every % 60 === 0 ? 60 : 1
    $('tevery').value = s.every / $('tunit').value || ''
    $('tuntil').value = s.until || ''
    $('tend').value = s.end || ''
    binding = [...(s.paths || [])]
    $('tfresh').checked = Boolean(s.fresh)
    $('twith').checked = s.with
    $('tprotect').checked = s.protect
    for (const day of $('tdays').querySelectorAll('input')) day.checked = s.days.includes(Number(day.value))
    drawTimed()
    $('tdo').focus()
  }
  const row = s => {
    const line = el('div')
    const name = el('label')
    const past = !s.next
    const last = (s.runs || []).findLast(run => ui.works.some(w => w.id === run.work))
    const ran = past && (s.end || s.runs?.some(run => new Date(run.at) >= new Date(`${s.date}T${s.time}`)))
    const status = s.needsReview
      ? `${s.on ? '' : '꺼 둠 · '}확인 필요 · 고치기를 눌러 ${past ? '새 시간을 정하고 확인해 주세요' : s.on ? '확인하면 다시 돕니다' : '확인해 주세요'}`
      : past
        ? ran
          ? '끝남'
          : s.on
            ? '차례를 기다림'
            : '하지 않음'
        : s.on
          ? `다음 ${s.kind === 'every' ? when(s.next) : new Date(s.next).toLocaleDateString('ko-KR', {month: 'long', day: 'numeric', weekday: 'short'})}`
          : '꺼 둠'
    const check = el('input', '', {
      type: 'checkbox',
      checked: s.on,
      disabled: past,
      onchange: () => change(call('toggleTimed', {id: s.id, on: check.checked}))
    })
    check.setAttribute('aria-label', `${s.name} 켜기`)
    check.dataset.at = s.id
    name.append(check, el('b', s.name))
    line.append(
      name,
      ...(last
        ? [
            act('지난 결과', s, () => {
              leave()
              choose(last.work)
            })
          ]
        : [el('span')]),
      act('고치기', s, () => edit(s)),
      act('지우기', s, () => change(call('dropTimed', s))),
      el(
        'small',
        `${s.told} · ${status}${last ? ` · 지난번 ${when(last.at)}` : ''}${s.paths?.length ? ` · ${s.paths.map(tailOf).join(', ')}${s.fresh ? '에 새 파일이 있을 때만' : ' 붙임'}` : ''}${s.agent ? ` · ${faceOf(s.agent)?.name || '지운 에이전트'}에게 맡김` : ''}${s.with ? ' · 학교 양식과 자료, 지난 대화도 봄' : ''}${s.protect ? '' : ' · 개인정보 보호 끔'}`
      ),
      ...(s.gone?.length
        ? [
            el(
              'small',
              `${s.gone.map(tailOf).join(', ')}: 이 PC에서 찾지 못했습니다. 고치기를 눌러 다시 붙여 주세요.`,
              {className: 'gone'}
            )
          ]
        : [])
    )
    return line
  }
  if (retiming && !timed.some(s => s.id === retiming)) {
    clearTimed()
    return drawTimed()
  }
  box.querySelector('header b').textContent =
    `켜 둔 일 ${on.length}개` +
    (unarmed && on.length ? ' · 이 시간에 시작하도록 예약하지 못했습니다. 아테나를 다시 켜 주세요.' : '')
  const list = box.querySelector('.list')
  const held = list.contains(document.activeElement) && document.activeElement.dataset.at
  list.replaceChildren(
    ...(timed.length
      ? timed.map(row)
      : [el('p', '아직 예약한 일이 없습니다. 왼쪽에 할 일과 시각을 적으면 그때 아테나가 맡아 합니다.')])
  )
  box.dataset.key = timedKey()
  if (held) (list.querySelector(`[data-at="${held}"]`) || box.querySelector('.back')).focus()
}
const clearTimed = () => {
  retiming = ''
  binding = []
  $('timed').querySelector('form').reset()
  timedBack?.()
  timedBack = null
  saveDrafts()
}
// 예약한 일이 돌거나 밖에서 바뀌면 열어 둔 목록도 맞춘다. 고치던 예약이 지워졌으면 쓰던 글은 새로 적는 글로 남긴다.
// 일이 한 걸음 나갈 때마다 불리므로 바뀐 것이 없으면 다시 그리지 않는다. 다시 그리면 보던 자리가 초점이 있는 단추로
// 넘어간다.
export const renewTimed = () => {
  if ($('timed').open)
    quiet(
      call('timed').then(got => {
        timed = got.list
        unarmed = got.unarmed
        if (timedKey() === $('timed').dataset.key) return
        if (!timed.some(s => s.id === retiming)) retiming = ''
        drawTimed()
      })
    )
}
const showTimed = async () => {
  const [got, team] = await Promise.all([call('timed'), call('agents')])
  const was = $('tagent').value
  timed = got.list
  unarmed = got.unarmed
  ui.agents = team
  $('tagent').replaceChildren(
    el('option', '아테나', {value: ''}),
    ...ui.agents.map(a => el('option', faceOf(a.seat)?.name || a.title, {value: a.seat}))
  )
  $('tagent').value = ui.agents.some(a => a.seat === was) ? was : ''
  if ($('timed').open || ui.wanted === 'timed') drawTimed()
  enter($('timed'))
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  $('tdo').addEventListener('input', () => saveDrafts())
  {
    const form = $('timed').querySelector('form')
    const clear = () => {
      clearTimed()
      drawTimed()
    }
    const bind = files =>
      quiet(
        files.then(list => {
          binding = [...new Set([...binding, ...list])]
          drawTimed()
        })
      )
    $('tday').append(
      ...Array.from({length: 31}, (_, n) => el('option', n === 30 ? '말일' : `${n + 1}일`, {value: n + 1}))
    )
    $('tkind').onchange = () => {
      if ($('tkind').value === 'every') {
        // 학교 일에 맞는 때를 먼저 적어 둔다
        if (!$('tevery').value) $('tevery').value = 30
        if (!$('ttime').value) $('ttime').value = '08:00'
        if (!$('tuntil').value) $('tuntil').value = '17:00'
        if (!$('tdays').querySelector(':checked'))
          for (const day of $('tdays').querySelectorAll('input')) day.checked = day.value >= 1 && day.value <= 5
      }
      drawTimed()
    }
    $('tday').onchange = drawTimed
    $('tfiles').onclick = () => bind(call('bindTimed', {}))
    $('tfolder').onclick = () => bind(call('bindTimed', {folder: true}))
    $('timed').ondrop = event => {
      const list = dropped(event.dataTransfer)
      if (list.length) bind(call('bindTimed', {files: list}))
    }
    form.onsubmit = async event => {
      event.preventDefault()
      const save = form.querySelector('.end button')
      if (save.disabled) return
      save.disabled = true
      const old = timed.find(s => s.id === retiming)
      const text = $('tdo').value.trim()
      const protect = $('tprotect').checked
      // 때가 지나 끝난 한 번짜리만 새 시간으로 다시 켠다. 아직 오지 않은 것은 꺼 둔 대로 둔다
      const ended = old?.kind === 'once' && new Date(`${old.date}T${old.time}`) <= new Date()
      const ask = {
        ...(old && {id: old.id, on: old.on || ended}),
        text,
        agent: $('tagent').value,
        kind: $('tkind').value,
        time: $('ttime').value,
        date: $('tdate').value,
        days: [...$('tdays').querySelectorAll(':checked')].map(day => Number(day.value)),
        day: Number($('tday').value),
        every: $('tevery').value * $('tunit').value,
        until: $('tuntil').value,
        end: $('tend').value,
        paths: binding,
        fresh: $('tfresh').checked,
        with: $('twith').checked,
        protect
      }
      try {
        // 저장할 때 걸릴 것은 예약 전 확인을 열기 전에 알린다.
        if (ask.kind === 'weekly' && !ask.days.length) {
          $('tdays').querySelector('input').focus()
          return notice('요일을 하나 이상 골라 주세요.')
        }
        if (ask.kind === 'once' && ask.on !== false && new Date(`${ask.date}T${ask.time}`) <= new Date()) {
          $('tdate').focus()
          return notice('이미 지난 시간입니다. 앞으로 올 시간으로 정해 주세요.')
        }
        if (ask.kind === 'every' && !(ask.every >= 5 && ask.every <= 1440)) {
          $('tevery').focus()
          return notice('5분에서 24시간 사이로 정해 주세요.')
        }
        if (ask.kind === 'every' && !(ask.until >= ask.time)) {
          $('tuntil').focus()
          return notice('끝 시각을 시작 시각보다 뒤로 정해 주세요.')
        }
        if (ask.kind !== 'once' && ask.on !== false && ask.end && ask.end < dayKey(new Date())) {
          $('tend').focus()
          return notice('이미 지난 날입니다. 끝나는 날을 뒤로 정해 주세요.')
        }
        const seen = protect
          ? await review(
              {text, agent: ask.agent, files: []},
              {scheduled: true, bound: binding.length > 0, hide: old?.hide?.slice(), free: old?.free?.slice()}
            )
          : {}
        if (!seen) return
        await call('keepTimed', {...ask, ...seen})
        clearTimed()
        $('tdo').focus()
        await showTimed()
      } catch {
        /* 알림은 이미 띄웠다 */
      } finally {
        save.disabled = false
        if (document.activeElement === document.body) save.focus()
      }
    }
    form.querySelector('.end .folder').onclick = clear
    $('later').onclick = () => {
      ui.wanted = 'timed'
      quiet(showTimed())
    }
  }
}

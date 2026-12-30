// 제출 전 검산과 답 위의 요약
import {ui} from './state.mjs'
import {dayKey} from '../today.mjs'
import {$, el} from './dom.mjs'
import {lookIn, work, newcomer, reaim, MAIN, notice, call, quiet} from './base.mjs'
import {choose, filled, hint, selector, writing} from './draft.mjs'
import {drawTalkTabs, draw, faceOf, goingTo, latest, asksOf} from './draw.mjs'
import {rulesOf, ruleBox, askBox, numberBox, DRAFT, draftOf} from './asks.mjs'
import {setukBox, drawSetukView, gradeBox, askedBox} from './grades.mjs'
import {drawNudge, drawHints} from './model.mjs'
import {nameIn, opened} from './waits.mjs'
import {flip} from './document.mjs'
import {isTool, isOffice} from './kits.mjs'
import {shut} from './agents.mjs'
import {handed} from './arrive.mjs'

// 제출 전 검산. PC가 요일, 표의 합계, 다른 문서나 받은 자료와 같은 줄의 값, 고치고 남은 옛값을 맞춰 본 것이다. 틀렸다고
// 하지 않고 확인할 곳으로 보인다.
// pending: 다시 검산하는 중이라 out이 앞 버전의 결과인지. versions: 검산을 맡긴 때의 문서별 버전
let verified = {key: '', pending: false, versions: {}}
// 가려던 자리가 지금 다 펴진 최신 판에 있으면 그리로 간다. 펴는 중이면 다 펴졌을 때(load) 다시 부른다.
export function land() {
  if (
    !ui.goal ||
    $('page').dataset.at !==
      [
        ui.current,
        ui.goal.name,
        work()
          ?.documents.find(d => d.name === ui.goal.name)
          ?.versions.at(-1).n
      ].join('/')
  )
    return
  const place = $('page').contentDocument?.querySelector(selector(ui.goal.spot))
  ui.goal = null
  place ? reveal(place) : notice('문서에서 그 자리를 찾지 못했습니다.')
}
// 어긋난 값의 출처와, 그 값으로 바로 맞추는 단추.
function sourceBox(now, d) {
  const out = d.source?.name
    ? [
        el('small', `출처: ${d.source.name}${d.source.ocr ? ' (사진에서 읽은 값 · 확인 필요)' : ''}`, {
          className: 'src',
          title: d.source.text || ''
        })
      ]
    : []
  // 자리는 검산한 버전의 것이다. 그 사이 줄이 밀린 새 버전에서 다른 값을 고치지 않는다
  const n = verified.versions[d.name]
  const old = verified.pending
  if (d.suggest && d.spot && now.state !== 'working' && now.documents.some(x => x.name === d.name))
    out.push(
      el('button', `"${d.suggest}" 값으로 맞추기`, {
        type: 'button',
        className: 'fit',
        disabled: old,
        title: old ? '문서가 바뀌어 다시 검산하는 중입니다' : '',
        onclick: event => {
          const {target} = event
          target.disabled = true
          quiet(
            fitTo(now.id, d, n).finally(() => {
              target.disabled = false
            })
          )
        }
      })
    )
  return out
}
// 칸에 그 값만 있으면 값을, 문장 속에 있으면 그 값만 바꾼다. 한 군데로 정할 수 없거나 고치지 못하면 시킬 말을 입력칸에
// 적어 둔다.
async function fitTo(id, d, n) {
  try {
    const was = (await agent.do('view', {id, name: d.name, version: n})).spots?.[d.spot] ?? ''
    const exact = new RegExp(`(?<![\\d,.])${d.shown.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d,.]\\d|\\d)`, 'g')
    const text =
      was.trim() === d.shown.trim()
        ? d.suggest
        : !was.startsWith('=') && was.match(exact)?.length === 1
          ? was.replace(exact, () => d.suggest)
          : null
    if (text === null) throw new Error('이 자리는 바로 맞출 수 없습니다.')
    await agent.do('quickEdit', {id, name: d.name, version: n, spot: d.spot, op: 'replace', text})
  } catch (error) {
    if (ui.current !== id) return notice(error.message, true)
    $('input').value = [
      $('input').value.trim(),
      `"${d.name}"의 ${d.shown} 값을 맞춰 주세요. 맞는 값은 ${d.suggest}입니다.`
    ]
      .filter(Boolean)
      .join('\n')
    hint()
    $('input').dispatchEvent(new Event('input'))
    $('input').focus()
    return notice(`${error.message} 입력칸에 시킬 말을 적어 두었으니 확인하고 보내 주세요.`, true)
  }
  if (ui.current === id) {
    ui.shown = ''
    ui.goal = {name: d.name, spot: d.spot}
    choose(id, {name: d.name})
  }
  notice('문서를 바로 고쳤습니다.')
}
// 앱을 켠 직후처럼 문서 엔진이 아직 준비되지 않아 못 했을 수 있어, 못 하면 잠시 뒤 한 번만 다시 한다.
const checkNumbers = async id => {
  const once = () => agent.do('verify', {id}).catch(() => null)
  const out = await once()
  return out || new Promise(done => setTimeout(done, 3000)).then(once)
}
function verifyBox(now) {
  if (now.documents.length && !now.documents.some(d => isOffice(d.name))) return [] // 맞춰 볼 글이 없다
  // 문서가 그대로여도 답(기안문)이나 받은 자료가 바뀌면 다시 본다. 앱이 넣은 것이 같으면 기억한 것을 준다.
  const key = [now.id, now.messages.length, ...now.documents.map(d => d.name + d.versions.at(-1).n)].join('/')
  if (verified.key !== key) {
    verified = {
      key,
      pending: true,
      versions: Object.fromEntries(now.documents.map(d => [d.name, d.versions.at(-1).n])),
      out: verified.key.startsWith(now.id + '/') ? verified.out : undefined
    }
    checkNumbers(now.id).then(out => {
      if (verified.key === key) {
        verified.out = out
        verified.pending = false
        drawSummary(work())
        reaim()
      }
    })
  }
  // 받은 자료와 다른 것은 자료가 지난 분기나 다른 반의 것이면 다른 것이 맞아, 틀린 곳으로 세지 않고 따로 접어 둔다
  const out = verified.out
  const box = el('div', '', {className: 'ask verify'})
  const wrong = out?.list.filter(d => !d.given) || []
  const apart = out?.list.filter(d => d.given) || []
  // 검산은 적용된 최신 판을 본 것이다
  {
    const seen = now.documents.find(d => d.name === ui.doc)
    $('checked').hidden =
      out === undefined ||
      (Boolean(ui.kit) && ui.doc === ui.kit) ||
      (Boolean(seen) && (ui.version ?? seen.pending?.n ?? seen.versions.at(-1).n) !== seen.versions.at(-1).n)
  }
  $('checked').textContent = !out
    ? '숫자 검산 못 함'
    : [
        '숫자 검산',
        wrong.length ? `어긋난 곳 ${wrong.length}` : apart.length ? '' : '어긋난 곳 없음',
        apart.length ? `자료와 다른 곳 ${apart.length}` : ''
      ]
        .filter(Boolean)
        .join(' · ')
  if (out?.skipped?.length) $('checked').textContent += ' · 뺀 시트 있음'
  $('checked').classList.toggle('off', Boolean(wrong.length) || out === null)
  if (out === undefined) return []
  if (!out) {
    box.append(el('p', '숫자를 PC에서 맞춰 보지 못했습니다. 날짜, 인원, 금액을 직접 확인해 주세요.'))
    return [box]
  }
  const looked = Object.entries(out.looked)
    .filter(([, n]) => n)
    .map(([kind, n]) => `${kind} ${n}곳`)
    .join(', ')
  const unread = out.unread ? ` 검산에서 읽지 못한 자료 ${out.unread}개와는 맞춰 보지 못했습니다.` : ''
  const left = out.broken?.length
    ? [el('p', `열지 못해 검산에서 뺀 문서: ${out.broken.join(', ')}`, {className: 'left'})]
    : []
  // 접힌 채로도 보이게 늘 펴 둔다
  if (out.skipped?.length)
    left.push(
      el('p', `크기가 커서 검산에서 뺀 시트: ${out.skipped.map(s => `${s.file} (${s.sheet})`).join(', ')}`, {
        className: 'left'
      })
    )
  const numbers = list =>
    numberBox(
      list.map(d => ({
        ...d,
        what: `${d.kind} · ${d.name}`,
        after: d.shown.length > 40 ? d.shown.slice(0, 40) + '…' : d.shown,
        extra: sourceBox(now, d)
      })),
      d => {
        if (!now.documents.some(x => x.name === d.name))
          return d.name === '기안문' && draftOf(now)
            ? choose(ui.current, {name: DRAFT})
            : notice('문서 파일이 아니어서 그 자리로 갈 수 없습니다. 답에 있는 기안문을 확인해 주세요.')
        ui.goal = d
        land()
        if (ui.goal) choose(ui.current, {name: d.name})
      }
    )
  const others = apart.length ? [el('details', '', {className: 'fine', open: opened.has('apart')})] : []
  for (const o of others) {
    o.ontoggle = () => (o.open ? opened.add('apart') : opened.delete('apart'))
    o.append(
      el('summary', `받은 자료와 값이 다른 곳 ${apart.length}`),
      el(
        'p',
        '지난번 문서나 다른 반의 자료처럼 때와 대상이 다르면 값이 다른 것이 맞습니다. 이번 자료인데 다르면 확인해 주세요.'
      ),
      numbers(apart)
    )
  }
  // 어긋난 곳이 없으면 한 줄로 줄이고, 무엇을 보았는지는 눌러서 편다. 맞춰 본 것이 없는데 이상이 없다고 하지는 않는다
  if (!wrong.length) {
    if (!apart.length) $('checked').hidden = true // 같은 말을 문서 위에서 되풀이하지 않는다
    const fine = el('details', '', {className: 'verify fine', open: opened.has('verify')})
    fine.ontoggle = () => (fine.open ? opened.add('verify') : opened.delete('verify'))
    fine.append(
      el(
        'summary',
        (looked ? '숫자 검산 · 어긋난 곳 없음' : '검산할 숫자가 없음') +
          (out.unread ? ` · 맞춰 보지 못한 자료 ${out.unread}개` : '')
      ),
      el(
        'p',
        (looked
          ? `PC에서 ${looked}을 맞춰 보았고 ${apart.length ? '받은 자료와 다른 것 말고는 ' : ''}차이를 찾지 못했습니다. 보지 않은 숫자가 맞다는 뜻은 아닙니다.`
          : 'PC에서 맞춰 볼 수 있는 요일, 표의 합계, 같은 줄이 없었습니다.') + unread
      )
    )
    if (!left.length && !others.length) return [fine]
    const both = el('div')
    if (others.length) {
      fine.classList.remove('verify')
      both.className = 'verify'
    }
    both.append(fine, ...others, ...left)
    return [both]
  }
  box.append(
    el('h2', `제출 전에 확인할 숫자가 ${wrong.length}군데 있습니다`),
    el('p', `PC에서 ${looked}을 맞춰 보았습니다. 어느 쪽이 맞는지는 선생님이 정해 주세요.${unread}`),
    ...left,
    numbers(wrong),
    ...others
  )
  return [box]
}
// 글에 적힌 값을 찾는 식. 더 긴 수의 일부(1,406,000원 속 406,000원)나 부호가 다른 수(-5,000원 속 5,000원)는 같은 값으로
// 보지 않는다.
export const exactly = text =>
  new RegExp(
    `(?<![\\d,.${/^[-−]/.test(text) ? '' : '\\-−'}])${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d,.]\\d|\\d)`
  )
export function drawSummary(now) {
  // 확인을 누른 자리. 다시 그려도 초점을 그 학생에 둔다
  const sure = document.activeElement?.closest('.students [aria-pressed], .setuk-card:not(.grade-card) [aria-pressed]')
  const row = [...$('summary').querySelectorAll('.students li')].indexOf(sure?.closest('li'))
  $('checked').hidden = true // 검산한 결과가 있을 때 verifyBox가 다시 보인다
  const m = now?.documents.length && now.state !== 'working' ? latest(now) : null
  const list = m?.numbers || []
  const asks = m ? asksOf(now) : []
  const rules = m ? rulesOf(now) : []
  // 채점표는 AI가 일하는 중이나 새 버전을 여는 사이에도 둔다(load). 그 사이 정한 점수는 본 답안의 지문과 함께 적혀,
  // 답안이 바뀌었으면 다시 볼 것이 된다
  const students =
    ui.setuk &&
    ui.setuk.id === now?.id &&
    now.documents.some(
      d => d.name === ui.setuk.name && (ui.setuk.rubric ? ui.setuk.fresh : m && d.versions.at(-1).n === ui.setuk.n)
    )
  if (!students) drawSetukView(null)
  $('asks').hidden = !asks.length
  $('asks').replaceChildren(...askBox(now?.id, asks, m?.differ))
  // 화면 도구만 만든 일은 맞춰 볼 숫자가 없다
  const boxes = [
    ...(m ? askedBox(now) : []),
    ...ruleBox(rules),
    ...(students ? [ui.setuk.rubric ? gradeBox(now) : setukBox(now)] : [])
  ]
  const check = [...(m && now.documents.some(d => !isTool(d)) ? verifyBox(now) : [])]
  $('summary').hidden = !list.length && !boxes.length && !check.length
  $('summary').replaceChildren(
    ...boxes,
    ...(list.length
      ? [
          numberBox(list, n => {
            const inside = $('page').contentDocument
            const token = n.after.match(
              /[-−]?\d(?:[\d,.]*\d)?(?:\s*(?:만\s*원|만원|원|명|개|일|월|년|시|분|%|점|권|회|차|쪽|줄))?/
            )?.[0]
            const find = (marks, text) => {
              const value = exactly(text)
              return [...(inside?.querySelectorAll(marks) || [])].find(node => value.test(node.textContent))
            }
            const place = find('[data-spot]', n.after) || (token && find('[data-spot], [data-cell-spot]', token))
            place ? reveal(place) : notice('지금 보는 문서에는 이 값이 없습니다. 다른 문서를 열어 보세요.')
          })
        ]
      : []),
    ...check
  )
  drawTalkTabs(now)
  if (sure && !sure.isConnected)
    (row < 0 ? $('setukview') : $('summary').querySelectorAll('.students li')[row])
      ?.querySelector('[aria-pressed]')
      ?.focus({preventScroll: true})
}
// 좁은 창에서는 옆자리가 문서 칸에 선다. 문서를 보려는 때는 옆자리를 닫는다
export const unveil = () => {
  if (document.body.classList.contains('result') && !$('paper').checkVisibility()) shut(true)
}
// 부드럽게 굴리면 그 사이 글꼴이나 창 폭이 정해지며 배율을 다시 맞출 때(fit.mjs measured) 가다가 멈춘다
export function reveal(place) {
  unveil()
  const page = place.closest('[data-page]')
  if (page?.hidden) flip(place.ownerDocument.defaultView.frameElement, page.dataset.page)
  place.scrollIntoView({block: 'center'})
}
// 기다리는 것 한 줄의 설명. 첫 화면과 오늘 화면이 같이 쓴다.
export const todoOf = ({w, asks, rules, failed, late, permits, plan}) => {
  const missed = late.filter(item => !item.go).length
  return [
    w.question && '일하다 멈춰 묻는 것',
    permits.length && `허락할지 묻는 것 ${permits.length}개`,
    plan && '시작을 기다리는 계획',
    asks.length && `정할 것 ${asks.length}개`,
    ...[
      ['저장할지', rules.filter(x => x.rule).length],
      ['바꿀지', rules.filter(x => x.change).length]
    ].map(([what, n]) => n && `${what} 묻는 것 ${n}개`),
    failed && (w.fail?.short || '끝내지 못함'),
    missed && `하지 못한 예약 ${missed}개`
  ]
    .filter(Boolean)
    .join(', ')
}
let exampled = false
// 아직 아무 말도 없는 화면. 입력칸은 늘 아래에 있고, 위에는 맡기는 법 한 줄과 기다리는 것만 둔다.
export function drawFirst(now) {
  $('first').hidden = Boolean(ui.joining) || (ui.current === MAIN ? Boolean(now?.messages.length) : ui.current != null)
  if ($('first').hidden) return
  const on = now ? now.protect : $('protect').checked
  $('first').children[1].textContent = on
    ? '자료가 있으면 넣고, 원하는 일을 적어 주세요.'
    : `개인정보 보호를 끈 ${ui.current === MAIN ? '대화' : '일'}입니다. 이름과 연락처를 가리지 않고 그대로 보냅니다.`
  const who = ui.current === MAIN ? null : faceOf(ui.newAgent)
  const does = who && ui.agents.find(a => a.seat === ui.newAgent)?.does
  $('first').firstElementChild.textContent = who
    ? `${who.name}에게 맡깁니다.${does ? ` 맡길 일: ${does}` : ''}`
    : `${ui.current !== MAIN && goingTo() ? `"${goingTo()}" 프로젝트에서 ` : ''}할 일을 말씀하시면 아테나가 끝까지 해 드립니다.`
  // 첫 일을 맡기기 전에는 연습 하나만 앞세우고 예는 눌러야 편다
  $('tries').hidden = !newcomer()
  $('examples').hidden = exampled
  $('hints').hidden = newcomer() && !exampled
  if ($('hints').dataset.day !== dayKey(new Date())) drawHints() // 날이 바뀌면 본보기도 바뀐다
  drawNudge()
  const rows =
    ui.current !== MAIN
      ? []
      : ui.held
          .map(h => {
            const {w} = h
            const todo = todoOf(h)
            if (!todo) return null
            const row = el('button', '', {
              type: 'button',
              onclick: () => {
                if (w.id === MAIN) {
                  lookIn('waits')
                  draw()
                } else choose(w.id)
              }
            })
            row.append(el('b', nameIn(w)), el('span', todo))
            return row
          })
          .filter(Boolean)
  $('first').lastElementChild.replaceChildren(...(rows.length ? [el('h2', '확인할 일'), ...rows] : []))
}
// 맡기는 말의 예. 누르면 보내지 않고 아래 칸에 적어만 둔다. 쓰던 글이 있으면 그 뒤에 붙인다.
// 두 번 눌러도 같은 말이 겹치지 않는다
export const jot = text => {
  const was = $('input').value.trim()
  if (was !== text.trim() && !was.endsWith(` ${text.trim()}`)) $('input').value = [was, text].filter(Boolean).join(' ')
  $('input').dispatchEvent(new Event('input'))
  $('input').focus()
}
// 빈 메인 대화에서만 권한다. 정해 둔 것은 바로 사라지고, 다 정했으면 다가온 마감과 행사로 바뀐다. 메뉴 화면을 닫을
// 때마다 새로 읽는다(leave).
export const SETUP = {
  clock: ['시간표', '이번 주 수업과 다음 수업이 이 화면에 보이고, 수업마다 메모를 적습니다'],
  term: ['할 일', '마감이 가까운 일이 챙길 것과 퇴근 전 정리에 모입니다'],
  year: ['학사일정', '우리 학교를 정하면 문서의 날짜가 행사와 겹치는지 봅니다'],
  names: ['학생 명단', '넣어 둔 이름은 자동으로 못 찾아도 늘 가려 보냅니다'],
  soul: ['말투와 태도', '아테나가 답하는 말투를 고쳐 씁니다']
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  $('practice').onclick = () => {
    // 새 일에 쓰던 진짜 자료와 연습이 섞이지 않게 한다
    if (filled(writing(null))) {
      $('new').click()
      return notice('"새 일"에 쓰시던 것이 있어 그대로 두었습니다. 보내거나 지운 뒤 다시 눌러 주세요.', true)
    }
    quiet(
      call('practice')
        .then(file =>
          handed(
            [file],
            '이 희망 조사에서 가장 많이 고른 곳으로 2학년 현장체험학습 가정통신문을 한 장 만들어 줘. 연습용으로 지어낸 자료야. 날짜와 비용은 비워 둬.'
          )
        )
        .then(ok => {
          if (ok)
            notice(
              '연습용 자료와 할 말을 입력칸에 채웠습니다. "보내기"를 누르시면 시작합니다. 이름과 연락처는 모두 지어낸 것입니다.',
              false
            )
        })
    )
  }
  $('examples').onclick = () => {
    exampled = true
    draw()
    $('hints').querySelector('button').focus()
  }
  $('checked').onclick = () => {
    unveil()
    $('summary').querySelector('.verify')?.scrollIntoView({block: 'center', behavior: 'smooth'})
  }
}

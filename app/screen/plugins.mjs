// 플러그인, 모습 고르기, 말투
import {ui} from './state.mjs'
import {$, el} from './dom.mjs'
import {hush, notice, call, quiet} from './base.mjs'
import {saveDrafts} from './draft.mjs'
import {faces, show} from './faces.mjs'
import {draw} from './draw.mjs'
import {drawLeaks} from './model.mjs'
import {holdKind, drawKinds} from './agents.mjs'
import {touched} from './keys.mjs'

// 플러그인. 이름과 설명, 검사 결과는 만든 사람이 적은 글이라 글자로만 넣는다(el은 textContent를 쓴다).
export const plugged = $('plugins')
const plugNote = plugged.querySelector('.note')
const plugCount = plugged.querySelector('.count')
const holds = p =>
  [
    p.skills.length && `스킬 ${p.skills.length}개`,
    p.servers.length && `MCP 연결 ${p.servers.length}개`,
    p.tools.length && `도구 ${p.tools.length}개`,
    p.hooks.length + p.middleware.length && `엔진에 끼어드는 코드 ${p.hooks.length + p.middleware.length}개`
  ]
    .filter(Boolean)
    .join(', ')
const kindOf = p =>
  ({code: '엔진 안에서 코드가 돕니다', program: '이 PC에서 프로그램이 돕니다'})[p.runs] ||
  (p.servers?.length ? '스킬과 인터넷의 MCP 연결만 들었습니다' : '스킬만 들었습니다')
export async function drawPlugins() {
  drawLeaks()
  if (!plugged.querySelector('.list').children.length) plugNote.textContent = '읽는 중입니다.'
  const list = await call('plugins').catch(error => {
    plugNote.textContent = '설치된 플러그인을 읽지 못했습니다.'
    throw error
  })
  // 그대로면 누르고 있던 줄을 다시 그리지 않는다
  const now = (list || []).map(p => p.catalog).filter(Boolean)
  if (now.join() !== [...owned].join()) {
    owned = new Set(now)
    drawFound()
  }
  plugNote.textContent = !list ? '이 엔진에서는 플러그인을 다룰 수 없습니다.' : list.length ? '' : '아직 없습니다.'
  plugged.querySelector('.list').replaceChildren(
    ...(list || []).map(p => {
      const row = el('div')
      const acts = el('div', '', {className: 'row'})
      const act = (label, doing, go) =>
        el('button', label, {
          type: 'button',
          ariaLabel: `${p.name} ${label}`,
          disabled: plugging,
          onclick: () => plug(doing, go)
        })
      acts.append(
        act(p.on ? '끄기' : '켜기', p.on ? '끄는 중입니다.' : '켜는 중입니다.', () =>
          call('turnPlugin', {key: p.key, on: !p.on})
        ),
        ...(p.catalog || p.source
          ? [
              act('업데이트 확인', '새 버전이 있는지 보는 중입니다.', async () => {
                const seen = await call('lookPlugin', {key: p.key})
                if (seen) openLook(seen)
                else notice('이미 가장 새 버전입니다.')
              })
            ]
          : []),
        act('지우기', '지우는 중입니다.', () => call('dropPlugin', {key: p.key}))
      )
      row.append(
        el('b', `${p.name}${p.version ? ` ${p.version}` : ''}`),
        el('span', p.on ? '켜 둠' : '꺼 둠', {className: `state${p.on ? ' on' : ''}`}),
        el('p', p.description),
        el('small', [kindOf(p), holds(p)].filter(Boolean).join(' · ')),
        acts
      )
      return row
    })
  )
}
let plugTold = null // 플러그인을 다루다 난 알림. 다음 것을 할 때 거두고, 다른 일의 알림은 두고 간다
// 엔진을 껐다 켜는 일이라 십 초쯤 걸린다. 그동안 다른 단추를 잠그고 무엇을 하는지 적는다
let plugging = false
let plugFrom = null // 누른 단추를 다시 찾는 법. 목록을 다시 그려도 그 자리의 단추로 돌아간다
const comeBack = () => {
  const to = plugFrom?.()
  ;(to?.checkVisibility() ? to : $('plugword')).focus()
}
async function plug(doing, go) {
  const here = document.activeElement
  const list = here?.closest('#plugins .list')
  const at = list && [...list.querySelectorAll('button')].indexOf(here)
  if (plugged.querySelector('.shelf').contains(here))
    plugFrom = () => (list ? list.querySelectorAll('button')[at] : here)
  plugging = true
  for (const b of plugged.querySelectorAll('button')) b.disabled = true
  const say = text => {
    for (const line of plugged.querySelectorAll('.note, .doing')) line.textContent = text
  }
  say(doing)
  if (plugTold?.isConnected) hush()
  const was = $('notice').firstChild
  try {
    await go()
  } catch {
  } finally {
    if ($('notice').firstChild !== was) plugTold = $('notice').firstChild
    say('')
    plugging = false
    for (const b of plugged.querySelectorAll('button')) b.disabled = false
    quiet(
      drawPlugins().finally(() => {
        if (document.activeElement === document.body && $('plugword').checkVisibility()) comeBack()
      })
    )
  }
}
export function closeLook() {
  plugged.querySelector('.look').hidden = true
  plugged.querySelector('.shelf').hidden = false
}
// 설치하기 전에 헤르메스가 살핀 것을 모두 보인다. 여기서 본 그 판만 설치된다(hermes.cjs installPlugin)
function openLook(p) {
  const box = plugged.querySelector('.look')
  const facts = el('dl')
  const fact = (label, list) => {
    if (list.length) facts.append(el('dt', label), ...list.map(text => el('dd', text)))
  }
  fact('스킬', p.skills)
  fact(
    'MCP 연결',
    p.servers.map(s => `${s.name}: ${s.run}${s.missing ? ' (이 PC에 없는 프로그램이라 이 연결은 되지 않습니다)' : ''}`)
  )
  fact('도구', p.tools)
  fact('엔진에 끼어드는 코드', [...p.hooks, ...p.middleware])
  fact(
    '아테나의 엔진에 청하는 권한',
    p.capabilities.declared.map(name => `${name}: ${p.capabilities.descriptions[name]}`)
  )
  fact('엔진에 없는 파이썬 부품', p.needs)
  fact('아테나의 엔진이 알린 것', p.notes)
  fact('받는 곳', [`${p.source}${p.open ? ' (암호화하지 않는 주소입니다)' : ''}`])
  fact('버전', [`${p.version || '적혀 있지 않음'} (${p.sha.slice(0, 12)})`])
  const no =
    p.verdict === 'dangerous'
      ? '아테나의 엔진이 살펴 위험하다고 막았습니다.'
      : p.needs.length
        ? '필요한 파이썬 부품이 아테나의 엔진에 없고, 더할 수도 없습니다.'
        : p.sealed
          ? `이 플러그인은 키(${p.keys.join(', ')})를 연결에 쓰는데, 아테나에는 플러그인의 키를 넣는 곳이 없습니다. 그대로 설치하면 이 PC에 저장된 다른 키가 그 서비스로 나갈 수 있어 설치하지 않습니다.`
          : ''
  const careful = p.runs || p.verdict !== 'safe'
  const acts = el('div', '', {className: 'row'})
  acts.append(
    el('button', '그만두기', {
      type: 'button',
      onclick: () => {
        closeLook()
        comeBack()
      }
    }),
    ...(no
      ? []
      : [
          el('button', `${careful ? '알고 ' : ''}${p.update ? '업데이트하기' : '설치하기'}`, {
            type: 'button',
            className: 'go',
            onclick: () =>
              plug(`${p.update ? '업데이트' : '설치'}하는 중입니다. 엔진을 껐다 켭니다.`, async () => {
                if (await call('installPlugin', {id: p.id}))
                  notice(
                    `${p.name} 플러그인을 ${p.update ? '업데이트' : '설치'}했습니다. 하던 대화도 다음 말부터 새 도구를 씁니다.`
                  )
                closeLook()
              })
          })
        ])
  )
  box.replaceChildren(
    el(
      'h3',
      no
        ? `${p.name} 플러그인은 ${p.update ? '업데이트' : '설치'}할 수 없습니다`
        : `${p.name} 플러그인을 ${p.update ? '업데이트' : '설치'}할까요?`
    ),
    ...(no ? [el('p', no, {className: 'warn care'})] : []),
    el('p', p.description),
    p.runs
      ? el('p', `${p.update && p.was !== p.runs ? '지금 버전과 달라진 점입니다. ' : ''}${p.warn}`, {className: 'warn'})
      : el(
          'p',
          `${p.servers.length ? '스킬과 인터넷의 MCP 연결만' : '스킬만'} 든 묶음입니다. 이 PC에서 도는 프로그램은 없습니다.${p.servers.length ? ' MCP 연결은 바깥 서비스이고, 보호를 켠 일에서는 주고받는 글을 가립니다.' : ''}`
        ),
    ...(!no && p.keys.length
      ? [
          el(
            'p',
            `이 플러그인은 키(${p.keys.join(', ')})가 있어야 제대로 됩니다. 아테나에는 아직 그 키를 넣는 곳이 없어, 설치해도 쓰지 못할 수 있습니다.`
          )
        ]
      : []),
    ...(p.findings.length ? [el('p', '아테나의 엔진이 살펴 찾은 것입니다.', {className: 'warn care'}), el('ul')] : []),
    facts,
    acts,
    el('p', '', {className: 'doing'})
  )
  box
    .querySelector('ul')
    ?.append(
      ...p.findings.map(f =>
        el(
          'li',
          `${{critical: '아주 위험', high: '위험', medium: '주의', low: '참고'}[f.severity] || f.severity} · ${f.description} (${f.file}${f.line ? `:${f.line}` : ''})`
        )
      )
    )
  box.querySelector('.doing').setAttribute('role', 'status')
  box.hidden = false
  plugged.querySelector('.shelf').hidden = true
  plugged.scrollIntoView()
  const head = box.querySelector('h3')
  head.tabIndex = -1
  head.focus({preventScroll: true})
}
// 헤르메스 마켓. 칸을 열면 공식과 확인된 것이 저절로 보이고, 찾으면 찾은 것이 보인다. 목록을 받는 사이 다시 찾으면 나중
// 것만 그린다.
// plugSays: 목록의 글. 살펴보는 동안에는 두었다가 끝나면 적는다
export let found = null
let finding = 0
export let shelving = false
let owned = new Set()
let plugSays = ''
let plugOpening = false
const plugSay = text => {
  plugSays = text
  if (!plugOpening) plugCount.textContent = text
}
const lookOver = async want => {
  plugOpening = true
  plugCount.textContent = '받아서 살펴보는 중입니다.'
  plugCount.scrollIntoView({block: 'nearest'})
  await plug('', async () => openLook(await call('lookPlugin', want)))
  plugOpening = false
  plugSay(plugSays)
}
function drawFound() {
  plugged.querySelector('.found').replaceChildren(
    ...(found || []).map(p => {
      const row = el('button', '', {type: 'button', disabled: plugging, onclick: () => lookOver({name: p.name})})
      row.append(
        el('b', p.title || p.name),
        el('span', p.about),
        el(
          'small',
          [
            owned.has(p.name) && '설치됨',
            {official: '헤르메스 공식', verified: '확인된 만든이'}[p.tier],
            p.keyed && '키 필요',
            p.by && `만든이: ${p.by}`,
            p.version
          ]
            .filter(Boolean)
            .join(' · ')
        )
      )
      return row
    })
  )
}
export async function findPlugins(word) {
  const me = ++finding
  shelving = true
  plugSay(word ? '찾는 중입니다.' : '헤르메스 마켓의 목록을 받는 중입니다. 처음에는 조금 걸립니다.')
  try {
    const {count: all, list} = await agent.do('findPlugins', {word})
    if (me !== finding) return
    plugSay(
      !word
        ? `모두 ${all.toLocaleString()}개 가운데 헤르메스 공식과 확인된 만든이의 ${list.length}개입니다. 나머지는 찾으면 나옵니다.`
        : all > list.length
          ? `${all.toLocaleString()}개 가운데 가까운 ${list.length}개입니다.`
          : all
            ? `${all}개를 찾았습니다.`
            : `찾은 것이 없습니다. ${/[가-힣]/.test(word) ? '영어로' : '더 짧거나 다른 낱말로'} 찾아 보세요.`
    )
    found = list
    drawFound()
  } catch (error) {
    if (me === finding) plugSay(error.message)
  } finally {
    if (me === finding) shelving = false
  }
}
// 모습. 자리마다 그림을 고르고 이름을 붙인다. 목록의 머리에는 아테나의 것만 보인다.
export async function drawLooks(named) {
  const [list, team] = await Promise.all([call('faces'), call('agents')])
  const me = list.find(face => face.seat === 'athena')
  const redo = () => quiet(holdKind(drawLooks))
  ui.looks = me.poses
  ui.crew = list
  ui.agents = team
  ui.posed = ''
  // plain: 앱에 든 기본 캐릭터. 바탕이 비치고, 움직임을 끈 PC에서는 멈춘다
  document.body.classList.toggle('faced', Boolean(ui.looks?.rest))
  document.body.classList.toggle('plain', Boolean(ui.looks?.rest) && Boolean(me.pick))
  // 답마다 붙는 그림은 여기 한 곳에만 둔다. 답마다 그림을 통째로 넣으면 긴 대화에서 화면이 멈춘다.
  faces.replaceSync(
    list
      .filter(face => face.poses?.rest)
      .map(
        ({seat, poses: {rest}}) =>
          `.message > .look${seat === 'athena' ? '' : `.at-${seat}`} { --src: url(${JSON.stringify(rest.src)}); --n: ${Number(rest.n)}; }`
      )
      .join('\n')
  )
  draw()
  // 접었을 때는 좁아 따로 지은 이름만 보인다
  $('called').textContent = me.name || me.role
  $('called').classList.toggle('given', Boolean(me.name))
  if (named === true) return // 이름만 바꿨으면 줄은 그대로 둔다. 다음 단추로 간 초점이 남는다
  // 이름을 적는 중에는 다시 그리지 않고, 다 적고 나가면 그린다
  if ($('looks').contains(document.activeElement) && document.activeElement.tagName === 'INPUT')
    return document.activeElement.addEventListener('blur', redo, {once: true})
  $('looks')
    .querySelector('.list')
    .replaceChildren(
      ...[me].map(face => {
        const row = el('div')
        const frame = el('span', '', {className: 'frame'})
        const name = el('input', '', {value: face.name, maxLength: 12, placeholder: face.role})
        const label = el('label', '이름')
        const acts = el('div', '', {className: 'row'})
        if (face.poses) {
          const look = el('span')
          show(look, face.poses.rest)
          frame.append(look)
        }
        name.setAttribute('aria-label', `${face.role}의 이름`)
        name.onchange = () => quiet(call('nameFace', {seat: face.seat, name: name.value}).then(() => drawLooks(true)))
        label.prepend(el('b', face.role))
        label.append(name)
        const pick = el('button', '내 그림 고르기', {type: 'button'})
        pick.onclick = () => {
          pick.disabled = true
          pick.textContent = '그림을 나누는 중'
          quiet(call('drawFace', {seat: face.seat}).finally(redo))
        }
        acts.append(pick)
        if (!face.pick)
          acts.append(
            el('button', '그림 빼기', {
              type: 'button',
              onclick: () => quiet(call('clearFace', {seat: face.seat}).then(redo))
            })
          )
        row.append(frame, label, acts, drawKinds(face, redo))
        return row
      })
    )
}
// 말투와 태도(SOUL). 고쳐 쓰는 중이면 다시 열어도 덮지 않는다
let soulSeen
export async function drawSoul() {
  const box = $('soul')
  const now = await call('soul')
  const moved = soulSeen !== undefined && soulSeen !== now.text
  soulSeen = now.text
  // 저장하는 중에는 다시 열어도 잠가 둔다
  box.querySelector('.reset').disabled = (!now.mine && !touched.soul) || box.querySelector('textarea').readOnly
  if (touched.soul)
    return (
      moved &&
      notice(
        '말투가 바뀌었습니다. 설정에 쓰다 만 말투 글이 남아 있어, 그 글을 저장하면 방금 바뀐 것이 사라집니다.',
        true
      )
    )
  box.querySelector('textarea').value = now.text
  box.querySelector('.now').textContent = now.mine ? '선생님이 고친 글을 쓰고 있습니다.' : ''
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  plugged.querySelector('form').onsubmit = event => {
    event.preventDefault()
    const word = $('plugword').value.trim()
    if (/^\w+:\/\/|^git@|^[\w.-]+\/[\w./#-]+$/.test(word)) return lookOver({id: word})
    return findPlugins(word)
  }
  $('soul').querySelector('textarea').oninput = () => {
    touched.soul = true
    $('soul').querySelector('.reset').disabled = false
    $('soul').querySelector('.now').textContent = '아직 저장하지 않은 글입니다.'
    saveDrafts()
  }
  $('soul').querySelector('.go').onclick = event => {
    // 이름을 찾는 동안 글을 더 고치거나 되돌리면 늦게 끝난 저장이 그것을 덮는다. 끝날 때까지 칸과 단추를 잠근다
    const button = event.currentTarget
    const area = $('soul').querySelector('textarea')
    button.disabled = area.readOnly = $('soul').querySelector('.reset').disabled = true
    quiet(
      call('saveSoul', {text: area.value})
        .then(saved => {
          if (saved) {
            touched.soul = false
            saveDrafts()
            notice('저장했습니다. 하던 대화도 다음 말부터 이 말투로 합니다.', false)
          }
        })
        .finally(() => {
          button.disabled = area.readOnly = false
          return drawSoul()
        })
    )
  }
  $('soul').querySelector('.reset').onclick = () =>
    quiet(
      call('resetSoul').then(done => {
        if (!done) return
        touched.soul = false
        saveDrafts()
        notice('처음 글로 되돌렸습니다. 하던 대화도 다음 말부터 바뀝니다.')
        return drawSoul()
      })
    )
  $('gemini').onclick = () =>
    quiet(call('askGemini').then(() => notice('부탁할 글을 복사했습니다. Gemini에 붙여 넣어 주세요.')))
  quiet(drawLooks())
}

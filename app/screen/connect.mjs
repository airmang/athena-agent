// AI 연결과 다른 PC로 옮기기
import {ui} from './state.mjs'
import {$, el} from './dom.mjs'
import {other, nameOf, on, down, standIn, settled, MAIN, seatNotice, notice, call, quiet} from './base.mjs'
import {draw} from './draw.mjs'
import {standing} from './model.mjs'
import {leave, back} from './agents.mjs'
import {showForms} from './forms.mjs'
import {panes} from './keys.mjs'
import {drawUsage} from './settings.mjs'

// AI를 연결하는 첫 화면. joining이 비어 있으면 닫혀 있고, 아니면 look(화면 색 고르기), pick(AI 고르기), wait(로그인을 기다림), 또는 연결하지
// 못한 까닭이다.
const WHY = {
  late: '5분 동안 로그인이 끝나지 않았습니다. 다시 누르면 처음부터 다시 연결합니다.',
  busy: '다른 프로그램이 OpenAI 로그인을 기다리고 있습니다. 그 로그인을 끝내거나 닫고 다시 눌러 주세요.',
  failed: '로그인을 끝냈는지 확인하고 다시 눌러 주세요.',
  unsaved: '연결을 저장하지 못했습니다. 적은 내용을 확인하고 다시 해 주세요.'
}
// 헤르메스가 지원하는 나머지 AI. 명단과 이름, 모델은 헤르메스가 주는 그대로 보인다.
const KINDS = {login: '로그인', key: 'API 키', address: '주소'}
async function more() {
  const turn = ++ui.joins
  ui.joining = 'more'
  ui.tuning = false
  ui.keeping = false
  ui.others = null
  draw()
  const list = await call('others').catch(() => [])
  if (turn !== ui.joins) return
  ui.others = list || []
  draw()
}
// AI마다 처음 한 번, 자료가 그 AI로 간다는 것을 알리고 동의를 받는다. 동의하기 전에는 연결하지도 바꾸지도 않는다.
// 주소를 넣은 AI는 주소마다 다른 곳이다. 주소에 섞인 아이디, 암호, 키는 화면에도 설정에도 남기지 않는다.
const bareAddress = address => {
  try {
    const {protocol, host, pathname} = new URL(address.trim())
    return `${protocol}//${host}${pathname.replace(/\/+$/, '')}`
  } catch {
    return address.trim()
  }
}
export function consent(ai, address, go) {
  const place = bareAddress(address || ui.ais.find(a => a.id === ai)?.address || '')
  const custom = String(ai).startsWith('custom:')
  const to = place || ai
  if (ui.agreed.includes(to)) return go()
  // 주소를 함께 넣는 AI는 나중에 목록에서 바꿀 때 주소를 알 수 없어 이름도 함께 적는다
  ui.joins++
  ui.joinee = ai
  ui.consenting = {
    to: custom ? [to] : [...new Set([to, ai])],
    name: custom ? to : place ? `${nameOf(ai)} (${place})` : nameOf(ai),
    go
  }
  ui.joining = 'agree'
  draw()
}
// 고른 AI에 넣을 것을 묻는다. 키와 주소는 헤르메스에 넘기고 화면에 남기지 않는다.
function joinForm(row) {
  const form = el('form', '', {className: 'join'})
  const field = (name, label, props) => {
    const input = el('input', '', {name, autocomplete: 'off', spellcheck: false, ...props})
    const box = el('label', label)
    box.append(input)
    form.append(box)
    return input
  }
  if (!ui.tuning && row.ask)
    field('address', row.ask === 'need' ? '주소' : '주소 (비우면 아래 주소)', {
      placeholder: row.address || 'http://192.168.0.10:8000/v1',
      required: row.ask === 'need',
      value: ui.ais.find(a => a.id === row.id)?.address || ''
    })
  if (!ui.tuning && ['key', 'address'].includes(row.kind))
    field('key', row.ask ? 'API 키 (없으면 비워 두세요)' : 'API 키', {type: 'password', required: !row.ask})
  const model = field('model', '모델', {
    value: ui.ais.find(a => a.id === row.id)?.model || row.model || '',
    placeholder: row.model ? '' : '모델 이름을 적어 주세요',
    required: !row.model
  })
  const names = el('datalist', '', {id: 'models'})
  model.setAttribute('list', 'models')
  form.append(names)
  // 헤르메스가 아는 그 AI의 모델. 없으면 직접 적는다
  quiet(
    call('models', {ai: row.id}).then(list => names.replaceChildren(...list.map(value => el('option', '', {value}))))
  )
  form.append(el('button', ui.tuning ? '바꾸기' : '연결하기'))
  form.onsubmit = event => {
    event.preventDefault()
    const told = Object.fromEntries(new FormData(form))
    form.reset()
    // localhost:8000처럼 적어도 이어지게. 인터넷 주소는 https로 붙여 키와 글이 암호화되지 않은 채 나가지 않게 한다
    const place = told.address?.trim()
    if (place && !place.includes('://'))
      told.address = `${/^(localhost|[\d.]+|[^./:]+|\[.*\])([:/]|$)/.test(place) ? 'http' : 'https'}://${place}`
    if (!ui.tuning) return join(row.id, ui.keeping, told)
    quiet(
      call('setModel', {ai: row.id, model: told.model})
        .then(() => call('ais', {}))
        .then(
          next => {
            ui.ais = next
            ui.joining = ''
            draw()
          },
          error => notice(error.message, true)
        )
    )
  }
  return form
}
// 어느 회사로 가는지 함께 적는다
export const sender = a => (({chatgpt: 'OpenAI의 ', claude: 'Anthropic의 '})[a.id] || '') + a.name
// 사용량이 차면 이어서 할 AI. 이미 연결해 둔 것만 고르고, 그 AI가 처음이면 자료가 간다는 동의부터 받는다.
function drawBackup() {
  const box = $('backup')
  const set = ui.ais.find(a => a.backup)
  const able = ui.ais.filter(a => a.state === 'on' || a === set)
  box.parentElement.hidden = able.length < 2 && !set
  box.replaceChildren(
    el('option', '잇지 않고 기다리기', {value: ''}),
    ...able.map(a =>
      el(
        'option',
        a.state !== 'on' || down(a.id) ? `${a.name} (연결이 끊김)` : a.now ? `${a.name} (지금 쓰는 AI)` : a.name,
        {value: a.id}
      )
    )
  )
  box.value = set?.id || ''
  $('passing').textContent = box.parentElement.hidden
    ? '다시 생길 때까지 기다립니다. AI를 하나 더 연결하면 그 AI로 이어서 하게 정할 수 있습니다.'
    : !set
      ? '다시 생길 때까지 기다립니다. 일의 내용은 다른 AI로 가지 않습니다.'
      : set.now
        ? '지금 쓰는 AI와 같아 넘길 곳이 없습니다. 다른 AI로 일하다 사용량이 차면 이 AI로 이어서 합니다.'
        : `하던 일과 새로 맡기는 일, 예약한 일을 정해 두신 AI(${set.name})로 이어서 합니다. 그 일에서 나눈 대화와 자료를 받는 곳은 ${sender(set)}입니다. 보호를 켠 일은 똑같이 가려서, 끈 일은 그대로 보냅니다.`
}
// AI 쪽에서 받은 글. 대개 영어라 접어 두고, 물어볼 때 보여 줄 수 있게만 한다.
function rawBox(raw) {
  const box = el('details')
  box.append(el('summary', '자세히'), el('pre', raw, {className: 'said'}))
  return box
}
// 처음 켰을 때 고르는 화면 색 둘. 단추마다 그 테마의 색으로 작은 화면을 그려 보인다. 나머지 색은 설정에 있다
function looks() {
  const box = el('div', '', {className: 'looks'})
  for (const [theme, name] of [
    ['inkgold', '먹과 금'],
    ['blue', '청색']
  ]) {
    const card = el('button', '', {type: 'button'})
    Object.assign(card.dataset, {theme, mode: document.documentElement.dataset.mode})
    const sample = el('span', '', {className: 'sample', ariaHidden: 'true'})
    sample.append(el('i'), el('i'), el('i'), el('i'))
    card.append(sample, el('b', name))
    card.onclick = () => {
      document.documentElement.dataset.theme = theme
      ui.joining = on() ? '' : 'pick'
      draw()
      $('connect').querySelector('button')?.focus()
      quiet(call('setPrefs', {theme}).then(panes.font))
    }
    box.append(card)
  }
  return box
}
export function drawConnect() {
  document.body.classList.toggle('joining', Boolean(ui.joining))
  $('connect').hidden = !ui.joining
  if (!document.querySelector('dialog:modal')) seatNotice()
  const button = (label, onclick, className = '') => el('button', label, {type: 'button', onclick, className})
  const list = $('ais').querySelector('div')
  const seen = JSON.stringify(ui.ais.map(a => [a, down(a.id)]))
  // 일하는 동안 자주 다시 그려도 누르던 단추와 초점이 사라지지 않게, 바뀌었을 때만 새로 만든다.
  if (list.dataset.seen !== seen) {
    const at = [...list.children].indexOf(document.activeElement)
    list.dataset.seen = seen
    if ($('settings').open) quiet(drawUsage()) // AI를 바꾸거나 끊으면 앞 AI의 사용량을 치운다
    list.replaceChildren(
      ...ui.ais
        .map(a => {
          const ready = a.state === 'on' && !down(a.id)
          const row = button('', () =>
            ready
              ? settled(a) ||
                consent(a.id, null, () =>
                  quiet(
                    call('use', {ai: a.id})
                      .then(() => call('ais', {}))
                      .then(next => {
                        ui.ais = next
                        draw()
                      })
                  )
                )
              : join(a.id)
          )
          row.append(
            el('b', a.name),
            el(
              'small',
              !ready
                ? down(a.id)
                  ? '연결이 끊김, 누르면 다시 연결합니다'
                  : '연결하기'
                : a.now
                  ? standIn()
                    ? standing()
                    : '지금 이 AI로 일합니다'
                  : a === standIn()
                    ? '사용량이 찬 동안 이 AI로 일합니다'
                    : '연결됨, 누르면 이 AI로 바꿉니다',
              {className: down(a.id) ? 'fail' : ready && a.now ? 'now' : ''}
            )
          )
          if (a.state !== 'on') return row
          // 학교를 옮기거나 PC를 돌려줄 때 로그인을 뺀다.
          if (a.picked) row.querySelector('small').textContent += ` · ${a.model}`
          const cut = a.id === 'claude' ? 'Claude Code에서 로그아웃' : '연결 끊기'
          const off = button(
            cut,
            () => {
              off.disabled = true
              off.textContent = '끊는 중' // 헤르메스가 끊는 데 몇 초 걸린다
              quiet(
                call('disconnect', {ai: a.id})
                  .then(async done => {
                    if (!done) return
                    ui.ais = await call('ais', {})
                    if (!on()) {
                      leave()
                      ui.joining = 'pick'
                    }
                    draw()
                  })
                  .finally(() => {
                    off.disabled = false
                    off.textContent = cut
                  })
              )
            },
            'link'
          )
          // 모델은 헤르메스의 목록에서 고른 AI만 바꾼다.
          return [
            row,
            ...(a.picked
              ? [
                  button(
                    '모델 바꾸기',
                    () => {
                      ui.joins++
                      ui.tuning = true
                      ui.joinee = a.id
                      ui.others = [{...a, kind: ''}]
                      ui.joining = 'form'
                      draw()
                    },
                    'link'
                  )
                ]
              : []),
            off
          ]
        })
        .flat(),
      button('다른 AI 연결하기', () => quiet(more()))
    )
    list.children[at]?.focus()
    drawBackup()
  }
  if (!ui.joining) return
  const name = nameOf(ui.joinee)
  const claude = ui.joinee === 'claude'
  const row = other(ui.joinee)
  const [head, text, raw] =
    ui.joining === 'more'
      ? [
          '다른 AI를 연결합니다.',
          ui.others
            ? ui.others.length
              ? '아테나에 연결할 수 있는 AI입니다. 쓰는 곳을 고른 뒤 로그인하거나 API 키를 넣으면 됩니다. 개인정보 보호는 어느 AI를 쓰든 똑같이 이 PC에서 먼저 합니다.'
              : '목록을 불러오지 못했습니다. 조금 뒤 다시 해 주세요.'
            : '연결할 수 있는 AI를 찾는 중입니다.'
        ]
      : ui.joining === 'form'
        ? [
            ui.tuning ? `${name}의 모델을 바꿉니다.` : `${name}에 연결합니다.`,
            ui.tuning
              ? '아테나와 나누는 다음 말과 새로 맡기는 일부터 이 모델을 씁니다.'
              : {
                  login: '연결하기를 누르면 브라우저에 로그인 화면이 열립니다.',
                  key: '그 AI에서 받은 API 키를 넣어 주세요. 키는 이 PC에만 저장합니다. 쓴 만큼 그 AI에서 요금이 나올 수 있습니다.',
                  address:
                    '학교나 이 PC에서 돌아가는 AI처럼 주소를 아는 곳에 연결합니다. OpenAI와 같은 방식으로 답하는 주소여야 합니다.',
                  pc: '이 PC에 로그인해 둔 클라우드 계정으로 일합니다. 쓴 만큼 그 계정에 요금이 나옵니다.'
                }[row?.ask ? 'address' : row?.kind]
          ]
        : ui.joining === 'agree'
          ? [
              '맡긴 내용은 고른 AI로 보냅니다.',
              `보낼 곳은 ${ui.consenting.name}입니다. 선생님이 쓴 말과 넣은 자료 가운데 일에 필요한 내용을 보냅니다. 학생 이름, 연락처, 학번은 이 PC에서 먼저 가립니다. 자동으로 찾기 때문에 놓칠 수 있고, 개인정보 보호를 끈 일은 가리지 않고 보냅니다. 무엇을 보냈는지는 대화의 "보낸 내용 보기"에서 볼 수 있습니다. 넣은 내용을 AI 학습에 쓰지 않게 하는 설정은 그 AI의 계정에서 확인해 주세요.`
            ]
          : ui.joining === 'look'
            ? [
                '화면 색을 골라 주세요.',
                '모양은 같고 색만 다릅니다. 나중에 설정의 "화면 모양 · 일반"에서 바꿀 수 있고, 다른 색도 세 가지 더 있습니다.'
              ]
            : ui.joining === 'pick'
              ? [
                  '어느 AI로 일할까요?',
                  ui.works.some(w => w.messages.length)
                    ? '맡긴 일과 문서는 이 PC에 그대로 있습니다. AI를 연결하면 다시 보입니다. 비밀번호는 그 AI의 로그인 화면에만 넣으며 아테나는 보지 않습니다.'
                    : '아테나는 말로 시키면 학교 일을 해 주는 에이전트입니다. 쓰고 계신 AI를 하나 고르면 로그인까지 안내합니다. 비밀번호는 그 AI의 로그인 화면에만 넣으며 아테나는 보지 않습니다.'
                ]
              : ui.joining === 'missing'
                ? [
                    '먼저 Claude Code를 설치해 주세요.',
                    '아테나는 Claude Code를 켜서 Claude로 일하는데 이 PC에서 Claude Code를 찾지 못했습니다. Claude Code는 Anthropic이 만든 프로그램이고 무료 계정으로는 쓸 수 없습니다. 설치를 마치면 여기로 돌아와 다시 찾기를 눌러 주세요.'
                  ]
                : ui.joining === 'old'
                  ? [
                      'Claude Code를 업데이트해 주세요.',
                      '이 PC의 Claude Code가 오래된 버전이라 아테나와 함께 쓸 수 없습니다. 명령 프롬프트에서 claude update를 실행하고 끝나면 여기로 돌아와 다시 찾기를 눌러 주세요.'
                    ]
                  : ui.joining === 'wait' && claude
                    ? [
                        'Claude Code에서 로그인해 주세요.',
                        '아테나는 이 PC의 Claude Code를 켜서 Claude로 일합니다. Claude Code를 열면 브라우저에 로그인 화면이 나옵니다. 번호가 나오면 Claude Code 창에 붙여 넣어 주세요. 로그인을 마치면 이 화면이 저절로 바뀝니다.'
                      ]
                    : ui.joining === 'wait' && row && row.kind !== 'login'
                      ? [`${name}에 연결하는 중입니다.`, '']
                      : ui.joining === 'wait'
                        ? [
                            `브라우저에서 ${name} 로그인을 마쳐 주세요.`,
                            '로그인이 끝나면 이 화면이 저절로 대화로 바뀝니다. 브라우저를 닫았거나 로그인 화면이 보이지 않으면 다시 열어 주세요.'
                          ]
                        : [`${name}에 연결하지 못했습니다.`, ...(WHY[ui.joining] || ui.joining).split(/\n(.*)/s)]
  $('connect').querySelector('h1').textContent = head
  $('connect').querySelector('h1 + p').textContent = text
  const back = button(
    on() || ui.joining === 'more' ? '돌아가기' : '다른 AI 고르기',
    () => {
      if (ui.joining === 'wait') quiet(call('cancelConnect').then(panes.ais))
      ui.joins++
      ui.joining = on() ? '' : 'pick'
      draw()
    },
    'link'
  )
  const shown = $('connect').querySelector('div')
  const view =
    ui.joining === 'look'
      ? `look${document.documentElement.dataset.mode}` // 견본도 밝기를 따라간다
      : ui.joining === 'more'
        ? `more${ui.others?.length}`
        : ui.joining === 'form'
          ? `form${ui.joinee}${ui.tuning}`
          : ui.joining === 'agree'
            ? `agree${ui.consenting.to}`
            : raw
              ? `why${ui.joining}`
              : ''
  // 목록과 적는 칸, 펴 둔 까닭은 다시 그리지 않는다. 적던 것과 스크롤이 남는다
  if (view && shown.dataset.view === view) return
  shown.dataset.view = view
  if (ui.joining === 'look') return shown.replaceChildren(looks())
  // 목록이 길어 돌아가기는 위에 둔다
  if (ui.joining === 'more')
    return shown.replaceChildren(
      back,
      ...(ui.others && !ui.others.length ? [button('다시 불러오기', () => quiet(more()))] : []),
      ...(ui.others || []).map(o => {
        const line = el('button', '', {
          type: 'button',
          className: 'row',
          onclick: () => {
            ui.joins++
            ui.tuning = false
            ui.joinee = o.id
            ui.joining = 'form'
            draw()
          }
        })
        line.append(el('b', o.name), el('small', KINDS[o.kind]), el('span', '연결하기'))
        return line
      })
    )
  if (ui.joining === 'agree')
    return shown.replaceChildren(
      button('동의하고 연결', () => {
        const {to, go} = ui.consenting
        ui.consenting = null
        ui.agreed = [...new Set([...ui.agreed, ...to])]
        quiet(call('setPrefs', {agreed: ui.agreed}))
        ui.joining = on() ? '' : 'pick'
        go()
        draw()
      }),
      button(
        '취소',
        () => {
          ui.consenting = null
          ui.joins++
          ui.joining = on() ? '' : 'pick'
          draw()
        },
        'link'
      )
    )
  if (ui.joining === 'form')
    return shown.replaceChildren(
      ...(row ? [joinForm(row)] : []),
      ui.tuning ? back : button('다른 AI 고르기', () => quiet(more()), 'link')
    )
  $('connect')
    .querySelector('div')
    .replaceChildren(
      ...(ui.joining === 'pick'
        ? [
            ...ui.ais.map(a => {
              const row = el('button', '', {type: 'button', className: 'row', onclick: () => join(a.id)})
              row.append(el('b', a.name), el('span', '연결하기'))
              return row
            }),
            button('다른 AI 연결하기', () => quiet(more()), 'link'),
            ...(ui.works.some(w => w.id !== MAIN || w.messages.length)
              ? [button('아테나에 둔 것 모두 지우기', () => quiet(call('wipe')), 'link apart')]
              : [])
          ]
        : [
            ...(['missing', 'old'].includes(ui.joining)
              ? [
                  button(ui.joining === 'old' ? '업데이트 방법 보기' : '설치 방법 보기', () =>
                    quiet(call('claudeSetup'))
                  ),
                  button('다시 찾기', () => join(ui.joinee, ui.keeping))
                ]
              : [
                  ui.joining !== 'wait'
                    ? button('다시 연결하기', () =>
                        row ? (ui.joins++, (ui.joining = 'form'), draw()) : join(ui.joinee, ui.keeping)
                      )
                    : claude
                      ? button('Claude Code 열기', () => quiet(call('openClaude')))
                      : row && row.kind !== 'login'
                        ? ''
                        : button('로그인 화면 다시 열기', () => quiet(call('reopen')))
                ]),
            ...(ui.joining === 'wait' && row?.kind === 'login' ? [el('pre', '', {className: 'said'})] : []),
            back,
            ...(raw ? [rawBox(raw)] : [])
          ])
    )
}
// told: 헤르메스의 목록에서 고른 AI에 넣을 것(키, 주소, 모델). 끊긴 연결을 다시 이을 때는 목록부터 다시 연다.
export async function join(ai, keep = false, told = null, consented = false) {
  if (!told && !['chatgpt', 'claude'].includes(ai)) {
    await more()
    ui.keeping = keep
    if (other(ai)) {
      ui.joinee = ai
      ui.joining = 'form'
      draw()
    }
    return
  }
  if (!consented) return consent(ai, told?.address, () => join(ai, keep, told, true))
  const turn = ++ui.joins
  const inside = $('settings').open
  ui.joinee = ai
  ui.keeping = keep
  if (ai === 'claude') {
    const next = await call('ais', {}).catch(() => ui.ais)
    if (turn !== ui.joins || (inside && !$('settings').open)) return
    ui.ais = next
  }
  // 이미 로그인되어 있으면 안내 없이 바로 넘어간다
  if (told || ai === 'chatgpt' || down(ai) || ui.ais.find(a => a.id === ai).state === 'login') ui.joining = 'wait'
  draw()
  // 못 한 까닭은 이 화면에 적으므로 알림(call)으로 또 띄우지 않는다. 그만둔 연결의 실패도 알리지 않는다.
  // 로그인하는 동안 헤르메스가 적는 안내(옮겨 적을 번호 등)를 그대로 보인다.
  const hear =
    told &&
    setInterval(
      () =>
        quiet(
          call('said').then(said => {
            const box = $('connect').querySelector('.said')
            if (box && turn === ui.joins) box.textContent = said
          })
        ),
      1500
    )
  const kind = other(ai)?.kind
  const result = await agent
    .do('connect', {ai, keep, ...told})
    .catch(error => (told && error.message) || 'failed')
    .then(r => (r === 'failed' && told && kind !== 'login' ? 'unsaved' : r))
  const next = await call('ais', {}).catch(() => ui.ais)
  clearInterval(hear)
  ui.ais = next // 그만두기 직전에 연결이 끝났을 수도 있어 지금 쓰는 AI는 늘 맞춘다
  // 그새 그만두었거나 다시 눌렀으면 그대로 둔다
  if (turn === ui.joins && (!inside || $('settings').open)) ui.joining = result === 'done' ? '' : result
  draw()
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  // 동의하기 전에는 앞에 정한 것이 그대로 보인다
  $('backup').onchange = () => {
    const ai = $('backup').value
    const set = () => quiet(call('setBackup', {ai}))
    if (ai) {
      drawBackup()
      consent(ai, null, set)
    } else set()
  }
  $('shelf').onclick = () => quiet(showForms())
  for (const button of document.querySelectorAll('.back')) button.onclick = back
}

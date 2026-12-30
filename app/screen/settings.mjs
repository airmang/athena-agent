// 사용량, 설정 창, 의견 보내기, 바깥 서비스 연결
import {ui} from './state.mjs'
import {pasted, told as linkTold} from '../links.mjs'
import {$, el} from './dom.mjs'
import {when, notice, turnAway, call, quiet} from './base.mjs'
import {enter, back} from './agents.mjs'
import {touched, panes} from './keys.mjs'

// 지금 쓰는 AI의 남은 사용량. 설정의 AI를 열 때 한 번 묻고, 알 수 없으면 보이지 않는다.
const limitName = label =>
  /session/i.test(label)
    ? '단기 한도'
    : /^(current )?week(ly)?$/i.test(label)
      ? '주간 한도'
      : label.replace(/ week$/i, ' 주간 한도')
let asking = 0
export async function drawUsage() {
  const now = ui.ais.find(a => a.now && a.state === 'on')
  const box = $('usage')
  const turn = ++asking
  box.hidden = true
  const list = now ? await agent.do('usage', {ai: now.id}).catch(() => []) : []
  if (turn !== asking || !list.length) return
  box.replaceChildren(
    el('h3', `${now.name} 남은 사용량`),
    ...list.map(w => {
      const row = el('p')
      row.append(
        `${limitName(w.label)} `,
        el('b', `${Math.max(0, Math.round(100 - w.used))}% 남음`),
        w.reset ? `, ${when(w.reset)}에 다시 채워집니다` : ''
      )
      return row
    }),
    el('small', `${when(new Date())}에 확인했습니다.`)
  )
  box.hidden = false
}
// 갈래 하나에 칸이 여럿 든다(data-pane에 칸 이름을 띄어 적는다). 칸 이름으로 열면 그 갈래를 열고 그 칸으로 내린다.
export function showPane(name) {
  const tabs = [...document.querySelectorAll('[data-pane]')]
  const tab = tabs.find(button => button.dataset.pane.split(' ').includes(name))
  const group = tab.dataset.pane.split(' ')
  for (const button of tabs) {
    button.setAttribute('aria-current', button === tab)
    for (const id of button.dataset.pane.split(' ')) $(id).hidden = button !== tab || (id === 'beta' && !ui.testing)
  }
  if (name === group[0]) $(name).parentElement.scrollTop = 0
  else $(name).scrollIntoView()
  for (const id of group) if (touched[id] === 'copied') touched[id] = false
  // 쓰다 만 암호를 남기지 않는다
  if (!group.includes('move')) for (const form of $('move').querySelectorAll('form')) form.reset()
  for (const fill of new Set(group.map(id => panes[id]))) quiet(fill())
}
// 의견과 오류 기록. 누른 때 두 칸에 보이던 글만 나간다. 그사이 더 쓴 글이 없을 때만 다음에 열 때 새로 읽는다
const told = () =>
  [...$('trouble').querySelectorAll('textarea')]
    .map(t => t.value.trim())
    .filter(Boolean)
    .join('\n\n')
// 학교 안 AI 서버. 정하면 이름과 연락처를 한 번 더 찾는다.
export async function drawCampus() {
  const now = await call('campus')
  $('campus').textContent = now.url ? '지금 쓰고 있습니다.' : '지금은 쓰지 않습니다.'
  return now
}
async function keepCampus(next) {
  const fields = [...$('server').querySelector('form').elements]
  const use = $('server').querySelector('.row button')
  const label = use.textContent
  const lock = on => {
    for (const field of fields) field.disabled = on
  }
  lock(true)
  use.textContent = '확인하는 중'
  try {
    await call('setCampus', next)
    touched.server = false
    notice(next.url ? '학교 AI를 씁니다.' : '학교 AI를 쓰지 않습니다.')
    await panes.server()
  } finally {
    lock(false)
    use.textContent = label
  }
}
// 바깥 서비스 연결. 하나를 바꾸는 동안(엔진을 껐다 켠다) 다른 단추는 잠근다.
let links = []
let choosing = '' // linking: 지금 하는 일의 안내, choosing: 도구를 고르느라 펼친 연결의 이름
let linkAt = null // 자판으로 누른 단추. 하는 동안 꺼지고 새로 그려지므로 켜지면 그 자리로 돌려준다
export async function drawLinks() {
  links = await call('links')
  showLinks()
}
export function showLinks() {
  const seat = document.activeElement.closest('#links .list > div')
  const was = seat && document.activeElement.matches(':focus-visible') && document.activeElement.closest('.row')
  if (was) linkAt = {name: seat.firstChild.textContent, kind: document.activeElement.dataset.kind}
  else if (document.activeElement !== document.body) linkAt = null
  const box = $('links')
  const doing = (kind, label, name, job, props) => {
    const button = el('button', label, {
      type: 'button',
      ariaLabel: `${name} ${label}`,
      disabled: Boolean(ui.linking),
      onclick: job,
      ...props
    })
    button.dataset.kind = kind
    return button
  }
  box.querySelector('.list').replaceChildren(
    ...links.map(link => {
      const row = el('div')
      const buttons = el('div', '', {className: 'row'})
      const name = link.name
      const half = link.login === 'oauth' && !link.signed
      buttons.append(
        ...(half
          ? []
          : [
              doing('turn', link.on ? '끄기' : '켜기', name, () =>
                linkDo(
                  'turnLink',
                  {name, on: !link.on},
                  `${name} 연결을 ${link.on ? '끄는' : '켜는'} 중입니다.`,
                  `${name} 연결을 ${link.on ? '껐습니다.' : '켰습니다. 하던 대화는 다음 말부터 이 서비스를 씁니다.'}`
                )
              ),
              doing('test', '시험하기', name, () =>
                linkDo('testLink', {name}, `${name}에 연결되는지 보는 중입니다.`, `${name}에 잘 연결됩니다.`)
              )
            ]),
        ...(link.login === 'oauth'
          ? [
              doing('sign', half ? '로그인' : '다시 로그인', name, () =>
                linkDo('signLink', {name}, SIGN, `${name}에 로그인했습니다.`, true)
              )
            ]
          : []),
        ...(link.tools?.length
          ? [
              doing(
                'tools',
                '도구 고르기',
                name,
                () => {
                  choosing = choosing === name ? '' : name
                  showLinks()
                },
                {ariaExpanded: String(choosing === name)}
              )
            ]
          : []),
        doing('drop', '지우기', name, () =>
          linkDo('dropLink', {name}, `${name} 연결을 지우는 중입니다.`, `${name} 연결을 지웠습니다.`)
        )
      )
      row.append(el('b', name), el('small', linkTold(link)), buttons)
      if (choosing === name) {
        const form = el('form', '', {className: 'tools'})
        const save = doing('tools', '고른 도구만 쓰기', name, null, {type: 'submit'})
        const line = el('div', '', {className: 'row'})
        line.append(save)
        form.append(
          ...link.tools.map(tool => {
            const label = el('label', '', {className: 'opt'})
            const text = el('span', tool.name)
            text.append(el('small', tool.about, {title: tool.about}))
            label.append(
              el('input', '', {type: 'checkbox', value: tool.name, checked: !link.use || link.use.includes(tool.name)}),
              text
            )
            return label
          }),
          line
        )
        form.onsubmit = event => {
          event.preventDefault()
          linkDo(
            'pickLink',
            {name, use: [...form.querySelectorAll(':checked')].map(c => c.value)},
            `${name}에서 쓸 도구를 바꾸는 중입니다.`,
            '고른 도구만 씁니다. 하던 대화는 다음 말부터 바뀝니다.'
          ).then(done => {
            if (done) {
              choosing = ''
              showLinks()
            }
          })
        }
        row.append(form)
      }
      return row
    })
  )
  if (linkAt && !ui.linking) {
    const row = [...box.querySelectorAll('.list > div')].find(row => row.firstChild.textContent === linkAt.name)
    const again = row && [...row.querySelectorAll('.row button')].find(button => button.dataset.kind === linkAt.kind)
    if (document.activeElement === document.body) (again || box.querySelector('h2')).focus({focusVisible: true})
    linkAt = null
  }
  box.querySelector('.now').textContent = ui.linking
  for (const button of box.querySelectorAll('form:not(.tools) button')) button.disabled = Boolean(ui.linking)
}
export const SIGN = '브라우저가 열리면 로그인하고 허락해 주세요. 끝나면 여기에 알려 드립니다. 5분이 지나면 그만둡니다.'
// 지금 하는 일의 안내와 로그인을 그만두는 단추. 아래의 칸에서 눌렀으면 위에 있어 보이지 않으므로 그리로 올린다
export const showSigning = on => {
  const row = $('links').querySelector('.signing')
  row.hidden = !on
  row.previousElementSibling.scrollIntoView({block: 'nearest'})
}
// 연결에 하는 일 하나. 끝나면 목록을 새로 읽는다. 하기로 했고 잘됐으면 true
async function linkDo(command, args, now, done, sign) {
  ui.linking = now
  showLinks()
  showSigning(sign)
  try {
    const out = await call(command, args)
    if (out === false) return false
    if (out === 'late' || out === 'failed') {
      notice(
        `${out === 'late' ? '5분이 지나 로그인을 그만두었습니다.' : '로그인을 마치지 않았습니다.'} 연결은 꺼 둔 채로 남겨 두었습니다. 다시 하려면 목록에서 "로그인"을 눌러 주세요.`,
        true
      )
      return true
    }
    notice(done)
    return true
  } catch {
    return false
  } finally {
    ui.linking = ''
    $('links').querySelector('.signing').hidden = true
    await quiet(drawLinks())
    showLinks()
  }
}
// 다른 PC로 옮기기. 암호는 칸에만 있다가 끝나면 지운다.
export const [moveOut, moveIn] = $('move').querySelectorAll('form')

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  for (const button of document.querySelectorAll('[data-pane]'))
    button.onclick = () => {
      turnAway()
      showPane(button.dataset.pane.split(' ')[0])
    }
  // 설정을 닫을 때도 쓰다 만 암호와 키를 남기지 않는다
  $('settings').onclose = () => {
    for (const form of $('move').querySelectorAll('form')) form.reset()
    $('link-key').value = $('link-env').value = ''
  }
  $('prefs').onclick = ({detail}) => {
    if (detail > 1) return
    if ($('settings').open) return back()
    ui.wanted = 'settings'
    enter($('settings'))
    showPane('ais')
  }
  $('tools').querySelector('pre + button').onclick = () =>
    quiet(
      panes
        .tools()
        .then(() => call('copy', {text: $('tools').querySelector('pre').textContent}))
        .then(() => notice('복사했습니다.'))
    )
  quiet(
    call('notices').then(have => {
      $('notices').hidden = !have
    })
  )
  // 새 버전이 나오면 왼쪽 메뉴 줄의 "더 보기" 위에 "업데이트"가 보인다. 스토어에서 받은 앱에만 있다
  const openStore = why =>
    call('openStore').then(opened => {
      if (opened)
        notice(
          `${why}스토어를 열었습니다. 거기에 "업데이트"가 보이면 누르세요. 업데이트하는 동안 아테나가 꺼지니 끝나면 다시 켜 주세요.`
        )
    })
  const look = now =>
    call('update', {now}).then(got => {
      $('updates').hidden = !got?.store
      if (!got?.failed) $('update').hidden = !got?.fresh
      return got
    })
  $('update').onclick = () => quiet(openStore(''))
  $('updates').firstElementChild.onclick = ({currentTarget: button}) => {
    button.disabled = true
    quiet(
      look(true)
        .then(({fresh, failed}) => {
          if (fresh) return openStore('새 버전이 나왔습니다. ')
          if (failed) return openStore('새 버전이 있는지 알아보지 못했습니다. ')
          notice('이미 가장 새 버전입니다.')
        })
        .finally(() => {
          button.disabled = false
        })
    )
  }
  // 아테나는 며칠씩 켜 두므로 켠 뒤에도 이따금 묻는다
  quiet(look(false))
  setInterval(() => quiet(look(false)), 3600_000)
  for (const button of $('about').querySelectorAll('[data-notice]'))
    button.onclick = () => quiet(call('notices', {open: button.dataset.notice}))
  $('tools').ontoggle = () => {
    if ($('tools').open) quiet(panes.tools())
  }
  $('tools').querySelector('.folder').onclick = () => quiet(call('openShared'))
  for (const [button, open, done] of [
    ['.copy', false, '복사했습니다.'],
    ['.go', true, '복사했습니다. 열린 창에 붙여 넣고 보내 주세요.']
  ])
    $('trouble').querySelector(button).onclick = () => {
      const text = told()
      if (!text) return notice('보낼 글이 없습니다.')
      quiet(
        call('tell', {text, open}).then(sent => {
          if (!sent) return
          if (touched.trouble && told() === text) touched.trouble = 'copied'
          notice(done)
        })
      )
    }
  for (const name of ['server', 'trouble'])
    $(name).oninput = () => {
      touched[name] = true
    }
  $('url').onchange = () => {
    $('pass').value = ''
  } // 앞 주소의 키가 다른 서버로 가지 않게 한다
  $('server').querySelector('form').onsubmit = event => {
    event.preventDefault()
    const url = $('url').value.trim()
    if (!url) return notice('학교 AI 서버의 주소를 적어 주세요. 쓰지 않으려면 "쓰지 않기"를 누르세요.')
    quiet(keepCampus({url, key: $('pass').value, model: $('model').value}))
  }
  $('server').querySelector('form button[type=button]').onclick = () => quiet(keepCampus({url: '', key: '', model: ''}))
  {
    const box = $('links')
    const form = box.querySelector('form')
    const {name, kind, address, login, key, line, env} = form.elements
    const [again, stop] = box.querySelectorAll('.signing button')
    again.onclick = () => quiet(call('reopen'))
    stop.onclick = () => quiet(call('cancelConnect'))
    const fit = () => {
      for (const way of ['address', 'program']) form.querySelector(`.${way}`).hidden = kind.value !== way
      form.querySelector('.header').hidden = login.value !== 'header'
    }
    kind.onchange = login.onchange = fit
    form.onreset = () => setTimeout(fit)
    // 손으로 고치는 동안에는 말하지 않고, 붙여 넣거나 칸을 떠났는데도 읽지 못하면 알린다
    $('link-paste').oninput = $('link-paste').onchange = event => {
      const got = pasted($('link-paste').value)
      if (!got) {
        if ($('link-paste').value.trim() && (event.type === 'change' || event.inputType === 'insertFromPaste'))
          notice(
            '붙여 넣은 글에서 연결 설정을 찾지 못했습니다. 서비스가 준 설정 글을 처음부터 끝까지 다시 붙여 넣거나, 아래 칸에 주소나 명령을 직접 적어 주세요.',
            true
          )
        return
      }
      for (const [field, value] of Object.entries({name, kind, address, login, key, line, env}))
        value.value = got[field]
      $('link-paste').value = ''
      fit() // 붙인 글에 키가 있을 수 있어 바로 비운다
      notice(
        [
          '칸을 채웠습니다. 확인하고 "확인하고 연결하기"를 눌러 주세요.',
          got.named && `이름에는 영문자와 숫자만 쓸 수 있어 바꿔 적었습니다(${got.name}). 다시 고치셔도 됩니다.`,
          got.more &&
            `여러 서비스가 들어 있어 첫째 것만 채웠습니다. 나머지 ${got.more}개는 하나씩 따로 붙여 넣어 주세요.`,
          got.lost &&
            '아테나가 쓸 수 없는 머리글 설정이 있어 뺐습니다. 연결되지 않으면 서비스에 키 하나로 연결하는 방법이 있는지 확인해 주세요.'
        ]
          .filter(Boolean)
          .join(' '),
        true
      )
    }
    form.onsubmit = event => {
      event.preventDefault()
      const args = Object.fromEntries(new FormData(form))
      const sign = args.kind === 'address' && args.login === 'oauth'
      linkDo(
        'addLink',
        args,
        sign
          ? SIGN
          : args.kind === 'program'
            ? '연결하는 중입니다. 처음에는 필요한 것을 받느라 1~2분 걸릴 수 있습니다.'
            : '연결하는 중입니다. 잘 되는지 시험까지 해 봅니다.',
        '연결했습니다. 하던 대화는 다음 말부터 이 서비스를 씁니다.',
        sign
      ).then(done => {
        if (done) form.reset()
      })
    }
  }
}

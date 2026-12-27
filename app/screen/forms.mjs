// 학교 양식과 서식, 마켓
import {ui} from './state.mjs'
import {HUES, MANY, cover, sift} from '../stall.mjs'
import {$, el} from './dom.mjs'
import {notice, turnAway, call, quiet} from './base.mjs'
import {jot} from './verify.mjs'
import {flip, fitFrame} from './document.mjs'
import {shownName, drawShelf} from './compare.mjs'
import {review} from './review.mjs'
import {roomRow, fill, leave, enter, back} from './agents.mjs'

// 오른쪽에 보이는 양식, 학교 양식 화면의 세 자리(양식과 자료, 내 서식, 서식 마켓) 가운데 연 곳
let looking = null
let wing = 'forms'
export async function showForms(again) {
  if (!again) {
    ui.wanted = 'forms'
    wing = 'forms'
  }
  const box = $('forms')
  if (again && !box.open) return
  for (const tab of box.querySelectorAll('[data-wing]')) tab.setAttribute('aria-current', tab.dataset.wing === wing)
  box.querySelector('.stand').hidden = wing === 'forms'
  box.querySelector('section').hidden = wing !== 'forms'
  if (wing !== 'forms') {
    box.querySelector('header').hidden = box.querySelector('iframe').hidden = true
    return showStand()
  }
  quiet(drawShelf(true)) // 양식을 넣고 뺐으면 입력칸의 수도 맞춘다
  const all = await call('forms')
  const list = all.filter(f => !f.pending)
  const [head, drop] = box.querySelector('header').children
  if ((again && !box.open) || wing !== 'forms') return
  // 양식과 공통 자료는 이름이 같을 수 있다
  const key = f => (f.shared ? '공통 자료/' : '') + f.name
  const seen = list.find(f => key(f) === looking)
  if (!seen) {
    looking = null
    box.querySelector('iframe').hidden = true
  }
  const row = form => {
    const name = roomRow(shownName(form.name), '', key(form) === looking, () => quiet(lookAt(form.name, form.shared)))
    if (form.sensitive) name.append(el('small', '상담, 학교폭력, 건강처럼 민감한 내용이 있습니다.'))
    if (form.found.length)
      name.append(
        el(
          'small',
          `이름이나 연락처로 보이는 말이 있습니다: ${form.found.slice(0, 3).join(', ')}${form.found.length > 3 ? ' 등' : ''}. ${$('protect').checked ? '보낼 때 가려 보냅니다.' : '개인정보 보호를 끈 일에는 그대로 보냅니다.'}`
        )
      )
    if (form.unchecked) name.append(el('small', '학교 AI로 전부 확인하지 못했습니다. 다시 넣으면 다시 확인합니다.'))
    return name
  }
  const forms = list.filter(f => !f.shared)
  const shared = list.filter(f => f.shared)
  const pending = all
    .filter(f => f.pending)
    .map(({name, kit}) => {
      const row = el('div', '', {className: 'row'})
      row.append(
        roomRow(name, '눌러서 양식과 설정 확인하기', false, async () => {
          const seen = await review({kit}, {keep: `“${name}” 양식을 학교 양식`})
          if (seen)
            quiet(
              call('addKit', {kit, hide: seen.hide, seal: seen.seal})
                .then(() => lookAt(name))
                .finally(() => showForms(true))
            )
        }),
        el('button', '빼기', {
          type: 'button',
          ariaLabel: name + ' 등록 취소',
          onclick: () => quiet(call('dropForm', {name, pending: true}).finally(() => showForms(true)))
        })
      )
      return row
    })
  fill(
    box.querySelector('.list'),
    all.length
      ? [
          ...(pending.length ? [el('h2', '넣기 전 확인'), ...pending] : []),
          ...(forms.length ? [el('h2', '넣어 둔 양식')] : []),
          ...forms.map(row),
          ...(shared.length ? [el('h2', '공통 자료'), ...shared.map(row)] : [])
        ]
      : [el('p', '아직 넣은 양식이 없습니다. 맞는 양식이 없는 문서는 “내 서식”에서 고른 모양으로 만듭니다.')]
  )
  // 제목에 보이는 것만 뺀다
  box.querySelector('header').hidden = !seen
  head.textContent = seen ? shownName(seen.name) : ''
  drop.disabled = false
  drop.onclick = () => {
    drop.disabled = true
    quiet(call('dropForm', {name: seen.name, shared: seen.shared}).finally(() => showForms(true)))
  }
  enter(box)
  if (!looking && list.length) quiet(lookAt(list[0].name, list[0].shared))
}
export const openWing = (to, one = null) => {
  // 늦게 열린 양식이 다른 자리에 나타나지 않게 하고, 돌아오면 첫 양식부터 다시 연다
  if (to !== 'forms') {
    looking = null
    $('forms').querySelector('iframe').onload = null
  }
  wing = to
  Object.assign(rack, {one, hue: '', say: '', top: 0, stall: null, adding: false, sharing: false, was: null})
  quiet(showForms(true))
}

// 맞는 학교 양식이 없는 문서(일지, 기준표, 명단, 안내문)의 모양을 견본 그림으로 고른다. 내 서식과 마켓이 같은 짜임이다.
// one: 크게 보는 서식의 번호. kind: 견본 문서의 종류. top: 목록으로 돌아올 자리(null이면 보던 자리). aim: 다시 그린 뒤
// 키보드 초점을 둘 것(data-key). by: 마켓에 올린 사람으로 적은 이름. stall: 받아 온 마켓의 목록이나 못 받은
// 까닭(closed면 마켓을 아직 열지 않았다). was: 방금 바꾸기 전에 쓰던 서식.
const rack = {
  one: null,
  kind: 'notice',
  hue: '',
  say: '',
  top: 0,
  aim: '',
  by: '',
  stall: null,
  adding: false,
  sharing: false,
  was: null
}
async function showStand() {
  const box = $('forms').querySelector('.stand')
  const here = wing
  const shop = here === 'market'
  if (shop && !rack.stall) {
    drawStand(box, [standNote(MARKET), el('p', '마켓을 불러오는 중입니다.', {className: 'lead'})])
    const got = await call('market').catch(error => error)
    if (wing !== here || !$('forms').open) return
    rack.stall = got
  }
  const {list: mine, now, kinds, whys} = await call('papers')
  rack.whys = whys
  if (wing !== here || !$('forms').open) return
  if (shop && rack.stall.closed)
    return drawStand(box, [
      standNote(MARKET),
      emptyStand(
        '서식 마켓을 준비하고 있습니다',
        '마켓이 열리면 여기에 다른 선생님의 서식이 보입니다. 내 서식은 지금 만들어 쓸 수 있습니다.',
        ['다시 불러오기', () => openWing('market')],
        ['내 서식 보기', () => openWing('mine')]
      )
    ])
  if (shop && !Array.isArray(rack.stall))
    return drawStand(box, [
      standNote(MARKET),
      emptyStand(
        '마켓을 불러오지 못했습니다',
        '인터넷이 되는지 보고 다시 해 주세요. 받아 둔 서식은 그대로 쓸 수 있습니다.',
        ['다시 불러오기', () => openWing('market')],
        ['내 서식 보기', () => openWing('mine')]
      )
    ])
  const papers = shop
    ? rack.stall.map(p => ({...p, own: mine.find(own => own.key === String(p.id))}))
    : [...mine].sort((a, b) => (b.id === now) - (a.id === now)).map(p => ({...p, own: p}))
  if (shop && !papers.length)
    return drawStand(box, [
      standNote(MARKET),
      emptyStand('아직 올라온 서식이 없습니다', '만들어 쓰는 서식이 있으면 처음으로 나눠 주세요.', [
        '내 서식에서 고르기',
        () => openWing('mine')
      ])
    ])
  // 거른 목록에서 열었으면 이전과 다음도 거른 것 안에서 넘긴다
  const found = sifted(papers)
  const list = found.some(p => p.id === rack.one) ? found : papers
  const at = list.findIndex(p => p.id === rack.one)
  if (at >= 0) onePaper(box, list, at, now, kinds, shop)
  else {
    rack.one = null
    allPapers(box, papers, now, kinds, shop)
  }
}
const MARKET = '다른 선생님이 나눈 문서 모양입니다. 제목, 색, 글꼴, 표 선만 받고, 견본의 글은 보기입니다.'
const sifted = papers => (papers.length >= MANY ? sift(papers, rack) : papers)
const standNote = text => el('p', text, {className: 'lead'})
const link = (label, onclick) => el('button', label, {type: 'button', className: 'link', onclick})
const emptyStand = (title, text, ...acts) => {
  const box = el('div', '', {className: 'empty'})
  box.append(el('h2', title), el('p', text), ...acts.map(([label, act]) => link(label, act)))
  return box
}
// 다시 그려도 키보드 초점은 정해 둔 곳(rack.aim)이나 누른 것에 남긴다. 없어졌으면 이 자리의 이름에 둔다.
function drawStand(box, parts) {
  const at = document.activeElement
  const held = at === document.body || box.contains(at)
  const key = rack.aim || (box.contains(at) && at.dataset.key)
  rack.aim = ''
  box.replaceChildren(...parts)
  enter($('forms'))
  if (held)
    (
      (key && box.querySelector(`[data-key="${CSS.escape(key)}"]`)) ||
      $('forms').querySelector('[data-wing][aria-current=true]')
    ).focus({preventScroll: true})
}
// 견본 하나의 틀. 화면에 들어올 때 채운다.
function shotOf(paper, kind, shop) {
  const shot = el('span', '', {className: 'shot'})
  shot.ask = {kind, ...(shop ? {look: paper.look} : {id: paper.id})}
  return shot
}
let printing = false
// 견본의 한 쪽은 210mm(794px)다
const wantShots = new Set()
const sizing = new ResizeObserver(list => {
  for (const {
    target,
    contentRect: {width}
  } of list)
    target.style.setProperty('--fit', width / 794)
})
const seeing = new IntersectionObserver(
  list => {
    for (const {target, isIntersecting} of list)
      if (isIntersecting) wantShots.add(target)
      else wantShots.delete(target)
    quiet(printShots())
  },
  {rootMargin: '300px'}
)
// 만드는 데 시간이 걸려(처음 한 번, 여섯에 3초쯤) 보이는 것부터 여섯씩 한꺼번에 만든다.
async function printShots() {
  if (printing) return
  printing = true
  try {
    for (;;) {
      for (const shot of wantShots) if (!shot.isConnected) wantShots.delete(shot)
      const [first] = wantShots
      if (!first) break
      const {kind} = first.ask
      const some = [...wantShots].filter(shot => shot.ask.kind === kind).slice(0, 6)
      for (const shot of some) {
        wantShots.delete(shot)
        seeing.unobserve(shot)
      }
      let pages
      try {
        pages = await call('viewPapers', {kind, list: some.map(({ask: {id, look}}) => ({id, look}))})
      } catch {
        return stopShots()
      }
      some.forEach((shot, n) =>
        shot.replaceChildren(
          el('iframe', '', {
            sandbox: '',
            title: '',
            tabIndex: -1,
            ariaHidden: 'true',
            inert: true,
            srcdoc: cover(pages[n])
          })
        )
      )
    }
  } finally {
    printing = false
  }
}
// 한 번 못 만들면 나머지도 그렇기 쉬워 멈추고, 다시 해 볼 곳을 하나 둔다.
function stopShots() {
  wantShots.clear()
  seeing.disconnect()
  const told = el('p', '견본을 만들지 못했습니다. ', {className: 'lead'})
  told.append(link('다시 만들기', () => quiet(showStand())))
  $('forms').querySelector('.stand .top')?.after(told)
}
const watchShots = box => {
  for (const shot of box.querySelectorAll('.shot')) {
    seeing.observe(shot)
    sizing.observe(shot)
  }
}
const kindRow = kinds => {
  const row = el('div', '', {className: 'kinds', role: 'group', ariaLabel: '견본 문서'})
  row.append(
    el('span', '견본 문서'),
    ...Object.entries(kinds).map(([id, name]) =>
      el('button', name, {
        type: 'button',
        ariaPressed: String(id === rack.kind),
        onclick: () => {
          rack.kind = id
          quiet(showStand())
        }
      })
    )
  )
  row.querySelectorAll('button').forEach((b, n) => {
    b.dataset.key = 'kind' + n
  })
  return row
}
function allPapers(box, papers, now, kinds, shop) {
  const bar = el('div', '', {className: 'bar'})
  const grid = el('div', '', {className: 'grid'})
  const top = el('div', '', {className: 'top'})
  const many = papers.length >= MANY
  let right = ''
  const draw = () => {
    const found = sifted(papers)
    grid.replaceChildren(
      ...found.map(p => {
        const card = el('button', '', {
          type: 'button',
          onclick: () => {
            rack.top = box.scrollTop
            rack.one = p.id
            rack.aim = 'name'
            quiet(
              showStand().then(() => {
                box.scrollTop = 0
              })
            )
          }
        })
        const used = p.own?.id === now
        card.dataset.key = 'paper' + p.id
        card.classList.toggle('now', used)
        card.append(
          shotOf(p, rack.kind, shop),
          el('b', p.name),
          el(
            'small',
            [
              used ? '지금 쓰는 서식' : shop && p.own ? '받은 서식' : '',
              shop ? p.by && `${p.by} 올림` : !used && p.about
            ]
              .filter(Boolean)
              .join('. ')
          )
        )
        return card
      }),
      ...(found.length
        ? []
        : [
            emptyStand('맞는 서식이 없습니다', '다른 말이나 색으로 찾아보세요.', [
              '모두 보기',
              () => {
                rack.hue = rack.say = ''
                quiet(showStand())
              }
            ])
          ])
    )
    watchShots(grid)
  }
  bar.append(kindRow(kinds))
  if (many) {
    const hues = el('div', '', {className: 'hues', role: 'group', ariaLabel: '제목 색'})
    const find = el('input', '', {
      type: 'search',
      value: rack.say,
      placeholder: '이름, 색, 글꼴로 찾기',
      ariaLabel: '서식 찾기',
      oninput: () => {
        rack.say = find.value
        draw()
      }
    })
    find.dataset.key = 'find'
    const hue = (name, label) => {
      const b = el('button', name ? '' : '모든 색', {
        type: 'button',
        title: label,
        ariaLabel: label,
        ariaPressed: String(rack.hue === name),
        onclick: () => {
          rack.hue = name
          quiet(showStand())
        }
      })
      b.dataset.key = 'hue' + name
      if (name) b.style.setProperty('--hue', HUES[name])
      return b
    }
    hues.append(hue('', '모든 색'), ...Object.keys(HUES).map(name => hue(name, name)))
    bar.append(hues)
    right = find
  }
  const tools = el('span')
  tools.append(right, ...(shop ? [] : [addPaper()]))
  top.append(standNote(shop ? MARKET : '맞는 학교 양식이 없을 때 새 문서를 여기서 고른 모양으로 만듭니다.'), tools)
  const to = rack.top ?? box.scrollTop
  rack.top = null
  draw()
  drawStand(box, [top, bar, grid])
  box.scrollTop = to
}
// 서식을 늘리는 세 가지 길
function addPaper() {
  const box = el('div', '', {className: 'add'})
  const menu = el('div', '', {hidden: !rack.adding})
  const open = el('button', '서식 더하기', {
    type: 'button',
    ariaExpanded: String(rack.adding),
    onclick: () => {
      rack.adding = !rack.adding
      menu.hidden = !rack.adding
      open.ariaExpanded = String(rack.adding)
    }
  })
  open.dataset.key = 'add'
  const way = (label, text, act) => {
    const b = el('button', '', {
      type: 'button',
      onclick: () => {
        rack.adding = false
        act(b)
      }
    })
    b.append(el('b', label), el('small', text))
    return b
  }
  menu.append(
    way('말로 만들기', '바라는 모양을 적으면 아테나가 만듭니다.', () => {
      leave()
      $('new').onclick()
      jot('우리 학교 문서에 쓸 서식을 새로 만들어 줘. 바라는 모양은 ')
    }),
    way('쓰던 문서나 서식 파일 넣기', '한글 문서에서는 색, 글꼴, 표 선만 본뜹니다. 글은 가져오지 않습니다.', b => {
      b.disabled = true
      quiet(
        call('takePaper')
          .then(got => {
            if (!got) return
            notice([`“${got.name}” 서식을 넣어 두었습니다.`, ...got.notes].join(' '))
            rack.one = got.id
          })
          .finally(showStand)
      )
    }),
    way('마켓에서 받기', '다른 선생님이 나눈 서식을 봅니다.', () => openWing('market'))
  )
  const fold = () => {
    rack.adding = false
    menu.hidden = true
    open.ariaExpanded = 'false'
  }
  box.addEventListener('focusout', event => {
    if (!box.contains(event.relatedTarget)) fold()
  })
  box.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || menu.hidden) return
    event.preventDefault()
    event.stopPropagation()
    fold()
    open.focus()
  })
  box.append(open, menu)
  return box
}
function onePaper(box, papers, at, now, kinds, shop) {
  const paper = papers[at]
  const {own} = paper
  const used = own?.id === now
  const top = el('div', '', {className: 'top'})
  const pair = el('div', '', {className: 'pair'})
  const side = el('div')
  const acts = el('div', '', {className: 'acts'})
  const go = to => {
    rack.one = to
    rack.was = null
    rack.sharing = false
    quiet(showStand())
  }
  const step = (label, by) => {
    const b = el('button', label, {
      type: 'button',
      className: 'link',
      disabled: !papers[at + by],
      onclick: () => go(papers[at + by].id)
    })
    b.dataset.key = label
    return b
  }
  const near = el('span')
  near.append(step('이전 서식', -1), step('다음 서식', 1))
  top.append(
    link(shop ? '← 서식 마켓' : '← 내 서식', () => {
      rack.aim = 'paper' + paper.id
      go(null)
    }),
    near
  )
  const use = async id => {
    await call('setPrefs', {paper: id})
    rack.was = now
    rack.aim = 'undo'
  }
  const busy = (act, aim) => {
    for (const b of side.querySelectorAll('.acts button')) b.disabled = true
    rack.aim = aim
    quiet(act().finally(showStand))
  }
  const take = () => call('getPaper', {id: paper.id})
  const main = (label, act) => {
    const b = el('button', label, {type: 'button', className: 'main', onclick: () => busy(act, 'main')})
    b.dataset.key = 'main'
    return b
  }
  if (used) {
    const told = el('p', '다음 새 문서부터 이 모양으로 만듭니다. ', {role: 'status'})
    if (rack.was && rack.was !== now) {
      const undo = link('되돌리기', () =>
        quiet(
          call('setPrefs', {paper: rack.was})
            .then(() => {
              rack.was = null
              rack.aim = 'main'
            })
            .finally(showStand)
        )
      )
      undo.dataset.key = 'undo'
      told.append(undo)
    }
    acts.append(told)
  } else
    acts.append(
      own ? main('이 서식 쓰기', () => use(own.id)) : main('받아서 쓰기', async () => use((await take()).id)),
      ...(own
        ? []
        : [link('내 서식에 담기만', () => busy(() => take().then(() => notice('내 서식에 담았습니다.')), 'main'))]),
      el('p', `${own ? '누르면' : '받아서 쓰면'} 다음 새 문서부터 이 모양으로 만듭니다. 이미 만든 문서는 그대로입니다.`)
    )
  const extra = el('div', '', {className: 'acts'})
  if (shop)
    extra.append(
      link('나누기 규칙', () => quiet(call('paperRules'))),
      link('신고하기', () => {
        rack.sharing = !rack.sharing
        quiet(showStand().then(() => box.querySelector('form select')?.focus()))
      }),
      ...(rack.sharing ? [flagForm(paper)] : [])
    )
  if (!shop && paper.mine)
    extra.append(
      link('파일로 내보내기', () =>
        quiet(
          call('givePaper', {id: paper.id}).then(
            done =>
              done && notice('서식 파일을 저장했습니다. 받은 분은 아테나의 “내 서식”에서 “서식 더하기”로 넣습니다.')
          )
        )
      ),
      ...(paper.from
        ? []
        : [
            link('마켓에 올리기', () => {
              rack.sharing = !rack.sharing
              quiet(showStand().then(() => box.querySelector('form input')?.focus()))
            })
          ]),
      link('빼기', () => busy(() => call('dropPaper', {id: paper.id}), 'name')),
      ...(rack.sharing
        ? [
            shareForm(paper),
            el(
              'p',
              `사람이나 학교의 이름, 광고, 욕설이 있으면 싣지 않습니다. 서식의 이름과 설명은 대화에서 “서식 ‘${paper.name}’의 이름을 바꿔 줘”처럼 말해 고칩니다.`
            ),
            link('나누기 규칙', () => quiet(call('paperRules')))
          ]
        : [])
    )
  const faces = [...new Set([paper.look.label, paper.look.body])].join(', ')
  const shots = el('div', '', {className: 'shots', role: 'group', ariaLabel: '다른 문서에 입힌 모습'})
  shots.append(
    ...Object.entries(kinds).map(([id, name]) => {
      const b = el('button', '', {
        type: 'button',
        ariaPressed: String(id === rack.kind),
        onclick: () => {
          rack.kind = id
          quiet(showStand())
        }
      })
      b.dataset.key = 'shot' + id
      b.append(shotOf(paper, id, shop), el('small', name))
      return b
    })
  )
  const title = el('h2', paper.name, {tabIndex: -1})
  title.dataset.key = 'name'
  side.append(
    title,
    ...(paper.about ? [el('p', paper.about)] : []),
    el('p', `글꼴은 ${faces}.${shop && paper.by ? ` ${paper.by} 올림.` : ''}`),
    acts,
    ...(extra.childElementCount ? [extra] : []),
    el('h3', '다른 문서에 입힌 모습'),
    shots
  )
  const big = el('figure')
  big.append(
    shotOf(paper, rack.kind, shop),
    el('figcaption', '한글에서 열면 쪽과 줄이 나뉘는 곳이나 일부 모양이 다를 수 있습니다.')
  )
  pair.append(big, side)
  drawStand(box, [top, pair])
  watchShots(pair)
}
// 올린 사람으로 보일 이름만 묻는다. 무엇이 나가는지는 앱의 확인 창이 보인다.
function shareForm({id}) {
  const form = el('form')
  const by = el('input', '', {
    maxLength: 12,
    placeholder: '올린 사람(적지 않아도 됩니다)',
    ariaLabel: '마켓에 올린 사람으로 보일 이름',
    value: rack.by,
    oninput: () => {
      rack.by = by.value
    }
  })
  const go = el('button', '올리기')
  form.append(by, go)
  form.onsubmit = event => {
    event.preventDefault()
    go.disabled = true
    quiet(
      call('sharePaper', {id, by: by.value.trim()})
        .then(sent => {
          if (!sent) return
          rack.sharing = false
          notice('서식을 보냈습니다. 확인을 거쳐 마켓에 실립니다.')
          return showStand()
        })
        .finally(() => {
          go.disabled = false
        })
    )
  }
  return form
}
function flagForm({id}) {
  const form = el('form')
  const why = el('select', '', {ariaLabel: '신고하는 까닭'})
  const go = el('button', '신고 보내기')
  why.append(
    ...Object.entries({'': '까닭을 골라 주세요', ...rack.whys}).map(([value, label]) => el('option', label, {value}))
  )
  why.required = true
  form.append(why, go)
  form.onsubmit = event => {
    event.preventDefault()
    go.disabled = true
    quiet(
      call('flagPaper', {id, why: why.value})
        .then(() => {
          rack.sharing = false
          notice('신고를 보냈습니다. 살펴보고 규칙에 어긋나면 내립니다.')
          return showStand()
        })
        .finally(() => {
          go.disabled = false
        })
    )
  }
  return form
}
export const settleFrame = frame => {
  const inside = frame.contentDocument
  inside.head.append(
    Object.assign(inside.createElement('style'), {
      textContent: '* { scrollbar-width: thin; scrollbar-color: #838b88 transparent; }'
    })
  )
  inside.addEventListener('keydown', event => {
    if (event.key === 'Escape') back()
  })
  inside.addEventListener('click', event => {
    event.preventDefault()
    const tab = event.target.closest('[data-sheet]')
    if (tab) flip(frame, tab.dataset.sheet)
  })
  fitFrame(frame)
}
export const lookAt = (name, shared = false) =>
  lookForm((shared ? '공통 자료/' : '') + name, () => call('viewForm', {name, shared}))
async function lookForm(mine, read) {
  const frame = $('forms').querySelector('iframe')
  looking = mine
  frame.onload = null
  frame.hidden = true
  quiet(showForms(true))
  const html = await read()
  if (looking !== mine) return
  frame.onload = () => settleFrame(frame)
  frame.srcdoc = html
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  for (const tab of $('forms').querySelectorAll('[data-wing]'))
    tab.onclick = () => {
      turnAway()
      openWing(tab.dataset.wing)
    }
}

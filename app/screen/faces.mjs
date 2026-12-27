// 에이전트의 모습
import {ui} from './state.mjs'
import {$, el} from './dom.mjs'
import {quiet} from './base.mjs'
import {drawLooks} from './plugins.mjs'

export const faces = new CSSStyleSheet()
export let cheering = 0 // 아테나의 모습들, 다 한 모습을 보이는 중인지
// 모습 하나를 아바타 자리에 놓는다. 여러 장이면 칸을 넘기며 움직이고, 다 한 모습은 한 번만 돌고 쉬는 모습으로 돌아간다.
export function show(box, look) {
  box.hidden = !look
  box.className = 'look'
  if (!look) return
  box.style.setProperty('--src', `url(${look.src})`)
  box.style.setProperty('--n', look.n)
  box.style.setProperty('--t', `${look.n * look.ms}ms`)
  box.classList.add(look.n > 1 ? 'moves' : 'still')
}
let sought = ''
// 큰일을 나눠 맡긴 동안 맡은 담당이 아테나 옆에 나타난다. 그림이 없으면 이름 첫 글자를 둔다.
export function drawSeats(seats = []) {
  const box = $('seats')
  box.hidden = !seats.length
  // 대화로 막 더한 담당은 모습 목록을 다시 받아야 보인다
  if (seats.some(seat => !ui.crew.some(f => f.seat === seat)) && sought !== seats.join()) {
    sought = seats.join()
    quiet(drawLooks())
  }
  if (box.dataset.key === seats.join() && box.crew === ui.crew) return // 모습을 새로 고르면 crew가 새것이다
  box.dataset.key = seats.join()
  box.crew = ui.crew
  box.replaceChildren(
    ...seats
      .map(seat => ui.crew.find(f => f.seat === seat))
      .filter(Boolean)
      .map(face => {
        const name = face.name || face.role
        const look = el('i', face.poses ? '' : name.slice(0, 1), {
          ariaHidden: 'true',
          className: face.pick ? 'plain' : ''
        })
        if (face.poses) {
          const inner = el('span')
          show(inner, face.poses.work || face.poses.rest)
          look.append(inner)
        }
        const item = el('span', '', {title: `${name}: 일하는 중`})
        item.append(look, name)
        return item
      })
  )
}
// 크게 보이는 아테나는 칸을 하나씩 그린다. 칸을 이은 긴 그림을 CSS로 밀면 이 크기에서는 다음 칸이 늦게 풀려 자리가
// 빈다.
// 다 푼 뒤에 바꾸므로 그동안은 앞 모습이 남는다. once는 한 번만 돌고 끝 칸에 멈춘다.
let reel
let film
let rolled = 0
async function roll(box, look, once) {
  const turn = ++rolled
  const image = Object.assign(new Image(), {src: look.src})
  await image.decode()
  const sheet = await createImageBitmap(image)
  if (turn !== rolled) return sheet.close()
  clearInterval(reel)
  show(box, look)
  film?.close()
  film = sheet
  const size = sheet.height
  const page = Object.assign(document.createElement('canvas'), {width: size, height: size})
  const pen = page.getContext('2d')
  // 움직임을 끈 PC에서 기본 캐릭터는 자세가 갈리는 가운데 칸에 멈춘다
  const held = document.body.classList.contains('plain') && matchMedia('(prefers-reduced-motion: reduce)').matches
  let at = held ? look.n >> 1 : 0
  const next = () => {
    pen.clearRect(0, 0, size, size)
    pen.drawImage(sheet, at * size, 0, size, size, 0, 0, size, size)
    if (once && at === look.n - 1) clearInterval(reel)
    at = (at + 1) % look.n
  }
  const was = held ? null : box.lastElementChild
  box.replaceChildren(...(was ? [was] : []), page)
  next()
  // 자세가 뚝 끊기지 않게 겹쳐 넘긴다
  if (was) {
    page.animate([{opacity: 0}, {opacity: 1}], 160)
    was.animate([{opacity: 1}, {opacity: 0}], {duration: 160, fill: 'forwards'}).onfinish = () => was.remove()
  }
  if (!held) reel = setInterval(next, look.ms)
}
export function pose(name) {
  if (name === ui.posed && name !== 'done') return
  ui.posed = name
  const look = ui.looks?.[name] || ui.looks?.rest
  const box = $('athena').firstChild
  if (look?.n > 1) quiet(roll(box, look, name === 'done'))
  else {
    clearInterval(reel)
    rolled++
    box.replaceChildren()
    show(box, look)
  }
  clearTimeout(cheering)
  cheering = 0
  $('athena').classList.toggle('hop', name === 'done')
  if (name === 'done') cheering = setTimeout(() => pose('rest'), Math.max(1200, look ? look.n * look.ms : 0))
}

// 화면을 켤 때 한 번 부른다(screen.mjs)
export function start() {
  document.adoptedStyleSheets = [faces]
}

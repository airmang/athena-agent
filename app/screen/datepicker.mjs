// <input type="date">를 누르면 앱의 글씨체와 색을 쓰는 달력을 띄운다.
const pad2 = n => String(n).padStart(2, '0')
const keyOf = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
const parseKey = value => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '')
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3])
    ? d
    : null
}

export function start() {
  const pop = document.createElement('div')
  pop.className = 'date-pop'
  pop.setAttribute('role', 'dialog')
  pop.setAttribute('aria-label', '날짜 선택')
  pop.hidden = true

  let target = null
  let viewYear = 0
  let viewMonth = 0

  function close(refocus = false) {
    if (pop.hidden) return
    const prev = target
    pop.hidden = true
    pop.remove()
    target = null
    if (refocus && prev?.isConnected) prev.focus()
  }

  function apply(value) {
    if (!target) return
    target.value = value
    target.dispatchEvent(new Event('input', {bubbles: true}))
    target.dispatchEvent(new Event('change', {bubbles: true}))
    close(true)
  }

  function place() {
    if (!target) return
    const rect = target.getBoundingClientRect()
    const width = pop.offsetWidth
    const height = pop.offsetHeight
    const left = Math.max(8, Math.min(rect.right - width, innerWidth - width - 8))
    const below = rect.bottom + 6
    const top = below + height <= innerHeight - 8 ? below : Math.max(8, rect.top - height - 6)
    pop.style.left = `${left}px`
    pop.style.top = `${top}px`
  }

  // at: 그린 뒤 초점을 둘 곳. 날짜이거나 단추 이름
  function render(at) {
    const selected = parseKey(target?.value)
    const selectedKey = selected ? keyOf(selected) : ''
    const todayKey = keyOf(new Date())

    const head = document.createElement('div')
    head.className = 'dp-head'
    const title = document.createElement('strong')
    title.textContent = `${viewYear}년 ${viewMonth + 1}월`

    const nav = document.createElement('span')
    nav.className = 'dp-nav'
    const prevBtn = document.createElement('button')
    prevBtn.type = 'button'
    prevBtn.setAttribute('aria-label', '이전 달')
    prevBtn.textContent = '‹'
    prevBtn.onclick = () => {
      if (viewMonth === 0) {
        viewYear -= 1
        viewMonth = 11
      } else viewMonth -= 1
      render('이전 달')
    }
    const nextBtn = document.createElement('button')
    nextBtn.type = 'button'
    nextBtn.setAttribute('aria-label', '다음 달')
    nextBtn.textContent = '›'
    nextBtn.onclick = () => {
      if (viewMonth === 11) {
        viewYear += 1
        viewMonth = 0
      } else viewMonth += 1
      render('다음 달')
    }
    nav.append(prevBtn, nextBtn)
    head.append(title, nav)

    const grid = document.createElement('div')
    grid.className = 'dp-grid'
    for (const dayName of ['일', '월', '화', '수', '목', '금', '토']) {
      const w = document.createElement('span')
      w.className = 'dp-week'
      w.textContent = dayName
      grid.append(w)
    }

    const first = new Date(viewYear, viewMonth, 1)
    const startOffset = first.getDay()
    const totalDays = new Date(viewYear, viewMonth + 1, 0).getDate()
    const cells = Math.ceil((startOffset + totalDays) / 7) * 7
    const cursor = new Date(viewYear, viewMonth, 1 - startOffset)
    for (let i = 0; i < cells; i++) {
      const cellDate = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + i)
      const k = keyOf(cellDate)
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'dp-day'
      if (cellDate.getMonth() !== viewMonth) btn.classList.add('is-other')
      if (k === todayKey) btn.classList.add('is-today')
      if (k === selectedKey) {
        btn.classList.add('is-selected')
        btn.setAttribute('aria-pressed', 'true')
      }
      btn.textContent = String(cellDate.getDate())
      btn.setAttribute('aria-label', `${cellDate.getFullYear()}년 ${cellDate.getMonth() + 1}월 ${cellDate.getDate()}일`)
      btn.onclick = () => apply(k)
      btn.dataset.day = k
      btn.tabIndex = -1
      grid.append(btn)
    }

    const foot = document.createElement('div')
    foot.className = 'dp-foot'
    const clearBtn = document.createElement('button')
    clearBtn.type = 'button'
    clearBtn.textContent = '삭제'
    clearBtn.onclick = () => apply('')
    const todayBtn = document.createElement('button')
    todayBtn.type = 'button'
    todayBtn.textContent = '오늘'
    todayBtn.onclick = () => apply(todayKey)
    foot.append(clearBtn, todayBtn)

    pop.replaceChildren(head, grid, foot)
    place()
    const day = grid.querySelector(`[data-day="${at}"]`)
    ;(day || grid.querySelector('.is-selected, .is-today') || grid.querySelector('.dp-day:not(.is-other)')).tabIndex = 0
    ;(day || pop.querySelector(`[aria-label="${at}"]`))?.focus()
  }

  function syncValue(input) {
    if (input?.matches('input[type="date"]')) input.classList.toggle('has-value', Boolean(input.value))
  }
  for (const input of document.querySelectorAll('input[type="date"]')) syncValue(input)
  document.addEventListener('input', event => syncValue(event.target), true)
  document.addEventListener('change', event => syncValue(event.target), true)
  document.addEventListener(
    'reset',
    event => {
      const inputs = event.target?.querySelectorAll?.('input[type="date"]')
      if (inputs?.length) setTimeout(() => inputs.forEach(syncValue), 0)
    },
    true
  )

  function open(input) {
    if (target === input && !pop.hidden) return close()
    target = input
    const base = parseKey(input.value) || new Date()
    viewYear = base.getFullYear()
    viewMonth = base.getMonth()
    const host = input.closest('dialog[open], [popover]:popover-open') || document.body
    host.append(pop)
    pop.hidden = false
    render(keyOf(base))
  }

  document.addEventListener(
    'click',
    event => {
      const input = event.target.closest('input[type="date"]')
      if (!input || input.disabled || input.readOnly) return
      if (event.detail > 0) {
        event.preventDefault()
        open(input)
      }
    },
    true
  )

  // 달력 안에서는 화살표로 날짜를 오가고, PageUp과 PageDown으로 달을 넘긴다
  pop.addEventListener('keydown', event => {
    const day = parseKey(event.target.dataset.day)
    const days = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7}[event.key]
    const months = {PageUp: -1, PageDown: 1}[event.key]
    if (!day || !(days || months)) return
    if (days) day.setDate(day.getDate() + days)
    else day.setMonth(day.getMonth() + months)
    viewYear = day.getFullYear()
    viewMonth = day.getMonth()
    event.preventDefault()
    event.stopPropagation()
    render(keyOf(day))
  })

  document.addEventListener(
    'keydown',
    event => {
      if (event.key === 'Escape' && !pop.hidden) {
        event.preventDefault()
        event.stopPropagation()
        close(true)
        return
      }
      const asked = event.key === ' ' || (event.altKey && event.key === 'ArrowDown')
      if (asked && !event.isComposing && document.activeElement?.matches('input[type="date"]')) {
        event.preventDefault()
        open(document.activeElement)
      }
    },
    true
  )

  document.addEventListener(
    'pointerdown',
    event => {
      if (pop.hidden) return
      if (pop.contains(event.target) || event.target === target) return
      close()
    },
    true
  )

  document.addEventListener(
    'scroll',
    event => {
      if (!pop.hidden && !pop.contains(event.target)) close()
    },
    true
  )
  window.addEventListener('resize', () => {
    if (!pop.hidden) place()
  })

  // <input type="time">도 앱의 글씨체와 색을 쓰는 시간 선택 팝업으로 통일한다.
  const tpop = document.createElement('div')
  tpop.className = 'time-pop'
  tpop.setAttribute('role', 'dialog')
  tpop.setAttribute('aria-label', '시각 선택')
  tpop.hidden = true
  let ttarget = null
  let curAmPm = 'am'
  let curHour12 = 9
  let curMin = 0

  const parseTime = value => {
    const m = /^(\d{2}):(\d{2})$/.exec(value || '')
    if (!m) return null
    const h = Number(m[1])
    const min = Number(m[2])
    return h >= 0 && h <= 23 && min >= 0 && min <= 59 ? [h, min] : null
  }
  const to24 = (ampm, h12) => (ampm === 'pm' ? (h12 === 12 ? 12 : h12 + 12) : h12 === 12 ? 0 : h12)
  const closeTime = (refocus = false) => {
    if (tpop.hidden) return
    const prev = ttarget
    tpop.hidden = true
    tpop.remove()
    ttarget = null
    if (refocus && prev?.isConnected) prev.focus()
  }
  const placeTime = () => {
    if (!ttarget) return
    const rect = ttarget.getBoundingClientRect()
    const width = tpop.offsetWidth
    const height = tpop.offsetHeight
    const left = Math.max(8, Math.min(rect.right - width, innerWidth - width - 8))
    const below = rect.bottom + 6
    const top = below + height <= innerHeight - 8 ? below : Math.max(8, rect.top - height - 6)
    tpop.style.left = `${left}px`
    tpop.style.top = `${top}px`
  }
  const emitTime = (value, done = false) => {
    if (!ttarget) return
    ttarget.value = value
    ttarget.dispatchEvent(new Event('input', {bubbles: true}))
    ttarget.dispatchEvent(new Event('change', {bubbles: true}))
    if (done) closeTime(true)
  }
  const renderTime = () => {
    const ampmBar = document.createElement('div')
    ampmBar.className = 'tp-ampm'
    for (const [key, label] of [
      ['am', '오전'],
      ['pm', '오후']
    ]) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = label
      b.setAttribute('aria-pressed', String(curAmPm === key))
      b.onclick = () => {
        curAmPm = key
        emitTime(`${pad2(to24(curAmPm, curHour12))}:${pad2(curMin)}`)
        renderTime()
      }
      ampmBar.append(b)
    }

    const cols = document.createElement('div')
    cols.className = 'tp-cols'

    const hCol = document.createElement('div')
    hCol.className = 'tp-col'
    const hHead = document.createElement('span')
    hHead.textContent = '시'
    hCol.append(hHead)
    for (const h12 of [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = `${h12}시`
      if (h12 === curHour12) b.classList.add('is-selected')
      b.onclick = () => {
        curHour12 = h12
        emitTime(`${pad2(to24(curAmPm, curHour12))}:${pad2(curMin)}`)
        renderTime()
      }
      hCol.append(b)
    }

    const mCol = document.createElement('div')
    mCol.className = 'tp-col'
    const mHead = document.createElement('span')
    mHead.textContent = '분'
    mCol.append(mHead)
    const mins = Array.from({length: 12}, (_, i) => i * 5)
    if (!mins.includes(curMin)) {
      mins.push(curMin)
      mins.sort((a, b) => a - b)
    }
    for (const m of mins) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = `${pad2(m)}분`
      if (m === curMin) b.classList.add('is-selected')
      b.onclick = () => {
        curMin = m
        emitTime(`${pad2(to24(curAmPm, curHour12))}:${pad2(curMin)}`, true)
      }
      mCol.append(b)
    }
    cols.append(hCol, mCol)

    const foot = document.createElement('div')
    foot.className = 'tp-foot'
    const clearBtn = document.createElement('button')
    clearBtn.type = 'button'
    clearBtn.textContent = '삭제'
    clearBtn.onclick = () => emitTime('', true)
    const nowBtn = document.createElement('button')
    nowBtn.type = 'button'
    nowBtn.textContent = '지금'
    nowBtn.onclick = () => {
      const now = new Date()
      emitTime(`${pad2(now.getHours())}:${pad2(now.getMinutes())}`, true)
    }
    foot.append(clearBtn, nowBtn)

    // 다시 그려도 글쇠로 고르던 줄에 초점을 둔다
    const line = ['.tp-ampm', '.tp-col', '.tp-col + .tp-col'].findLast(s =>
      tpop.querySelector(s)?.contains(document.activeElement)
    )
    tpop.replaceChildren(ampmBar, cols, foot)
    if (line) tpop.querySelector(`${line} :is(.is-selected, [aria-pressed=true])`)?.focus()
    placeTime()
    hCol.querySelector('.is-selected')?.scrollIntoView({block: 'center'})
    mCol.querySelector('.is-selected')?.scrollIntoView({block: 'center'})
  }
  const readTime = ([h24, m]) => {
    curAmPm = h24 >= 12 ? 'pm' : 'am'
    curHour12 = h24 % 12 || 12
    curMin = m
  }
  const openTime = input => {
    if (ttarget === input && !tpop.hidden) return closeTime()
    close()
    ttarget = input
    readTime(parseTime(input.value) || [new Date().getHours(), Math.floor(new Date().getMinutes() / 5) * 5])
    const host = input.closest('dialog[open], [popover]:popover-open') || document.body
    host.append(tpop)
    tpop.hidden = false
    renderTime()
  }

  document.addEventListener(
    'click',
    event => {
      const input = event.target.closest('input[type="time"]')
      if (!input || input.disabled || input.readOnly) return
      if (event.detail > 0) {
        event.preventDefault()
        openTime(input)
      }
    },
    true
  )
  // 열어 둔 채 글쇠로 고친 시각을 창에도 맞춘다
  document.addEventListener('input', event => {
    const typed = !tpop.hidden && event.target === ttarget && parseTime(ttarget.value)
    if (!typed) return
    readTime(typed)
    renderTime()
  })
  // 글쇠로 다른 칸에 가면 닫는다
  document.addEventListener('focusin', event => {
    if (!tpop.hidden && event.target !== ttarget && !tpop.contains(event.target)) closeTime()
  })
  document.addEventListener(
    'keydown',
    event => {
      if (event.key === 'Escape' && !event.isComposing && !tpop.hidden) {
        event.preventDefault()
        event.stopPropagation()
        closeTime(true)
        return
      }
      const asked = event.key === ' ' || (event.altKey && event.key === 'ArrowDown')
      if (asked && !event.isComposing && document.activeElement?.matches('input[type="time"]')) {
        event.preventDefault()
        openTime(document.activeElement)
        tpop.querySelector('.tp-col .is-selected')?.focus()
      }
    },
    true
  )
  document.addEventListener(
    'pointerdown',
    event => {
      if (tpop.hidden) return
      if (tpop.contains(event.target) || event.target === ttarget) return
      closeTime()
    },
    true
  )
  document.addEventListener(
    'scroll',
    event => {
      if (!tpop.hidden && !tpop.contains(event.target)) closeTime()
    },
    true
  )
  window.addEventListener('resize', () => {
    if (!tpop.hidden) placeTime()
  })
}

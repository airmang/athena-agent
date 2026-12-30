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
}

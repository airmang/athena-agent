// 마우스 설명은 원래 title을 보존하면서 화면 안에 읽기 쉽게 띄운다.
export function start() {
  const tip = document.createElement('div')
  tip.className = 'hover-tip'
  tip.popover = 'manual' // 열린 창 위에 뜨되 그 창 안에 끼어들지 않는다
  tip.setAttribute('aria-hidden', 'true')
  let current = null
  let title = ''
  let timer = null

  function close() {
    clearTimeout(timer)
    timer = null
    tip.remove()
    if (current && !current.hasAttribute('title')) current.setAttribute('title', title)
    current = null
    title = ''
  }

  document.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch') return
    const target = event.target.closest('[title]')
    if (current?.contains(event.target) && !current.contains(target)) return
    lead(target)
  })
  // 글 없이 그림만 있는 단추는 Tab으로 가도 뜻이 보여야 한다
  document.addEventListener('focusin', event => {
    if (event.target.matches(':focus-visible')) lead(event.target.closest('button[title]'))
  })
  function lead(target) {
    close()
    if (!target || !target.title.trim()) return
    current = target
    title = target.title
    target.removeAttribute('title')
    timer = setTimeout(() => {
      if (!current?.isConnected || current.disabled) return close()
      tip.textContent = title
      document.body.append(tip)
      tip.showPopover()
      const rect = current.getBoundingClientRect()
      const width = tip.offsetWidth
      const height = tip.offsetHeight
      const left = Math.max(8, Math.min(rect.left, innerWidth - width - 8))
      const below = rect.bottom + 8
      const top = below + height <= innerHeight - 8 ? below : Math.max(8, rect.top - height - 8)
      tip.style.left = `${left}px`
      tip.style.top = `${top}px`
    }, 450)
  }
  document.addEventListener('focusout', close)
  document.addEventListener('keydown', close, true)
  document.addEventListener('pointerout', event => {
    if (current && !current.contains(event.relatedTarget)) close()
  })
  document.addEventListener('pointerdown', close, true)
  document.addEventListener('scroll', close, true)
  window.addEventListener('blur', close)
}

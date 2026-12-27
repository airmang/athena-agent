// 화면의 자리를 찾고 만드는 작은 도구

export const $ = id => document.getElementById(id)
export const el = (tag, text, props = {}) =>
  Object.assign(document.createElement(tag), {textContent: text ?? '', ...props})
// 이 PC에 적어 둔 값. 없거나 읽지 못하면 fallback이다
export const stored = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}

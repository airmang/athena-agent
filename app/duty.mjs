// 교무수첩의 할 일을 나누고 적는 규칙. 화면 없이 시험한다.
import {dayKey} from './today.mjs'

const date = key => new Date(`${key}T00:00`)
const after = (from, days) => {
  const d = new Date(from)
  d.setDate(d.getDate() + days)
  return dayKey(d)
}
export const daysTo = (key, now = new Date()) => Math.round((date(key) - new Date(now).setHours(0, 0, 0, 0)) / 864e5)

// 남은 일을 마감 순서로 묶는다: [[묶음 이름, 할 일들]]. 한 주는 월요일부터 일요일까지다.
export function grouped(list, now = new Date()) {
  const today = dayKey(now)
  const sunday = after(now, (7 - now.getDay()) % 7)
  const next = after(date(sunday), 7)
  const name = ({due}) =>
    !due
      ? '마감 없음'
      : due < today
        ? '지난 일'
        : due === today
          ? '오늘'
          : due <= sunday
            ? '이번 주'
            : due <= next
              ? '다음 주'
              : date(due).toLocaleDateString('ko-KR', {year: 'numeric', month: 'long'})
  const groups = new Map()
  for (const d of list.filter(d => !d.done).sort((a, b) => (a.due || '9').localeCompare(b.due || '9')))
    groups.set(name(d), [...(groups.get(name(d)) || []), d])
  return [...groups]
}
export const dueText = (key, now = new Date()) => {
  const n = daysTo(key, now)
  const day = date(key).toLocaleDateString('ko-KR', {month: 'long', day: 'numeric', weekday: 'short'})
  return n < 0 ? `${day} · ${-n}일 지남` : n < 2 ? `${day} · ${['오늘', '내일'][n]}` : day
}

export const REPEATS = {daily: '매일', weekly: '매주', monthly: '매월', monthend: '매월 마지막 날'}
// 마감 옆에 함께 보이는 되풀이와 알림 시각
export const extrasOf = ({repeat, alarm}) => [
  ...(repeat ? [REPEATS[repeat]] : []),
  ...(alarm ? [`${alarm.replace(/^0/, '')} 알림`] : [])
]
// 되풀이하는 할 일의 다음 마감. 밀린 것은 건너뛰어 오늘이나 그 뒤의 하나만 만든다.
// on: 이번만 미뤘을 때 원래 마감, day: 매월 되풀이할 날. 31일이면 짧은 달에는 마지막 날이고 다음 달에는 다시 31일이다
export function nextDue({due, repeat, on, day}, now = new Date()) {
  const base = date(on || due)
  const today = dayKey(now)
  for (let n = 0; ; n++) {
    const last = new Date(base.getFullYear(), base.getMonth() + n + 1, 0)
    const next =
      repeat === 'daily'
        ? after(base, n)
        : repeat === 'weekly'
          ? after(base, 7 * n)
          : after(last, repeat === 'monthend' ? 0 : Math.min(day || base.getDate(), last.getDate()) - last.getDate())
    if (next > due && next >= today) return next
  }
}

// 글 속의 "…까지"를 마감으로 알아듣는다: {due, text}. 앞에 적든 끝에 적든 같다. "~12/30"도 "12/30까지"로
// 본다. 날짜는 오늘·내일·모레, 요일, 다음 주 요일, M월 D일, D일, M/D, M.D만 보고 해는 있으면 읽는다(2027. 1. 4.).
// 요일은 오늘부터 이레 안, 해가 없는 지난 날은 다음 달이나 다음 해다. 규칙을 더 늘리지 않고, 못 알아들은 것은 글에 그대로 둔다.
// 글에서는 날이 지나면 뜻이 달라지는 오늘, 내일, 모레만 뺀다(시각은 남긴다). 요일과 날짜는 "방학 전 금요일까지"처럼 앞말에 딸릴 수
// 있어 자르지 않는다. 잘못 알아들어도 적은 글은 잃지 않는다
const DAY =
  '(?:(오늘|내일|모레)|(?:(다음|담|이번) ?주 ?)?([월화수목금토일])요일|(?:(?:(\\d{4})년 ?)?(\\d{1,2})월 ?)?(\\d{1,2})일|(?:(\\d{4})(?:년 ?|/|\\. ?))?(\\d{1,2})(?:/|\\. ?)(\\d{1,2})\\.?)(?: ?\\(([월화수목금토일])\\))?'
const TIME = '(?: ?(?:오전|오후|아침|낮|저녁|밤)?(?: ?\\d{1,2}(?:시(?: ?(?:반|\\d{1,2}분))?|:\\d{2}))?)'
const UNTIL = new RegExp(`(?<=^|[\\s(])(?:${DAY}(${TIME} ?까지)|~ ?${DAY}(${TIME}(?: ?까지)?))(?=[\\s.,!)]|$)`, 'gu')
// 마감 바로 앞이 날짜면 기간의 끝이고(12/28 ~ 1/5, 월요일에서 금요일까지), 해나 주나 달이면 날짜의 일부다(내년 3월 2일,
// 다다음 주 월요일, 매월 5일, 26. 12. 31.). 뒤만 떼어 틀린 날로 읽지 않는다
const PART = new RegExp(
  `${DAY}${TIME} ?(?:부터|에서|[~-])?$|(?:^|[\\s(])(?:(?:내|내후|작|\\d+)년|올해|(?:이번|지난|다음|다다음|매|격|\\d+)?[주월달])$`,
  'u'
)
export function dueIn(line, now = new Date()) {
  const whole = line.trim()
  const all = [...whole.matchAll(UNTIL)]
  if (all.length !== 1) return null // 둘이면 어느 쪽인지 모른다
  const [said] = all
  const before = whole.slice(0, said.index).trim()
  if (PART.test(before) || (/\d\.?$/.test(before) && /^(?:~|\d+\.)/.test(said[0]))) return null
  const [near, week, day, y1, m1, d1, y2, m2, d2, weekday, time] =
    said[11] === undefined ? said.slice(12) : said.slice(1)
  const due = dayOf({near, week, day, year: y1 || y2, month: m1 || m2, date: d1 || d2}, now)
  // 적은 요일과 날짜가 어긋나면 해가 다르거나 잘못 적은 것이다
  if (!due || (weekday && '일월화수목금토'[new Date(`${due}T00:00`).getDay()] !== weekday)) return null
  if (!near)
    return /\p{L}/u.test(before + whole.slice(said.index + said[0].length))
      ? {text: whole.replace(/\s+/g, ' '), due}
      : null
  const at = time.replace(/ ?까지$/, '').trim()
  const rest = whole.slice(said.index + said[0].length)
  // 날짜만 들어 있던 괄호와, 날짜에 붙어 있던 맨 앞의 쉼표나 맨 끝의 마침표는 함께 뗀다. 나머지 글은 건드리지 않는다
  const bare = !at && before.endsWith('(') && rest.startsWith(')')
  const head = bare ? before.slice(0, -1).trim() : at ? `${before}${/^$|\($/.test(before) ? '' : ' '}${at}까지` : before
  const tail = bare ? rest.slice(1) : head.endsWith('(') ? rest.trimStart() : rest
  const text = `${head}${/^[.,!]$/.test(tail) ? '' : tail}`
    .replace(/^[\s.,!]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
  return /\p{L}/u.test(at ? text.replace(`${at}까지`, '') : text) ? {text, due} : null
}
function dayOf({near, week, day, year, month, date}, now) {
  if (near) return after(now, ['오늘', '내일', '모레'].indexOf(near))
  if (day) {
    const [from, to] = [(now.getDay() + 6) % 7, '월화수목금토일'.indexOf(day)]
    const days = week ? to - from + (week === '이번' ? 0 : 7) : (to - from + 7) % 7
    return days < 0 ? '' : after(now, days)
  }
  // 2월 30일이나 0월처럼 없는 날은 다른 달로 넘어가므로 다시 견준다
  const on = next =>
    month
      ? new Date(Number(year || now.getFullYear()) + next, month - 1, date)
      : new Date(now.getFullYear(), now.getMonth() + next, date)
  const due = on(!year && dayKey(on(0)) < dayKey(now) ? 1 : 0)
  return due.getDate() === Number(date) && (!month || due.getMonth() === month - 1) ? dayKey(due) : ''
}
// 줄 앞의 글머리. 회의록이나 메신저에서 옮긴 목록에 붙어 온다. 번호는 날짜나 문항 번호와 가릴 수 없어 떼지 않는다
const BULLET = /^\s*[-*•·▪◦□☐○●✓✔]\s+/u
export const listedIn = text => text.split('\n').filter(l => BULLET.test(l) || /^\s*(?:\d{1,2}[.)]|[①-⑳])/.test(l))
// 한 줄이 할 일 하나다. due: 달력에서 고른 마감. plain: "까지"를 마감으로 보지 않는다. repeat, alarm: 마감이 있을 때만 붙는다
export const dutiesIn = (text, {due = '', plain = false, repeat, alarm} = {}, now = new Date()) =>
  text
    .split('\n')
    .map(line => line.replace(BULLET, '').trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .map(line => (!due && !plain && dueIn(line, now)) || {text: line, due})
    .map(d => ({...d, ...(d.due && repeat && {repeat}), ...(d.due && alarm && {alarm})}))
// 적는 칸 옆에, 알아들은 마감이나 나눠 적을 수를 보인다. 두 창(pad.mjs, quick.mjs)이 함께 쓴다
export function untilOf(button, list, due = '') {
  const [one] = list
  const heard = !due && list.length === 1 && one.due
  button.hidden = !heard && list.length < 2
  button.disabled = !heard
  button.textContent = heard ? `${dueText(one.due)}까지 ×` : `줄마다 하나씩 ${list.length}개`
}
// 저장하는 동안에는 칸을 잠근다. 그 사이에 더 쓴 글이 저장되지 않은 채 비워지지 않게 한다. 두 창(pad.mjs, float.mjs)이 함께 쓴다
export const holding = (fields, job) => {
  for (const field of fields) field.readOnly = true
  return job.finally(() => {
    for (const field of fields) field.readOnly = false
  })
}

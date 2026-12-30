// 앱을 쓰는 법. 문서 사이트의 글(docs)을 앱에도 싣고, 교사가 물으면 AI가 낱말로 찾아 읽고 답한다(change.cjs의 사용법)
const fs = require('node:fs')
const path = require('node:path')

const DOCS = path.join(__dirname, '../docs')
const ASIDE = /^(README|index|소개|개발|구조|로드맵|가리기-근거|RPP.*)\.md$/ // 만드는 사람과 소개가 보는 글
const MOST = 7000 // 한 번에 주는 글자 수

let kept
function sections() {
  return (kept ||= fs
    .readdirSync(DOCS)
    .filter(name => name.endsWith('.md') && !ASIDE.test(name))
    .sort()
    .flatMap(name => {
      const text = fs
        .readFileSync(path.join(DOCS, name), 'utf8')
        .replace(/\r/g, '')
        .replace(/!\[[^\]]*\]\([^)]*\)\n*/g, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      const page = text.match(/^# (.+)/m)[1]
      return text
        .replace(/^# .+\n/m, '')
        .split(/^(?=##+ )/m)
        .map(part => part.trim())
        .filter(Boolean)
        .map(part => {
          const [, head, body] = part.match(/^##+ (.+)\n*([^]*)$/) || ['', '', part]
          return {title: head ? `${page} > ${head}` : page, head: head || page, body}
        })
        .filter(({body}) => body)
    }))
}
const contents = () => ['설명서의 차례', ...sections().map(({title}) => `- ${title}`)]

// 찾는 말이 그대로 있는 대목, 낱말이 제목에 있는 대목, 낱말이 여럿 맞는 대목 차례로 둔다
function look(find) {
  const words = [...new Set(find.split(/[\s,>]+/).filter(Boolean))]
  if (!words.length) return contents()
  const phrase = find.trim()
  const found = sections()
    .map(s => ({
      ...s,
      // 찾는 말이 그대로 있는 대목(단추 이름 등)이 흩어진 낱말보다 먼저다
      score:
        words.reduce((sum, w) => sum + (s.head.includes(w) ? 3 : 0) + (s.body.includes(w) ? 1 : 0), 0) +
        (s.title.includes(phrase) ? 20 : 0) +
        (s.body.includes(phrase) ? 10 : 0)
    }))
    .filter(s => s.score)
    .sort((a, b) => b.score - a.score)
  if (!found.length) return ['그 낱말이 든 대목이 없다. 차례를 보고 다른 낱말로 찾는다.', ...contents()]
  let left = MOST
  return found.filter(({body}, n) => (left -= body.length) > 0 || !n).map(({title, body}) => `## ${title}\n${body}\n`)
}

module.exports = {look}

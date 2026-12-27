// 시험지 한 벌. 원고 하나로 짠 문항지와 정답 표시본은 함께 바뀌고, 되돌리면 AI의 원고도 그때 것으로 돌아간다.
// 판의 script가 그 판을 짠 원고다. script가 같은 판끼리 한 벌이고, 손으로 고치거나 되돌린 판도 앞 판의 것을 이어받는다
const {randomUUID} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const {now, put, DRAFTS, VERSIONS} = require('../document.cjs')

const PAIR = /^(.+)_(문항지|답표시본)\.hwpx$/
const mates = name => {
  const [, stem, kind] = PAIR.exec(name) || []
  return stem && {stem, other: `${stem}_${kind === '문항지' ? '답표시본' : '문항지'}.hwpx`}
}

// AI 폴더가 가린 상태인지. 보호를 막 바꿨으면 아직 앞의 상태다
const masked = work => Boolean(work.turned ? !work.protect : work.protect)

// 시험지 도구가 새로 짰으면 짤 때의 원고(engine/school.py의 scripted)를 판 폴더로 옮긴다. 옮기므로, 다시 짜지 않고 고친
// 문서에는 앞의 원고가 이어진다. scripts는 이번에 옮긴 것(원고 이름마다). 함께 짠 두 판은 때(at)가 같다
function take(works, work, name, scripts) {
  const {stem} = mates(name) || {}
  if (!stem) return {}
  const folder = works.desk(work, DRAFTS, stem, '짠 원고')
  if (!scripts.has(stem) && fs.existsSync(folder)) {
    const from = fs
      .readdirSync(folder, {recursive: true, withFileTypes: true})
      .filter(f => f.isFile())
      .map(f => path.join(f.parentPath, f.name))[0]
    if (from) {
      const file = `원고-${randomUUID()}.md`
      put(from, works.folder(work, VERSIONS, file))
      const at = path.relative(folder, from).split(path.sep)
      scripts.set(stem, {script: {file, at, masked: masked(work)}, at: now()})
    }
    fs.rmSync(folder, {recursive: true, force: true})
  }
  return scripts.get(stem) || {}
}
const same = (a, b) => Boolean(a?.script && a.script.file === b?.script?.file)
const keep = version => (version?.script ? {script: version.script} : {})
// 원고를 적어 두기 전에 짠 시험지는 두 문서의 이름으로 안다
const isExam = (work, doc) =>
  doc.versions.some(v => v.script) || work.documents.some(d => d.name === mates(doc.name)?.other)
// 기다리는 판이 한 벌인 문서들
const waiting = (work, doc) => work.documents.filter(d => d === doc || (d.pending && same(d.pending, doc.pending)))
// 이 판(version)이 나왔을 때 함께 있던 다른 문서의 판. there: 이미 그 벌이라 되돌릴 것이 없다
function twin(work, doc, version) {
  const others = work.documents.filter(d => d !== doc)
  const other =
    others.find(d => d.versions.some(v => same(v, version))) || others.find(d => d.name === mates(doc.name)?.other)
  if (!other) return
  // 함께 나온 두 판은 때가 같다. 원고를 적어 두기 전에 함께 짠 두 판만 때가 조금 다르다
  const until = version.script ? version.at : new Date(Date.parse(version.at) + 60000).toISOString()
  const old =
    other.versions.findLast(v => v.at === version.at) ||
    other.versions.findLast(v => v.at <= until && (!version.script || same(v, version)))
  const last = other.versions.at(-1)
  return old && {doc: other, old, there: same(last, version) || last.hash === old.hash}
}
// AI의 원고를 이 문서의 지금 판을 짠 것으로 되돌린다. 되돌렸는지 돌려준다
function rewind(works, work, doc) {
  const {script} = doc.versions.at(-1) || {}
  // 가리지 않은 원고를 가린 폴더에 두거나 그 반대로 하지 않는다. 그때는 AI가 되돌렸다는 말을 듣고 원고를 맞춘다
  if (!script || script.masked !== masked(work)) return false
  const from = works.folder(work, VERSIONS, script.file)
  if (!fs.existsSync(from)) return false
  fs.mkdirSync(works.desk(work, DRAFTS, ...script.at.slice(0, -1)), {recursive: true})
  put(from, works.desk(work, DRAFTS, ...script.at))
  return true
}

module.exports = {take, keep, isExam, waiting, twin, rewind, mates}

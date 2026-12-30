// 그린 문서와 앞 버전에서 바뀐 곳을 일 폴더에 두어, 앱을 껐다 켜거나 쉬었다 와도 긴 문서를 처음부터 다시 보지 않는다. 문서가
// 같으면 답도 같으므로 파일의 지문으로 찾는다. 문서와 같은 것이 적혀 있어 일을 지우면 함께 지워지고, 다른 PC로 옮길 때는 두고
// 간다(move.cjs).
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')
const {promisify} = require('node:util')
const {ENGINE, hashOf, document} = require('./document.cjs')

const DRAWN = '그린 것'
const KEEP = 20 // 일마다 두는 수
const zip = promisify(zlib.gzip)
const unzip = promisify(zlib.gunzip)

// 그리는 프로그램이 바뀌면 다시 그린다. 버전 번호가 그대로인 시험판도 있어 파일의 크기와 시각까지 본다
let made
const stamp = () =>
  (made ??= hashOf(
    JSON.stringify([
      require('../package.json').version,
      fs
        .readdirSync(ENGINE)
        .filter(name => /\.(pyc?|lock|zip)$/.test(name))
        .sort()
        .map(name => {
          const {size, mtimeMs} = fs.statSync(path.join(ENGINE, name))
          return [name, size, mtimeMs]
        })
    ])
  ))

// 엑셀은 TODAY()로 오늘을 셈하므로 날이 바뀌면 다시 본다
const dayOf = file => (/\.xlsx$/i.test(file) ? new Date().toDateString() : '')
// 아직 적는 중이면 윈도에서는 일 폴더의 이름을 바꾸지 못한다. 지우거나 옮기기 전에 기다린다
const writing = new Set()
const settled = async () => {
  while (writing.size) await Promise.all(writing)
}

// folder: 일 폴더. ask: 문서 엔진에 묻는 것. files에 적은 이름의 값은 그 일의 문서다. 두지 못하거나 읽지 못하면 묻기만 한다
async function drawn(folder, ask, files) {
  const mark = async () =>
    hashOf(
      JSON.stringify([
        stamp(),
        ...files.map(key => dayOf(ask[key])),
        {...ask, ...Object.fromEntries(files.map(key => [key, path.relative(folder, ask[key])]))},
        ...(await Promise.all(files.map(async key => hashOf(await fs.promises.readFile(ask[key])))))
      ])
    )
  const name = await mark().catch(() => null)
  if (!name) return document(ask)
  const room = path.join(folder, DRAWN)
  const at = path.join(room, name + '.gz')
  try {
    const made = JSON.parse(await unzip(await fs.promises.readFile(at)))
    fs.promises.utimes(at, new Date(), new Date()).catch(() => {})
    return made
  } catch {}
  const made = await document(ask)
  const kept = keep(room, at, JSON.stringify(made), async () => (await mark()) === name)
    .catch(() => {})
    .finally(() => writing.delete(kept))
  writing.add(kept)
  return made
}

// 그사이 일을 지웠으면 일 폴더를 되살리지 않는다. 보는 사이 문서가 바뀌었으면 두지 않는다
async function keep(room, at, text, same) {
  await fs.promises.mkdir(room).catch(error => {
    if (error.code !== 'EEXIST') throw error
  })
  const next = `${at}.${process.pid}.tmp`
  try {
    await fs.promises.writeFile(next, await zip(text, {level: 1}))
    if (await same()) await fs.promises.rename(next, at)
  } finally {
    await fs.promises.rm(next, {force: true})
  }
  const all = await Promise.all(
    (await fs.promises.readdir(room)).map(async name => {
      const file = path.join(room, name)
      return {file, at: (await fs.promises.stat(file)).mtimeMs}
    })
  )
  for (const {file} of all.sort((a, b) => b.at - a.at).slice(KEEP)) await fs.promises.rm(file, {force: true})
}

module.exports = {drawn, dayOf, settled, DRAWN}

// 교무수첩의 메모. 교사가 적은 글 그대로 이 PC에 둔다. 학생 이름이 들 수 있어, AI에는 맡은 일처럼 교사가 묻거나 시킬 때만 가려서 간다.
// [{id, text, at: 적은 때, pin: 고정했는지, from: 대화로 적은 일의 번호(맡은 일의 from과 같다)}]
const fs = require('node:fs')
const path = require('node:path')
const {randomUUID} = require('node:crypto')
const {WorkError, alsoFrom, keep, now} = require('./document.cjs')
const NAME = '메모.json'
const MOST = 4000

function read(data) {
  const file = path.join(data, NAME)
  if (!fs.existsSync(file)) return []
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    throw new WorkError('메모를 적어 둔 파일을 읽지 못했습니다. 파일은 고치지 않고 그대로 두었습니다.')
  }
}
const write = (data, list) => keep(path.join(data, NAME), JSON.stringify(list, null, 1))

module.exports = {
  MOST,
  read,
  // id가 있으면 준 것만 고치고, 없으면 새로 적는다. 길면 자르지 않고 거절해 화면이 쓰던 글을 그대로 둔다.
  keep(data, {id, text, pin, from}) {
    const list = read(data)
    const old = id && list.find(m => m.id === id)
    if (id && !old) throw new WorkError('그새 지운 메모입니다.')
    const memo = old || {id: randomUUID(), text: '', at: now()}
    if (text !== undefined) memo.text = String(text).replace(/\r\n?/g, '\n').trim()
    if (!memo.text) throw new WorkError('메모를 적어 주세요.')
    if (memo.text.length > MOST) throw new WorkError('메모 하나에는 4,000자까지 적을 수 있습니다. 나눠 적어 주세요.')
    if (pin !== undefined) memo.pin = Boolean(pin)
    if (from) memo.from = alsoFrom(memo.from, from)
    write(data, old ? list : [memo, ...list])
    return memo.id
  },
  drop(data, id) {
    write(
      data,
      read(data).filter(m => m.id !== id)
    )
  },
  // 방금 지운 것을 그대로 되돌린다
  back(data, memo) {
    const list = read(data)
    if (!list.some(m => m.id === memo.id)) write(data, [...list, memo])
  }
}

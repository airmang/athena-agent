// 원격 대화의 문서. 대화마다 이 PC의 일 하나를 이어, 에이전트가 만든 문서를 아테나의 문서 칸(버전, 비교, 검산)에서 본다.
// 일은 원격 에이전트가 하고 아테나의 AI는 여기서 말하지 않는다. 문서가 오는 길은 둘이다: 이 PC의 결과 폴더에
// 저장한 것과, 답에 붙여 준 것(MEDIA:).
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {WorkError, document, hash, now, put, same, SOURCES, RESULTS, VERSIONS} = require('../document.cjs')
const {isTool} = require('../results.cjs')
const {MAIN, draftKind, newId, safe} = require('../work/common.cjs')
const {untaken} = require('../work/messages.cjs')
const {filesIn, isPaper} = require('./given.mjs')
const {Kit} = require('./kit.cjs')

const HEAD = '[아테나 문서]'
const GIVEN = '자료: '
const SPOT = '짚은 곳: '
const SAVE = '모두 선생님의 이 PC(device="user")에 있다.'
// 서버가 연달아 보낸 말을 하나로 합치기도 하므로, 덧붙인 것의 끝 줄(SAVE)까지만 뗀다
const TAIL = /\n*\[아테나 문서\]\n([^]*?\n모두 선생님의 이 PC\([^\n]*|[^]*$)/g
const baseOf = where => String(where).split(/[\\/]/).pop()
// 윈도가 따로 쓰는 이름(con.xlsx)은 파일이 되지 않는다
const fit = name => safe(name).replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.)/i, '$1_')
// 보낸 말에서 아테나가 덧붙인 것을 떼어, 넣은 자료의 이름(given)과 문서에서 짚은 곳(spots)만 남긴다
function split(said) {
  const given = []
  const spots = []
  const text = said.replace(TAIL, (_, more) => {
    for (const line of more.split('\n'))
      if (line.startsWith(GIVEN)) given.push(baseOf(line))
      else if (line.startsWith(SPOT)) spots.push(line.slice(SPOT.length))
    return ''
  })
  return {text, given, spots}
}

class Papers {
  constructor(works, chat) {
    Object.assign(this, {works, chat, turns: new Map(), kit: new Kit(works, this)})
  }
  // 이 대화에 이은 일. 대화가 정리되어 번호가 바뀌어도 뿌리의 번호로 찾는다
  find(view) {
    const key = this.chat.rootOf(view)
    return key && [...this.works.works.values()].find(w => w.remote?.at === view.place && w.remote.key === key)
  }
  open(view) {
    const found = this.find(view)
    if (found) return found
    const work = this.works._create(
      {id: newId(), session: null, ai: this.works.ai},
      {
        title: view.title || '원격 대화',
        protect: false,
        state: 'done',
        remote: {at: view.place, key: this.chat.rootOf(view)}
      }
    )
    this.works.save(work)
    return work
  }
  // 문서를 거두는 동안은 그 일을 하는 중으로 두어, 그사이 고치거나 적용하거나 옮기지 못하게 한다
  async #busy(work, job) {
    const {works} = this
    let over
    works.running.set(work.id, {over: new Promise(resolve => (over = resolve))})
    try {
      return await job()
    } finally {
      works.running.delete(work.id)
      over()
      if (!works.running.size) works.emit('idle')
      // 그사이 기다리던 메인 대화의 말과 예약한 일
      setImmediate(() => {
        works._next(works.works.get(MAIN))
        works.ring()
      })
    }
  }
  // 한 일의 폴더는 하나씩 만진다
  #inTurn(work, job) {
    const done = (this.turns.get(work.id) || Promise.resolve()).then(job)
    this.turns.set(
      work.id,
      done.catch(() => {})
    )
    return done
  }
  #still(gone = false) {
    if (this.works.moving || this.works.closing || gone)
      throw new WorkError('아테나가 자료를 옮기거나 끝내는 중이라 하지 않았다. 잠시 뒤 다시 한다.')
  }
  // 에이전트가 이 일의 폴더에서 문서 도구를 쓴다
  using(work, job) {
    return this.#inTurn(work, () => {
      const {works} = this
      this.#still(!works.works.has(work.id))
      return this.#busy(work, job)
    })
  }
  busy(work) {
    return this.chat.views().some(view => view.running && this.find(view) === work)
  }
  // 답이 끝났거나 대화를 열었다. 지난번에 본 뒤로 새로 준 문서와, 결과 폴더에 저장한 것을 거둔다
  // 전에 끝난 답의 파일은 저절로 받지 않는다. 그사이 선생님이 고친 문서를 옛것으로 덮지 않는다
  async settle(view) {
    if (view.place !== this.chat.place || (view.running && view.gave)) return // 하던 답이 끝나면 다시 온다
    const {gave, rows} = view
    const said = rows.findLastIndex(row => row.who === 'me') + 1
    const seen = rows.findLastIndex(row => row.at === view.seen)
    const from = seen >= 0 ? seen : gave && !view.seen ? 0 : said
    const all = rows
      .slice(from)
      .filter(row => row.who === 'remote')
      .flatMap(row =>
        filesIn(row.text)
          .files.filter(isPaper)
          .map(where => ({where, mark: `${row.at} ${where}`}))
      )
    const some = gave ? all.filter(({mark}) => !gave.has(mark)) : []
    view.gave = new Set([...(gave || []), ...all.map(({mark}) => mark)])
    view.seen = rows.at(-1)?.at
    if (!view.running) await this.gather(view, [...new Set(some.map(({where}) => where))])
  }
  // wheres: 에이전트가 있는 컴퓨터의 파일. 받아서 함께 거둔다. 같은 이름이면 그 문서의 다음 버전이 된다
  async gather(view, wheres = []) {
    if (!wheres.length && !this.find(view)) return
    const work = this.open(view)
    const {title} = view
    const {works} = this
    const why = []
    await this.#inTurn(work, async () => {
      const {remote} = work
      // 아직 놓지 못한 것은 일에 적어 두어, 대화를 떠나거나 앱을 꺼도 다음에 이어 받는다
      remote.late = [...new Set([...(remote.late || []), ...wheres])]
      const wait = held => {
        works.save(work, work.updated)
        why.push(
          `"${held.name}" 문서에 적용을 기다리는 내용이 있어 그 뒤에 만든 문서는 아직 거두지 않았습니다. 적용하거나 버린 뒤 다음 말을 보내면 거둡니다.`
        )
      }
      if (works._held(work)) return wait(works._held(work))
      const room = await fs.promises.mkdtemp(path.join(os.tmpdir(), '아테나 받기-'))
      try {
        const got = await this.#fetch(work, room, remote.late, why)
        if (!works.works.has(work.id)) return
        if (works.closing || works.moving || works.running.has(work.id)) return works.save(work, work.updated)
        const before = work.messages.length
        const changed = []
        const skipped = new Set()
        const collect = async () => {
          this.#unreject(work)
          const one = await works._collect(work, '에이전트가 만듦')
          changed.push(...one.changed)
          for (const name of one.skipped) skipped.add(name)
        }
        await this.#busy(work, async () => {
          await collect() // 폴더에 있던 것을 먼저 거둔 뒤에 받은 것을 놓는다
          if (got.some(Boolean) && works._held(work)) return wait(works._held(work))
          // 연결이 바뀌거나 끊겨 못 받은 것은 다음에 다시 받는다
          const cut = this.chat.state !== 'on' || this.chat.place !== remote.at
          remote.late = cut ? remote.late.filter((_, n) => !got[n]) : []
          if (!got.some(Boolean)) return
          fs.mkdirSync(works.desk(work, RESULTS), {recursive: true})
          for (const name of got.filter(Boolean))
            try {
              put(path.join(room, name), works.desk(work, RESULTS, name))
            } catch (error) {
              console.error(error)
              why.push(`"${name}" 문서를 이 PC의 폴더에 놓지 못했습니다. 열어 둔 프로그램이 있으면 닫아 주세요.`)
            }
          await collect()
        })
        why.push(
          ...work.messages
            .slice(before)
            .filter(m => m.who === 'app')
            .map(m => m.text),
          untaken(skipped).trim()
        )
        if (title) work.title = title
        if (changed.length)
          work.messages.push({who: 'agent', at: now(), text: '원격 에이전트가 만든 문서입니다.', documents: changed})
        works.save(work, changed.length ? undefined : work.updated)
      } finally {
        await fs.promises.rm(room, {recursive: true, force: true})
      }
    })
    const told = why.filter(Boolean).join('\n')
    if (told) this.chat.note(view, told)
  }
  // 바꿀 내용을 버리면 일은 그 사본을 다음 말 때 새로 놓으려고 견줄 기준을 비운다. 그전에 에이전트가 다시 저장한 것이 있으면
  // 지금 버전에 이은 것이다
  #unreject(work) {
    for (const doc of work.documents) {
      const copy = work.desk.files[doc.name]
      // 버린 뒤 선생님이 고쳤으면 그 위에 올리지 않고 다른 이름으로 거두게 둔다
      if (!copy || copy.folder || copy.sent || !doc.versions.at(-1).ai) continue
      const at = this.works.desk(work, RESULTS, copy.name)
      if (fs.existsSync(at) && hash(at) !== copy.made) copy.sent = doc.versions.at(-1).hash
    }
  }
  // 받은 것의 이름. 받지 못한 자리는 비워 둔다
  async #fetch(work, room, wheres, why) {
    const got = []
    for (const where of wheres) {
      const {name, ext} = path.parse(fit(baseOf(where)))
      let as = name + ext
      for (let n = 2; got.includes(as); n++) as = `${name} (${n})${ext}`
      try {
        if (this.chat.place !== work.remote.at) throw new WorkError('그새 다른 서버나 에이전트로 바뀌었습니다.')
        await this.chat.file(where, path.join(room, as))
        got.push(as)
      } catch (error) {
        if (!(error instanceof WorkError)) console.error(error)
        got.push('')
        why.push(
          `"${as}" 문서를 받지 못해 문서 칸에 넣지 못했습니다. ${error instanceof WorkError ? error.message : ''}`
        )
      }
    }
    return got
  }
  // 세특 초안과 채점표는 하나씩 확인한 것만 내보내므로 통째로 받지 않는다(기준.md)
  async save(view, where, to) {
    if (!/\.xlsx$/i.test(baseOf(where))) return this.chat.file(where, to)
    const no =
      '세특 초안과 채점표는 통째로 받지 않습니다. "문서 칸에 넣기"를 눌러 하나씩 확인한 뒤 거기서 내보내 주세요.'
    // 한 번 세특이나 채점표였던 문서는 머리글이 달라져도 그렇게 본다(score.cjs의 _setuk)
    // 같은 이름을 함께 주면 번호를 붙여 넣는다(#fetch)
    const bare = name => name.replace(/ \(\d+\)(?=\.\w+$)/, '')
    const kin = (this.find(view)?.documents || []).filter(d => same(bare(d.name), bare(fit(baseOf(where)))))
    if (kin.some(d => [...d.versions, d.pending].some(v => v?.setuk))) throw new WorkError(no)
    const room = await fs.promises.mkdtemp(path.join(os.tmpdir(), '아테나 받기-'))
    const file = path.join(room, 'a.xlsx')
    try {
      await this.chat.file(where, file)
      const kind = await document({do: 'setuk', path: file}).then(draftKind, error => {
        console.error(error)
        throw new WorkError('엑셀 파일을 읽지 못해 받지 않았습니다. "문서 칸에 넣기"를 눌러 확인해 주세요.')
      })
      if (kind) throw new WorkError(no)
      put(file, to)
    } finally {
      await fs.promises.rm(room, {recursive: true, force: true})
    }
  }
  // 말을 보내기 전. 넣은 자료의 사본과, 선생님이 고친 문서의 최신 버전을 에이전트가 볼 폴더에 두고 그 자리를 말 끝에 적는다
  // spot: 선생님이 문서에서 짚은 곳(화면의 ui.spot)과 그 문서의 일(work)
  async pack(view, text, files = [], spot = null) {
    if (!files.length && !spot && !this.find(view)) return text
    const work = this.open(view)
    // 일하는 중에 보탠 말이면 쓰고 있는 문서를 건드리지 않는다
    const {running} = view
    if (running && spot)
      throw new WorkError('에이전트가 일하는 중에는 짚은 곳을 보내지 않습니다. 답이 끝난 뒤에 다시 보내 주세요.')
    if (running && !files.length) return text // 도는 도구를 기다리지 않고 바로 보탠다
    if (!running) {
      await this.gather(view) // 아직 거두지 않은 결과를 덮지 않는다
      const held = this.works._held(work)
      if (held)
        throw new WorkError(`"${held.name}" 문서에 확인을 기다리는 바꿀 내용이 있습니다. 먼저 적용하거나 버려 주세요.`)
    }
    const lines = await this.#inTurn(work, async () => {
      this.works.absorb(work)
      // 다른 PC에서 옮겨 온 일에는 폴더가 아직 없다
      fs.mkdirSync(this.works.desk(work, RESULTS), {recursive: true})
      if (!running) this.#renew(work)
      const spots = spot ? await this.#spots(work, spot) : []
      const taken = this.#take(work, files) // 짚은 곳이 맞지 않아 보내지 않을 말의 자료는 두지 않는다
      view.telling = running ? [] : (work.remote.edited || []).filter(name => work.desk.files[name])
      const edited = view.telling.map(name => this.works.desk(work, RESULTS, work.desk.files[name].name))
      this.works.save(work, work.updated)
      return [...taken.map(at => GIVEN + at), ...edited.map(at => `선생님이 고친 문서: ${at}`), ...spots]
    })
    if (!lines.length) return text
    return [
      `${text}\n`,
      HEAD,
      ...lines,
      `${SAVE} 고치거나 새로 만든 문서는 이 PC의 이 폴더에 저장한다: ${this.works.desk(work, RESULTS)}`
    ].join('\n')
  }
  // 서버가 말을 받았다. 그 말로 알린 고친 문서는 다시 알리지 않는다
  told(view) {
    const work = this.find(view)
    if (!work || !view.telling?.length) return
    work.remote.edited = work.remote.edited.filter(name => !view.telling.includes(name))
    view.telling = []
    try {
      this.works.save(work, work.updated)
    } catch (error) {
      console.error(error) // 말은 이미 갔다. 다음에 한 번 더 알릴 뿐이다
    }
  }
  // 폴더는 베끼지 않고 그 자리를 알린다. 이미 넣은 파일이면 에이전트가 바꾸지 않은 앞의 사본을 쓴다
  #take(work, files) {
    const {works} = this
    const at = works.folder(work, SOURCES)
    const desk = works.desk(work, SOURCES)
    fs.mkdirSync(desk, {recursive: true})
    return files.map(file => {
      if (fs.statSync(file).isDirectory()) return file
      const mark = hash(file)
      const had = fs
        .readdirSync(at)
        .find(
          name =>
            baseOf(file) === name &&
            [path.join(at, name), path.join(desk, name)].every(
              one => fs.statSync(one, {throwIfNoEntry: false})?.isFile() && hash(one) === mark
            )
        )
      const [name] = had ? [had] : works._accept(work, [file])
      if (!fs.existsSync(path.join(desk, name))) put(path.join(at, name), path.join(desk, name))
      work.desk.sources[name] = name
      return path.join(desk, name)
    })
  }
  // 짚은 곳마다 한 줄. 자리는 아테나의 문서 도구가 쓰는 이름 그대로이고, 세특이면 누구의 칸인지도 적는다
  async #spots(work, spot) {
    const {works} = this
    const moved = '문서가 그사이 바뀌었습니다. 다시 선택해 주세요.'
    if (spot.work !== work.id) throw new WorkError(moved)
    const doc = works._doc(work, spot.document)
    const latest = doc.versions.at(-1)
    if (latest.n !== spot.version) throw new WorkError(moved)
    if (latest.localRoster)
      throw new WorkError('명단을 채운 문서는 AI에게 보내지 않습니다. 선택한 곳을 직접 고쳐 주세요.')
    const at = works.desk(work, RESULTS, work.desk.files[doc.name]?.name || doc.name)
    if (!fs.existsSync(at)) put(works.folder(work, VERSIONS, latest.file), at)
    const book = /\.xlsx$/i.test(doc.name) && (await document({do: 'setuk', path: at}))
    if (works._doc(work, spot.document).versions.at(-1) !== latest) throw new WorkError(moved) // 읽는 사이 고쳤다
    const rows = book.setuk?.rows || []
    // 화면은 시트를 차례로 부르고(0!B3), 엑셀 도구는 이름으로 부른다
    const named = ref => (book ? ref.replace(/^\d+/, n => book.sheets[n]) : ref)
    const line = ref => ref.replace(/![A-Z]+(?=\d+$)/, '!')
    return [
      ...[spot, ...(spot.more || [])].map(p => {
        const row = rows.find(r => line(r.spot) === line(p.spot))
        const who = row && `${row['학번']} ${row['이름']} 학생, `
        return `${SPOT}${who || ''}${named(p.spot)} | ${JSON.stringify(p.text)}`
      }),
      `짚은 곳은 이 문서에 있다(자리 | 지금 글): ${at}. 기본은 짚은 곳만 고친다. 그 때문에 다른 자리의 글이나 숫자가 틀리게 되면 함께 고치고 알린다.`
    ]
  }
  // 고친 문서를 놓고, 에이전트에게 아직 알리지 않은 것(remote.edited)으로 적는다
  #renew(work) {
    const {works} = this
    for (const doc of work.documents) {
      const latest = doc.versions.at(-1)
      const copy = work.desk.files[doc.name]
      // 명단을 채운 문서는 이 PC에만 둔다(기준.md)
      if (isTool(doc) || latest.localRoster || copy?.folder || copy?.sent === latest.hash) continue
      const name = copy?.name || doc.name
      const to = works.desk(work, RESULTS, name)
      put(works.folder(work, VERSIONS, latest.file), to)
      work.desk.files[doc.name] = {name, sent: latest.hash, made: hash(to)}
      work.remote.edited = [...new Set([...(work.remote.edited || []), doc.name])]
    }
  }
  // 이 PC에서 명령을 돌리는 에이전트의 일. session: 그 명령을 부탁한 대화
  workOf(session) {
    const view = this.chat.viewOf(session)
    if (!view?.key)
      throw new WorkError(
        '어느 대화인지 알 수 없다. 만든 문서는 답에 MEDIA:경로로 붙여 주면 아테나의 문서 칸에 들어간다.'
      )
    this.#still()
    return this.open(view)
  }
  // 문서를 둘 자리
  place(session) {
    const work = this.workOf(session)
    for (const name of [SOURCES, RESULTS]) fs.mkdirSync(this.works.desk(work, name), {recursive: true})
    return `받은 자료: ${this.works.desk(work, SOURCES)}
만든 문서를 저장할 곳: ${this.works.desk(work, RESULTS)}
여기에 저장한 문서는 답이 끝나면 아테나의 문서 칸에 새 버전으로 보인다. 고칠 때도 이 폴더의 파일을 같은 이름으로 고친다.`
  }
}

module.exports = {Papers, split}

// 원격 에이전트가 이 PC에서 부르는 아테나의 문서 도구와 학교 업무 스킬. 도구는 아테나의 일이 쓰는 것 그대로(tools.cjs)이고,
// 그 대화에 이은 일의 폴더에서만 움직인다. 교무수첩 문(door.cjs)이 부탁을 넘겨준다.
const fs = require('node:fs')
const path = require('node:path')
const {WorkError, SOURCES, RESULTS, DRAFTS, FORMS, SHARED} = require('../document.cjs')
const {GUIDE} = require('../prompts.cjs')
const {placedAs} = require('../work/common.cjs')

const SERVERS = ['school-office', 'hwpx-school', 'hwpx-tools']
// 아테나의 설정과 다른 일을 다루는 것, 이 문에 따로 있는 것
const SKIP = ['app_read', 'app_change', 'works_past', 'script_run', 'timetable_read', 'school_calendar']
const ABOUT = '문서 안내' // 스킬처럼 읽는, 도구를 고르고 문서를 만드는 법
const SECTIONS = ['문서마다', '한글 문서 고치기']
const line = text => String(text || '').split('\n')[0]

class Kit {
  constructor(works, papers) {
    Object.assign(this, {works, papers, calls: 0, opening: new Map()})
  }
  // 부탁 둘이 겹쳐도 방은 하나만 연다
  #room(work) {
    const old = this.works.rooms.get(work.id)
    if (old && !old.closed) return old
    if (!this.opening.has(work.id))
      this.opening.set(
        work.id,
        this.#open(work).finally(() => this.opening.delete(work.id))
      )
    return this.opening.get(work.id)
  }
  async #open(work) {
    const {works} = this
    for (const name of [SOURCES, FORMS, SHARED, DRAFTS, RESULTS])
      fs.mkdirSync(works.desk(work, name), {recursive: true})
    await works.hub.open(works.desk(work, '앱.json'), work.id)
    const room = works.tools.room(
      works
        ._servers(work)
        .filter(s => SERVERS.includes(s.name))
        .map(s => ({...s, skip: SKIP})),
      {cwd: works.desk(work), env: works.hermes.env(), busy: () => this.papers.busy(work)}
    )
    works.rooms.set(work.id, room)
    return room
  }
  // 학교 양식과 공통 자료, 도구가 읽을 수 있게 바꾼 자료를 그 일의 폴더에 둔다
  async #lay(work) {
    const {works} = this
    const had = (work.desk.forms ??= {})
    const now = {}
    for (const [folder, list, copy] of [
      [FORMS, works.school.forms(), 'copyForm'],
      [SHARED, works.school.shared(), 'copyShared']
    ])
      for (const {name, hash} of list) {
        const key = `${folder}/${name}`
        const as = placedAs(name)
        const at = works.desk(work, folder, as)
        if (had[key]?.hash !== hash || !fs.existsSync(at)) {
          if (!works.school[copy](name, works.desk(work, folder, name))) continue
          if (as !== name) await this.#plain(work, folder, name)
        }
        now[key] = {hash, as}
      }
    for (const [key, {as}] of Object.entries(had))
      if (!now[key]) fs.rmSync(works.desk(work, key.split('/')[0], as), {force: true})
    work.desk.forms = now
    for (const name of fs.readdirSync(works.desk(work, SOURCES)))
      if (/\.(hwp|xls|docx)$/i.test(name) && !fs.existsSync(works.desk(work, SOURCES, placedAs(name))))
        await this.#plain(work, SOURCES, name)
    works.save(work, work.updated)
  }
  // 바꾸지 못하면 원본만 둔다
  #plain(work, folder, name) {
    return this.works._plain(this.works.desk(work, folder, name), this.works.desk(work, folder)).catch(console.error)
  }
  // 켜지지 않는 도구 묶음이 있어도 나머지는 쓴다
  #tools(room) {
    return Promise.all(
      SERVERS.map(server =>
        room.list(server).then(
          ({tools}) => ({server, tools}),
          error => {
            console.error(error)
            return {server, tools: []}
          }
        )
      )
    )
  }
  // find: 도구의 이름이나 낱말. 이름을 정확히 주면 쓰는 법을 모두 준다
  async list(session, find = '') {
    const work = this.papers.workOf(session)
    const room = await this.#room(work)
    const all = await this.#tools(room)
    const words = String(find).trim().toLowerCase().split(/\s+/).filter(Boolean)
    const tools = all.flatMap(({tools}) => tools)
    const exact = tools.find(t => t.name === words[0])
    if (exact)
      return `${exact.name}\n${exact.description}\n\nwith에 줄 것(JSON Schema):\n${JSON.stringify(exact.inputSchema)}`
    const row = t => `- ${t.name}: ${line(t.description)}`
    if (words.length)
      return (
        tools
          .filter(t => words.some(w => `${t.name} ${t.description}`.toLowerCase().includes(w)))
          .map(row)
          .join('\n') || '그런 도구가 없다.'
      )
    const [office, school, hwpx] = all.map(({tools}) => tools)
    return `${[...office, ...school].map(row).join('\n')}

한글 문서의 세부 편집(표 서식, 쪽 설정, 머리말, 그림, 수식 등) 도구가 ${hwpx.length}개 더 있다. {"do":"tools","find":"머리말"}처럼 낱말로 찾는다.
도구 하나의 쓰는 법: {"do":"tools","find":"도구 이름"}`
  }
  // gone: 부탁한 쪽이 떠났는지
  async call(session, name, given = {}, gone = () => false) {
    const work = this.papers.workOf(session)
    const id = ++this.calls
    const {result, error} = await this.papers.using(work, async () => {
      if (gone()) throw new WorkError('기다리던 쪽이 떠나 하지 않았다.')
      // 차례가 온 뒤에 방을 얻는다. 앞의 부탁이 떠나며 닫은 방을 쓰지 않는다
      const room = await this.#room(work)
      // 켜지다 멈춘 도구는 그만두라는 말을 듣지 못한다. 방을 닫으면 바로 풀리고, 다음 부탁 때 새로 연다
      const watch = setInterval(() => {
        if (!gone()) return
        clearInterval(watch)
        room.close()
      }, 500)
      try {
        const {server} = (await this.#tools(room)).find(({tools}) => tools.some(t => t.name === name)) || {}
        if (gone()) throw new WorkError('기다리던 쪽이 떠나 하지 않았다.')
        if (!server) throw new WorkError('그런 도구가 없다. {"do":"tools"}로 이름을 본다.')
        await this.#lay(work)
        return await room.answer(server, session, {id, method: 'tools/call', params: {name, arguments: given}})
      } finally {
        clearInterval(watch)
      }
    })
    if (error) throw new WorkError(error.message)
    const text = (result.content || []).map(c => c.text ?? `(${c.type})`).join('\n')
    if (result.isError) throw new WorkError(text)
    return text || '했다.'
  }
  // 스킬의 글. name이 없으면 목록
  skill(name, file = 'SKILL.md') {
    const {hermes} = this.works
    const all = hermes.manuals()
    if (!name)
      return [`- ${ABOUT}: 문서마다 어떤 도구로 어떻게 만드는지. 문서를 처음 만들기 전에 읽는다.`]
        .concat(all.map(s => `- ${s.name}: ${line(s.about)}`))
        .join('\n')
    if (name === ABOUT)
      return SECTIONS.map(title => GUIDE.match(new RegExp(`^## ${title}\\n[^]*?(?=^## )`, 'm'))[0])
        .join('')
        .trim()
    const skill = all.find(s => s.name === name)
    if (!skill) throw new WorkError('그런 스킬이 없다. {"do":"skill"}로 이름을 본다.')
    if (!skill.files.includes(file)) throw new WorkError(`그 스킬에 든 파일은 ${skill.files.join(', ')}이다.`)
    const text = fs.readFileSync(path.join(skill.at, file), 'utf8')
    const more = skill.files.filter(f => f !== file)
    return file === 'SKILL.md' && more.length
      ? `${text.trim()}\n\n(이 스킬의 다른 파일: ${more.join(', ')}. {"do":"skill","name":"${name}","file":"파일"}로 읽는다)`
      : text
  }
}

module.exports = {Kit, SKIP}

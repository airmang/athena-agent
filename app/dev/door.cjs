// 개발자 모드의 교무수첩 문. 바깥 헤르메스의 에이전트가 이 PC의 명령 하나(~/.athena/athena)로 교무수첩과
// 시간표를 읽고 적는다. 하는 일은 대화로 바꾸는 통로(change.cjs)의 항목 그대로다.
// 이 문만 다른 것: 말하는 중인 일이 없어도 되고, 가리지 않고, 묻지 않고 바로 한다. 대신 바꾸기 전 글을 이 PC에 적어 둔다.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {ITEMS} = require('../change.cjs')
const {WorkError, now} = require('../document.cjs')
const lessons = require('../lessons.cjs')
const memos = require('../memos.cjs')

const WHO = '개발자'
const FILE = path.join(os.homedir(), '.athena', 'athena')
const LOG = '게이트웨이 기록.jsonl'
const MOST = 2e6 // 기록이 이보다 커지면 오래된 앞 절반을 버린다
// 이름: [change.cjs의 항목, 그 항목이 적힌 것]
const THINGS = {
  '할 일': ['맡은 일', school => school.duties()],
  메모: ['메모', school => memos.read(school.data)],
  '수업 메모': [
    '수업 메모',
    school =>
      lessons
        .read(school.data)
        .flatMap(({class: group, subject, notes}) => notes.map(n => ({class: group, subject, ...n})))
  ],
  업무분장: ['업무분장', school => [school.charge()]],
  '교시 시각': ['교시 시각', school => [school.bells()]]
}
// 저장하지 않는 "보호 끈 메인". open이면 보호를 켠 일에서 적은 글도 보인다(work/talk.cjs의 shut)
const ME = {id: 'main', protect: false, open: true, messages: []}
const fit = how =>
  how.replaceAll('app_read', 'read').replaceAll('"맡은 일"', '"할 일"').replaceAll('맡은 일이 없다', '할 일이 없다')

const HELP = `아테나 교무수첩 쓰는 법. 선생님의 학교 PC에서 아테나가 켜져 있을 때만 된다.
학교 PC의 터미널에서 아래처럼 JSON 하나를 넘긴다. 한글은 그대로 쓴다.

sh ~/.athena/athena <<'END'
{"do":"read","what":"할 일"}
END

읽기: {"do":"read","what":이름}. 메모는 "find"에 찾을 낱말이나 "최근"을 준다.
시간표: {"do":"read","what":"시간표","day":"2027-03-19"} (그날이 든 주. 비우면 이번 주. 읽기만 된다)
학사일정: {"do":"read","what":"학사일정","start":"2027-03-01","end":"2027-03-31"} (읽기만 된다)
바꾸기: {"do":"change","what":이름,"change":{...}}. 묻지 않고 바로 바뀐다. 고치거나 지우기 전에 read로 번호와 지금 글을 본다.
문서를 둘 자리: {"do":"work"} 이 대화에서 받은 자료와 만든 문서를 두는 이 PC의 폴더를 알려 준다. 거기에 저장한 문서는 답이 끝나면 아테나의 문서 칸에 새 버전으로 보인다.
문서 도구: {"do":"tools"} 한글, 엑셀, 발표 자료를 만들고 고치는 도구의 이름. {"do":"tools","find":"도구 이름"}은 쓰는 법이다.
도구 부르기: {"do":"tool","name":"sheet_build","with":{...}} 이 대화의 폴더에서만 움직이고, path와 name에는 파일 이름만 적는다. 긴 문서를 짜는 도구는 몇 분 걸리니 명령의 제한 시간을 넉넉히 준다.
학교 업무 방법: {"do":"skill"} 목록. {"do":"skill","name":"setuk"}은 세특을 쓰는 법이다.
지난 기록: {"do":"log"} 이 문으로 바꾼 것과 바꾸기 전 글. 잘못 바꾼 것을 되찾을 때 본다.

${Object.entries(THINGS)
  .map(([name, [item]]) => `[${name}] ${fit(ITEMS[item].how)}`)
  .join('\n\n')}

지킬 것
- 선생님이 시키지 않은 것은 적거나 고치거나 지우지 않는다.
- 업무포털(나이스, 에듀파인)은 자동으로 조작하지 않는다.
- 한글, 엑셀 같은 문서를 만들거나 고치면 do가 work일 때 알려 준 폴더에 저장한다. 학교 PC가 아닌 곳에서 만들었으면 답에 MEDIA:경로로 붙인다. 둘 다 아테나의 문서 칸에 들어간다.
- 한글, 엑셀, 발표 자료를 만들 때는 먼저 "문서 안내" 스킬을 읽고, 직접 코드를 짜기보다 이 도구를 먼저 쓴다. 한글 문서의 서식과 학교 양식을 도구가 갖춘다. 스킬이나 안내에 나온 도구가 목록에 없으면 네 도구로 한다.
- 세특, 행발, 창체, 채점을 맡으면 그 스킬(setuk, record-writing, grading)을 먼저 읽고 그대로 한다. 초안은 엑셀로만 만들고, 답에 초안 전문이나 MEDIA로 붙이지 않는다. 선생님이 아테나의 문서 칸에서 한 명씩 확인하고 내보낸다.
- 선생님이 말에 "짚은 곳"을 붙여 보내면 그 자리를 바로 고친다. 자리는 한글과 발표 자료 도구의 spot, 엑셀의 시트!칸과 같다.
- 여기서는 이름을 가리지 않는다. [학생1] 같은 표시 이야기는 넘긴다.
- 그 폴더 말고는 아테나의 자료 폴더를 직접 열거나 고치지 않는다. 다른 파일도 AppData 아래에는 두지 않는다. 선생님이 쓰는 다른 프로그램에서 보이지 않을 수 있다.`

const local = date => date.toLocaleDateString('sv')
const dayName = key => `${key}(${'일월화수목금토'[new Date(`${key}T00:00`).getDay()]})`
const plus = (key, n) => {
  const day = new Date(`${key}T00:00`)
  day.setDate(day.getDate() + n)
  return local(day)
}

class Door {
  constructor(works, file = FILE) {
    Object.assign(this, {works, file, turn: Promise.resolve()})
  }
  // 앱을 켤 때마다 열쇠가 바뀌어 셸 파일도 새로 적는다
  async open() {
    const {port, key} = await this.works.hub.key(WHO)
    this.works.door = (ask, gone) => this.answer(ask, gone)
    fs.mkdirSync(path.dirname(this.file), {recursive: true})
    fs.writeFileSync(
      this.file,
      `#!/bin/sh
# 아테나의 개발자 모드가 켤 때마다 새로 적는다. 고치지 않는다.
{ printf '{"key":"${key}","talk":"%s","ask":' "$ATHENA_TALK"; if [ "$1" = help ]; then printf '{"do":"help"}'; else cat; fi; printf '}'; } |
  curl -sS --noproxy '*' --max-time 1800 --data-binary @- http://127.0.0.1:${port}/ ||
  { echo '아테나에 닿지 못했다. 학교 PC에서 아테나가 켜져 있고 개발자 모드가 켜져 있는지 선생님께 여쭌다.'; exit 1; }
`,
      {mode: 0o600}
    )
  }
  shut() {
    this.works.hub.drop(WHO)
    this.works.door = null
    fs.rmSync(this.file, {force: true})
  }
  // 하나씩 한다. 읽고 고치는 사이에 다른 부탁이 끼지 않게 한다
  // talk: 이 PC의 명령을 부탁한 대화(device.cjs)
  async answer({ask, talk}, gone) {
    if (ask && JSON.stringify(ask).includes('\ufffd'))
      throw new WorkError('한글이 깨져서 왔다. 아무것도 바꾸지 않았다. UTF-8로 다시 보낸다.')
    // 문서 도구는 오래 걸릴 수 있어 교무수첩을 기다리게 하지 않는다. 한 일 안에서는 차례대로 한다(papers.cjs)
    if (['work', 'tools', 'tool', 'skill'].includes(ask?.do)) return this.#paper(ask, talk, gone)
    const out = this.turn.then(() => this.#do(ask))
    this.turn = out.catch(() => {})
    return out
  }
  async #paper({do: act, name, file, find, with: given}, talk, gone) {
    if (!this.papers) throw new WorkError('아테나가 원격 게이트웨이에 연결되어 있지 않다.')
    const {kit} = this.papers
    if (act === 'work') return this.papers.place(talk)
    if (act === 'skill') return kit.skill(name, file)
    if (act === 'tools') return kit.list(talk, find)
    return kit.call(talk, name, given, gone)
  }
  async #do(ask) {
    if (!ask || typeof ask !== 'object') throw new WorkError('물음을 JSON으로 준다. athena help로 쓰는 법을 본다.')
    const {do: act, what, find = '', change} = ask
    if (act === 'help') return HELP
    if (act === 'log') return this.#log()
    if (act === 'read' && what === '시간표') return this.#week(ask.day)
    if (act === 'read' && what === '학사일정') return this.#year(ask)
    if (!['read', 'change'].includes(act) || !Object.hasOwn(THINGS, what))
      throw new WorkError(
        `do는 read, change, work, tools, tool, skill, log, help이고 what은 ${Object.keys(THINGS).join(', ')}, 시간표, 학사일정 가운데 하나다.`
      )
    const [name, kept] = THINGS[what]
    const item = ITEMS[name]
    if (act === 'read') {
      const word = String(find).trim()
      const words =
        item.finds && !['', '최근'].includes(word) ? word.split(/\s+/).map(word => ({word, typed: true})) : null
      const rows = (await item.read(this.works, ME, words, word))
        .map(row => [].concat(row).map(p => (p.own === undefined ? p : {was: p.own, now: p.own})))
        // 이은 자료에는 다른 일의 제목이 들어 있다
        .filter(row => row[0] !== '이은 자료 | ')
      const text = (words ? item.finds(rows, words) : rows).map(row => row.map(p => p.now ?? p).join('')).join('\n')
      return `${text.trim() || '아직 없다.'}\n\n바꾸는 법: ${fit(item.how)}`
    }
    if (!change || typeof change !== 'object' || Array.isArray(change))
      throw new WorkError(`change에 바꿀 것을 준다. ${fit(item.how)}`)
    if (change.delete !== undefined && typeof change.delete !== 'boolean')
      throw new WorkError('delete는 따옴표 없는 true나 false다. 아무것도 바꾸지 않았다.')
    if (this.works.moving || this.works.closing)
      throw new WorkError('아테나가 자료를 옮기거나 끝내는 중이라 바꾸지 않았다. 잠시 뒤 다시 한다.')
    const plan = await item.plan(this.works, change, change.text, ME)
    if (plan.diff?.length && plan.diff.every(({was, now}) => was === now))
      throw new WorkError('이미 그대로라 바꿀 것이 없다.')
    const file = path.join(this.works.school.data, LOG)
    const lines = () => kept(this.works.school).map(one => JSON.stringify(one))
    const was = lines()
    fs.appendFileSync(file, '') // 적어 둘 수 없으면 바꾸지 않는다
    await plan.run(undefined, ME)
    const is = lines()
    const only = (some, other) => some.filter(line => !other.includes(line)).map(line => JSON.parse(line))
    fs.appendFileSync(file, JSON.stringify({at: now(), what, change, was: only(was, is), now: only(is, was)}) + '\n')
    if (fs.statSync(file).size > MOST) {
      const all = fs.readFileSync(file, 'utf8').trimEnd().split('\n')
      fs.writeFileSync(file, all.slice(Math.ceil(all.length / 2)).join('\n') + '\n')
    }
    this.works.emit('settings') // 열어 둔 교무수첩과 오늘 화면이 새로 읽는다
    return fit(plan.done)
  }
  #log() {
    const file = path.join(this.works.school.data, LOG)
    const all = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : ''
    return all.split('\n').slice(-20).join('\n') || '아직 바꾼 것이 없다.'
  }
  async #week(day) {
    if (day && !this.works.realDay(String(day))) throw new WorkError('day는 2027-03-19처럼 달력에 있는 날짜로 준다.')
    const clock = await this.works.school.timetable()
    if (!clock.found || clock.error || !clock.teachers?.includes(clock.teacher))
      return '시간표가 연결되어 있지 않거나 읽지 못했다. 빈 시간을 짐작하지 말고, 아테나의 교무수첩 > 시간표에서 확인해 달라고 한다.'
    const asked = day ? String(day) : local(new Date())
    const nth = new Date(`${asked}T00:00`).getDay()
    const monday = plus(asked, 1 - nth) // 일요일은 다음 주로 본다
    const week = clock.weeks.find(w => w.monday === monday)
    if (!week?.known) return `${monday}에 시작하는 주의 시간표는 아직 받지 못했다. 다른 주로 짐작하지 않는다.`
    const name = l => `${l.period}교시 ${l.subject} ${l.class}`.trim()
    return [
      `${clock.teacher} 선생님의 ${monday} 주 시간표(오늘 ${dayName(local(new Date()))})`,
      ...[1, 2, 3, 4, 5].flatMap(n => {
        const all = week.lessons.filter(l => l.day === n).sort((a, b) => a.period - b.period)
        const some = all.filter(l => !l.gone)
        const hours = week.hours[n - 1]
        const free = Array.from({length: hours}, (_, k) => k + 1).filter(p => !some.some(l => l.period === p))
        const head = dayName(plus(monday, n - 1))
        return hours || some.length
          ? [
              `${head} ${hours}교시까지 | ${some.map(name).join(', ') || '수업 없음'} | 빈 교시 ${free.join(', ') || '없음'}`,
              ...all.filter(l => l.gone).map(l => `  이번 주에는 빠짐: ${name(l)}`),
              ...some
                .filter(l => l.from)
                .map(l => `  옮겨 옴: ${name(l)} (${l.from[0]}월 ${l.from[1]}일 ${l.from[2]}교시에서)`)
            ]
          : [`${head} 수업 없는 날`]
      })
    ].join('\n')
  }
  #year({start, end}) {
    if (![start, end].every(day => this.works.realDay(String(day))))
      throw new WorkError('start와 end를 2027-03-19처럼 달력에 있는 날짜로 준다.')
    const kept = this.works.school.keptCalendar()
    if (!kept) return '학사일정을 아직 받지 못했다. 아테나의 교무수첩 > 학사일정에서 학교를 정해 달라고 한다.'
    const some = kept.events.filter(e => e.day >= start && e.day <= end)
    return [
      `${kept.school} 학사일정(받은 때 ${kept.at})`,
      ...some.map(e => {
        const about = [e.off && '쉬는 날', e.grades?.length && `${e.grades.join('·')}학년`, e.note].filter(Boolean)
        return `${dayName(e.day)} ${e.name}${about.length ? ` (${about.join(', ')})` : ''}`
      }),
      ...(some.length
        ? []
        : [
            `이 기간에는 올라온 일정이 없다. 일정이 없는 날이라고 단정하지 않는다. 올라온 마지막 일정은 ${kept.events.at(-1)?.day || '없음'}이다.`
          ])
    ].join('\n')
  }
}

module.exports = {Door, FILE, HELP, LOG, WHO}

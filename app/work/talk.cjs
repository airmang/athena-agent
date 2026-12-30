// 메인 대화, 그리고 일이 끝난 것을 메인에 알리기
const {randomUUID} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const {realDay} = require('../school.cjs')
const prompts = require('../prompts.cjs')
const {calledIn} = require('../pick.mjs')
const {planned} = require('../plan.mjs')
const {extrasOf} = require('../duty.mjs')
const {WorkError, now, SOURCES, RESULTS, FORMS, SHARED} = require('../document.cjs')
const {placeholder} = require('../guard.cjs')
const {TIDY, guideOf, MAIN, dayOf, PHOTO} = require('./common.cjs')
const {
  halted,
  cut,
  confirmedTitle,
  reading,
  whose,
  joins,
  leftover,
  answered,
  spoken,
  planOnly,
  asked
} = require('./messages.cjs')

const STATES = {ready: '준비', working: '하는 중', done: '끝남', failed: '끝내지 못함', stopped: '멈춤'}

// 학년도는 3월에 시작한다
const schoolYear = at => {
  const d = new Date(at)
  return d.getFullYear() - (d.getMonth() < 2 ? 1 : 0)
}
// AI의 답 끝에 앱이 붙이는 안내. 교사에게만 보이고, AI에게 지난 대화를 전할 때는 뗀다. AI가 한 말이 아니다.
const VETTED = '\n\n학생 정보로 보이는 말이 있어 기억이나 스킬에서 뺀 것이 있습니다.'

module.exports = Base =>
  class extends Base {
    _past(work) {
      const talk = this._talked(work)
      return talk.length < 12000 ? talk : talk.slice(-12000).replace(/^[^\n]*\n?/, '')
    }
    _talked(work) {
      const said = work.messages.findLast(m => m.who === 'teacher')
      return work.messages
        .filter(m => m !== said && m.who !== 'app' && m.read !== false && !halted(m) && !this._shut(work, m))
        .map(
          m =>
            `${m.passed ? '앱' : m.auto ? '앱의 알림' : {teacher: '교사', agent: '에이전트', told: '시킨 일', work: '끝난 일'}[m.who]}: ${spoken(m)}`
        )
        .join('\n')
    }
    // 새로 이은 대화에도 교사가 앞서 한 말을 원문으로 넘긴다. 앞 대화의 사본에는 그 뒤에 알게 된 이름이 남아 있을 수
    // 있어, 기록에서 지금 이름표로 다시 가린다.
    // 짚어 고친 말로 새 대화를 열고 다른 문서를 맞추는 차례에는 이번 말도 이미 전한 말이다(talk).
    async carry(work) {
      const last = work.messages.findLast(m => m.who === 'teacher')
      const before = work.messages.filter(
        m =>
          (m !== last || m.talk === work.session) &&
          m.who === 'teacher' &&
          m.text !== TIDY &&
          m.read !== false &&
          !halted(m)
      )
      // 앱이 연 차례의 글과 메인 대화가 덧붙인 말은 교사의 말이 아니다
      const words = before.flatMap(m => [
        ...(m.auto ? [] : [{text: m.text, via: !!m.via}]),
        ...(m.added || []).map((text, k) => ({text, via: !!m.addedVia?.[k]}))
      ])
      let texts = Object.fromEntries(words.map(({text}, n) => ['앞말' + n, text]))
      if (work.protect && words.length)
        texts = (await this.guard.mask(work.id, {...this._maskOptions(work), texts, seen: true})).texts
      this.lines.get(work.id)?.recall(
        words.map(({via}, n) => ({text: texts['앞말' + n], via})),
        this._talked(work) !== this._past(work)
      )
    }
    // 끈 메인에 온, 보호를 켠 일의 결과인지. 그 일에서 가려 보낸 이름이 메인에서 그대로 나가지 않게 한다. 화면에는 그대로
    // 보인다.
    _shut(work, m) {
      return m.who === 'work' && this.shut(work, m.work)
    }
    // 보호를 끈 대화가 읽는, 보호를 켠 일(from)에서 온 것인지. 되돌린 이름이 들어 있을 수 있다. 그 일을 지웠으면 켠 일로
    // 본다. 교사가 적어 from이 없는 것은 아니다. 메인은 켜고 끄기를 되풀이하므로 켜 두었을 때만 from에 남고(change.cjs),
    // 지금 껐어도 켠 때의 것으로 본다.
    // 여러 일이 이어 적은 것은 from이 목록이고, 하나라도 켠 일이면 그렇게 본다. open은 개발자 모드의 문(dev/door.cjs)이다.
    shut(work, from) {
      return (
        !work.open &&
        !work.protect &&
        [].concat(from || []).some(id => id === MAIN || this.works.get(id)?.protect !== false)
      )
    }
    // 이 대화가 지금 판의 안내를 읽고 열렸는지. 아니면(판을 올리기 전에 연 대화) 이번 말에 한 번 함께 보낸다. 다시 보내지
    // 않게 적어 두는 것은 보낸 뒤에 한다(_tell).
    _unguided(work) {
      return work.guided !== guideOf(work).mark
    }
    // 미리 열어 둔 대화가 있으면 이어받는다.
    async _ready(work) {
      this._step(work, '준비하는 중')
      const warm = this.warm.get(work.id)
      if (warm) {
        this.warm.delete(work.id)
        await warm.ready
        // 표시가 없으면 아직 연 적이 없는 대화라 버릴 것이 없다. 켜 둔 도구를 그대로 쓴다
        if (warm.mark && warm.mark !== this.hermes.mark()) {
          await this.lines.get(work.id)?.close()
          this.lines.delete(work.id)
          this._drop(work)
        }
      }
      await this.connect(work)
    }

    // 메인 대화에서 한 번 말한 것. 지난번 뒤에 끝난 일의 결과도 함께 알린다.
    async _main(main, text) {
      await this.hermes.vet() // 에이전트의 글도 살핀 것만 보낸다
      await this._ready(main) // 앞 대화를 잃어 새로 이으면(recap) 앞서 넣은 자료도 모두 알려야 해서 먼저 연다
      // 이번 말에 @로 고른 기본 담당은 고친 데가 없어도 함께 알린다
      const picked = main.messages.findLast(asked)?.called || []
      const team = this._team()
        .filter(r => r.skill || r.nick || picked.some(c => c.kind === 'role' && c.name === r.title))
        .map(r => (r.nick ? {...r, label: r.nick, does: `${r.title}. ${r.does}`} : r))
      const past = this._past(main)
      const ended = main.messages.filter(m => m.who === 'work' && !m.read)
      // 앱이 연 차례면 그 말(text)도 이어서 할 것이고, 여기에는 그 뒤에 끝난 것만 있다
      const next = [main.left, ...this._due(main).ready.map(m => m.then)].filter(Boolean).join('\n')
      // fresh: 이번에 넣은 자료가 시작하는 자리. 앞서 넣은 자료는 대화를 새로 이을 때만 모두 다시 알린다. 그때만 모두
      // 살핀다. 늘 살피면 옛 파일 이름 때문에 말마다 민감하다고 알린다
      const said = main.messages.findLast(m => m.who === 'teacher')
      const given = main.messages.findLast(m => m.files?.length)
      const files = this._given(main)
        .map((name, n) => ({id: 'f' + (n + 1), name}))
        .slice(main.recap ? 0 : -(given?.files.length || 1))
      const fresh = files.length - (given && given === said ? given.files.length : 0)
      if (main.left) said.left = main.left // 고쳐서 다시 보낼 때 본다(_cutFrom)
      const out = await this._send(
        main,
        {
          text,
          past,
          ...Object.fromEntries([
            ...files.map(f => ['일 자료 ' + f.id, f.name]),
            ...ended.map((m, n) => ['일 결과 ' + n, `${m.row.slice(m.work.length + 3)}\n${spoken(m)}`]),
            ...team.flatMap(({label, does}, n) => [
              ['담당' + n, label],
              ['설명' + n, does]
            ])
          ]),
          ...(next && {이어서: next})
        },
        {files: false}
      )
      out.files.push(...(await this.school.place(main, this.desk(main), null, this._known(main))))
      await this.hermes.vet()
      await this._ready(main) // 준비하는 사이 끊겼으면 다시 연다
      const recap = main.recap && out.texts.past
      if (recap) {
        main.messages.findLast(m => m.who === 'teacher').recap = true
        await this.carry(main)
      }
      main.recap = false
      main.status = '어떻게 할지 정하는 중'
      this.save(main)
      const run = this.running.get(MAIN)
      run.open = true // 도구의 부탁은 AI가 답하는 동안만 받는다
      const listed = files.map(
        f =>
          `${f.id} ${out.texts['일 자료 ' + f.id]}${main.photos?.[f.name]?.letters ? '(교사가 글자만 보내기로 한 사진이라 그림은 없다)' : ''}`
      )
      const raw = await this._tell(
        main,
        prompts.main({
          out,
          work: main,
          recap,
          team: team.map((_, n) => ({label: out.texts['담당' + n], does: cut(out.texts['설명' + n], 80)})),
          earlier: recap ? listed.slice(0, fresh) : [],
          files: listed.slice(fresh),
          ended: ended.map((m, n) => prompts.numbered(m.work, out.texts['일 결과 ' + n])),
          next: out.texts.이어서,
          auto: said.auto,
          shared: this.school.shared().length > 0,
          called: this._called(main, text, team),
          late: this._unguided(main),
          plan: planOnly(main)
        }),
        out,
        {live: true, budget: this.budget, text}
      ).finally(() => {
        run.open = false
      })
      ended.forEach(m => {
        m.read = true
        m.with = said.at
      })
      delete main.left // with: 이 결과를 함께 보낸 말
      const {texts, unknown} = await this._restoreTexts(main, {raw})
      await this.hermes.vet()
      return {
        text: (texts.raw.trim() || '답 글이 비어 있습니다. 다시 말해 주세요.') + this._vetted() + leftover(unknown),
        documents: []
      }
    }
    // 검사가 빼거나 꺼 둔 것을 한 번 알린다. 말하기 전이나 뒤에서 살필 때 뺀 것도 함께 알린다.
    _vetted() {
      const names = this.hermes.shelved.splice(0)
      const dropped = this.hermes.dropped
      this.hermes.dropped = 0
      return (
        (dropped ? VETTED : '') +
        (names.length
          ? `\n\n이름이나 연락처로 보이는 말이 있어 꺼 둔 것이 있습니다: ${names.join(', ')}. "기억한 것"에서 읽어 보고, 학생 정보가 아니면 켜서 쓰세요. 학생 명단에 있거나 가리기로 한 말이면 "고치기"로 빼야 다시 꺼지지 않습니다.`
          : '')
      )
    }
    // 교사가 입력칸에서 @로 고른 것. 파일은 이 일에 놓인 이름(가린 이름)으로, 지난 일은 번호로, 담당은 이름표로 바꿔 AI가
    // 정확히 그것을 찾게 한다.
    // 지난 일의 이름은 교사의 글에 이미 있으므로 여기서는 번호만 준다. 파일을 옮겨 쓰는 이름(app이 아닌 것)은 보낼 글로
    // 함께 살핀다.
    _called(work, text, team = []) {
      const main = work.id === MAIN
      const {sources = {}, files = {}, forms = {}} = work.desk
      const source = name =>
        main
          ? this._given(work).includes(name) && {ref: 'f' + (this._given(work).lastIndexOf(name) + 1)}
          : sources[name] && {folder: SOURCES, file: sources[name]}
      // 다른 AI가 이어받으면 멈춘 그 말에서 가리킨 것을 다시 알린다
      const last = work.messages.findLast(m => m.who === 'teacher')
      const from = last?.passed ? work.messages.findLast(asked) : last
      return calledIn(last?.passed ? from.text : text, from?.called || [])
        .map(({kind, name, key, as, work: id}) => {
          if (kind === 'doc') return files[name] && {folder: RESULTS, file: files[name].name}
          if (kind === 'form') return forms[key] && {folder: forms[key].shared ? SHARED : FORMS, file: forms[key].as}
          if (kind === 'role') {
            const role = team.findIndex(r => r.title === name)
            return role >= 0 && {role}
          }
          const from = this.works.get(id)
          const past = from && (main || work.protect || !from.protect) && {past: id}
          const file = source(as)
          return file ? {...file, ...(main && past)} : past
        })
        .filter(Boolean)
    }
    _given(main) {
      return main.messages.flatMap(m => m.files || [])
    } // 메인 대화에 넣은 자료. 순서가 번호다(f1부터).
    _row(work) {
      return {
        id: work.id,
        text: [
          work.project || '프로젝트 없음',
          confirmedTitle(work),
          STATES[work.state] + (work.protect ? '' : ', 보호를 끈 일'),
          work.documents.map(d => d.name).join(', ') || '문서 없음',
          [work.created, work.updated].map(at => `${dayOf(at)}(${schoolYear(at)}학년도)`).join('~')
        ].join(' | ')
      }
    }
    // 일 하나에서 나눈 말. 최근 말 앞에는 교사의 말만 붙인다. 무엇을 고쳐 달라고 했는지가 다음 일의 참고가 된다.
    // at은 낱말로 찾아 받은 자리다. 주면 그 말과 앞뒤 세 마디를 자리와 함께 준다.
    _talk(work, at = 0) {
      const line = (m, max, n) => {
        const who = (n === undefined ? '' : `자리 ${n + 1} `) + whose(m)
        return {
          who,
          text: [m.passed || answered(m), ...joins(m)].join('\n'),
          max,
          shut: work.protect || this._shut(work, m)
        }
      }
      if (at) {
        const here = work.messages[at - 1]
        if (!here || halted(here)) throw new WorkError('그 일에 그런 자리가 없다. find로 다시 찾아 자리를 확인한다.')
        return [
          {...this._row(work), shut: work.protect},
          ...work.messages.flatMap((m, n) =>
            Math.abs(n - at + 1) > 3 || halted(m) ? [] : [line(m, m === here ? 8000 : 2000, n)]
          )
        ]
      }
      const all = work.messages.filter(m => !halted(m))
      const older = all
        .slice(0, -6)
        .filter(m => m.who === 'teacher' && !m.auto)
        .slice(-20)
      return [
        {...this._row(work), shut: work.protect},
        ...older.map(m => line(m, 500)),
        ...all.slice(-6).map(m => line(m, 3000))
      ]
    }
    // 한 번 쓰고 버리는 이름표로 사람과 연락처를 찾아 "(학생)"처럼 누구인지 지운다.
    // "[별지1]"은 원래 글이라 둔다
    async _faceless(
      texts,
      free = [],
      clear = text =>
        text.replace(/[\[〔](\p{L}+?)(?:이름)?[1-9][0-9]{0,5}[\]〕]/gu, (mark, kind) =>
          this.guard.kinds.has(kind) ? `(${kind})` : mark
        )
    ) {
      const scope = 'past-' + randomUUID()
      try {
        const out = await this.guard.mask(scope, {
          marked: false,
          texts,
          hide: this._hidden(),
          free,
          known: this._tagged()
        })
        return {...out, texts: Object.fromEntries(Object.entries(out.texts).map(([key, text]) => [key, clear(text)]))}
      } finally {
        await this.guard.delete(scope)
      }
    }
    // 메인 대화의 도구에 줄 글을 메인의 가명으로 가린다. 민감한 내용이 있었으면 교사의 이번 말에 표시한다.
    async _shown(main, label, rows) {
      if (!main.protect) {
        const {texts, join} = reading(label, await this._veil(rows))
        return join(texts)
      }
      const {texts, join} = reading(label, rows)
      // 도구의 답이라 따로 보내지 않는다
      const now = main.status
      const out = await this._send(main, texts, {files: false}).finally(() => {
        const run = this.running.get(MAIN)
        if (run) run.sending = false
      })
      main.status = now
      main.messages.findLast(m => m.who === 'teacher').sensitive ||= out.sensitive
      this.save(main)
      return join(out.texts)
    }
    async _reply(
      run,
      {
        do: what,
        work: id,
        text,
        project = '',
        then = '',
        files = [],
        agent = '',
        plan: first = false,
        since = '',
        until = '',
        find = '',
        at = 0,
        ...ask
      }
    ) {
      const main = this.get(MAIN)
      const live = () => {
        if (this.closing || !run?.open || run.stopped) throw new WorkError('이미 끝나거나 멈춘 대화라 하지 않았다.')
      }
      live()
      const work = id ? this.works.get(id) : null
      if (id && (!work || (work === main && what !== 'list')))
        throw new WorkError('그런 번호의 일이 없다. works_list로 번호를 확인한다.')
      if (what === 'list') {
        if (work?.web) main.web = main.messages.length
        const pool = work ? [work] : this.list().filter(w => w !== main)
        if (find)
          return this._find(main, run, find, work ? pool : [...pool, main], rows => this._shown(main, '일 ', rows))
        const rows = work ? this._talk(work, at) : pool.map(w => ({...this._row(w), shut: w.protect}))
        // 지침만 적어 둔 것도 골라 시킬 수 있게. 지침 파일을 읽지 못하면 이 줄만 뺀다
        if (!work)
          rows.push(
            ...this.projects()
              .filter(p => this._directionOf({project: p}) && !this.list().some(w => w.project === p))
              .map(p => ({text: `아직 일이 없는 프로젝트 | ${p}`, shut: true}))
          )
        if (!rows.length) return '아직 맡긴 일이 없다.'
        return this._shown(main, '일 ', rows)
      }
      if (what === 'swap') return this._swap(main, ask)
      // 교사가 적어 둔 맡은 일. 기간 없이 물으면 업무분장도 함께 준다. 물은 기간의 남은 일만 이 PC에서 골라, 메인 대화의
      // 가명으로 가려 준다.
      if (what === 'duties') {
        if (![since, until].every(day => !day || realDay(day)))
          throw new WorkError('since와 until은 2027-03-19처럼 달력에 있는 날짜로 준다.')
        const rows = this.school
          .duties()
          .filter(d => !d.done && (!since || d.due >= since) && (!until || (d.due && d.due <= until)))
          .sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))
          .map(d => ({text: [d.due || '마감 없음', ...extrasOf(d), d.text].join(' | '), shut: this.shut(main, d.from)}))
        const charge = since || until ? [] : this.school.chargeRows()
        const head = charge.length
          ? ['업무분장(교사가 적어 둔 글)', ...charge.map(({text, from}) => ({text, shut: this.shut(main, from)})), '']
          : []
        if (!rows.length && !charge.length)
          return `교사가 교무수첩에 적어 둔 할 일 가운데 ${since || until ? '그 기간에 마감인 ' : ''}남은 일이 없다. 적어 두지 않은 일은 알 수 없다.`
        return this._shown(
          main,
          '맡은 일 ',
          [...head, ...(rows.length ? ['마감 | 교사가 적어 둔 일', ...rows] : ['마감을 적어 둔 남은 일은 없다.'])].map(
            row => (row.text === undefined ? {text: row} : row)
          )
        )
      }
      if (what === 'stop') {
        if (!work || !this.running.has(id))
          throw new WorkError('그 일은 지금 하는 중이 아니다. works_list로 번호와 상태를 확인한다.')
        this.stop(id)
        return '멈추라고 했다. 만들던 것은 그 일에 남는다.'
      }
      if (what !== 'tell') throw new WorkError('할 수 없는 요청이다.')
      if (work?.remote)
        throw new WorkError('그 일은 원격 에이전트와 하는 대화라 시킬 수 없다. 교사가 거기서 직접 말해야 한다.')
      // 멈추는 중인 일은 줄 세운 말을 전하지 않는다. 다 멈춘 뒤에 새로 시킨다.
      while (work && this.running.get(id)?.stopped) await this.running.get(id).over
      const busy = () => Boolean(work && (this.running.has(id) || (this.cutting.has(id) && work.state === 'done')))
      // 문서 이름은 가리지 않은 것이라 적지 않는다
      if (work && !busy()) this._putPending(work)
      if (work && !busy() && this._held(work))
        throw new WorkError(
          '그 일에 교사의 확인을 기다리는 바꿀 내용이 있다. 그 일을 열어 적용하거나 버린 뒤에 시킬 수 있다고 알린다.'
        )
      if (busy() && files.length)
        throw new WorkError(
          '그 일은 지금 하는 중이라 자료를 더 넣을 수 없다. 자료는 끝난 뒤에 시킬 수 있다고 교사에게 알린다.'
        )
      if (busy() && work.queued?.some(q => q.held))
        throw new WorkError(
          '그 일에 교사가 확인해야 할 전하지 못한 말이 있어 더 전할 수 없다. 그 일을 열어 확인해 달라고 알린다.'
        )
      const kept = this._given(main)
      const given = files.map(f => kept.find((_, n) => 'f' + (n + 1) === f))
      if (!given.every(Boolean)) throw new WorkError('그런 번호의 자료가 없다.')
      if (main.protect && given.some(name => main.unseen?.includes(name)))
        throw new WorkError(
          '보호를 끈 동안 받은 자료라 가릴 수 없어 일에 넘기지 못한다. 필요하면 그 파일을 다시 넣어 달라고 교사에게 알린다.'
        )
      if (work && agent)
        throw new WorkError('agent는 새 일에만 쓴다. 이미 있는 일은 그 일을 하던 에이전트가 이어서 한다.')
      const {texts, ...back} = await this._restoreTexts(main, {text, agent: String(agent), project, then})
      const aim = this._selectedProject(texts.project)
      const all = `${text}\n${then}`
      // 목록에 보인 이름이 먼저다
      const wanted = texts.agent.replace(/^\[|\]$/g, '').trim()
      const called = this._team()
      const role =
        wanted && (called.find(r => r.nick === wanted) || called.find(r => [r.label, r.title].includes(wanted)))
      if (wanted && !role)
        throw new WorkError(
          '그런 에이전트가 없어 시키지 않았다. 교사의 말과 함께 온 에이전트 목록의 이름을 그대로 쓰고, 맞는 것이 없으면 agent를 비운다.'
        )
      // 교사가 직접 적은 표기는 AI가 지어낸 것이 아니다.
      const unknown = back.unknown.filter(
        mark => all.includes(mark) && !main.messages.some(m => m.who === 'teacher' && m.text?.includes(mark))
      )
      if (unknown.length) {
        const at = all.indexOf(unknown[0])
        throw new WorkError(
          `앱이 준 적 없는 표시나 주소 속의 표시가 있다. ${at + 1}번째 글자에서 시작하는 ${all.slice(at, at + unknown[0].length)} 표시를 빼고(주소 속의 것이면 주소에서만) 다시 시킨다.`
        )
      }
      // 보호를 켠 메인에서 끈 일로는 가린 이름과 자료를 넘기지 않는다. 그 일에서 이미 그대로 오간 이름은 넘겨도 새로
      // 나가는 것이 없다.
      if (work && main.protect && !work.protect) {
        if (given.length)
          throw new WorkError(
            '교사가 보호를 켠 대화에 넣은 자료라 보호를 끈 일에는 넘기지 않는다. 그 일을 열어 직접 넣어 달라고 알린다.'
          )
        const marks = [...new Set(text.match(placeholder) || [])]
        // "[학생 2]"처럼 조금 다르게 쓴 표시도 실명으로 돌아간다. 바로 쓴 표시를 빼고도 바뀌는 글이면 그런 표시가 있다
        const rest = text.replace(placeholder, '…')
        const {rest: loose, ...real} = (await this._restoreTexts(main, {...marks, rest})).texts
        const said = work.messages.map(spoken).join('\n')
        if (texts.text !== text && !(loose === rest && marks.length && marks.every((_, n) => said.includes(real[n]))))
          throw new WorkError(
            '가린 이름이나 번호가 든 말이라 보호를 끈 일에는 넘기지 않는다. 이름 없이도 되는 말이면 빼고 다시 시키고, 아니면 그 일을 열어 직접 말해 달라고 알린다.'
          )
      }
      live()
      // 바꾸기로 한 보호는 답이 끝나야 바뀐다. 그때 가리거나 닫을 자료와 이름이 그 전에 다른 상태의 일로 건너가지 않게,
      // 바뀐 뒤에 시킨다
      if ([main, work].some(w => w?.shieldNext !== undefined))
        throw new WorkError(
          `교사가 개인정보 보호를 바꾸기로 해 지금은 시킬 수 없다. ${main.shieldNext === undefined ? '그 일이 하던 것' : '이 답'}이 끝나 보호가 바뀐 뒤에 다시 시켜 달라고 알린다.`
        )
      // 교사가 켠 일에 직접 넣을 때 막거나 묻는 자료는 끈 메인을 거쳐서도 그대로 들어가지 않는다
      if (work?.protect && !main.protect && given.length) {
        const {bad, raw = []} = this.sift({files: given.map(name => this.folder(main, SOURCES, name))})
        if (bad.length || raw.length)
          throw new WorkError(
            '가릴 수 없는 자료라 보호를 켠 일에는 넘기지 않는다. 그 일을 열어 직접 넣어 달라고 알린다.'
          )
      }
      // 글자만 보내기로 한 사진은 일에서도 그렇다
      const pass = busy() && !given.length
      const paths = given.map(name => this.folder(main, SOURCES, name))
      const letters = paths.filter(
        (_, n) => PHOTO.test(given[n]) && (!main.photos?.[given[n]] || main.photos[given[n]].letters)
      )
      // 계획을 보이고 기다리는 일은 교사가 화면에서 시작을 눌러야 풀린다
      const plan = first === true || planOnly(main) || Boolean(work && planOnly(work))
      // 끈 메인이 여는 일도 끈 일이고, 작업 폴더와 늘 묻기를 이어받는다. 켠 메인은 켠 일만 연다. 프로젝트가 없는 이름이면
      // 그 일의 첫 답이 나눈다
      const job = pass
        ? {work}
        : work
          ? {work, done: this.say(id, texts.text, null, paths, {via: true, plan, letters})}
          : this.start(texts.text, paths, {
              via: true,
              letters,
              protect: main.protect,
              ...(!main.protect && {
                folders: main.folders,
                ...(main.permission === 'always' && {permission: 'always'})
              }),
              ...(role && {agent: role.seat}),
              plan,
              ai: this._aiFor(role?.seat, main.ai || 'chatgpt'),
              skip: main.skip || [],
              project: this.projects().includes(aim) ? aim : ''
            })
      const told = {
        who: 'told',
        key: randomUUID(),
        work: job.work.id,
        text: texts.text,
        at: now(),
        open: true,
        turn: main.messages.findLast(m => m.who === 'teacher').at,
        ...(texts.then.trim() && {then: texts.then.trim()})
      }
      main.messages.push(told)
      job.done?.catch(console.error)
      this.save(main)
      if (pass) return this._pass(work, told, plan, main.protect && texts.text !== text)
      return `시켰다. 일 번호: ${job.work.id}${plan ? '. 계획만 세우게 했다. 계획을 본 교사가 "이대로 시작"을 눌러야 시작한다' : ''}`
    }
    // 하는 중인 일에 메인 대화의 말을 전한다. 교사가 바로 보낸 말과 같은 길로 끼워 넣고, 넣지 못하면 다음 말로 간다. 답이
    // 나오면 메인 대화에 알린다.
    _pass(work, told, plan, veiled) {
      work.queued = [
        ...(work.queued || []),
        {
          text: told.text,
          files: [],
          ai: work.ai,
          checked: true,
          via: true,
          told: told.key,
          soon: true,
          ...(veiled && {veiled}),
          ...(plan && {plan})
        }
      ]
      this.save(work, work.updated)
      this._cutIn(work.id)
      return `전했다. 하는 일에 끼워 넣거나, 넣을 수 없으면 지금 하는 것이 끝나는 대로 이어서 시킨다. 일 번호: ${work.id}`
    }
    // 메인 대화가 시키고 아직 결과를 알리지 않은 말
    _told(work) {
      return this.get(MAIN).messages.filter(m => m.who === 'told' && m.open && m.work === work.id)
    }
    // 그 말이 아직 줄에 있으면 줄의 그 말
    _lined(work, told) {
      return told.key && work.queued?.find(q => q.told === told.key)
    }
    // 메인 대화가 시킨 말이 언제 닫히는지는 여기서만 정한다. 일이 끝났거나 줄이 바뀌면 부른다.
    // 줄에서 기다리는 말은 열어 둔다. 막힌 말은 전하지 못했다고 알리고, 교사가 줄에서 뺀 말(pulled)은 그냥 닫는다. 줄에
    // 없는 말은 전한 것이라 일이 끝나면 그 결과 하나로 함께 알린다.
    _arrived(work, pulled) {
      const main = this.get(MAIN)
      const open = this._told(work)
      const sent = []
      // 계획만 알렸거나 이름을 물었던 일이 교사의 답을 받아 끝났다. 이어서 하기로 한 것이 있으면 이번 결과로 잇는다
      if (!open.length && !this.running.has(work.id) && !planOnly(work) && !this._naming(work)) {
        const began = main.messages.filter(
          m =>
            m.who === 'told' &&
            m.work === work.id &&
            (this._outcome(m)?.plan || this._outcome(m)?.naming) &&
            main.messages.some(o => o.then && o.turn === m.turn)
        )
        if (began.length) {
          this._report(began)
          setImmediate(() => this._carry(main))
        }
      }
      for (const told of open) {
        const item = this._lined(work, told)
        if (item?.held) {
          Object.assign(told, {open: false, missed: true})
          main.messages.push({
            who: 'work',
            work: work.id,
            turns: [told.turn],
            tells: [told.key],
            state: 'unsent',
            row: `${work.id} | ${this._row(work).text}`,
            text: `아직 전하지 못한 말: ${told.text}\n\n${item.held} 일을 열어 그 말을 다시 보내거나 빼 주세요.`,
            documents: [],
            at: now(),
            read: false
          })
        } else if (pulled && told.key === pulled) Object.assign(told, {open: false, missed: true})
        else if (!item && !this.running.has(work.id) && !this.cutting.has(work.id)) sent.push(told) // 끼워 넣는 중이면 전해졌는지 안 뒤에 다시 부른다
      }
      if (sent.length) this._report(sent)
      else if (open.some(told => !told.open)) this.save(main)
      // 일이 끝난 뒤에 닫힌 말도 이어서 할 것이 있는지 본다
      if (open.some(told => !told.open)) setImmediate(() => this._carry(main))
    }
    // 시킨 일이 끝나면 그 답과 새로 만든 문서를 메인 대화에 보인다. AI는 다음에 교사가 말할 때 함께 듣는다.
    _report(tolds) {
      const main = this.get(MAIN)
      const work = this.get(tolds[0].work)
      const documents = work.documents
        .filter(d => d.versions.at(-1).at >= tolds[0].at)
        .map(d => ({name: d.name, version: d.versions.at(-1).n}))
      // 보호를 바꿨다는 줄과 적지 못했다는 안내는 결과가 아니다
      const last = work.messages.findLast(m => m.shield === undefined && !m.unsaved)
      for (const told of tolds) told.open = false
      // plan: 아직 계획일 뿐이다, naming: 이름을 묻고 멈췄다(_due)
      main.messages.push({
        who: 'work',
        work: work.id,
        turns: tolds.map(t => t.turn),
        tells: tolds.map(t => t.key), // 한 말에서 같은 일에 여러 번 시켰어도 어느 것의 결과인지
        state: work.state,
        row: `${work.id} | ${this._row(work).text}`,
        text: last.text,
        fail: last.fail,
        numbers: last.numbers,
        asks: last.asks,
        next: last.next,
        documents,
        at: now(),
        read: false,
        ...(planned(work) && {plan: true}),
        ...(this._naming(work) && {naming: true})
      })
      if (work.web) main.web = main.messages.length // 웹에 적힌 지시가 그 일의 답에 실려 올 수 있다(_webby)
      this._record(main)
    }
    // 그 시킨 말의 마지막 결과
    _outcome(told) {
      return this.get(MAIN).messages.findLast(
        m => m.who === 'work' && m.work === told.work && m.turns?.includes(told.turn)
      )
    }
    // 이어서 하기로 한 것(work_tell의 then)은 시킨 줄(told)에만 둔다. 한 말에서 시킨 일이 모두 끝났고 그 결과를 AI가 아직
    // 다 보지 않았을 때만 이어서 할 것(ready)이다.
    // 하나라도 끝내지 못했거나, 하는 일에 전하려던 말을 전하지 못했거나 교사가 뺐으면(missed) 거둘 것(lost)이다. 계획만
    // 세웠거나 이름을 묻고 멈춘 일은 아직 끝난 것이 아니라 답을 받아 끝날 때까지 둔다.
    _due(main) {
      const last = told => this._outcome(told)
      const ready = []
      const lost = []
      for (const told of main.messages.filter(m => m.then)) {
        const group = main.messages.filter(m => m.who === 'told' && m.turn === told.turn)
        // 앱이 꺼져 멈춘 일은 다시 하면 이어진다. 다시 하지 않고 다른 말을 했으면 거둔다
        if (group.some(m => m.open || (last(m)?.fail?.kind === 'off' && this.works.get(m.work)?.state === 'failed')))
          continue
        if (group.some(m => m.missed) || !group.every(m => last(m)?.state === 'done')) lost.push(told)
        else if (!group.some(m => last(m).plan || last(m).naming) && !group.every(m => last(m).read)) ready.push(told)
      }
      return {ready, lost}
    }
    // 마지막 답이 교사를 기다리는지(정할 것, 시작을 기다리는 계획). 스스로 이어 하면 답하기 전에 밀려나므로, 이을 것은
    // 교사의 다음 말에 함께 보낸다(finish.cjs와 같게).
    _expects(work) {
      return planned(work) || Boolean(work.messages.findLast(m => m.who === 'agent')?.asks?.length)
    }
    // 확장은 일의 폴더 이름으로 적는다
    _note(work, kind) {
      return this.hermes.home('school-agent', '대화', `${path.basename(this.desk(work))}.${kind}`)
    }
    // 뒤에서 도는 명령을 모두 멈춘다. 멈출 것이 있었으면 참
    still(id) {
      const work = this.get(id)
      const on = !work.protect && fs.existsSync(this._note(work, 'behind'))
      if (on) fs.writeFileSync(this._note(work, 'halt'), '')
      return on
    }
  }

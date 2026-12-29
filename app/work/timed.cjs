// 예약한 일
const fs = require('node:fs')
const path = require('node:path')
const {collect, dayKey} = require('../schedule.cjs')
const {WorkError} = require('../document.cjs')
const {TIMED, TIDY, MAIN} = require('./common.cjs')

// 기억이 이만큼 쌓이면 정리를 넣는다. 그 전에는 정리할 것이 없고, 정해 둔 것이 없으면 엔진의 예약도 건드리지 않는다
const TIDY_MIN = 4
const needsTimedReview = s => s.protect !== false && s.checked !== true && s.text !== TIDY

module.exports = Base =>
  class extends Base {
    // 예약한 일(schedule.cjs). 때는 엔진의 예약이 재고, 일은 여기서 평소 보내는 길(start)로 한다.
    // 앱을 켤 때 한 번 부른다. 꺼져 있던 동안 지난 때를 가리고 엔진의 작업을 목록에 맞춘다. 정해 둔 적이 없으면 아무것도
    // 하지 않는다.
    clock() {
      this._resume()
      this.sweepUp(true)
      for (const work of this.works.values()) this.folders.late(work)
      this.dawn()
      setInterval(() => this.dawn(), 600000).unref() // 창을 닫아 둔 채 날이 바뀌기도 한다
      this._tidy()
      if (!fs.existsSync(this.timed.file)) return Promise.resolve()
      const main = this.get(MAIN)
      // 하겠다고 한 뒤 열기 전에 꺼졌으면 다시 묻는다
      if (main.late?.some(item => item.go)) {
        main.late = main.late.map(({go, ...item}) => item)
        this.save(main, main.updated)
      }
      this.ring(new Date(), true)
      return this._arm()
    }
    // 엔진이 알릴 자리를 열고 엔진의 작업을 목록에 맞춘다. 걸린 것이 있으면 창을 열지 않았어도 엔진을 켜 둔다.
    // 맞추지 못했으면 unarmed에 적어 화면이 알리고, 일이 끝날 때마다(awake) 다시 해 본다.
    _arm() {
      return (this.arming = (this.arming || Promise.resolve()).then(async () => {
        try {
          if (!this.hermes.guarded()) throw new Error('엔진 확장이 꺼져 있다')
          await this.hub.open(this.hermes.home('school-agent', '예약.json'), TIMED)
          await this.timed.sync()
          this.unarmed = false
          if (!this.closing && this.timed.armed()) this.hermes.wake(this.command)
        } catch (error) {
          console.error(error)
          this.unarmed = true
        }
      }))
    }
    awake() {
      try {
        if (this.closing) return
        if (this._tidy()) return void this._arm()
        if (!fs.existsSync(this.timed.file)) return
        if (this.unarmed) this._arm()
        else if (this.timed.armed() && this.hermes.guarded()) this.hermes.wake(this.command)
      } catch (error) {
        console.error(error)
      }
    }
    // 엔진이 때가 됐다고 알렸거나, 앱을 켰거나(asleep), 하던 일이 끝났다. 때가 된 회차를 그때마다 목록에서 새로
    // 가린다(기다리는 사이 지우거나 고치거나 AI를 바꾼 것이 그대로 반영된다).
    // 늦게 알았거나 그새 쓰는 AI가 바뀐 회차는 하지 않고 묶어서 묻는다. 제때인 회차는 다른 일이 없을 때 하나만 연다.
    // 나머지는 그 일이 끝나고 다시 올 때 본다.
    ring(at = new Date(), asleep = false) {
      try {
        // 확인 전에는 예약 목록에만 남긴다. 이전 판의 놓친 일에서 '지금 하기'로도 열리지 않게 한다.
        const ready = []
        for (const s of this.timed.list()) {
          if (needsTimedReview(s)) this._unlate(s.id)
          else if (s.id !== this.filling) ready.push(s)
        }
        const due = this.timed.due(this.ai, at, asleep, ready, s => this._timedAi(s))
        const late = due.filter(item => item.why)
        // 묻는 것을 먼저 적는다. 그 사이 꺼져도 회차가 사라지지 않는다
        if (late.length) {
          this._late(late)
          for (const item of late) this.timed.mark(item.id, item.slot)
        }
        const agreed = this.get(MAIN).late?.find(item => item.go)
        const item = agreed || due.find(item => !item.why)
        if (item && !this.running.size && !this.closing && !this.relisting && !this.filling) {
          const s = this.timed.list().find(s => s.id === item.id)
          const broken = s && this._broken(s, item.slot)
          if (broken) {
            // 회차는 적지 않는다. 다시 한 일이 끝나면 돌아와 새 파일을 본다
            broken.tried = {n: (broken.tried?.n || 0) + 1, slot: item.slot}
            this.save(broken, broken.updated)
            return void this.retry(broken.id).catch(console.error)
          }
          const same = s && this._same(s, at)
          if (!s?.paths?.length || same?.fail?.until) this._open(item, at, same)
          else {
            this.filling = s.id // 모으고 가려 보는 동안 이 회차를 또 열거나 늦었다고 묻지 않는다
            this._gathered(s, same?.id, item.go)
              .catch(error => ({error}))
              .then(got => {
                this.filling = ''
                this._open(item, at, same, got)
              })
              .catch(console.error)
              .finally(() => {
                this.filling = ''
                this.ring()
              })
          }
        }
        if (!asleep && this.timed.over(at)) this._arm()
      } catch (error) {
        console.error(error)
      }
      return ''
    }
    // 몇 분마다 하는 예약은 그날 앞 회차의 일에 이어 해서 목록이 넘치지 않게 한다. 교사가 말을 보탰거나 문서를 손댄 일은
    // 두고 새로 연다.
    // 자료를 넘기고 끝내지 못한 일에도 잇지 않는다. 이으면 끝난 일이 되어 그 자료를 놓친 것이 가려진다.
    _same(s, at) {
      const run = s.kind === 'every' && s.runs?.at(-1)
      const work = run && dayKey(new Date(run.at)) === dayKey(at) && this.works.get(run.work)
      return work && this._ongoing(s, work) && !(s.fresh && work.state === 'failed' && !work.fail?.until) ? work : null
    }
    // 예약을 맡은 에이전트에 정해 둔 AI. 그 연결이 끊겼으면 등록할 때의 AI로 두고, 일을 열 때(start) 까닭을 알린다.
    _timedAi(s) {
      if (!s.agent) return this.ai
      try {
        return this._aiFor(s.agent, this.ai)
      } catch {
        return s.ai
      }
    }
    _ongoing(s, work) {
      return (
        (work.ai === this._timedAi(s) || (!s.agent && work.ai === this.using())) &&
        (work.agent || '') === (s.agent || '') &&
        work.protect === s.protect &&
        Boolean(work.bare) === !s.with &&
        work.messages.every(m => m.who !== 'teacher' || m.timed) &&
        !this._held(work) &&
        !this.toSee({id: work.id})
      )
    }
    // 새 파일만 보는 예약이 끝내지 못한 일. 넘긴 파일은 다음 회차의 새 파일이 아니므로 그 일을 "다시 하기"와 같은 길로
    // 다시 한다.
    // 회차마다 한 번, 처음 한 것까지 세 번만 한다. 그 뒤로는 교사가 누를 때까지 멈춘 채 둔다. 예약에서 가릴 말을 보탰으면
    // 옛 말을 다시 보내지 않는다.
    _broken(s, slot) {
      return (
        s.fresh &&
        (s.runs || [])
          .map(run => this.works.get(run.work))
          .find(
            work =>
              work?.state === 'failed' &&
              work.fail?.again &&
              !work.fail.until &&
              !(work.tried?.n >= 2) &&
              work.tried?.slot !== slot &&
              this._ongoing(s, work) &&
              s.hide.every(word => work.hide?.includes(word))
          )
      )
    }
    // 붙여 둔 자료를 모은다. 보호를 켠 예약은 교사가 넣을 때와 같은 길(check, approve)로 가린다. 넣지 못하는 것은 그것만
    // 빼고 까닭을 남긴다.
    async _gathered(s, id, again) {
      const {marks, lack} = await collect(s, {again, barred: file => this.inside(file), copied: this._copied()})
      const {text, protect, hide, free, agent} = s
      let files = [...marks.keys()]
      let opts = {hide, free}
      let plain = []
      let photos = []
      const refuse = (bad, why) => {
        // 다른 프로그램이 잠근 파일은 다음 회차에 다시 본다
        files = files.filter(f => !bad.includes(f))
        lack.push(why)
        for (const file of bad)
          try {
            fs.closeSync(fs.openSync(file, 'r'))
            marks.set(file, '!' + marks.get(file))
          } catch {
            marks.delete(file)
          }
      }
      const {bad, why} = this.sift({files, protect})
      if (bad.length) refuse(bad, why)
      while (protect && files.length) {
        const ask = {id, agent, text, files, protect, hide, free, materials: true, at: TIMED}
        try {
          const out = await this.check(ask)
          if (!out.gone) {
            const raw = [...(this.sift({files, protect}).raw || []), ...(out.raw || [])]
            const named = photo => raw.filter(r => (r.what === '사진') === photo).map(r => path.basename(r.file))
            plain = named(false)
            photos = named(true)
            opts = this.approve({...ask, seal: out.seal}, true)
            break
          }
        } catch (error) {
          if (!error.bad) throw error
          refuse(error.bad, error.message)
        }
      }
      return {
        files,
        marks,
        opts,
        lack: [
          lack.length &&
            `붙여 둔 자료 가운데 보지 못한 것이 있습니다.\n${lack
              .map(line =>
                line
                  .split('\n')
                  .map(l => `- ${l}`)
                  .join('\n')
              )
              .join('\n')}`,
          // 물어볼 창이 없는 길이라 답에서 알린다
          plain.length &&
            `이름과 개인정보를 가리지 못하고 원본 그대로 보낸 자료가 있습니다: ${[...new Set(plain)].join(', ')}`,
          photos.length &&
            `사진을 그림째 보낼 때는 읽은 이름과 번호를 표시로 바꿉니다. 얼굴과 읽지 못한 글자는 가려지지 않습니다: ${[...new Set(photos)].join(', ')}`
        ]
          .filter(Boolean)
          .join('\n\n')
      }
    }
    // 회차를 적고 일을 연다. got은 붙여 둔 자료(_gathered)다. 새 파일이 없으면 열지 않고, 하나도 넣지 못했으면 놓친 일
    // 자리에서 까닭을 보인다.
    _open(item, at, same, got) {
      const leave = () => {
        if (got?.opts?.seen) this._discard(got.opts.seen)
      } // 살피며 만든 이름표를 남기지 않는다
      // 적지 않아 다음에 다시 본다
      if (got && (this.closing || this.relisting || (same && this.running.has(same.id)))) return leave()
      const agreed = item.go
      const late = more => this._late([{...item, go: undefined, why: 'late', ...more}])
      // 모으는 사이 고치거나 지웠다
      if (agreed && got && !this.get(MAIN).late?.some(x => x.id === item.id && x.go)) return leave()
      if (agreed) this._unlate(item.id)
      const s = agreed ? this.timed.agree(item.id, this._timedAi(item)) : this.timed.mark(item.id, item.slot)
      // 그새 지웠거나, 앞 회차가 사용량이 다시 생기기를 기다린다. 다음 것을 본다
      if (!s || same?.fail?.until) {
        leave()
        if (agreed || s) this.ring(at)
        return s
      }
      try {
        if (got?.error) throw got.error
        // 지난번에 보지 못한 까닭은 이번 것으로 바뀐다
        if (this.get(MAIN).late?.some(x => x.id === s.id && x.lack)) this._unlate(s.id)
        const {files = [], marks, lack = '', opts = {hide: s.hide, free: s.free}} = got || {}
        if (got && !files.length) {
          this.timed.ran(s.id, null, at, marks)
          if (lack) late({lack})
          return s
        }
        const options = {...opts, lack, ...(s.protect && {checked: true})}
        const job = same
          ? {work: same, done: this.say(same.id, s.text, null, files, {...options, timed: true})}
          : this.start(s.text, files, {
              ...options,
              checked: opts.checked,
              protect: s.protect,
              agent: s.agent,
              timed: s.id,
              bare: !s.with
            })
        const ran = () => this.timed.ran(s.id, job.work.id, at, marks)
        if (got)
          this.taken(job.work.id)
            .then(ran, () => late({lack: '자료를 넣지 못했습니다.'}))
            .catch(console.error)
        else ran()
        job.done.catch(console.error)
      } catch (error) {
        if (!(error instanceof WorkError)) console.error(error)
        late(error instanceof WorkError && {lack: error.message})
      }
      return s
    }
    // 기억이 쌓이면 기억 정리를 한 번만 예약해 둔다(금요일 16:30). 교사가 지우거나 고친 뒤에는 다시 넣지 않는다. 넣었으면
    // 참.
    _tidy() {
      if (this.hermes.tidied() || this.hermes.memory().length < TIDY_MIN) return false
      // 스무 개가 차 있거나 목록 파일이 깨졌으면 다음에 다시 해 본다
      try {
        this.timed.keep({text: TIDY, kind: 'weekly', time: '16:30', days: [5], protect: true}, this.ai)
      } catch (error) {
        if (!(error instanceof WorkError)) console.error(error)
        return false
      }
      this.hermes.tidied(true)
      return true
    }
    _late(list) {
      const main = this.get(MAIN)
      main.late = [...(main.late || []).filter(old => !list.some(item => item.id === old.id)), ...list]
      this.save(main, main.updated)
    }
    // 놓친 일을 묶어 물은 데 대한 답. ids는 교사가 화면에서 본 것이다. 하겠다면 지금 쓰는 AI로 하나씩 하고, 아니면
    // 건너뛴다.
    late({go, ids}) {
      const main = this.get(MAIN)
      const list = (main.late || []).filter(item => !item.go && (!ids || ids.includes(item.id)))
      if (!list.length) throw new WorkError('이미 답한 물음입니다.')
      if (go && this.closing) throw new WorkError('앱을 끝내는 중입니다.')
      main.late = main.late.flatMap(item => (!list.includes(item) ? [item] : go ? [{...item, go: true}] : []))
      if (!main.late.length) delete main.late
      this.save(main, main.updated)
      if (go) this.ring()
    }
    keepTimed({text, agent = '', protect = true, hide, free, seal, unsure, at, ...when}) {
      text = String(text ?? '').trim()
      if (agent && !this.hermes.roles().some(r => r.seat === agent))
        throw new WorkError('그새 지웠거나 끈 에이전트입니다. 다른 에이전트를 골라 주세요.')
      if (when.paths?.some(p => fs.existsSync(p) && this.inside(path.join(p, 'x'))))
        throw new WorkError('아테나가 쓰는 폴더에 있는 것은 붙일 수 없습니다. 다른 파일이나 폴더를 골라 주세요.')
      const approved = this.approve({text, agent, protect, hide, free, seal, unsure, at})
      const s = this.timed.keep(
        {...when, agent, text, protect, hide: approved.hide, free: approved.free, checked: approved.checked},
        this._aiFor(agent, this.ai)
      )
      this._unlate(s.id)
      this._arm()
      return s.id
    }
    // 켜고 끌 때는 등록한 내용과 AI를 그대로 쓴다.
    toggleTimed({id, on}) {
      const old = this.timed.list().find(s => s.id === id)
      if (!old) throw new WorkError('이미 지운 일입니다.')
      this.timed.keep({...old, on}, old.ai, new Date(), true)
      this._unlate(id)
      this._arm()
    }
    dropTimed(id) {
      this.timed.drop(id)
      this._unlate(id)
      this._arm()
    }
    // 화면에 보일 목록. 엔진에 걸지 못했으면 함께 알린다.
    async shownTimed() {
      await this.arming
      return {
        list: this.timed
          .shown()
          .map(s => ({...s, name: s.text === TIDY ? '매주 하는 기억 정리' : s.text, needsReview: needsTimedReview(s)})),
        unarmed: Boolean(this.unarmed)
      }
    }
    _unlate(id) {
      const main = this.get(MAIN)
      if (main.late?.some(item => item.id === id)) {
        main.late = main.late.filter(item => item.id !== id)
        if (!main.late.length) delete main.late
        this.save(main, main.updated)
      }
    }
  }

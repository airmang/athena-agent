// 말 한 번의 처음부터 끝까지. 멈추는 것도 여기서 한다
const {spawn} = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const {Pipe, Line, WORK_TOOLS, MAIN_TOOLS} = require('../line.cjs')
const {GUARD} = require('../hermes.cjs')
const {failure} = require('../fail.cjs')
const {WorkError, hash, now, reason} = require('../document.cjs')
const {MAIN} = require('./common.cjs')
const {leftover, untaken, alone, calm} = require('./messages.cjs')

module.exports = Base =>
  class extends Base {
    _pointed(work) {
      const asked = work.messages.findLast(m => m.who === 'teacher')
      return asked?.spot && !asked.setuk
    }
    _fail(work, kind, message, began, more, warning = '') {
      work.state = 'failed'
      work.fail = {
        ...failure(kind, message, began, this.nameOf(work.ai || 'chatgpt', work)),
        ai: work.ai || 'chatgpt',
        at: now()
      }
      if (warning) work.fail.text += warning
      work.messages.push({who: 'app', at: now(), text: work.fail.text, fail: work.fail, ...more})
    }

    // 꺼지기를 기다릴 때는 정한 시간까지만 기다린다. 꺼지지 않는 것 하나 때문에 앱을 다시 켤 때까지 모든 일이 멈춰 있지
    // 않게 한다.
    _within(job) {
      let timer
      return Promise.race([
        job,
        new Promise(resolve => {
          timer = setTimeout(() => {
            console.error(new Error('꺼지기를 기다리다 그만두었습니다.'))
            resolve()
          }, this.patience * 1000)
        })
      ]).finally(() => clearTimeout(timer))
    }
    // 도구를 쓰기 전의 단계. 화면에 보이고, 단계마다 걸린 시간도 잰다.
    _step(work, status) {
      work.status = status
      work.clocked?.push({s: status, at: Date.now()})
      this.save(work)
    }
    // enter: AI에게 말을 보내는 일이면, 가명을 확정한 뒤에 이번 말을 대화에 적는 일. 받았는지는 taken으로 알린다.
    async _turn(work, job, enter) {
      if (this.running.has(work.id)) throw new WorkError('지금 하는 일이 끝나면 말해 주세요.')
      // park: 새 연결을 기다리며 서 있다. 연결을 바꾸는 쪽(rejoin)이 이 일이 끝나기를 기다리지 않게 알린다
      let over, held, park
      this.running.set(work.id, {
        since: Date.now(),
        child: null,
        stopped: false,
        sending: Boolean(enter),
        lined: Boolean(this.works.get(MAIN)?.queued?.length),
        over: new Promise(resolve => {
          over = resolve
        }),
        parked: new Promise(resolve => {
          park = resolve
        })
      })
      if (!work.protect) this._behind()
      const run = this.running.get(work.id)
      const pending = work.pendingReview
      const begin = () =>
        Object.assign(work, {
          state: 'working',
          status: '일을 시작하는 중',
          steps: [],
          todo: [],
          fail: null,
          began: false,
          crew: [],
          clocked: [{s: '일을 시작하는 중', at: Date.now()}]
        })
      run.collected = {changed: [], unknown: new Set(), skipped: new Set()}
      if (pending) {
        pending.was = {state: work.state, fail: work.fail}
        const confirm = async () => {
          begin()
          this.save(work)
          await this.guard.commit(work.id, pending.draft)
          if (pending.copies) run.review = pending // 살피며 가려 둔 사본을 _send가 옮겨 쓴다
          for (const {version} of this._edited(work)) if (pending.edited.includes(version.file)) version.reviewed = true
          work.remask = true
          const before = {...work, messages: [...work.messages]}
          delete work.pendingReview
          // 디스크가 차는 등 적지 못했으면 받기 전으로 돌린다
          try {
            enter()
          } catch (error) {
            for (const key of Object.keys(work)) if (!Object.hasOwn(before, key)) delete work[key]
            Object.assign(work, before)
            throw error
          }
        }
        const taken = (this.running.get(work.id).taken = confirm())
        try {
          await taken
        } catch (error) {
          this.guard.discard(work.id, pending.draft).catch(() => {}) // 확정하지 못한 초안에는 실제 이름이 있다
          // 적지 못해도 일을 풀어 준다. 다시 켜면 되돌린다
          if (pending.fresh) this._scrap(work)
          else {
            this._rollback(work, pending)
            this._settle(work)
            try {
              this.save(work, work.updated)
            } catch (error) {
              console.error(error)
              this.emit('change', work)
            }
          }
          this.running.delete(work.id)
          over()
          if (this.works.has(work.id) && work.shieldNext !== undefined) this._shield(work, work.shieldNext)
          if (!this.running.size) this.emit('idle')
          // 그사이 끝난 일의 다음 말과 때가 된 일은 기다렸다
          setImmediate(() => {
            for (const w of new Set([work, this.works.get(MAIN)])) if (this.works.has(w.id)) this._next(w)
            this.ring()
            this._resume()
          })
          this._clean(pending)
          throw error
        }
        if (!run.review) this._clean(pending)
      }
      const said = work.messages.findLast(m => m.who === 'teacher') // 이번 말
      let letGo, copied // 작업 폴더를 놓는 함수, 이번 말의 사본을 남겼는지
      try {
        if (!pending) begin()
        this.save(work)
        if (this.switching) {
          this._step(work, '연결을 바꾸고 엔진을 다시 켜는 중')
          park()
          while (this.switching) await this.switching
          // 이제 일한다. 다음에 로그인하면 이 일이 끝나기를 기다린다
          this.running.get(work.id).parked = new Promise(() => {})
        }
        if (this.running.get(work.id).stopped) throw new WorkError('일을 멈췄습니다.')
        this.absorb(work)
        await this._reseat(work)
        await this._widen(work)
        while (!work.protect && (this.folders.of(work).length || work.editing)) {
          // 사본을 남기지 못하면 여기서 멈춘다
          // 같은 폴더를 만지는 일이 있거나 이 일의 끊긴 말을 늦게 적는 중이면(late) 그것이 끝난 뒤에 한다
          for (let other; (other = this.folders.busy.get(work.id) || this.folders.taken(this.folders.of(work)));) {
            // 메인이 스스로 시킨 일이면 기다리지 않는다. 기다리면 그 일을 살피거나 멈추라는 말도 듣지 못한다. 사본이
            // 없으므로 이번 말에는 폴더를 바로 고치지 못한다
            if (work.id === MAIN && !work.editing && work.messages.some(m => m.who === 'told' && m.work === other.id)) {
              run.beside = true
              break
            }
            this._step(work, '같은 폴더에서 하는 다른 일을 기다리는 중')
            await Promise.race([other.done, new Promise(done => setTimeout(done, 300))])
            if (run.stopped) throw new WorkError('일을 멈췄습니다.')
          }
          if (run.beside) break
          letGo = this.folders.hold(work)
          if (!work.editing) break
          // 앱이 꺼지거나 폴더가 끊겨 적지 못한 말을 먼저 적는다. 적고 나면 그사이 바뀐 프로젝트의 폴더를 쓴다
          await this.folders.after(work, {late: true})
          letGo()
          letGo = null
        }
        if (letGo || run.beside) {
          const text =
            !run.beside &&
            (await this.folders.before(work, {
              at: said?.at,
              stopped: () => run.stopped,
              step: text => this._step(work, text)
            }))
          copied = !run.beside
          if (text) work.messages.push({who: 'app', at: now(), text})
          if (run.stopped) throw new WorkError('일을 멈췄습니다.')
        }
        const {missed, left, failed, resume = this.running.get(work.id).resume, ...answer} = await job()
        if (run.stopped && !failed) throw new WorkError('일을 멈췄습니다.')
        // 한도에 닿았으면 끝내지 못한 일이다. 할 일 목록만 남았으면 다 하고 고치지 않은 것일 수 있어 끝난 일로 두고
        // 알리기만 한다. 줄 세운 말이 있으면 그 말이 나가게 한다.
        const short = left && run.full && !this._waiting(work)
        if (left && !short)
          Object.assign(answer, {
            text: `${answer.text}\n\n${left}`,
            next: ['남은 할 일 이어서 하기', ...(answer.next || [])]
          })
        work.messages.push({
          who: 'agent',
          at: now(),
          ...answer,
          ...(answer.text && {
            text: [
              answer.text,
              said?.lack,
              said?.unread &&
                `${said.unread.join(', ')}: 안에 든 그림이나 끼워 넣은 개체는 이름과 연락처가 있는지 살피지 못하고 보냈습니다. 엑셀에 끼워 넣은 개체 가운데 읽지 못하는 것은 빼고 보냈습니다.`
            ]
              .filter(Boolean)
              .join('\n\n')
          })
        })
        // 이어 시키다 멈추거나 실패했다. 답에 적은 문서는 또 알리지 않는다
        if (failed) {
          run.collected = {changed: [], unknown: new Set(), skipped: new Set()}
          throw failed
        }
        // 다른 문서를 맞추다 AI가 못 맞춘 문서가 있다고 정리 블록으로 알렸으면 답은 보이되 끝난 일로 두지 않는다. 답의
        // 글에서 짐작하지 않는다.
        if (missed && resume) {
          this._fail(
            work,
            'again',
            `선택한 문서는 고쳤지만 맞추지 못한 문서가 있습니다: ${missed.join(', ')}. 위의 답을 확인하고, 다시 하거나 직접 고쳐 주세요.`,
            false
          )
          work.fail.resume = resume
        } else if (short) this._fail(work, 'left', left, true)
        else {
          work.state = 'done'
          delete work.waits
          delete work.tried
          if (!work.recap) delete work.halfway
        }
      } catch (error) {
        const {stopped, stilled, began, resume = error.resume, done = '', steered} = this.running.get(work.id)
        const known = error instanceof WorkError
        if (!known) console.error(error)
        if (began && !work.recap) delete work.halfway // AI가 이미 들었다
        run.sending = false // 거두며 실명을 채우는 것은 끊지 않는다(_unmask)
        try {
          await this._collect(work, '아테나가 만들다 멈춤')
        } catch (e) {
          console.error(e)
        }
        const {changed: documents, unknown, skipped} = run.collected
        const warning = leftover([...unknown]) + untaken(skipped)
        // 덜 가려져 보내지 않은 말은 대화에서 빼 줄 맨 앞에 남긴다. 대화에 두면 다음에 지난 대화로 딸려 나간다. 함께 넣은
        // 자료는 확인한 대로 가려져 일에 남는다.
        // 줄에서 빼면 뒤의 말이 이어지도록 끝난 일로 둔다. 교사가 그때 멈췄으면 멈춘 채로 둔다.
        if (error.uncovered) {
          work.state = 'stopped'
          held = stopped ? 'stopped' : 'done'
          work.messages = work.messages.filter(m => m !== said)
          if (!work.messages.some(m => m.who === 'teacher')) work.title = '보내지 않은 일'
          Object.defineProperty(work, 'unsent', {value: said, configurable: true, enumerable: false})
          work.queued = [
            {
              text: said.text,
              spot: said.spot || null,
              files: [],
              ...(said.plan && {plan: true}),
              ...(said.files.some(name => work.photos?.[name]) && {
                carry: said.files.filter(name => work.photos?.[name])
              }),
              hide: [],
              called: said.called,
              told: this._told(work).find(m => !this._lined(work, m))?.key,
              held: error.message
            },
            ...(work.queued || [])
          ]
          if (warning) work.messages.push({who: 'app', at: now(), text: warning.trim(), documents})
        } else if (stopped) {
          work.state = 'stopped'
          work.messages.push({
            who: 'app',
            at: now(),
            text:
              '일을 멈췄습니다.' +
              (stilled ? ' 뒤에서 돌던 명령도 껐습니다.' : '') +
              (steered ? ' 덧붙인 말을 AI가 아직 보지 못했으면 다음 말과 함께 전해집니다.' : '') +
              done +
              warning,
            documents,
            ...(stilled && {stilled})
          })
        }
        // 짚은 곳을 고치는 일은 문서를 바꾸기 전에 멈춘 것이라 늘 처음부터 다시 한다.
        else {
          // 이 대화에서 처음 한 말부터 넘쳤으면 줄일 앞 이야기가 없다. 다시 하기 대신 글을 나누게 한다.
          const big =
            error.kind === 'long' &&
            !began &&
            !resume &&
            !work.messages.some(m => m !== said && m.talk && m.talk === work.session)
          this._fail(
            work,
            big ? 'big' : known ? error.kind || 'other' : 'again',
            reason(error, '앱에 문제가 생겼습니다.'),
            Boolean(began && !this._pointed(work)),
            {documents},
            warning
          )
          if (error.torn) work.fail.torn = true // 다른 일의 제목이 든 글이라 교사에게만 보인다
          if (resume) work.fail.resume = resume
        }
      } finally {
        this._settle(work)
        if (copied && work.editing)
          await this.folders.after(work, {at: said?.at}).catch(error => {
            console.error(error)
            work.messages.push({
              who: 'app',
              at: now(),
              text: '작업 폴더에서 무엇이 바뀌었는지 아직 살피지 못했습니다. USB나 네트워크 폴더가 끊겼으면 다시 이어 주시고, 이 PC의 저장 공간도 확인해 주세요. 앱이 다시 살펴 바뀐 파일을 답 아래에 보입니다.'
            })
          })
        letGo?.()
        const review = this.running.get(work.id).review
        this.running.delete(work.id)
        over()
        this.folders.late(work)
        if (review) this._clean(review)
        // 걸린 시간을 이번 말에 적어 둔다. 단계마다 그 일을 하고 있던 시간을 더한다.
        const clocked = work.clocked || []
        const asked = work.messages.includes(said) ? said : null
        const spent = new Map()
        clocked.forEach((c, k) => spent.set(c.s, (spent.get(c.s) || 0) + ((clocked[k + 1]?.at || Date.now()) - c.at)))
        const crew = new Map()
        for (const c of work.crew || [])
          for (const label of c.seats) {
            const had = crew.get(label) || [0, 0]
            crew.set(label, [had[0] + 1, had[1] + ((c.end || Date.now()) - c.at)])
          }
        const dropped = (work.crew || [])
          .filter(c => c.stopped || (c.halting && !c.end))
          .map(c => `${c.seats.map(label => `[${label}] `).join('')}${c.goal}`)
        // 교사가 멈춘 담당의 일. 다른 AI가 이어받아 되살리지 않게 한다(_halfway)
        if (asked && dropped.length) asked.dropped = dropped
        delete work.crew
        if (asked && clocked.length)
          asked.took = {
            ...(crew.size && {crew: [...crew].map(([label, [n, ms]]) => [label, n, Math.round(ms / 1000)])}),
            sec: Math.round((Date.now() - clocked[0].at) / 1000),
            steps: [...spent]
              .map(([s, ms]) => [s, Math.round(ms / 1000)])
              .filter(([, sec]) => sec > 0)
              .slice(-12)
          }
        delete work.clocked
        Object.assign(work, {status: '', steps: [], todo: []})
        if (work.shieldNext !== undefined) this._shield(work, work.shieldNext)
        // 멈추거나 끝내지 못한 일에 하려던 말이 다음 일에 끼어들지 않게 한다
        if (work.state !== 'done' && work.queued) work.queued = work.queued.map(calm)
        // 메인 대화가 시킨 말은 막힌 말로 둔다. 못 전했다고 _arrived가 알린다
        if ((held || work.state) === 'stopped' && work.queued)
          work.queued = work.queued.map(q => (q.told && !q.held ? {...q, held: '일을 멈췄습니다.'} : q))
        try {
          this._record(work)
        } finally {
          const {fail} = work
          const full = work.state === 'failed' && fail?.kind === 'usage'
          const waiting = full && this._await(work).catch(console.error)
          if (full) this.emit('ais')
          // 정해 둔 AI도 더 받지 못한다
          if (this.away && fail?.ai === this.away.to && ['usage', 'login'].includes(fail.kind)) {
            this.away = null
            this._keep()
            this.emit('ais')
          }
          if (full && this.backup && this.backup !== fail.ai) {
            // 이으면 그 일이 끝났을 때 알린다
            const mine = this._handover(work, waiting)
              .catch(error => {
                console.error(error)
                return false
              })
              .then(passed => {
                if (!passed && work.fail === fail) this.emit('end', work)
              })
            const all = (this.passing = Promise.all([this.passing, mine]).then(() => {
              if (this.passing === all) this.passing = null
            }))
          } else this.emit('end', work)
          this._arrived(work) // 넘기는 중이어도 멈췄다고 먼저 적는다. 이으면 retry가 거둔다
          if (held) {
            work.state = held
            this._record(work)
            this.emit('held', work)
          }
          delete work.unsent
          if (!this.running.size) this.emit('idle')
          // 줄 세운 말을 전한다. 메인 대화는 시킨 일이 모두 끝나 결과를 받은 뒤에 전한다.
          // 교사 없이 연 일(예약한 일)은 시작할 때 이미 메인 대화에 남아 있던 말을 대신 보내지 않는다. 하는 동안 교사가
          // 한 말은 보낸다. 그 뒤 예약한 일의 다음 회차를 본다.
          setImmediate(() => {
            for (const w of new Set([work, ...(alone(work) && run.lined ? [] : [this.works.get(MAIN)])]))
              if (w && this.works.has(w.id)) this._next(w)
            this.ring()
          })
        }
      }
      return work
    }

    // 끝난 일을 적는다. 적지 못해도 화면에는 끝난 대로 알리고, 적힐 때까지 10초마다 다시 적는다. 그 전에 앱을 끄면 이번
    // 답은 남지 않는다. 끝내는 중에는 다른 PC에서 가져온 기록이 그 자리에 놓였을 수 있어 다시 적지 않는다.
    _record(work, note = null) {
      if (note) work.messages = work.messages.filter(m => m !== note)
      try {
        this.save(work, note ? work.updated : now())
      } catch (error) {
        if (!note) console.error(error)
        note ||= {
          who: 'app',
          unsaved: true,
          at: now(),
          text: '이 일을 PC에 아직 적지 못했습니다. 저장 공간을 확인해 주세요. 적기 전에 아테나를 끄면 이번 답이 없어집니다.'
        }
        work.messages.push(note)
        this.emit('change', work)
        setTimeout(() => {
          if (this.works.get(work.id) === work && !this.closing) this._record(work, note)
        }, this.unsavedWait).unref()
      }
    }

    // 보낸 말을 일이 받았는지. 받지 못했으면 까닭을 던져, 화면이 쓴 글과 자료를 그대로 두게 한다.
    async taken(id) {
      await this.running.get(id)?.taken
    }
    stop(id) {
      const run = this.running.get(id)
      if (!run) return
      if (!run.stopped) this._unmask(id, run)
      run.stopped = true
      run.halt?.()
      run.stilled ||= this.still(id)
      this._asked(this.get(id), null)
      const line = run.line || this.lines.get(id)
      if (line && !line.closed) line.cancel()
      if (run.child && run.child.exitCode === null) this._kill(run.child)
    }
    // 멈춘 일의 글과 자료를 아직 가리는 중이면 그 계산을 끊는다. 다른 일이 가리개를 쓰는 동안은 기다렸다가 끊는다.
    // 확정하는 중(pendingReview)이거나 살펴 둔 초안(checked)이 있으면 끊지 않는다. 초안은 가리개가 켜져 있는 동안만 있다.
    async _unmask(id, run) {
      while (this.running.get(id) === run && run.sending) {
        if (!this.checked.size && ![...this.works.values()].some(w => w.pendingReview)) this.guard.quit(id)
        await new Promise(resolve => setTimeout(resolve, 50))
      }
    }
    _kill(child) {
      child.ending = true // 꺼지는 중인 것을 다음 일이 이어받지 않게 한다
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {windowsHide: true})
      else child.kill('SIGTERM')
    }
    // 나눠 맡긴 담당 하나만 멈춘다. 나머지 담당과 일은 이어진다. 이 일에서 지금 일하는 담당이 아니면 아무것도 하지
    // 않는다. 정말 멈췄는지(stopped)는 확장이 알려 준다.
    stopOne(id, who) {
      const work = this.works.get(id)
      const line = this.running.get(id)?.line
      const one = work?.crew?.find(c => c.id === who && c.goal != null && !c.end && !c.halting)
      if (one && line) {
        line.stopOne(who)
        one.halting = true
        this.save(work)
      }
    }
    stopAll() {
      this.closing = true
      this.uncheck()
      for (const id of this.running.keys()) this.stop(id)
      return (this.running.size ? new Promise(resolve => this.once('idle', resolve)) : Promise.resolve()).then(() =>
        this.closeLines()
      )
    }

    // 이 일의 헤르메스를 켜고 대화를 연다. 켜져 있으면 그대로 쓴다. 거르는 확장은 읽다 실패할 때가 있어 한 번 더 켜 본다.
    // 이 대화가 쓸 헤르메스를 켠다. 켜지는 데 십 초 안팎이 들어, 미리 준비할 때는 기억 검사와 겹쳐 먼저 켜 둔다.
    _line(work) {
      fs.mkdirSync(this.desk(work), {recursive: true})
      // 연결은 하나를 모든 일이 함께 쓴다. 일의 폴더에서 켜면 윈도가 그 폴더를 지우지 못하게 잡으므로 그 위에서 켠다.
      if (!this.pipe || this.pipe.closed || this.pipe.ending || this.pipe.stale) {
        const pipe = (this.pipe = new Pipe({command: this.command, env: this.hermes.env(), cwd: this.deskRoot}))
        this.pipes.add(pipe)
        pipe.exited.then(() => this.pipes.delete(pipe))
      }
      const line = new Line({
        pipe: this.pipe,
        cwd: this.desk(work),
        engine: () => this.hermes.waking,
        notes: this.hermes.home('school-agent', '대화'),
        mark: hash(path.join(GUARD, '__init__.py')),
        desk: more => this.tools.room(this._servers(work), {cwd: this.desk(work), env: this.hermes.env(), ...more}),
        ...(work.id === MAIN ? {tools: work.protect ? MAIN_TOOLS : [...MAIN_TOOLS, ...WORK_TOOLS]} : {}),
        outside: this.hermes.outside(),
        open: !work.protect && this.hermes.shell.ready()
      })
      this.lines.set(work.id, line)
      this.learning ??= setInterval(() => this._learned(), 3000).unref()
      return line
    }
    _early(work) {
      if (
        !this.closing &&
        (work.protect || this.hermes.shell.ready()) &&
        this.hermes.guarded() &&
        !this.lines.has(work.id)
      )
        this._line(work)
          .start()
          .catch(() => {})
    }
  }

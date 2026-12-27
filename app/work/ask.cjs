// 엔진과 AI가 교사에게 묻는 것, 교사가 고르는 설정
const fs = require('node:fs')
const path = require('node:path')
const {ITEMS} = require('../change.cjs')
const {spread, named, parted, unread, maskable} = require('../intake.cjs')
const {REASONS} = require('../fail.cjs')
const {AIS} = require('../ais.cjs')
const {wordsOf} = require('../find.mjs')
const {planOf} = require('../plan.mjs')
const {WorkError, now, keep, document, SOURCES, RESULTS, DRAFTS, FORMS, SHARED} = require('../document.cjs')
const {TAKEN} = require('../browser.cjs')
const {asks} = require('../folders.cjs')
const {UNSEEN} = require('../photos.cjs')
const {MAIN, PHOTO, placedAs, hidable} = require('./common.cjs')
const {status, join, spoken, planOnly, alone} = require('./messages.cjs')

// 나눠 맡긴 목표 맨 앞의 표시로 어느 담당이 일하는지 안다. 헤르메스는 목표 하나면 'Delegating task:' 다음 줄에,
// 여럿이면 '1. '처럼 번호를 붙여 줄마다 보인다.
// 목표 안의 다른 표시는 담당이 아니다. 모습과 이름은 face.cjs의 자리다.
// 알려진 한계: 여럿을 맡긴 목표 안에 '1. [문서] …' 같은 번호 목록이 있으면 그 줄도 목표로 읽어 담당이 하나 더 보일 수
// 있다. 화면 표시만 틀린다.
// seats: 표시 글에서 자리로. 기본 담당 셋에 교사가 대화로 더한 담당이 붙는다(hermes.cjs의 roles).
const SEAT = {자료: 'data', 문서: 'docs', 검토: 'review'}
function seatsIn(text, seats = SEAT) {
  const [head, ...rest] = String(text).split('\n')
  const lines = rest.filter(line => line.trim())
  const goals = /^Delegating \d+ tasks/.test(head)
    ? lines.filter(line => /^\d+\. /.test(line)).map(line => line.replace(/^\d+\. /, ''))
    : lines.slice(0, 1)
  return [
    ...new Set(
      goals
        .map(goal => goal.match(/^\[([^\]\n]{1,12})\]/)?.[1])
        .filter(label => Object.hasOwn(seats, label ?? ''))
        .map(label => seats[label])
    )
  ]
}
// 남이 쓴 글을 가져온 도구인지. 명령과 그 명령이 돌릴 파일은 웹 주소나 받는 명령이 적혔으면 웹을 읽은 것으로 본다.
// 교사가 연결한 서비스와 플러그인은 확장이 표시해 준다(school-guard의 _keep)
const foreign = item =>
  Boolean(item.outside) ||
  /^(web_|mcp__editor_browser_)/.test(item.name) ||
  (/^(terminal|process_manage|write_file|patch|vision_analyze)$/.test(item.name) &&
    /https?:\/\/|\b(curl|wget|iwr|irm|Invoke-(WebRequest|RestMethod))\b/i.test(JSON.stringify(item.args ?? '')))
// 쓰고 있는 답에서 교사에게 보일 데까지. 정리 블록과 분류 줄, 끝에 아직 다 오지 않았을 수 있는 이름표([학생, 옛 꼴
// 학생A)는 뺀다.
const unfinished = text =>
  text
    .replace(/\r\n/g, '\n')
    .replace(/(^|\n)[ \t]*(```[ \t]*정리|`{1,2}$|```[ \t]*정?$|\[분류\])[^]*$/, '')
    .replace(/\n\[[^\]\d\n]+\][^\n]*\|[^\n]*$/, '')
    .replace(/\[[^\]\n]*$/, '')
    .replace(/(학생|교사|보호자|이름) ?[A-Z]+$/, '')
    .trim()

module.exports = Base =>
  class extends Base {
    async ask(
      work,
      prompt,
      {
        budget,
        tools = true,
        said = '',
        passed = '',
        roles = this.hermes.roles(),
        live = false,
        onSend = () => {},
        onAgain = () => {},
        onUsed = () => {},
        pictures = null
      }
    ) {
      const run = this.running.get(work.id)
      // 받아 드는 사이 다른 일이 연결을 물렸으면 새 연결에서 다시 연다
      let line
      do line = await this.connect(work)
      while (line.closed)
      // 확장이 막고 적어 둔 학교 규칙과, 교사의 말에 근거가 없어 저장하지 않은 기억은 교사에게 묻는다.
      const used = () => line.used().filter(u => !this._proposed(work, u))
      if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
      const trail = line.trail?.()
      if (run) run.trail = trail
      let late = ''
      let ended = false
      const halt = why => {
        late = why
        line.cancel()
      }
      // AI를 1분 넘게 부르지 못하면 그만둔다. 헤르메스는 인터넷이 끊겨도 십 분 가까이 다시 해 본다.
      // 답도 도구도 없이 budget(초)을 넘기면 멎은 것으로 보고 그만둔다. 답을 쓰거나 도구가 일하는 동안에는 전체 시간이
      // 길어도 끊지 않는다.
      // 도구 하나는 헤르메스가 46분에 끊는다. 그래도 두 시간 넘게 소식이 없으면 연결이 굳은 것으로 본다(line.cjs의 TOOL).
      // PC가 잠들었던 시간은 조용한 시간으로 세지 않는다.
      let tick = Date.now()
      let woke = 0
      const watch = setInterval(() => {
        const slept = Date.now() - tick - 2000
        const failed = line.failed()
        tick = Date.now()
        // 덮어 둔 시간은 일한 시간이 아니다
        if (slept > 30000) {
          woke = tick
          line.slept?.(slept)
          for (const step of work.clocked || []) step.at += slept
        }
        if (late || run?.stopped) return
        if (failed && tick / 1000 - Math.max(failed.since, woke / 1000) > 60) halt(why() || 'answer')
        // 허락을 기다리는 것은 AI가 멎은 것이 아니다. 늘 묻기의 물음은 도구가 시작했다는 소식보다 먼저 와서 line은 모른다
        else if (!asking() && line.quiet() > budget) halt('late')
        else {
          crew().catch(console.error)
          // 도구가 끝나고 AI가 생각하는 동안 끝난 도구의 글을 남겨 두면 내내 그 일을 하는 것처럼 보인다.
          if (thinking && line.quiet() >= 4) {
            thinking = false
            turn('다음 할 일을 생각하는 중')
          }
          waiting(Math.floor((line.using ? line.toolSeconds() : line.quiet()) / 60))
        }
      }, 2000)
      // 조용하면 얼마나 기다렸는지 보인다. 긴 문서를 쓰는 동안에도 조용할 수 있어 바로 멈추지는 않는다.
      const making = new Set() // 쓰는 중인 도구 가운데 문서를 만들거나 다듬는 것
      const toolStatuses = new Map() // toolSeconds와 같은 순서로, 아직 끝나지 않은 첫 도구의 글에 시간을 붙인다.
      let before = null
      let thinking = false // thinking: 쓰던 도구가 모두 끝나고 아직 다음 도구도 답도 없다
      // 하는 일의 글을 바꾸고 그때를 적는다. 걸린 시간은 다음 글로 바뀔 때까지로 센다(_turn).
      // 허락을 묻는 동안에는 그것을 보이고, 그사이 온 소식은 behind에 두었다가 답을 받으면 보인다.
      let behind = ''
      let asked = 0
      const asking = () => Boolean(this.permits.get(work.id)?.length)
      const turn = (next, save = true) => {
        if (asking()) {
          behind = next
          return
        }
        if (next === work.status) return
        work.status = next
        work.clocked = [...(work.clocked || []), {s: next, at: Date.now()}].slice(-60)
        if (save) this.save(work)
        else this.emit('change', work)
      }
      const step = next => {
        if (next !== work.status) work.steps = [...(work.steps || []).filter(s => s !== next), next].slice(-8)
        turn(next)
      }
      // 기다린 시간은 도구가 돈 시간으로 세지 않는다
      const answered = () => {
        if (!asking() && !run?.stopped) {
          line.slept?.(Date.now() - asked)
          step(behind)
        }
      }
      const waiting = minutes => {
        if (asking()) return
        const current = toolStatuses.values().next().value ?? before ?? work.status
        const next =
          minutes < 2 ? before : line.using ? `${current} (${minutes}분째)` : `AI의 답을 ${minutes}분째 기다리는 중`
        before = minutes >= 2 ? current : null
        if (next === null || next === work.status) return
        work.status = next
        this.save(work)
      }
      // 워커를 만들다 실패하면 확장이 오류를 적기도 전이다. 도구 준비 지연도 Internal error라서 구분한다.
      const disconnected = error =>
        error.engine?.message === 'Internal error' &&
        error.engine.data?.details === 'admitted_turn_failed' &&
        (work.ai || 'chatgpt') === 'chatgpt' &&
        this.hermes.confirmedMissing()
      const why = () => {
        const failed = line.failed()
        return (
          REASONS[failed?.reason] ||
          (work.ai === 'claude' ? null : this.hermes.spent(AIS[work.ai || 'chatgpt'] ? undefined : work.ai))
        )
      }
      // AI가 적어 둔 다음 할 일. 가명이 들어 있을 수 있어 실명을 채워 보인다.
      // 보이기만 하는 것이라 일 기록에 적지 않고 화면에만 알린다. 한 번에 하나씩 채운다.
      let planned = ''
      let planning = Promise.resolve()
      const plan = async () => {
        const list = line.todo?.() || []
        const key = list.join('\n')
        if (key === planned) return
        const texts =
          list.length && work.protect ? Object.values((await this.guard.restore(work.id, {...list})).texts) : list
        planned = key
        if (!ended && this.running.get(work.id) === run) {
          work.todo = texts
          this.emit('change', work)
        }
      }
      // 나눠 맡긴 담당마다 한 줄. 확장이 알려 주면 맡긴 도구 하나로 보이던 줄을 갈음한다. 맡은 일의 글에는 가명이 들어
      // 있을 수 있어 실명을 채워 보인다.
      const crew = async () => {
        // 이어 시키면 같은 번호로 다시 시작하므로 시작한 때도 함께 견준다
        const list = (line.crew?.() || []).map(c => ({...c, at: Math.round(c.at * 1000)}))
        const rows = () => (work.crew || []).filter(c => c.goal != null)
        const same = c => o => o.id === c.id && o.at === c.at
        const fresh = list.filter(c => !rows().some(same(c)))
        const goals =
          fresh.length && work.protect
            ? Object.values((await this.guard.restore(work.id, {...fresh.map(c => c.goal)})).texts)
            : fresh.map(c => c.goal)
        if (!list.length || ended || this.running.get(work.id) !== run) return
        const next = rows()
        let turned = false
        fresh.forEach((c, k) => {
          if (next.some(same(c))) return
          const [head, label] = goals[k].match(/^\s*\[([^\]\n]{1,12})\](?:\([^)\n]*\))?/) || ['', '']
          const known = roles.some(r => r.label === label)
          const text = goals[k]
            .slice(known ? head.length : 0)
            .trim()
            .split('\n')[0]
          next.push({
            id: c.id,
            seats: known ? [label] : [],
            goal: text.length > 60 ? text.slice(0, 60) + '…' : text,
            at: c.at
          })
          turned = true
        })
        for (const c of list) {
          const row = next.find(same(c))
          if (!row || !c.end) continue
          if (Boolean(row.stopped) !== Boolean(c.stopped)) {
            row.stopped = c.stopped
            turned = true
          }
          if (row.end) continue
          row.end = Math.round(c.end * 1000)
          turned = true
          // 멈춘 담당이 띄운 허락 카드는 거둔다. 남은 담당이 같은 명령을 다시 물었으면 뒤에 온 카드가 그것이라 먼저 온
          // 것만 거둔다
          for (const text of (c.stopped && c.asks) || []) {
            const ask = this.permits.get(work.id)?.find(p => p.text === text)
            if (ask) this.permit({id: work.id, ask: ask.id, answer: 'deny'})
          }
        }
        if (turned) {
          work.crew = next.slice(-40)
          this.save(work)
        }
      }
      // 쓰고 있는 답을 화면에 보인다. 기록에 적지 않으며, 다 쓴 답이 대신한다. 이름표는 여기서 원래 이름으로 채우고, 아직
      // 덜 온 이름표와 앱이 읽을 끝부분은 보이지 않는다.
      let told = ''
      let telling = false
      let part = 0 // part: 도구를 쓸 때마다 는다. 도구 앞에서 한 말은 답이 아니라 치운다
      const tell = async () => {
        const text = unfinished(line.saying || '')
        if (telling || !text || text === told) return
        telling = true
        const mine = part
        try {
          const shown = work.protect ? (await this.guard.restore(work.id, {text})).texts.text : text
          if (mine !== part) return
          told = text
          if (ended || this.running.get(work.id) !== run) return
          before = null
          thinking = false
          turn('답을 쓰는 중', false)
          this.emit('saying', work.id, shown)
        } catch (error) {
          console.error(error)
        } finally {
          telling = false
        }
      }
      const teller = live && setInterval(tell, 300)
      try {
        // 나눠 맡긴 동안 그 담당들을 일에 적어 화면이 보이게 한다. 맡긴 도구가 끝나면 뺀다.
        const seats = Object.fromEntries(roles.map(r => [r.label, r.seat]))
        const handed = new Map()
        const seat = () => {
          const list = Object.values(seats).filter(s => [...handed.values()].some(v => v.includes(s)))
          if (list.join() !== (work.seats || []).join()) {
            if (list.length) work.seats = list
            else delete work.seats
            this.save(work)
          }
        }
        const balked = line.missed
        line.missed = false
        // 보호를 끈 일에서 헤르메스가 지우기나 일 폴더 밖 고치기처럼 되돌리기 어려운 명령을 해도 되는지 묻는다. 예약한
        // 일은 답할 사람이 없어 하지 않는다.
        // 늘 묻기에서 방금 허락한 것. 헤르메스가 위험하거나 일 폴더 밖이라고 다시 물으면 그대로 넘겨 같은 것을 두 번 묻지
        // 않는다. 파일은 AI가 적은 자리가 헤르메스가 푼 진짜 자리와 같을 때만 넘긴다
        const granted = new Set()
        const same = text => (text.startsWith('파일 고치기: ') ? text.replaceAll('\\', '/') : text)
        // ruled: 늘 묻기라서 확장이 물었다
        const onPermit =
          work.protect || work.timed
            ? null
            : ({id, text, at, always, edit, why, asked: ruled}, reply) => {
                // 교사가 고른 폴더 안의 고치기는 묻지 않는다. 늘 묻기를 골랐으면 확장이 먼저 물으므로 여기에는 허락한 것만 온다
                if (
                  work.permission === 'never' ||
                  (!ruled && work.permission === 'always' && granted.delete(same(text))) ||
                  this.folders.allows(work, edit)
                )
                  return reply('once')
                const answer = given => {
                  if (ruled) granted[given === 'once' ? 'add' : 'delete'](same(text))
                  reply(given)
                }
                if (!asking()) {
                  behind = before ?? work.status
                  before = null
                  asked = Date.now()
                  step('선생님의 허락을 기다리는 중')
                }
                this.permits.set(work.id, [
                  ...(this.permits.get(work.id) || []),
                  {
                    id,
                    text: edit ? asks(edit) : text,
                    always: always && work.permission !== 'always',
                    ...(at && {at}),
                    ...(why && {why}),
                    answer: said => {
                      answer(said)
                      answered()
                    }
                  }
                ])
                this._permitted(work)
                this.emit('permit', work)
              }
        // 확장이 그림을 다른 회사의 AI에 묻는 길을 막지 못했거나 이 모델이 그림을 거절했으면 글자만 보낸다
        if (pictures?.blocks.length) pictures.went = line.sees && work.eyeless !== this.modelFor(work)
        // AI가 일하다 멈춰 묻는다. 교사 없이 연 일(예약한 일)은 답할 사람이 없어 바로 건너뛴다.
        let asker // 묻고 있는 도구
        const onAsk = alone(work)
          ? null
          : (question, reply) =>
              this._ask(work, run, question, reply).catch(error => {
                console.error(error)
                reply(null)
              })
        const answer = await line.say(prompt, {
          pictures: !pictures?.blocks.length ? [] : pictures.went ? pictures.blocks : UNSEEN,
          tools,
          protect: work.protect,
          plan: (work.id !== MAIN || !work.protect) && planOnly(work),
          asking: !work.protect && work.permission === 'always',
          said,
          passed,
          onPermit,
          onAsk,
          onAgain: error => {
            if (disconnected(error)) throw new WorkError(error.message, 'login')
            onAgain()
          },
          onSaid: text => trail?.said(unfinished(text)),
          onSend: () => {
            onSend(used())
            clearTimeout(this.sending)
            this.sending = setTimeout(() => this.emit('sent'), this.soon).unref()
          },
          onDone: (id, failed) => {
            trail?.done(id)
            if (making.delete(id) && run) run.broke = failed // 마지막 것이 실패했는지
            const lapsed = this.permits.get(work.id)?.find(p => p.id === id)
            // 기다리다 시간이 지나 헤르메스가 물음을 거두었다
            if (lapsed) {
              this._permitDone(work, lapsed, run?.stopped ? '' : '답이 없어 하지 않음')
              return answered()
            }
            // 기다리다 시간이 지났다
            if (work.question && id === asker) this._asked(work, null, '답이 없어 AI가 알아서 이어 감')
            toolStatuses.delete(id)
            if (!toolStatuses.size) thinking = true
            else if (!run?.stopped) {
              before = null
              turn(toolStatuses.values().next().value)
            }
            const mine = (work.crew || []).find(c => c.id === id && !c.end)
            if (mine) mine.end = Date.now()
            if (handed.delete(id)) {
              seat()
              crew().catch(console.error)
            }
            planning = planning.then(plan).catch(console.error)
          },
          onTool: (name, {id, text = '', input} = {}) => {
            trail?.start(id, name, text, input)
            if (run && !run.began) {
              run.began = work.began = true
              this.save(work)
            }
            before = null
            thinking = false
            part++
            if (told) {
              told = ''
              this.emit('saying', work.id, '')
            }
            if (/^delegate/.test(name) && id && seatsIn(text, seats).length) {
              handed.set(id, seatsIn(text, seats))
              seat()
              work.crew = [
                ...(work.crew || []),
                {
                  id,
                  seats: seatsIn(text, seats).map(s => Object.keys(seats).find(label => seats[label] === s)),
                  at: Date.now()
                }
              ].slice(-40)
            }
            if (/^clarify/.test(name)) asker = id
            const next = status(name)
            if (/(만드는|다듬는) 중$/.test(next)) making.add(id)
            toolStatuses.set(id, next)
            step(next)
            if (work.queued?.length) this._cutIn(work.id)
          }
        })
        ended = true
        // 대화가 길어졌을 때 화면이 알린다. 새 대화로 이었으면 지난 값을 버린다
        if (line.full != null) work.full = line.full
        else delete work.full
        if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
        if (late) throw new WorkError('AI가 답을 끝내지 못했습니다.', late)
        const full = /^(max_iterations|budget)/.test(answer.ended)
        if (run) Object.assign(run, {left: answer.left, full})
        if (!answer.spoke || answer.stopped || (answer.ended && !full)) {
          console.error(answer.text, line.error)
          throw new WorkError('AI가 답을 끝내지 못했습니다.', why() || 'answer')
        }
        if (balked)
          work.messages.push({
            who: 'app',
            at: now(),
            text: '고르신 생각하는 깊이가 이번 답에는 적용되지 않았습니다. 다음 말에서 다시 맞춥니다.'
          })
        if (answer.spare) trail?.answered()
        return answer.text.trim()
      } catch (error) {
        if (error instanceof WorkError) throw error
        // 엔진이 받지 않은 말(engine)만 시작하지 못한 것이다
        throw new WorkError(
          run?.stopped ? '일을 멈췄습니다.' : error.message,
          late || why() || (disconnected(error) ? 'login' : run?.began || !error.engine ? 'again' : 'start')
        )
      } finally {
        clearInterval(watch)
        clearInterval(teller)
        try {
          trail?.keep()
        } catch (error) {
          console.error(error)
        }
        if (run) delete run.trail
        /* 과정을 적지 못해도 받은 답은 살린다 */ onUsed(used())
        if (this.permits.delete(work.id)) this._permitted(work)
        if (work.question) this._asked(work, null)
        if (work.seats) {
          delete work.seats
          this.save(work)
        } // 멈추거나 끊겨 끝난 도구를 못 들었어도 남기지 않는다
        // 헤르메스는 멈춘 말을 기억했다가 다음 말에 붙인다. 껐다가 다시 이으면 붙지 않는다.
        // 멈췄다는 답을 못 받았으면 엔진이 아직 일하고 있을 수 있다. 그 대화는 도구를 막은 채 두고 새 대화로 잇는다.
        if (late || run?.stopped) {
          if (!ended) {
            this._drop(work)
            this.save(work)
          }
          await line.close()
        }
      }
    }
    // 거둔 것 하나를 본다. 웹을 읽었으면 적어 두고(_webby), 확장이 막고 적어 둔 것이면 교사에게 묻는다.
    _proposed(work, item) {
      if (foreign(item)) work.web = work.messages.length
      return ['school_rule', 'memory_held'].includes(item.name) && (this.propose(work, item.args), true)
    }
    // 답이 끝난 뒤에도 헤르메스가 대화를 되짚어 기억을 저장한다(배우기). 끝났다는 소식은 오지 않으므로 확장이 적은 것이
    // 있으면 다음 말을 기다리지 않고 거두어,
    // 물을 것은 묻고, 한 일은 지난번에 보낸 것에 옮기고, 바뀐 기억은 검사해 내역에 적는다.
    _learned() {
      for (const [id, line] of this.lines)
        try {
          const work = this.works.get(id)
          const used = work && !this.running.has(id) && !line.turn ? line.used(2) : []
          if (!used.length) continue
          this._addUsed(
            work,
            used.filter(u => !this._proposed(work, u))
          )
          this.save(work, work.updated)
          // 기억이 바뀌었으면 미리 열어 둔 대화를 새로 연다. 다음 일이 그것을 기다리지 않게 한다
          this.hermes
            .vet()
            .then(() => this.emit('sent'))
            .catch(console.error)
        } catch (error) {
          console.error(error)
        }
    }
    _addUsed(work, used) {
      const file = this.folder(work, '보낸 것', `${work.sent}.json`)
      if (used.length && fs.existsSync(file)) {
        const old = JSON.parse(fs.readFileSync(file, 'utf8'))
        keep(file, JSON.stringify({...old, used: [...(old.used || []), ...used]}, null, 1))
      }
    }
    // 교사가 따로 쓰는 헤르메스에 문서 도구를 붙이는 파워셸 명령. folder는 그 도구가 쓸 폴더다.
    attach(folder) {
      for (const name of [SOURCES, FORMS, SHARED, DRAFTS, RESULTS])
        fs.mkdirSync(path.join(folder, name), {recursive: true})
      const quote = text => `'${text.replace(/'/g, "''")}'`
      return this._servers({}, folder).map(({name, command, args, env}) =>
        [
          'hermes mcp add',
          `athena-${name}`,
          '--env',
          ...env.map(e => quote(`${e.name}=${e.value}`)),
          '--command',
          quote(command),
          '--args',
          ...args.map(quote)
        ].join(' ')
      )
    }
    // 웹이나 교사가 연결한 서비스를 읽고 한 답이나 그것을 읽은 일의 결과가 최근 대화에 있는지. 새로 이을 때 요약에 옮기는
    // 만큼(_past의 12,000자)을 최근으로 본다. work.web은 읽었을 때의 말의 수다
    _webby(work) {
      if (this.lines.get(work.id)?.saw?.(foreign)) return true
      const at = work.web && work.messages.findIndex((m, n) => n >= work.web && m.who === 'agent')
      return (
        Boolean(work.web) &&
        (at < 0 || work.messages.slice(at + 1).reduce((sum, m) => sum + spoken(m).length, 0) <= 12000)
      )
    }
    // AI가 찾으려고 적은 낱말. [학생1]은 이름으로 되돌리고, typed는 AI가 적은 그대로인 것이다
    async _sought(work, find) {
      const parts = wordsOf(String(find).replace(/[\[〔][^\]〕\s]+[\]〕]/gu, ' $& ')).slice(0, 8)
      const {texts} = await this._restoreTexts(work, {...parts})
      return parts.map((part, i) => ({word: texts[i], typed: texts[i] === part}))
    }
    // 묻는 상자에 교사가 답했다. 그새 바뀐 것이 있을 수 있어 할 것을 다시 만들고, 할 수 없으면 까닭을 알리고 물음은
    // 남긴다.
    // seen: 예약 전 확인을 거친 것(look이 있는 물음)
    async change({id, ask, no, seen}) {
      if (this.moving) throw new WorkError('옮기거나 모두 지우는 중입니다. 끝난 뒤에 해 주세요.')
      const work = this.get(id)
      const found = work.changes?.find(c => c.id === ask)
      if (!found || this.settling?.has(ask)) throw new WorkError('이미 답한 물음입니다.')
      const settling = (this.settling ??= new Set())
      settling.add(ask)
      try {
        if (!no) {
          const plan = await ITEMS[found.what].plan(this, found.args, undefined, work).catch(error => {
            if (!(error instanceof WorkError)) throw error
          })
          if (
            !plan ||
            ['title', 'diff', 'base'].some(k => JSON.stringify(plan[k]) !== JSON.stringify(found[k])) ||
            (plan.note || '') !== found.note ||
            Boolean(plan.bare) !== Boolean(found.bare)
          )
            throw new WorkError(
              `물은 뒤에 바뀐 것이 있어 하지 않았습니다. ${found.no || '하지 않기'}를 누르고 다시 말해 주세요.`
            )
          // 지우기는 지운 뒤에도 남은 것이 있으면 알린다
          try {
            await plan.run(seen, found.veiled ? {...work, protect: true} : work)
          } catch (error) {
            this.emit('settings')
            if (this.works.has(id) && plan.over?.()) {
              work.changes = work.changes.filter(c => c !== found)
              if (!work.changes.length) delete work.changes
              this.save(work, work.updated)
            }
            throw error
          }
          if (!this.works.has(id)) return this.emit('settings') // 이 일을 지웠다. 저장하면 되살아난다
        }
        work.changes = work.changes.filter(c => c !== found)
        if (!work.changes.length) delete work.changes
        this._record(work) // 이미 바꾸었으니 적지 못해도 못 한 것으로 알리지 않는다. 다시 누르면 두 번 적힌다
        if (no) this._arrived(work) // 이름을 가린 채로 두면 물었던 일이 그대로 끝난 것이다
      } finally {
        settling.delete(ask)
      }
      if (!no) this.emit('settings')
    }
    // 가릴 수 없는 곳(브라우저가 여는 화면, 사진의 원본)은 막지 않고, 보호를 켠 일에서 처음 쓸 때 한 번 경고 창을 띄운다.
    // 일은 멈추지 않는다.
    _warn(work, what) {
      if (!work.protect || work.warned?.includes(what)) return
      work.warned = [...(work.warned || []), what]
      this.save(work)
      this.emit('warn', work, what)
    }
    // 창이 없어 띄우지 못한 경고를 적어 둔다. 창을 열면 untold로 꺼내 띄운다
    unwarned(work, what) {
      work.untold = [...new Set([...(work.untold || []), what])]
      this.save(work, work.updated)
    }
    untold() {
      const all = [...this.works.values()].filter(work => work.untold)
      const list = [...new Set(all.flatMap(work => work.untold))]
      for (const work of all) {
        delete work.untold
        this.save(work, work.updated)
      }
      return list
    }
    // 브라우저로 내려받은 파일 하나를 작업 폴더에 놓는다. 보호를 켠 일에서 읽을 수 있는 문서는 교사가 넣은 자료처럼 글로
    // 바꾸고 이름을 찾아 가린다.
    async take(work, from) {
      const base = named(from)
      const folder = this.desk(work, DRAFTS, TAKEN)
      const read = this.folder(work, '받아 읽은 것')
      fs.mkdirSync(folder, {recursive: true})
      // 앞서 받아 고친 것을 덮지 않는다
      const free = base => {
        const {name: stem, ext} = parted(base)
        let name = base
        for (let n = 2; [name, placedAs(name)].some(as => fs.existsSync(path.join(folder, as))); n++)
          name = `${stem} (${n})${ext}`
        return name
      }
      if (!work.protect) {
        const name = free(base)
        fs.copyFileSync(from, path.join(folder, name))
        return name
      }
      const run = this.running.get(work.id)
      const made = []
      let missed = 0
      try {
        const got = await spread([from], {protect: true, room: path.join(read, '푼 것')})
        if (!got.files.length) throw new WorkError(got.why.join(' '))
        for (const [n, file] of got.files.entries()) {
          const name = free(named(file, got.from[file]))
          const mask = item => this.guard.mask(work.id, {...this._maskOptions(work), files: [{...item, folder}]})
          // 찍은 화면은 AI가 이미 본 것이고 문서에 넣을 수 있어 그림째 둔다
          let raw = got.sealed.includes(file) || PHOTO.test(name) || !maskable(file)
          let out
          if (!raw)
            try {
              const own = path.join(read, String(n), name)
              fs.mkdirSync(path.dirname(own), {recursive: true})
              fs.copyFileSync(file, own)
              const plain =
                placedAs(name) === name ? own : await this._plain(own, path.join(read, String(n), '글'), run)
              out = await mask({path: plain, name: placedAs(name)}).catch(async error => {
                // 정말 읽을 수 없는 파일이면 여기서 그렇다고 한다
                if ([-32004, -32005].includes(error.code)) await document({do: 'shown', files: [plain]})
                throw error
              })
            } catch (error) {
              if (run?.stopped || (error.guard && ![-32004, -32005].includes(error.code))) throw error
              // 읽을 수 있을지 모르는 것은 원본째 놓지 않는다
              if (!error.broken) {
                console.error(error)
                missed++
                continue
              }
              raw = true
            }
          if (raw) out = await mask(this._stub(path.join(read, String(n)), name))
          if (out.added.length) work.remask = true
          made.push(raw ? this._lay(file, folder, out.files[0].name) : out.files[0].name)
          // 다음 말을 보낼 때 다시 읽어 가리는 파일(_placed)에서 뺀다
          if (raw) work.loose = [...(work.loose || []), path.join(DRAFTS, TAKEN, made.at(-1))]
          if (raw && !PHOTO.test(name)) this._warn(work, '내려받은 파일') // 찍은 화면은 브라우저를 처음 쓸 때 이미 알렸다
        }
        if (!made.length) throw new WorkError(unread(from))
        // 묶음 속에 놓지 못한 것이 있다. 파일 이름에는 학생 이름이 있을 수 있어 적지 않는다
        const lacks = missed || got.why.length
        return made.length > 1 || lacks ? Object.assign(made, lacks && {lacks: true}) : made[0]
      } finally {
        fs.rmSync(read, {recursive: true, force: true})
      }
    }
    // 진행 방식을 고르는 곳이 없는 작은 입력창의 말도 하던 계획을 잇는다. 화면의 진행 방식과 같다
    planning(id) {
      return planOf(this.get(id))
    }
    // AI가 교사의 말을 듣고 계획만 세우기로 했다. 하던 말의 도구를 그 자리에서 막는다. 그 전에 줄 세운 말도 계획을 보기
    // 전에 한 말이라 풀지 않는다. 푸는 것은 교사가 누른 단추와, 보호를 켠 일에서 시작하라고 한 교사의
    // 말(planStart)뿐이다.
    planFirst(work) {
      if (work.id === MAIN && work.protect) throw new WorkError('메인 대화에서는 work_tell의 plan을 true로 준다.')
      const asked = work.messages.filter(m => m.who === 'teacher')
      if (alone(work)) throw new WorkError('예약한 일은 계획을 볼 사람이 없다. 계획 없이 끝까지 한다.')
      this.running.get(work.id).line.hold()
      asked.at(-1).plan = true
      if (work.queued)
        work.queued = work.queued.map(item => ({...(typeof item === 'string' ? {text: item} : item), plan: true}))
      this.save(work)
    }
    // 계획을 본 교사가 시작하라고 말해 AI가 불렀다. 교사가 계획을 받아 보고 직접 친 말에서만 푼다. 말뜻은 AI가 가리므로,
    // 잘못 풀려도 사본만 바뀌는 보호를 켠 일에서만 된다. 끈 일은 진짜 파일을 바꾸므로 단추로 시작한다.
    // 계획을 받은 뒤 보호를 바꿨다는 줄(shield)은 사이에 끼어도 본다.
    planStart(work) {
      const asked = work.messages.filter(m => m.who === 'teacher')
      const said = asked.at(-1)
      if (
        work.id === MAIN ||
        !work.protect ||
        !said.plan ||
        said.via ||
        !asked.at(-2)?.plan ||
        work.messages.slice(0, work.messages.indexOf(said)).findLast(m => m.shield === undefined).who !== 'agent'
      )
        throw new WorkError(
          '아직 시작하지 않았다. 계획만 세우고, 시작하려면 답 아래의 "이대로 시작"을 누르면 된다고 교사에게 알린다.'
        )
      this.running.get(work.id).line.release()
      delete said.plan
      this.save(work)
    }
    _permitted(work) {
      const list = this.permits.get(work.id) || []
      if (list.length) work.permits = list.map(({answer, ...shown}) => shown)
      else delete work.permits
      this.save(work)
    }
    // 헤르메스가 물은 명령에 교사가 답한다. answer: once(이번만), always(이 대화에서 같은 명령은 계속), 그 밖에는 하지
    // 않기
    // said: 상자의 단추로 거절과 함께 전하는 말. 줄에서 꺼내 거절보다 먼저 끼워 넣어, AI가 거절을 받고 다음을 정할 때
    // 함께 본다
    permit({id, ask, answer, said}) {
      const work = this.get(id)
      const list = this.permits.get(id) || []
      const found = list.find(p => p.id === ask)
      if (!found) throw new WorkError('이미 답했거나 끝난 물음입니다.')
      const n = said ? (work.queued || []).findLastIndex(item => (item.text ?? item) === said) : -1
      if (n >= 0)
        this.steer(id, n, said).catch(error => {
          if (!error.wait) console.error(error)
        })
      this._permitDone(work, found, {once: '이번만 허락함', always: '이 일에서 계속 허락함'}[answer] || '하지 않게 함')
      found.answer(answer)
    }
    // 끝난 물음을 상자에서 빼고, 어떻게 되었는지(told) 대화에 한 줄 남긴다
    _permitDone(work, found, told) {
      this.permits.set(
        work.id,
        this.permits.get(work.id).filter(p => p !== found)
      )
      const line = found.text.replace(/\s+/g, ' ')
      if (told)
        work.messages.push({
          who: 'app',
          permit: true,
          at: now(),
          text: `${told}: ${line.length > 300 ? line.slice(0, 300) + '…' : line}`
        })
      this._permitted(work)
    }
    // AI의 물음을 실제 이름으로 되돌려 보인다. 고른 답은 AI가 쓴 글 그대로 돌려줘야 하므로 원래 고르기는 따로 둔다.
    async _ask(work, run, {id, text, choices, first, many}, reply) {
      const shown = work.protect
        ? Object.values((await this.guard.restore(work.id, {...[text, ...choices]})).texts)
        : [text, ...choices]
      if (run.stopped || this.running.get(work.id) !== run) return // 멈춘 일의 물음은 헤르메스가 거둔다
      this._asked(work, {id, text, choices, reply}, '', {id, text: shown[0], choices: shown.slice(1), first, many})
      this.emit('ask', work)
    }
    // 물음을 바꾸거나 거둔다. told: 대화에 남길 답
    _asked(work, next, told = '', question) {
      const old = work.question
      if (next) this.questions.set(work.id, next)
      else if (!this.questions.delete(work.id)) return
      if (told && old)
        join(
          work.messages.findLast(m => m.who === 'teacher'),
          `${old.text} → ${told}`,
          'ask'
        )
      if (next) work.question = question
      else delete work.question
      this.save(work)
    }
    // 교사의 답. picks: 고른 것의 차례, text: 직접 쓴 답(보내는 말과 똑같이 가린다). 둘 다 없으면 건너뛰어 AI가 알아서
    // 한다.
    // 다음 말로 미룰 수 없어, 새 이름이 나와도 가려서 보내고 앞의 대화는 다음 말을 보내기 전에 다시 살핀다(_maskTool과
    // 같다).
    async reply({id, ask, picks = [], text = '', hide = [], free = [], ignored = []}) {
      const work = this.get(id)
      const run = this.running.get(id)
      const found = this.questions.get(id)
      const typed = String(text).trim()
      if (this.relisting) throw new WorkError('학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 보내 주세요.')
      if (!found || found.id !== ask || run.replying) throw new WorkError('이미 답했거나 끝난 물음입니다.')
      const shown = [...picks.map(n => work.question.choices[n]), ...(typed ? [typed] : [])].join(', ')
      const many = work.question.many
      run.replying = true // 가리는 동안 명단을 바꾸지 않는다(relist)
      try {
        let sent = typed
        let out = null
        if (typed && work.protect) {
          // 지난 대화에 있던 말일 수 있어 이 일이 끝나면 대화를 새로 잇는다
          if (hide.length) {
            work.hide = [...new Set([...(work.hide || []), ...hide.map(hidable)])]
            work.shareable = false
            this.hermes.syncGuard()
            this._renew(work)
          }
          for (const [key, words] of Object.entries({free, ignored}))
            if (words.length) work[key] = [...new Set([...(work[key] || []), ...words])]
          out = await this.guard.mask(id, {...this._maskOptions(work), marked: false, texts: {text: typed}})
          sent = out.texts.text
          if (out.added.length) {
            run.learned = true
            if (id !== MAIN) work.remask = true
          }
          if ((await this.guard.check(id, {prompt: sent})).left.includes('prompt'))
            throw new WorkError('가리지 못한 말이 있어 보내지 않았습니다.')
        }
        if (this.questions.get(id) !== found || run.stopped) throw new WorkError('이미 답했거나 끝난 물음입니다.')
        const all = [...picks.map(n => found.choices[n]), ...(sent ? [sent] : [])]
        const said = all.join(', ')
        run.added(`${found.text} → ${said || '건너뜀'}`, 'ask') // 보내기 전에 적는다
        found.reply(!all.length ? null : many && picks.length ? all : said, said)
        const last = work.messages.findLast(m => m.who === 'teacher')
        const count = {...last.count}
        for (const [kind, k] of Object.entries(out?.count || {})) count[kind] = (count[kind] || 0) + k
        Object.assign(last, {count, sensitive: last.sensitive || Boolean(out?.sensitive)})
        this._asked(work, null, shown || '알아서 해 주세요')
      } finally {
        run.replying = false
      }
    }
  }
Object.assign(module.exports, {seatsIn})

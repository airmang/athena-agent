// 긴 대화를 줄이거나 다른 대화로 넘긴다
const fs = require('node:fs')
const path = require('node:path')
const {AIS, claude} = require('../ais.cjs')
const {WorkError, now, put, SOURCES, RESULTS, VERSIONS, DRAFTS} = require('../document.cjs')
const {isTool} = require('../results.cjs')
const {MAIN, newId} = require('./common.cjs')
const {halted, cut, confirmedTitle, joins, GO_ON, asked} = require('./messages.cjs')

module.exports = Base =>
  class extends Base {
    // 사용량이 차서 멈춘 일을 다른 AI로 지금 잇는다. 앱이 정해 둔 AI로 잇거나(_handover) 교사가 그 일의 단추를 눌렀을
    // 때다.
    // 헤르메스에도 다른 모델로 넘기는 설정(fallback_providers)이 있지만 쓰지 않는다. 대화 도중에 회사를 바꾸고 그 사실을
    // 엔진 안에서만 알려(ACP로는 오지 않는다) 어디로 나갔는지 남길 수 없다.
    handoff(id, to) {
      const work = this.get(id)
      const from = work.fail?.ai
      if (work.fail?.kind !== 'usage' || !this.known(to) || to === from)
        throw new WorkError('이 일은 다른 AI로 이을 수 없습니다.')
      const passed = `${this.nameOf(from)} 사용량이 차서 ${to === this.backup ? '정해 두신' : '다른'} AI(${this.nameOf(to)})로 이어서 했습니다.`
      const text = this._halfway(work)
      if (text) delete work.halfway // 이 글이 그것까지 알린다
      const done = this.retry(id, to, text && {text, passed})
      if (!text) {
        work.messages.push({who: 'app', at: now(), text: passed})
        this.save(work)
      }
      return done
    }
    // 도중에 멈춘 일을 넘겨받는 AI에게 할 말. 새 대화라 앞의 AI가 이미 한 일을 모르므로, 같은 것을 두 번 고치지 않게 한
    // 것을 알려 준다. 시작하기 전에 멈췄으면 빈 글이다.
    // 보호를 끈 일은 명령처럼 문서로 남지 않는 것도 있어 쓴 도구를 보낸 기록에서 짧게 옮긴다.
    // left: 앞서 멈춘 때(move가 적은 halfway). 그 뒤에 한 말은 빼고 센다. 요약에 붙는 글은 아는 이름만 가리므로, 보호를
    // 켠 일이면 파일 이름이나 맡긴 말 없이 멈췄다는 것만 알린다.
    _halfway(work, left) {
      const next = left ? work.messages.findIndex(m => m.who === 'teacher' && m.at === left.at) + 1 : 0
      const end = next ? work.messages.findIndex((m, n) => n >= next && m.who === 'teacher') : -1
      if (left && !next) return '' // 그 말을 고쳐 다시 보내 지웠다
      // 교사가 멈춘 일에는 까닭(fail)이 없다
      const messages = end < 0 ? work.messages : work.messages.slice(0, end)
      const fail = left
        ? {...left, began: true}
        : work.state === 'failed'
          ? work.fail
          : {ai: work.ai || 'chatgpt', began: Boolean(messages.findLast(m => m.who === 'teacher')?.sent)}
      if (fail.resume || (!fail.began && messages.findLast(m => m.who === 'teacher').text !== GO_ON)) return ''
      const since = messages.slice(messages.findLastIndex(asked))
      // 막 돌려 둔 명령은 아직 화면에 없을 수 있어 확장이 적은 것을 바로 본다. 적는 중이면 앞서 본 것을 쓴다
      let going = work.behind || []
      try {
        going = this._going(work)
      } catch {}
      const dropped = since.flatMap(m => m.dropped || [])
      const names = [
        ...new Set(
          since
            .filter(m => ['app', 'agent'].includes(m.who))
            .flatMap(m => m.documents || [])
            .map(d => d.name)
        )
      ]
      const used = work.protect
        ? []
        : since
            .flatMap(m => m.sent || [])
            .flatMap(n => {
              try {
                return this.sentItem(work.id, n).used
              } catch {
                return []
              }
            })
            .slice(-20)
            .map(
              u => `- ${u.name}: ${(typeof u.args === 'string' ? u.args : JSON.stringify(u.args) || '').slice(0, 200)}`
            )
      const told = [
        `(앱이 전하는 말이다.) ${this.nameOf(fail.ai, work)}가 이 일을 하다가 ${fail.kind === 'usage' ? '사용량이 차서 ' : ''}도중에 멈췄고 네가 이어받는다. 교사가 시킨 것 가운데 일부는 이미 되어 있을 수 있다.`,
        work.id === MAIN
          ? '이미 시킨 일은 works_list로 확인하고 다시 시키지 않는다.'
          : `먼저 ${RESULTS} 폴더와 ${DRAFTS} 폴더의 파일을 열어 어디까지 됐는지 본다.`,
        '이미 된 것은 다시 하지 말고 남은 것만 한다. 값을 올리거나 더하는 일처럼 두 번 하면 틀리는 것은 됐는지 알 수 없으면 하지 말고 교사에게 묻는다.'
      ]
      if (left && work.protect) return told.join('\n')
      return [
        ...told,
        ...(since[0].front ? [`교사의 마지막 말은 칸을 선택하고 한 것이다: ${since[0].front}`] : []),
        ...(names.length ? [`멈추기 전에 만들거나 고친 문서: ${names.join(', ')}`] : []),
        ...(used.length ? ['멈추기 전에 쓴 도구(됐는지는 확인해야 한다):', ...used] : []),
        ...(dropped.length
          ? [
              '나눠 맡긴 일 가운데 교사가 멈춘 것이다. 하지 말고 답에 빠졌다고 한 줄로 알린다:',
              ...dropped.map(goal => `- ${goal}`)
            ]
          : []),
        ...(going.length
          ? [
              '앞의 AI가 뒤에서 돌려 둔 명령은 아직 돌고 있다. 다시 돌리지 않는다. 끝나면 앱이 결과를 주며 너를 부른다:',
              ...going.map(command => `- ${command.slice(0, 200)}`)
            ]
          : [])
      ].join('\n')
    }
    // 정해 둔 AI로 저절로 잇는다. 이었으면 참. 이을 곳이 하나라 그 AI도 차면 거기서 기다리고, 두 AI 사이를 오가지 않는다.
    // waiting: 다시 생기는 때를 찾아 적는 일(_await). 넘기지 못하거나 그새 앱을 꺼도 그때 다시 한다.
    async _handover(work, waiting) {
      const {fail} = work
      const {ai} = fail
      const to = this.backup
      if (this._agentAis()[work.agent]) return false // 교사가 AI를 따로 정해 둔 에이전트의 일은 그 AI를 기다린다
      if (!(await this._taking(to))) return false
      // 메인 대화가 시킨 일이면 멈췄다는 보고가 먼저 적혀야 retry가 거둔다
      await new Promise(resolve => setImmediate(resolve))
      // 그새 교사가 이어서 했거나 정해 둔 것을 바꿨다
      if (work.fail !== fail || this.backup !== to) return work.fail !== fail
      if (fail.stay) return false // 넘길 수 있는지 보는 사이 교사가 그만두게 했다
      this.handoff(work.id, to).catch(console.error)
      const until = await waiting
      // 때를 모르면 30분마다 고른 AI로 다시 해 본다
      if (ai === this.ai && to === this.backup) {
        this.away = {from: ai, to, ...(until ? {until: until + 60000} : {until: Date.now() + 1800000, unsure: true})}
        this._keep()
        this.emit('ais')
      }
      return true
    }
    // 지금 말을 받을 수 있는 AI인지. 연결돼 있고 사용량이 남아 있어야 한다.
    async _taking(ai) {
      if (!this.known(ai) || this._cut(ai).length || (ai === 'chatgpt' && !this.hermes.connected())) return false
      if (ai === 'claude') return (await claude.state()) === 'on' && !(await this._refill(ai))
      const provider = this._provider(ai)
      return !this.hermes.resets(provider) && this.hermes.spent(provider) !== 'login'
    }
    _provider(ai) {
      return AIS[ai] ? AIS[ai].model.split(':')[0] : ai
    }
    // 찬 사용량이 다시 생기는 때(밀리초). 모르거나 차지 않았으면 0.
    async _refill(ai) {
      return (
        this.hermes.resets(this._provider(ai)) ||
        (AIS[ai]
          ? Math.max(
              0,
              ...(await (ai === 'claude' ? this.hermes.usage(this.command) : this.usage()))
                .filter(w => w.used >= 100 && w.reset)
                .map(w => Date.parse(w.reset))
            )
          : 0)
      )
    }
    // 사용량이 차서 멈춘 일은, 다시 생기는 때를 알면 적어 두었다가(fail.until) 그때 저절로 다시 한다. 앱을 껐다 켜도
    // 이어진다. 교사가 그만두게 할 수 있다(unwait).
    // 다시 해도 또 차 있으면 세 번까지만 기다린다. 때를 모르면 교사가 다시 하기를 누른다.
    async _await(work) {
      const fail = work.fail
      const ai = fail.ai
      const waited = work.waits || 0
      const at = await this._refill(ai)
      if (!at || waited >= 3 || fail.stay || work.fail !== fail || work.state !== 'failed' || this.closing) return at
      // 채워지자마자는 아직 막힐 수 있어 조금 뒤에 한다
      fail.until = new Date(Math.max(at, Date.now() + (waited ? 600000 : 0)) + 60000).toISOString()
      this.save(work, work.updated)
      this._resume()
      return at
    }
    _resume() {
      clearTimeout(this.resuming)
      if (this.closing) return
      // 바꿀 내용이 확인을 기다리면 적용하거나 버린 뒤에 한다(accept, reject)
      const waiting = () => this.list().filter(w => w.state === 'failed' && w.fail?.until && !this._held(w))
      const busy = this.relisting || this.switching
      if (!busy)
        for (const work of waiting().filter(w => Date.parse(w.fail.until) <= Date.now())) {
          delete work.fail.until
          work.waits = (work.waits || 0) + 1
          this.save(work, work.updated)
          // 그새 하지 못하게 됐으면 멈춘 채 둔다
          try {
            this.retry(work.id).catch(console.error)
          } catch (error) {
            console.error(error)
          }
        }
      const next = Math.min(...waiting().map(w => Date.parse(w.fail.until)))
      // PC가 잠들었다 깨어나면 때를 놓치므로 5분마다 본다
      if (next < Infinity)
        this.resuming = setTimeout(
          () => this._resume(),
          Math.min(300000, Math.max(busy ? 5000 : 0, next - Date.now()))
        ).unref()
    }
    // 교사가 정할 것을 답하지 않고 넘겼다. 메인에 전한 답에서도 함께 뺀다. 넘긴 물음(skipped)은 다음 말에 함께 보내 다시
    // 묻지 않게 한다. 앱이 만든 물음(differ)은 AI가 모르므로 빼기만 한다
    passAsk({id, ask}) {
      const work = this.get(id)
      const last = work.messages.findLast(m => m.who === 'agent')
      const one = last?.asks?.find(a => a.ask === ask)
      if (!one) return
      last.asks = last.asks.filter(a => a !== one)
      if (!one.differ) last.skipped = [...(last.skipped || []), ask]
      this.save(work, work.updated)
      const main = this.get(MAIN)
      const told = main.messages.findLast(m => m.who === 'work' && m.work === id)
      if (told?.asks?.some(a => a.ask === ask)) {
        told.asks = told.asks.filter(a => a.ask !== ask)
        this.save(main, main.updated)
      }
    }
    unwait(id) {
      const work = this.get(id)
      if (work.fail?.until) {
        delete work.fail.until
        work.fail.stay = true
        this.save(work, work.updated)
      }
    }
    // 긴 대화의 앞부분을 헤르메스가 지금 줄이게 한다(/compress). 화면의 대화는 그대로 있고, AI가 기억하는 것만 요약으로
    // 바뀐다.
    shrink(id) {
      const work = this.get(id)
      if (this.closing || this.relisting || this.running.has(id) || work.state !== 'done' || !work.session)
        throw new WorkError('지금은 줄일 수 없습니다. 하는 일이 끝난 뒤에 해 주세요.')
      return this._turn(work, async () => {
        this._step(work, '앞부분을 줄이는 중')
        const session = work.session
        work.clocked = [] // 줄이는 데 걸린 시간은 앞의 말에 적지 않는다
        let line, said
        try {
          if (work.protect) await this._checkAired(work)
          line = await this.connect(work)
          if (work.session === session) said = (await this._order(line, '/compress', work.protect, 600)).text.trim()
        } catch (error) {
          // 끝내지 못한 일로 두면 "다시 하기"가 앞의 말을 또 보낸다
          if (this.running.get(id).stopped) throw error
          console.error(error)
          return {who: 'app', text: '앞부분을 줄이지 못했습니다. 조금 뒤에 다시 해 주세요.'}
        }
        if (work.session !== session) {
          delete work.full
          return {who: 'app', text: '이 대화는 이미 요약으로 새로 이었습니다. 더 줄일 것이 없습니다.'}
        }
        // 헤르메스는 줄인 뒤의 크기를 새로 보내지 않고 글로만 알린다. 크기는 다음 말 때 다시 온다.
        if (/^(Context compressed|Compressed( with fallback)?):/m.test(said)) {
          delete work.full
          line.full = null
          return {
            who: 'app',
            text: '대화의 앞부분을 줄였습니다. AI는 앞부분을 요약으로 기억하고, 화면의 대화는 그대로 있습니다.'
          }
        }
        if (/^(Nothing to compress|No changes from compression|Compression refused)/m.test(said))
          return {who: 'app', text: '더 줄일 것이 없었습니다.'}
        console.error(said)
        return {who: 'app', text: '앞부분을 줄이지 못했습니다. 조금 뒤에 다시 해 주세요.'}
      })
    }
    // 이 답까지 나눈 대화로 새 일을 하나 더 연다. 원래 일은 그대로 있다. 넣은 자료와 그때까지의 문서를 함께 옮기고,
    // AI에게는 나눈 말을 요약해 새 대화로 잇는다.
    // 새 일의 자료는 처음 보낼 때 다시 가린다. 원래 일에서 알게 된 이름을 그때도 빠짐없이 가리도록 이름표를 베껴 둔다. 그
    // 뒤로는 서로 따로다.
    async fork(id, at) {
      const old = this.get(id)
      const n = old.messages.findIndex(m => m.who === 'agent' && m.at === at)
      await this._reseat(old) // 보호를 막 켰으면 앞의 말에 있던 이름을 알아 둔 뒤에 베낀다
      if (this.closing || this.relisting || n < 0) throw new WorkError('여기서는 새 일로 이어 갈 수 없습니다.')
      // 답에 적힌 판과 새 일의 문서가 달라지지 않게 한다
      if (old.documents.some(d => d.pending?.at <= at))
        throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
      // 이 답이 고친 것을 버렸으면 그 표시도 따라간다. 없으면 새 일의 AI는 고친 줄 안다
      const next = old.messages.findIndex((m, k) => k > n && m.who === 'teacher')
      const messages = JSON.parse(
        JSON.stringify(
          old.messages
            .slice(0, next < 0 ? undefined : next)
            .filter((m, k) => ((k <= n && ['teacher', 'agent'].includes(m.who)) || m.rejected) && !halted(m))
        )
      ).map(({sent, talk, answered, recap, guide, direction, view, plain, added, addedAt, addedVia, ...m}) =>
        added
          ? {
              ...m,
              text: [m.text, ...added.map((text, k) => (addedVia?.[k] ? joins({added, addedVia})[k] : text))].join('\n')
            }
          : m
      )
      const {
        project,
        projectChosen,
        protect,
        shareable,
        hide,
        free,
        ignored,
        borrowed,
        skip,
        dated,
        grades,
        folders,
        based,
        without,
        tagged,
        bared,
        carried,
        unseen,
        agent,
        raw
      } = old
      const main = id === MAIN
      // 가른 일을 또 갈라도 하나만 붙인다
      const title = main
        ? '아테나와의 대화에서 이어 온 일'
        : cut(old.title.replace(/( \((가름|따로)\))+$/, ''), 55) + ' (따로)'
      const work = this._create(
        {id: newId(), session: null, ai: old.ai},
        JSON.parse(
          JSON.stringify({
            title,
            protect,
            project,
            projectChosen,
            shareable,
            hide,
            free,
            ignored,
            borrowed,
            skip,
            dated,
            grades,
            folders,
            based,
            without,
            tagged,
            bared,
            carried,
            unseen,
            agent,
            raw,
            model: old.model || this.modelOf(old.ai || 'chatgpt'),
            named: (!main && Boolean(confirmedTitle(old))) || undefined,
            recap: true,
            state: 'done'
          })
        )
      )
      // 작업 폴더도 함께 가므로, 늘 묻게 한 일이 새 일에서 묻지 않고 고치면 안 된다
      if (old.permission === 'always') work.permission = 'always'
      try {
        for (const name of new Set(messages.flatMap(m => m.files || [])))
          if (fs.existsSync(this.folder(old, SOURCES, name))) {
            put(this.folder(old, SOURCES, name), this.folder(work, SOURCES, name))
            if (old.photos?.[name])
              (work.photos ??= {})[name] = old.photos[name].letters
                ? {letters: true, ...(old.photos[name].closed && {closed: true})}
                : {}
            if (fs.existsSync(this._ocr(old, name))) {
              fs.mkdirSync(path.dirname(this._ocr(work, name)), {recursive: true})
              fs.copyFileSync(this._ocr(old, name), this._ocr(work, name))
            }
          }
        for (const doc of old.documents) {
          const versions = doc.versions.filter(v => v.at <= at)
          if (!versions.length) continue
          for (const v of versions) {
            fs.mkdirSync(path.dirname(this.folder(work, VERSIONS, v.file)), {recursive: true})
            put(this.folder(old, VERSIONS, v.file), this.folder(work, VERSIONS, v.file))
          }
          // 폴더째 만든 묶음의 원본 폴더
          for (const {made} of versions)
            if (made && fs.existsSync(this.folder(old, VERSIONS, made)))
              fs.cpSync(this.folder(old, VERSIONS, made), this.folder(work, VERSIONS, made), {recursive: true})
          // 처음 보낼 때 그 폴더를 AI에게 놓는다(_send)
          const copy = old.desk.files[doc.name]
          if (copy?.folder) work.desk.files[doc.name] = {name: copy.name, folder: true}
          // 도구는 결과 폴더에 두지 않는다(_publish)
          if (!isTool(doc, versions.at(-1)))
            put(this.folder(work, VERSIONS, versions.at(-1).file), this.folder(work, RESULTS, doc.name))
          work.documents.push(JSON.parse(JSON.stringify({name: doc.name, versions})))
        }
        work.messages = messages
        if (old.web) work.web = messages.length // 웹을 읽은 표시는 글을 따라간다
        // 자료와 문서를 먼저 한 번에 옮긴다. 이름표를 베끼는 사이 원래 일을 지워도 빠지는 것이 없고, 다 베끼기 전에는 새
        // 일을 보이지 않는다.
        this.works.delete(work.id)
        if (protect || tagged) await this.guard.copy(id, work.id)
        this.works.set(work.id, work)
      } catch (error) {
        console.error(error)
        this.works.delete(work.id)
        if (protect || tagged) this.guard.delete(work.id).catch(() => {})
        fs.rmSync(this.folder(work), {recursive: true, force: true})
        fs.rmSync(this.desk(work), {recursive: true, force: true})
        throw new WorkError('자료나 문서를 옮기지 못해 새 일로 이어 가지 못했습니다. 열려 있으면 닫고 다시 해 주세요.')
      }
      this.save(work)
      if (hide?.length) this.hermes.syncGuard()
      // 하는 말이 끝나면 바꾸기로 했거나 베끼는 사이 바뀐 보호는 새 일에도 바로 옮긴다
      const on = old.shieldNext ?? old.protect
      if (on !== work.protect) this._shield(work, on)
      return work.id
    }
  }

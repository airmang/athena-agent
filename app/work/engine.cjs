// 엔진을 켜고 끄고, AI와 모델을 고르고, 대화를 잇는다
const {randomUUID} = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {limits} = require('../line.cjs')
const {ITEMS} = require('../change.cjs')
const protection = require('../protect.cjs')
const {AIS, claude} = require('../ais.cjs')
const {
  ENGINE,
  PYTHON,
  SCHOOL,
  SCHOOL_PYTHON,
  HWPX_PYTHON,
  BUNDLED,
  WorkError,
  hashOf,
  now,
  keep,
  document,
  DRAFTS
} = require('../document.cjs')
const {browser, TAKEN} = require('../browser.cjs')
const {placeholder} = require('../guard.cjs')
const {guideOf, MAIN, PICTURES, PERSON, newId, EFFORTS} = require('./common.cjs')
const {confirmedTitle, leftover, untaken} = require('./messages.cjs')

// 적어 둔 글만 보내기로 한 예약 일도 볼 수 있는 것. 교사가 적은 글이 들지 않는다
const BARE = ['상태', '사용법', '계획', '명령 허락', '문서 버전', '도구 건네기', '화면 열기', '가린 말', '쓴 양', 'AI']
const CUSTOM = 'custom:athena' // 헤르메스의 목록에서 주소를 직접 넣는 AI의 자리

module.exports = Base =>
  class extends Base {
    _keep() {
      keep(
        this.choice,
        JSON.stringify({
          ai: this.ai,
          picks: this.picks,
          models: this.models,
          offers: this.offers,
          ...(this.backup && {backup: this.backup, away: this.away}),
          ...(this.effort && {effort: this.effort})
        })
      )
    }
    // 대화를 열 때 헤르메스가 준 목록에서 구독마다 그 제공자의 모델만 추려 둔다. 헤르메스가 더는 주지 않는 모델은 고른
    // 것이라도 내려놓는다.
    // 다만 받아 둔 지 한 시간이 넘으면 새로 받는 동안 일부 모델이 빠진 목록을 준다. 고른 모델이 빠졌으면 받아 둔 목록이
    // 새것이고 거기에도 없을 때만 믿는다.
    _offer(offered = []) {
      let changed = false
      for (const [ai, {model}] of Object.entries(AIS)) {
        const head = model.split(':')[0] + ':'
        const list = offered.filter(m => m.startsWith(head)).map(m => m.slice(head.length))
        if (!list.length || list.join('\n') === (this.offers[ai] || []).join('\n')) continue
        if (this.models[ai] && !list.includes(this.models[ai])) {
          let real
          try {
            real = JSON.parse(fs.readFileSync(this.hermes.home('provider_models_cache.json'), 'utf8'))[
              model.split(':')[0]
            ]
          } catch {
            /* 받아 두는 제공자가 아니면 준 목록을 믿는다 */
          }
          if (
            real &&
            (real.fallback || !(Date.now() / 1000 - real.at < 3600) || real.models?.includes(this.models[ai]))
          )
            continue
          delete this.models[ai]
        }
        this.offers[ai] = list
        changed = true
      }
      if (changed) this._keep()
    }
    // 바꾸면 메인 대화와 새로 맡기는 일부터 그 AI로 한다. 하던 일은 그 일에서 따로 바꾼다(move).
    use(ai) {
      if (!this.known(ai)) throw new WorkError('없는 AI입니다.')
      this.ai = ai
      this.away = null
      this._keep()
      if (this.spare) this._turnTo(this.spare.work)
      if (!this.running.has(MAIN)) this._turnTo(this.get(MAIN))
    }
    // 메인 대화와 새 일을 지금 할 AI. 교사가 고른 AI(this.ai)는 바꾸지 않고, 그 AI의 사용량이 다시 생길 때까지만 정해 둔
    // AI로 바로 시작한다.
    using() {
      const {from, to, until} = this.away || {}
      return from === this.ai && to && to === this.backup && Date.now() < until ? to : this.ai
    }
    setBackup(ai) {
      if (ai && !this.known(ai)) throw new WorkError('없는 AI입니다.')
      this.backup = ai || ''
      this.away = null
      this._keep()
      this.emit('ais')
    }
    // 이 대화를 다른 AI로 새로 연다. 메인 대화는 끝나지 않으므로 말할 때마다 지금 고른 AI로 맞춘다.
    _turnTo(work, ai = this.ai) {
      if ((work.ai || 'chatgpt') === ai) return
      work.ai = ai
      this._drop(work)
      if (work.id !== MAIN && work.model) work.model = this.modelOf(ai)
      if (this.works.has(work.id)) this.save(work, work.updated)
    }
    // 교사가 맡긴 일 하나의 AI와 모델을 바꾼다. 메인 대화와 다른 일은 그대로다. AI가 바뀌면 나눈 대화를 요약해 새 대화로
    // 잇고, 모델만 바뀌면 하던 대화에서 바꾼다(_connect).
    // 하다 만 일이면 어느 AI가 어느 말(at)에서 멈췄는지만 적어 두고(halfway), 알리는 글은 보낼 때 그때의 보호 상태로
    // 만들어 지난 대화의 요약에 붙인다. 답 없이 거듭 바꾸면 처음 것을 둔다. "다시 하기"도 바꾼 AI가 받는다(retry).
    // 사용량을 기다리던 것은 그만둔다.
    move(id, ai, model = this.modelOf(ai).slice(this._provider(ai).length + 1)) {
      const work = this.get(id)
      const from = work.ai || 'chatgpt'
      if (id === MAIN || !this.known(ai) || typeof model !== 'string' || !model.trim())
        throw new WorkError('이 일의 AI를 바꾸지 못했습니다.')
      if (this.closing || this.relisting || this.running.has(id))
        throw new WorkError('하는 일이 끝나거나 멈춘 뒤에 바꿀 수 있습니다.')
      const to = `${this._provider(ai)}:${model.trim()}`
      if (
        AIS[ai] &&
        to !== this.modelOf(ai) &&
        !(ai === from && to === work.model) &&
        !this.offers[ai]?.includes(model.trim())
      )
        throw new WorkError('그 AI에 없는 모델입니다.')
      const {at} = work.messages.findLast(m => m.who === 'teacher') || {}
      if (ai !== from && ['failed', 'stopped'].includes(work.state) && work.halfway?.at !== at && this._halfway(work))
        work.halfway = {at, ai: from, ...(work.state === 'failed' && {kind: work.fail.kind})}
      this._turnTo(work, ai)
      work.model = to
      if (ai !== from && work.fail?.kind === 'usage') {
        delete work.fail.until
        work.fail.stay = true
      }
      this.save(work, work.updated)
    }
    // 로그인이 풀려 멈춘 일과, 그렇게 된 가장 늦은 때.
    // 다시 연결하고도 잇지 않기로 한 일(joined)은 교사가 다시 하기를 눌러야 한다
    _cut(ai) {
      return this.list().filter(
        work =>
          work.state === 'failed' &&
          work.fail?.kind === 'login' &&
          !work.fail.joined &&
          (work.fail.ai || 'chatgpt') === ai
      )
    }
    lost(ai) {
      return Math.max(0, ...this._cut(ai).map(work => new Date(work.fail.at).getTime()))
    }
    // all이 거짓이면 ChatGPT만 쓰는 동안 Claude Code를 켜 보지 않는다.
    async ais(all) {
      const states = {
        chatgpt: this.hermes.connected() ? 'on' : 'login',
        claude: all || [this.ai, this.backup].includes('claude') ? await claude.state() : 'login'
      }
      // until: 고른 AI 대신 이때까지 새 일을 맡는다. unsure면 어림한 때다
      const using = this.using()
      const stand = id => ({
        backup: id === this.backup,
        ...(id === using && id !== this.ai && {until: this.away.until, unsure: this.away.unsure})
      })
      return [
        ...Object.entries(AIS).map(([id, {name}]) => ({
          id,
          name,
          state: states[id],
          now: id === this.ai,
          ...stand(id),
          model: this.modelOf(id).split(':').slice(1).join(':'),
          models: this.offers[id] || []
        })),
        ...Object.entries(this.picks).map(([id, {name, model, address}]) => ({
          id,
          name,
          model,
          address,
          state: 'on',
          now: id === this.ai,
          ...stand(id),
          picked: true
        }))
      ]
    }
    // 헤르메스의 목록에서 고른 AI에 연결한다. 키와 주소는 헤르메스에만 넘기고 앱은 두지 않는다. 모델을 비우면 헤르메스가
    // 고르는 기본 모델이다.
    // 직접 넣는 주소는 주소마다 다른 AI로 친다(idOf). 주소를 바꿔 연결해도 전 주소로 하던 일이 새 주소로 가지 않는다.
    // 같은 서버라도 경로가 다르면 다른 AI다
    _host(address) {
      try {
        const {host, pathname} = new URL(String(address).trim())
        return host + pathname.replace(/\/+$/, '')
      } catch {
        throw new WorkError('주소를 확인해 주세요.')
      }
    }
    idOf(id, address) {
      return String(id).startsWith('custom:') ? `${CUSTOM}-${hashOf(`${this._host(address)}`).slice(0, 8)}` : id
    }
    // live: 기다리는 사이 교사가 그만두었으면 거짓을 준다. 그때는 연결한 AI로 적지 않는다.
    async join({id, key, address, model}, open, say, live = () => true) {
      const custom = String(id).startsWith('custom:')
      const found = ((await this.hermes.others(this.command)) || []).find(o => o.id === (custom ? CUSTOM : id))
      if (!found) throw new WorkError('없는 AI입니다.')
      const row = {...found, id, ...(custom && {name: `직접 넣는 주소 (${this._host(address)})`})}
      model = String(model || row.model).trim()
      if (!model) throw new WorkError('쓸 모델의 이름을 적어 주세요.')
      if (row.ask === 'need' && !String(address || '').trim()) throw new WorkError('주소를 적어 주세요.')
      if (row.kind === 'key' && !row.ask && !String(key || '').trim()) throw new WorkError('API 키를 적어 주세요.')
      if (!live()) return 'failed'
      const result = await this.hermes.join(this.command, row, {key, address, model}, open, say)
      if (result === 'done' && live()) {
        this.picks[id] = {name: row.name, model, ...(custom && {address: String(address).trim()})}
        this._keep()
      }
      return result
    }
    // 연결이나 엔진을 끄고 바꾸는 동안 새로 시작하는 일을 기다리게 한다(_turn).
    async _switch(job) {
      // 겹치면 모두 끝날 때까지 기다리게 한다
      if (!this.switches) {
        this.switches = new Set()
        this.switching = new Promise(resolve => {
          this.switched = resolve
        })
      }
      this.switches.add(job)
      try {
        return await job()
      } finally {
        this.switches.delete(job)
        if (!this.switches.size) {
          this.switches = this.switching = null
          this.switched()
        }
      }
    }
    // 연결해 둔 AI의 모델을 바꾼다. 일하는 중에도 바꿀 수 있고, 메인 대화의 다음 말과 새로 맡기는 일부터 그 모델로 한다.
    // 열려 있는 대화는 말을 보내기 직전에 헤르메스에게 바꿔 달라고 한다(_connect).
    async setModel(ai, model) {
      model = String(model || '').trim()
      const sub = Object.hasOwn(AIS, ai)
      if (!model || !(sub ? this.offers[ai]?.includes(model) : Object.hasOwn(this.picks, ai)))
        throw new WorkError('모델을 바꾸지 못했습니다.')
      // 하던 일은 시작한 모델로 잇는다. 날짜는 그대로 둔다
      for (const work of this.list())
        if (work.id !== MAIN && !work.model && (work.ai || 'chatgpt') === ai) {
          work.model = this.modelOf(ai)
          this.save(work, work.updated)
        }
      if (sub) this.models[ai] = model
      else this.picks[ai].model = model
      this._keep()
    }

    // AI가 생각하는 깊이. 모델과 달리 맡긴 일에도 다음 말부터 적용한다.
    setEffort(effort) {
      if (!EFFORTS.includes(effort)) throw new WorkError('생각하는 깊이를 바꾸지 못했습니다.')
      this.effort = effort
      this._keep()
    }
    // 엔진만 켠다. 앱을 켠 뒤 한 번만 한다
    wake() {
      if (!this.closing && !this.switching && this.hermes.guarded()) this.hermes.wake(this.command)
    }
    prepare() {
      if (this.closing || this.switching) return Promise.resolve()
      this.wake()
      this.dawn()
      this._warmMain()
      if (this.spare) {
        if (!this.spare.mark || this.spare.mark === this.hermes.mark()) return this.spare.ready
        const id = this.spare.work.id // 그새 기억이나 스킬이 바뀌었다
        this.spare = null
        this._toss(id)
      }
      const spare = (this.spare = {work: {id: newId(), session: null, ai: this.using(), protect: true}, mark: ''})
      spare.ready = (async () => {
        this._early(spare.work)
        this.lines.get(spare.work.id)?.ahead() // 문서 도구는 엔진이 켜지는 동안 켠다
        // 이름 찾는 도구도 엔진을 기다리는 동안 켠다. 못 켰으면 아래에서 알린다
        const named = this.guard.scan(['김민준'])
        named.then(
          () => {
            this.reaped ||= this._reap()
          },
          () => {}
        )
        await this.warm.get(MAIN)?.ready // 둘이 함께 열면 엔진을 두 번 켜려다 서로 늦어진다. 먼저 쓰는 메인 대화부터 연다
        if (this.closing || this.spare !== spare) return // 그새 끝내거나 지우는 중이면 새로 켜지 않는다
        await named
        await this.hermes.vet()
        spare.mark = this.hermes.mark()
        // 살피다 되돌린 것이 있어 버린 자리다. 같은 번호를 확인 창이 이어받아 새 일이 됐을 수 있다
        if (this.spare !== spare && this.warm.get(spare.work.id) !== spare) return
        await this.connect(spare.work)
      })().catch(error => {
        console.error(error)
        if (this.spare === spare) {
          this.spare = null
          this._toss(spare.work.id)
        }
      })
      return spare.ready
    }
    // 미리 켜 둔 줄과 문서 도구를 쓰지 않고 놓는다.
    _toss(id) {
      this.warm.delete(id)
      this.lines.get(id)?.close()
      this.lines.delete(id)
    }
    _warmMain() {
      const main = this.get(MAIN)
      const line = this.lines.get(MAIN)
      if (
        this.running.has(MAIN) ||
        main.turned ||
        this.seating.has(MAIN) ||
        this.warm.has(MAIN) ||
        (line && !line.closed)
      )
        return
      const warm = {mark: ''}
      this.warm.set(MAIN, warm)
      // 그새 버렸거나 일이 이어받았으면 그쪽이 연다
      warm.ready = (async () => {
        this._early(main)
        await this.hermes.vet()
        warm.mark = this.hermes.mark()
        if (this.warm.get(MAIN) === warm) await this.connect(main)
      })().catch(error => {
        console.error(error)
        if (this.warm.get(MAIN) === warm) this.warm.delete(MAIN)
      })
    }
    // 교사가 화면에서 이 대화의 보호를 켜거나 끈다. 하는 중이면 적어 두었다가 끝난 뒤에 바꾼다. 말로 바꾸는 길은 없다.
    async shield(id, on) {
      const work = this.get(id)
      await this.seating.get(id)?.catch(() => {})
      if (this.closing || this.relisting)
        throw new WorkError(
          this.closing ? '앱을 끝내는 중입니다.' : '학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 해 주세요.'
        )
      if (this.running.has(id)) {
        if (on === work.protect) delete work.shieldNext
        else work.shieldNext = on
        return this.save(work, work.updated)
      }
      if (on !== work.protect) this._shield(work, on)
    }
    _shield(work, on, said) {
      // 끝난 명령의 결과는 다음 말과 함께 가려서 보낸다
      if (on)
        try {
          this._gather(work)
        } catch (error) {
          console.error(error)
        }
      const stilled = on && this.still(work.id)
      if (on) {
        delete work.behind
        this.back.delete(work.id)
      }
      protection.turn(work, on, said)
      if (on) this._shift()
      this._arrived(work) // 끄면서 막힌 말은 메인에 알린다
      if (stilled)
        work.messages.push({who: 'app', at: now(), text: '보호를 켜서 뒤에서 돌던 명령을 껐습니다.', shield: null})
      if (on && work.permission === 'never') delete work.permission // 묻지 않기는 끈 동안만 간다. 도로 끄면 다시 고른다
      // 앞의 상태에서 살핀 것은 쓰지 않는다
      for (const [at, check] of this.checks) if (check.scope === work.id) this.uncheck(at)
      this._checked.delete(work)
      this.warm.delete(work.id)
      this._renew(work)
      // 다음 말이 늦지 않게 미리 해 둔다. 못 하면 말을 보낼 때 다시 한다
      this._reseat(work)
        .then(() => {
          if (work.id === MAIN) this._warmMain()
        })
        .catch(error => {
          console.error(error)
          if (this.closing || !work.turned || this.works.get(work.id) !== work) return
          work.messages.push({
            who: 'app',
            at: now(),
            text: `${error instanceof WorkError ? error.message : '앞에서 나눈 말과 자료를 아직 다시 준비하지 못했습니다.'} 다음 말을 보내면 다시 해 보고, 안 되면 보내지 않습니다.`,
            shield: null
          })
          this.save(work, work.updated)
        })
    }
    async _reap() {
      for (const work of this.works.values()) {
        const {fail} = work
        const told = fail?.kind === 'off' && fail.began && work.messages.findLast(m => m.fail)
        if (!told || told.documents || this.closing || this.running.has(work.id) || this.seating.has(work.id)) continue
        const job = this._collect(work, '아테나가 만들다 멈춤')
          .then(({changed, unknown, skipped}) => {
            fail.text += leftover([...unknown]) + untaken(skipped)
            Object.assign(told, {fail, text: fail.text, documents: changed})
            this.save(work, work.updated)
          })
          .catch(error => console.error(error))
          .finally(() => this.reaping.delete(work.id))
        this.reaping.set(work.id, job)
        await job
      }
    }
    // 보호를 바꾼 일의 AI 폴더를 바꾼다. 끝나기 전에는 아무 말도 보내지 않는다(_turn).
    _reseat(work) {
      if (!work.turned && !this.seating.has(work.id)) return this.reaping.get(work.id) || Promise.resolve()
      if (!this.seating.has(work.id))
        this.seating.set(
          work.id,
          (async () => {
            await this.reaping.get(work.id)
            await this.connecting.get(work.id)?.catch(() => {})
            const line = this.lines.get(work.id)
            this.lines.delete(work.id)
            await line?.close()
            this._drop(work)
            await this._collect(work, '아테나가 만듦') // 앞의 상태에서 만들고 아직 올리지 못한 것
            if (work.protect) await protection.learn(this, work, this._maskOptions(work))
            await protection.swap(this, work, () => this._collect(work, '아테나가 만듦'))
            this.save(work, work.updated)
          })().finally(() => this.seating.delete(work.id))
        )
      return this.seating.get(work.id)
    }
    // 엔진을 끈다. 뒤에서 돌던 명령도 함께 꺼지므로 그 일에 알리고, 그사이 끝난 결과는 거둔다. 새 엔진은 켜질 때 지난
    // 엔진이 적은 것을 지운다. then: 대화를 닫고 엔진을 끄기 전에 할 것
    async _putOut(why, then = () => {}) {
      this.spare = null
      this.warm.clear()
      for (const work of this.works.values())
        if (this.still(work.id)) {
          work.messages.push({who: 'app', at: now(), text: `${why} 뒤에서 돌던 명령을 껐습니다.`})
          this.save(work, work.updated)
        }
      try {
        await this._within(this.closeLines())
        await then()
        await this.hermes.stop(this.command)
      } finally {
        this._gatherAll()
      }
    }
    // 바깥 연결(MCP, 플러그인)을 바꾼다. 엔진이 켜진 채로는 새 도구가 늦게 붙고, 다시 싣는 동안 가리기가 빠질 수 있다.
    // 그래서 하는 일이 없을 때만 엔진을 끄고 바꾼다. 켜 둔 연결이 달라졌으면(hermes.cjs의 outside) 하던 대화는 다음
    // 말에서 새 도구와 함께 요약으로 이어진다.
    async refit(job) {
      if (this.running.size || this.switching) throw new WorkError('지금 하는 일이 끝나면 바꿀 수 있습니다.')
      try {
        return await this._switch(async () => {
          await Promise.allSettled([this.spare?.ready, this.warm.get(MAIN)?.ready])
          await this._putOut('바깥 연결을 바꾸느라')
          return await job()
        })
      } finally {
        this.awake()
        this.prepare()
      }
    }
    // 설치된 플러그인. 앱의 확장은 목록에 없어 이 길로는 끄거나 지울 수 없다.
    async plugin(key) {
      const found = (await this.hermes.plugins(this.command))?.find(p => p.key === key)
      if (!found) throw new WorkError('그런 플러그인이 없습니다. 목록을 다시 확인해 주세요.')
      return found
    }
    async setPlugin(plugin, on) {
      await this.refit(() => this.hermes.setPlugin(this.command, plugin, on))
      return true
    }
    async removePlugin(plugin) {
      await this.refit(() => this.hermes.removePlugin(this.command, plugin))
      return true
    }
    // ChatGPT의 남은 사용량. 이미 열려 쉬고 있는 대화 줄로 엔진에 /usage를 물어 답 글에서 한도 줄만 읽는다. AI를 부르지
    // 않고 앱의 대화에도 남지 않는다.
    // 엔진 안에서 조회하므로 로그인을 따로 건드리는 프로그램이 생기지 않는다(엔진이 평소처럼 로그인을 새로 받을 수는
    // 있다). 쉬는 줄이 없거나 답에 한도가 없으면 빈 목록이다.
    // 묻는 동안 그 줄에 말이 오면 connect가 기다린다. 20초 안에 답이 없으면 그 줄을 닫아 다음 말이 새로 열게 한다.
    usage() {
      return (this.metering ??= (async () => {
        const idle = (id, work) => {
          const line = this.lines.get(id)
          return line &&
            work &&
            !line.closed &&
            !line.ending &&
            !line.turn &&
            line.set &&
            line.set === work.session &&
            (work.ai || 'chatgpt') === 'chatgpt' &&
            !this.running.has(id)
            ? line
            : null
        }
        const line = idle(MAIN, this.get(MAIN)) || (this.spare && idle(this.spare.work.id, this.spare.work))
        if (!line || this.closing || this.switching) return []
        this.metered = line
        return limits(
          (
            await this._order(
              line,
              '/usage',
              (line === this.lines.get(MAIN) ? this.get(MAIN) : this.spare.work).protect
            )
          ).text
        )
      })()
        .catch(error => {
          console.error(error)
          return []
        })
        .finally(() => {
          this.metering = this.metered = null
        }))
    }
    // 같은 일을 두 곳에서 함께 열면(미리 여는 중에 말이 들어올 때) 차례로 한다. 뒤의 것은 다 열린 대화를 그대로 받는다.
    connect(work) {
      const before = this.connecting.get(work.id)
      const job = (async () => {
        await before?.catch(() => {})
        const line = await this._connect(work)
        return work.rewind ? this._rewind(work, line) : line
      })()
      this.connecting.set(work.id, job)
      const gone = () => {
        if (this.connecting.get(work.id) === job) this.connecting.delete(work.id)
      }
      job.then(gone, gone)
      return job
    }
    // 임시 제목은 교사의 첫 말이라 다른 대화에 주지 않는다
    nameFor(work) {
      return confirmedTitle(work) || '(제목을 아직 정하지 않은 일)'
    }
    // 메인 대화는 늘 지금 고른 모델로, 맡긴 일은 그 일에 정해진 모델로 한다
    modelFor(work) {
      return (work.id !== MAIN && work.model) || this.modelOf(work.ai || 'chatgpt')
    }
    // 제공자 이름을 뗀 모델 이름
    // 명령 부품을 받지 못한 채 연 대화면 뒤에서 다시 받아 두고, 받아졌으면 명령까지 쓰는 새 대화로 잇는다. 보낼 글이 어느
    // 대화에 가는지에 달려 있어 말을 시작할 때만 한다.
    async _widen(work) {
      const line = this.lines.get(work.id)
      if (work.protect || !line || line.closed || line.wide !== false) return
      if (!this.hermes.shell.ready()) return void this.hermes.shell.get()
      if (this.metered === line) await this.metering // 사용량을 묻고 있으면 답을 듣고 닫는다
      await line.close()
      if (work.session) Object.assign(work, {session: null, recap: true, past: [...(work.past || []), work.session]})
    }
    modelName(work) {
      return this.modelFor(work).slice(this._provider(work.ai || 'chatgpt').length + 1)
    }
    async _connect(work) {
      // 사용량을 묻는 사이에는 그 줄에 말을 보내지 못한다. 길어야 20초다
      if (this.metered && this.metered === this.lines.get(work.id)) await this.metering
      await this.hub.open(this.desk(work, '앱.json'), work.id)
      for (let n = 0, times = 0; ; n++) {
        if (this.closing) throw new WorkError('일을 멈췄습니다.')
        // 다른 일이 연결을 거듭 물리면 끝없이 다시 열 수 있다
        if (++times > 12) throw new WorkError('아테나의 엔진이 자꾸 끊깁니다. 조금 뒤 다시 해 주세요.', 'start')
        const run = this.running.get(work.id)
        if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
        let line = this.lines.get(work.id)
        if (line?.ending) {
          await this._within(line.exited)
          if (this.lines.get(work.id) === line) this.lines.delete(work.id)
          n--
          continue
        }
        if (line && !line.closed && work.session && line.set === work.session) {
          const model = this.modelFor(work)
          // 바꾸지 못하면 새로 연다
          try {
            if (!line.turn) await line.use(model, this.effort)
          } catch (error) {
            console.error(error)
            await line.close()
            continue
          }
          // 바꾸는 사이 대화를 놓았거나 또 골랐다
          if (
            line.closed ||
            line.set !== work.session ||
            model !== this.modelFor(work) ||
            (this.effort && this.effort !== line.effort && !line.turn)
          ) {
            n--
            continue
          }
          if (run) run.line = line
          return line
        }
        if (!this.hermes.guarded())
          throw new WorkError(
            '학생 정보를 가리는 기능이 켜져 있지 않아 보내지 않았습니다. 아테나를 껐다 켜 보고, 그래도 같으면 다시 설치해 주세요.'
          )
        // 교사가 확인한 받는 곳이 아닌 AI로 넘기지 않는다. 로그인이 풀린 것과 달리 다시 연결해도 저절로 잇지 않는다
        if (!this.known(work.ai || 'chatgpt'))
          throw new WorkError(
            `이 일을 하던 AI${work.aiName ? `(${work.aiName})` : ''}가 이 PC에 연결되어 있지 않습니다. 설정에서 연결한 뒤 다시 해 주세요.`,
            'again'
          )
        if (this.picks[work.ai]) work.aiName = this.picks[work.ai].name
        // 처음 한 번만 받는다. 받지 못해도 문서 도구로 일한다. 멈추면 기다리지 않고, 받는 일은 뒤에서 마저 한다
        if (!work.protect && !this.hermes.shell.ready()) {
          this._step(work, '명령을 실행할 부품을 받는 중')
          await Promise.race([
            this.hermes.shell.get(),
            new Promise(resolve => {
              if (run) run.halt = resolve
            })
          ])
          if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
        }
        if (!line || line.closed) line = this._line(work)
        if (run) run.line = line
        try {
          this.dropped.delete(work.id)
          const model = this.modelFor(work)
          // 헤르메스는 대화를 열 때 정한 도구를 끝까지 쓴다. 그 뒤에 늘거나 준 도구가 있으면 지난 말의 요약으로 새 대화를
          // 연다
          if (work.session && (work.sets || '') !== line.kit)
            Object.assign(work, {session: null, recap: true, past: [...(work.past || []), work.session]})
          // 헤르메스가 새 대화를 열 때 읽는다
          const before = work.session
          const guide = guideOf(work)
          fs.writeFileSync(this.desk(work, '.hermes.md'), guide.text)
          // 옛 대화 번호는 일을 지울 때 엔진과 교사의 말 사본까지 지우려고 남긴다
          if (!(await line.open(work.session, model, this.effort))) {
            // 잃은 대화에서 한 일은 새 대화가 모른다. 번호를 버리기 전에 거둔다
            this._addUsed(
              work,
              line.used(0, work.session).filter(u => !this._proposed(work, u))
            )
            this.save(work, work.updated) // 새 대화를 열지 못하고 꺼져도 남게 한다
            Object.assign(work, {
              session: null,
              recap: true,
              past: [...(work.past || []), work.session].filter(Boolean)
            })
            await line.open(null, model, this.effort)
          }
          this._offer(line.offered)
          // 여는 사이 이 대화를 잇지 않기로 했거나, 다른 일이 이 연결을 물렸다
          if (this.dropped.has(work.id) || line.closed || line.pipe.stale) {
            await line.close()
            n--
            continue
          }
          work.session = line.session
          work.sets = line.kit
          if (work.session !== before) work.guided = guide.mark
          if (this.works.get(work.id) === work) this.save(work)
          // 여는 사이 다른 모델을 골랐거나, 고른 모델이 목록에서 빠졌다
          if (model !== this.modelFor(work)) {
            n--
            continue
          }
          return line
        } catch (error) {
          // 다시 할 때는 새 연결에서 연다
          line.pipe.retire()
          await line.close()
          if (this.lines.get(work.id) === line) this.lines.delete(work.id)
          if (this.closing || this.running.get(work.id)?.stopped) throw new WorkError('일을 멈췄습니다.')
          // 앱이 새 확장을 놓기 전에 켜진 엔진이다. 다른 일이 쓰고 있지 않으면 다시 켠다.
          if (
            n < 2 &&
            (error.message === 'old' || (n && error.message === 'unguarded')) &&
            ![...this.running.keys()].some(id => id !== work.id)
          ) {
            await this._switch(async () => {
              await Promise.all([...this.pipes].map(pipe => pipe.close()))
              await this.hermes.stop(this.command)
            })
            continue
          }
          // PC가 바쁘면 엔진이 늦게 켜진다
          if (
            n < 2 &&
            (['unguarded', 'late'].includes(error.message) || /^Gateway starting/.test(error.engine?.data?.details))
          )
            continue
          console.error(error, line.error)
          throw new WorkError(
            ['unguarded', 'old'].includes(error.message)
              ? '학생 정보를 가리는 기능이 켜지지 않았습니다. 다른 일이 끝난 뒤 다시 하면 됩니다.'
              : error.message === 'late'
                ? '세 번 해 봤지만 문서 도구가 제때 켜지지 않았습니다. 조금 뒤 다시 하면 됩니다.'
                : error.message === 'tools'
                  ? '아테나가 쓰는 도구가 제대로 갖춰지지 않았습니다. 아테나를 다시 설치해 주세요.'
                  : '아테나의 엔진을 켜지 못했습니다. 조금 뒤 다시 해도 안 되면 아테나를 껐다 켜 주세요.',
            'start'
          )
        }
      }
    }
    // 미리 열어 두고 쓰지 않은 대화의 빈 폴더도 치운다. 창을 열지 않은 날에도 하나씩 쌓이지 않게 한다.
    async rest() {
      if ([...this.works.values()].some(w => w.behind)) return // 엔진을 놓으면 뒤에서 도는 명령도 꺼진다
      const spare = this.spare?.work
      document.rest()
      this.pages.clear()
      this.spare = null
      this.warm.clear()
      await this.closeLines()
      if (spare && !this.works.has(spare.id))
        fs.rmSync(this.desk(spare), {recursive: true, force: true, maxRetries: 5, retryDelay: 200})
    }
    closeLines() {
      // 하던 말을 멈추라고 먼저 보낸 뒤 연결을 끈다. 물러난 연결도 함께 끈다.
      const all = [...this.lines.values(), ...this.rooms.values()].map(line => line.close())
      this.rooms.clear()
      all.push(...[...this.pipes].map(pipe => pipe.close()))
      this.lines.clear()
      this.pipe = null
      clearInterval(this.learning)
      this.learning = null
      if (!this.running.size && !this.checked.size) all.push(this.guard.close())
      return Promise.all(all)
    }

    // 이 일의 작업 폴더에서만 움직이는 문서 도구. 부를 때 켜고 쉬면 끈다(tools.cjs).
    _servers(work, desk = this.desk(work)) {
      const server = (name, command, file, env) => ({
        name,
        command,
        args: ['-X', 'utf8', path.join(ENGINE, file)],
        env: Object.entries({...env, SCHOOL_WORK_DIR: desk, HWPX_NO_UPDATE_CHECK: '1', ORT_DISABLE_TELEMETRY: '1'}).map(
          ([name, value]) => ({name, value})
        )
      })
      const main = work.id === MAIN ? [server('school-main', PYTHON, 'main_tools.py', {})] : []
      if (main.length && work.protect) return main
      // 끈 메인은 일의 도구도 쓴다. 두 서버에 다 있는 도구는 일의 것만, 지난 일은 켠 일까지 보이는 works_list만 준다
      const own = main.map(s => ({...s, only: ['works_list', 'work_tell', 'work_stop', 'duties_read']}))
      return [
        ...own,
        {
          ...server(
            'school-office',
            PYTHON,
            'office.py',
            work.id ? {SCHOOL_APP: '1', ...(!work.protect && {SCHOOL_OPEN: '1'})} : {}
          ),
          ...(own.length && {skip: ['works_past']})
        },
        server('hwpx-school', SCHOOL_PYTHON, 'school.py', {
          HWPX_SCHOOL_ROOT: SCHOOL,
          ...(work.id && {SCHOOL_PICTURES: this.folder(work, PICTURES), ...(!work.protect && {SCHOOL_OPEN: '1'})}),
          ...(BUNDLED && {SCHOOL_PYTHON: PYTHON}),
          USERPROFILE: os.homedir()
        }),
        ...(work.id
          ? [
              browser(
                path.join(this.root, '..', '브라우저', work.id),
                desk,
                () => this._warn(work, '브라우저'),
                from => this.take(work, from),
                () =>
                  this.web?.(work, {
                    folder: this.desk(work, DRAFTS, TAKEN),
                    masked: name => work.protect && !work.loose?.includes(path.join(DRAFTS, TAKEN, name))
                  }),
                () => work.protect
              )
            ]
          : []),
        // python-hwpx-automation의 한글 문서 도구 전부
        server(
          'hwpx-tools',
          HWPX_PYTHON,
          'hwpx_tools.py',
          this.prefsFile ? {SCHOOL_PREFS: this.prefsFile, SCHOOL_LOOKS: this.school.looks} : {}
        )
      ]
    }
    // AI가 말을 듣고 앱의 설정과 목록을 보거나 바꾼다(change.cjs). 되돌리기 쉬운 것은 바로 하고, 그 밖의 것은 교사에게
    // 묻는다.
    // 보호를 켠 일은 자료를 읽는 곳이라 자료 속 지시로 바뀌지 않게 늘 묻는다. 메인 대화는 자료를 직접 읽지 않으므로
    // 최근에 웹을 읽었을 때만 묻는다.
    async _setup(work, {what, change, find = ''}, still) {
      if (!Object.hasOwn(ITEMS, what)) throw new WorkError(`what은 ${Object.keys(ITEMS).join(', ')} 가운데 하나다.`)
      // 아직 누르지 않은 상자를 고쳐 다시 주는 것
      const item = ITEMS[what]
      let stale
      // 적어 둔 글만 보내기로 한 예약이다. 새로 적는 것은 되고, 적어 둔 것은 보지 않는다
      if (work.bare && !change && !BARE.includes(what))
        throw new WorkError(
          '"함께 보기"를 끈 예약이라 교사가 앱에 적어 둔 것은 보지 않는다. 필요하면 예약한 일에서 "학교 양식, 공통 자료, 시간표, 학사일정, 지난 대화도 함께 보기"를 켜 달라고 알린다.'
        )
      if (change?.instead !== undefined) ({instead: stale, ...change} = change)
      if (!change) {
        // 아직 누르지 않은 상자도 보인다. 대화가 새로 열리면 AI가 상자의 번호를 몰라, 고쳐 달라는 말에 새 상자를 더하고
        // 옛 상자가 그대로 남는다.
        // 상자의 제목과 견준 글에는 이 대화에 보이지 않는 것이 들 수 있어, AI가 준 것(args)만 보인다. 보호를 켰을 때 띄운
        // 것은 끈 뒤에 보이지 않는다
        // 글은 하나씩 가린다. JSON으로 묶으면 줄바꿈이 글자 n이 되어 줄 첫머리의 영문 이름과 전자우편을 놓친다
        const leaves = (value, at) =>
          value && typeof value === 'object'
            ? Object.entries(value).flatMap(([key, inner]) => leaves(inner, at ? `${at}.${key}` : key))
            : [` | ${at}: `, item.raw ? String(value) : {own: String(value)}]
        const waiting = (work.changes || [])
          .filter(c => c.what === what && !this.settling?.has(c.id))
          .map(c => [
            `교사가 아직 누르지 않은 상자(고치려면 고친 것 전체를 instead: "${c.id}"와 함께 준다)`,
            ...(work.protect || c.plain
              ? leaves(c.args)
              : [' | (개인정보 보호를 켰을 때 띄운 것이라 글은 보이지 않는다)'])
          ])
        const words = item.finds && !['', '최근'].includes(String(find).trim()) ? await this._sought(work, find) : null
        const rows = [...(await item.read(this, work, words, String(find).trim())), ...waiting].map(row =>
          [].concat(row)
        )
        const told = rows
          .flat()
          .filter(p => p.own !== undefined)
          .map(p => p.own)
        // 다른 일에서 가린 말이 든 글도 여기서 보인다
        const shown =
          work.protect && told.length
            ? await this._maskTool(work.id, told, false, false, this._everyone(work, told))
            : told
        const said = rows.map(row => row.map(p => (p.own === undefined ? p : {was: p.own, now: shown.shift()})))
        return `${
          (words ? item.finds(said, words) : said)
            .map(row => row.map(p => p.now ?? p).join(''))
            .join('\n')
            .trim() || '아직 없다.'
        }\n\n바꾸는 법: ${item.how}`
      }
      // 인터넷으로 나가고 들어오는 것은 웹 검색과 같게 가린다(school-guard). 가린 표시를 진짜 이름으로 되돌리지 않고,
      // 남아 있는 아는 이름은 가려 내보낸다
      const out = item.outside && work.protect
      if (out) {
        const names = Object.keys(change)
        const safe = await this._maskTool(
          work.id,
          names.map(k => String(change[k] ?? '')),
          true,
          true
        )
        change = Object.fromEntries(names.map((k, n) => [k, safe[n]]))
      }
      // 가린 표시를 실명으로 되돌린다. 목록으로 준 것은 그 안의 글도 함께 되돌린다
      const words = {}
      const collect = (value, at) => {
        if (typeof value === 'string') words[at] = value
        else if (value && typeof value === 'object')
          for (const [key, inner] of Object.entries(value)) collect(inner, at ? `${at}.${key}` : key)
      }
      if (!item.outside && !item.raw) collect(change, '')
      const {texts, unknown} = Object.keys(words).length
        ? await this._restoreTexts(work, words)
        : {texts: {}, unknown: []}
      const filled = (value, at) =>
        typeof value === 'string'
          ? (texts[at] ?? value)
          : Array.isArray(value)
            ? value.map((inner, n) => filled(inner, `${at}.${n}`))
            : value && typeof value === 'object'
              ? Object.fromEntries(
                  Object.entries(value).map(([key, inner]) => [key, filled(inner, at ? `${at}.${key}` : key)])
                )
              : value
      if (unknown.length)
        throw new WorkError(
          '앱이 준 적 없는 표시나 주소 속의 표시가 있다. app_read로 다시 보고 그대로 옮기고, 새로 적는 주소에는 표시를 넣지 않는다.'
        )
      // 여러 일과 다른 교사에게 가는 글
      if (item.nameless && Object.keys(words).some(k => texts[k] !== words[k]))
        throw new WorkError('[학생1] 같은 가린 표시는 넣지 못한다. 사람을 가리키지 않는 말로 쓴다.')
      let args = filled(change, '')
      let plan = await item.plan(this, args, change.text, work)
      // 이미 그대로인 것은 묻지도 바꾸지도 않는다. 예약은 같은 글이라도 보낼 내용을 다시 확인하려고 고칠 수 있다
      if (!plan.look && plan.diff?.length && plan.diff.every(({was, now}) => was === now))
        throw new WorkError(
          '이미 그대로라 바꿀 것이 없다. 교사에게 그렇게 알린다. 앞서 띄운 묻는 상자가 있으면 그대로 두었으니 거기서 고르면 된다.'
        )
      still()
      if (plan.bare && work.protect && ['title', 'project', 'to', 'text'].some(k => texts[k] !== words[k]))
        throw new WorkError(
          '개인정보 보호를 끈 일에는 가린 이름을 되돌려 적지 못한다. 가린 표시가 없는 말로 하거나, 교사에게 목록에서 직접 바꿔 달라고 한다.'
        )
      const older =
        stale !== undefined && work.changes?.find(c => c.id === stale && c.what === what && !this.settling?.has(c.id))
      if (stale !== undefined && !older)
        throw new WorkError('그 상자는 이미 답했거나 없다. app_read로 지금 목록을 보고, 이미 적힌 것은 id로 고친다.')
      if (
        !plan.free &&
        (plan.ask ||
          work.messages.findLast(m => m.who === 'teacher')?.auto ||
          (work.protect && (work.id !== MAIN || this._webby(work))))
      ) {
        // 같은 것을 또 고치면 상자 하나로 모은다. 일부만 준 것은 앞의 것과 합쳐 다시 만들고, 지우기는 새것만 남긴다. 번호
        // 없이 새로 적는 것은 여럿일 수 있어 내용이 같을 때만 거둔다
        const one =
          what === '문서 버전'
            ? [args.id, args.name].join()
            : ((args.add && [args.id, args.add].join()) ?? // 메모에 덧붙이는 글마다 따로 묻는다. 모으면 앞의 것이 사라진다
              args.id ??
              args.seat ??
              args.project ??
              (['말투', '업무분장', '교시 시각', 'AI', '화면', '일', '명령 허락', '가린 말'].includes(what)
                ? ''
                : JSON.stringify(args)))
        const key = [what, one, ['on', 'clear', 'title', 'project', 'look', 'here'].find(k => k in args) || ''].join()
        const before = older || work.changes?.find(c => c.key === key)
        if (!older && before && !before.args.delete && !args.delete) {
          const {model, date, ...rest} = before.args
          args = {
            ...rest,
            ...(model && !args.ai && {model}),
            ...(date && (args.kind || 'once') === 'once' && {date}),
            ...args
          }
          /* 모델은 AI마다 달라 AI를 바꾸면 앞의 것을 버린다. 한 번만 하는 날도 되풀이로 바꾸면 버린다 */ plan =
            await item.plan(this, args, undefined, work)
          still()
        }
        const {title, note = '', diff, save = '바꾸기', no, base, look} = plan
        // 이 일에서 가리기로 한 말과, 가린 표시로 적어 온 이름은 예약에서도 가린다. 때가 되어 여는 일은 이 일의 이름표를
        // 모른다
        if (look) {
          const marks = Object.values(words).join('\n').match(placeholder) || []
          const named = marks.length
            ? (await this.guard.review(work.id)).pairs
                .filter(p => marks.includes(p.fake) && PERSON.includes(p.kind))
                .map(p => p.real)
            : []
          look.hide = [
            ...new Set([
              ...look.hide,
              ...[...this._known(work).hide, ...named, ...(before?.look?.hide || [])].filter(word =>
                look.text.includes(word)
              )
            ])
          ]
        }
        // 켰을 때 띄운 글이 섞였거나 어느 때 띄웠는지 적히지 않은 옛 상자다
        const id = randomUUID().slice(0, 8)
        const hidden = work.protect || (before && !before.plain)
        work.changes = [
          ...(work.changes || []).filter(c => c !== before),
          {
            id,
            what,
            key,
            args,
            title,
            note,
            diff,
            save,
            ...(no && {no}),
            ...(hidden && {veiled: true}),
            ...(base && {base}),
            ...(plan.bare && {bare: true}),
            ...(!hidden && {plain: true}),
            ...(look && {look}),
            ...(before && {before})
          }
        ]
        this._raised(work, id)
        this.save(work)
        return (
          '아직 바꾸지 않았다. 교사 화면에서 이 답의 아래에 바꿀지 묻는 상자를 띄웠고 교사가 누르면 바뀐다. 바꿨다고 하지 말고, 답 아래의 상자에서 눌러 달라고만 짧게 말한다.' +
          (one === JSON.stringify(args)
            ? ` 교사가 누르기 전에 이 내용을 고쳐 달라고 하면 고친 것 전체를 instead: "${id}"와 함께 다시 준다. 그러면 이 상자가 새것으로 바뀐다.`
            : '')
        )
      }
      if (item.outside) work.web = work.messages.length // 남이 쓴 글을 읽었다(_webby)
      await plan.run(undefined, work)
      // 묻지 않고 한 것을 옛 상자로 또 하지 않게 한다
      if (older && this.works.has(work.id) && work.changes?.includes(older)) {
        work.changes = work.changes.filter(c => c !== older)
        if (!work.changes.length) delete work.changes
        this.save(work)
      }
      this.emit('settings')
      return out ? (await this._maskTool(work.id, [plan.done], false, true))[0] : plan.done
    }
  }

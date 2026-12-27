// 학교 양식과 공통 자료
const path = require('node:path')
const {named} = require('../intake.cjs')
const {WorkError, document} = require('../document.cjs')
const {given: givenName} = require('../guard.cjs')
const {placedAs} = require('./common.cjs')

module.exports = Base =>
  class extends Base {
    // 학교 양식과 공통 자료를 넣는다. 교사가 확인 창에서 본 그대로일 때만 받는다. 읽을 수 있게 바꾼 것을 이 PC에서 가려
    // 보아, 가릴 수 없는 자료는 넣지 않는다.
    async addShared({file, form = false, hide = [], seal}) {
      if (form && !/\.(hwp|hwpx|xlsx|pptx)$/i.test(file))
        throw new WorkError('한글, 엑셀, 파워포인트 양식만 넣을 수 있습니다.')
      const {hide: words, seen} = this.approve({text: '', files: [file], hide, seal}, true)
      if (!seen) throw new WorkError('살펴본 뒤에 넣을 수 있습니다.')
      try {
        await this.guard.commit(seen.scope, seen.draft)
        const made = seen.inputs[0]
        const name = named(file)
        const out = await this.guard.mask(seen.scope, {
          marked: false,
          hide: words,
          files: [{path: made, name: placedAs(name), folder: path.join(seen.room, '점검')}]
        })
        const {pairs} = await this.guard.review(seen.scope)
        return await this.school.keepShared(made, name, {
          form,
          scope: seen.scope,
          found: pairs.filter(p => p.kind !== this.guard.literalKind && !givenName.test(p.fake)).map(p => p.real),
          local: out.local,
          sensitive: out.sensitive
        })
      } finally {
        this._clean(seen)
      }
    }
    async checkKit({kit, hide}) {
      const ask = this.school.pendingKit(kit, hide)
      const out = await this.check(ask, true)
      if (!out.gone && out.text !== ask.text) {
        this.uncheck('')
        throw new WorkError('양식 이름이나 설정 항목에 가릴 말이 있어 넣지 않았습니다. 이름을 바꿔 다시 등록해 주세요.')
      }
      return out
    }
    addKit({kit, hide, seal}) {
      const {seen} = this.approve({...this.school.pendingKit(kit, hide), seal}, true)
      try {
        if (!seen.words) throw new WorkError('양식을 다시 확인해 주세요.')
        this.school.keepKit(kit, seen.words)
      } finally {
        this._discard(seen)
      }
    }
    // 학생 명단에 넣는다. 새로 든 말은 전에 '바꾸지 않기'로 풀어 두었어도 다시 바꿔 보낸다. 풀어 둔 것은 일의 이름표와
    // 일에 적혀 있다.
    async relist(change, changed) {
      if (this.relisting || this.toList) throw new WorkError('학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 해 주세요.')
      this.toList = true
      try {
        // 보내던 말이 있으면 다 나간 뒤에 바꾼다. 그 말은 보낼 때의 명단으로 가리고, 새 이름은 다음 말부터 가린다. 그래서
        // 한 말을 가리는 사이에는 명단이 바뀌지 않는다.
        // 확정하는 중이면 멈췄어도 그 말의 풀어 둔 말이 적힐 때까지 기다린다
        const sending = () =>
          this.halting > 0 ||
          [...this.running].some(
            ([id, run]) =>
              this.get(id).protect &&
              (this.get(id).pendingReview || (!run.stopped && (run.sending || run.steering || run.replying)))
          )
        while (sending()) await new Promise(resolve => setTimeout(resolve, 50))
        if (this.closing) throw new WorkError('앱을 끝내는 중입니다.')
        this.relisting = true // 고치는 사이에는 새 말을 받지 않는다
        this._rosterGeneration++
        const out = change()
        // 일하는 중에 이어서 보내는 글은 새 명단으로 만든다
        for (const id of this.running.keys()) this.get(id).stale = true
        this.uncheck() // 살펴 둔 것은 바뀐 명단으로 다시 보게 한다
        const {listed} = this.school.rosterMark()
          ? await document({do: 'roster', roster: this.school.rosterFile(), books: []})
          : {listed: []}
        // 명단을 넣기 전의 대화에는 그 이름이 실명으로 있을 수 있다. 대화를 잇지 않고 가린 요약으로 새로 열며, 먼저 놓은
        // 자료도 다음에 보낼 때 다시 살핀다.
        // 하는 중인 일도 지금부터 읽고 보내는 것은 새 명단으로 가리고, 하던 말을 마치면 새 대화로 잇는다.
        this._dropSpare()
        for (const work of this.works.values()) {
          delete work.listed
          for (const own of [work, ...(work.queued || [])])
            if (own.free) own.free = own.free.filter(word => !listed.includes(word))
          this._renew(work)
        }
        changed?.(listed)
        return out
      } finally {
        this.relisting = this.toList = false
        setImmediate(() => {
          for (const work of [...this.works.values()]) this._next(work)
          this.ring()
        })
      } // 그사이 끝난 일의 다음 말과 때가 된 일은 기다렸다
    }
    // 확인 창 하나를 치운다. at이 없으면 모두 치운다.
    uncheck(at) {
      for (const key of at === undefined ? [...this.checks.keys()] : [at]) {
        this.checks.delete(key)
        const old = this.checked.get(key)
        if (old) this._discard(old)
        this.checked.delete(key)
      }
      if (at === undefined || this.lent?.at === at) this.lent = null
    }
    // 이번 일에 놓지 않을 학교 양식과 공통 자료를 정한다. 다음에 보낼 때부터 따른다.
    skipForms(id, skip) {
      const work = this.get(id)
      if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 바꿔 주세요.')
      const list = [...new Set((Array.isArray(skip) ? skip : []).filter(s => typeof s === 'string'))].slice(0, 200)
      if (list.length) work.skip = list
      else delete work.skip
      this.save(work)
    }
  }

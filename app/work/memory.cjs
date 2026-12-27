// 기억과 스킬, 에이전트의 글
const {WorkError, document} = require('../document.cjs')
const {MAIN} = require('./common.cjs')

module.exports = Base =>
  class extends Base {
    // 헤르메스는 대화를 열 때의 기억을 그 대화에 남겨 다시 쓴다. 지운 것이 또 나가지 않게 모든 일을 요약과 함께 새 대화로
    // 잇는다.
    _unlearn(protectedOnly = false) {
      this._dropSpare()
      for (const work of this.works.values()) if (!protectedOnly || work.protect) this._renew(work)
    }
    _dropSpare() {
      if (this.spare) this.lines.get(this.spare.work.id)?.close()
      this.spare = null
    }
    // 이 일을 새 대화로 잇게 한다. 하는 중인 일은 끊지 않고 적어만 둔다(stale). 보낼 글을 만들던 중이면 새로
    // 만들고(_fresh), 이미 보냈으면 그 답까지 받은 뒤 바꾼다.
    _renew(work) {
      work.stale = true
      if (!this.running.has(work.id)) this._settle(work)
      this.save(work, work.updated) // 일한 것이 아니므로 이력의 날짜는 그대로 둔다
    }
    _settle(work) {
      if (work.stale) {
        delete work.stale
        this.lines.get(work.id)?.close()
        this._drop(work)
      }
    }
    _shift() {
      this._moved++
      if (this.running.get(MAIN)?.sending) this._renew(this.get(MAIN))
    }
    // AI에게 보낼 글을 만들어 보내는 일(job). 만드는 사이 기억이나 명단이 바뀌면 보내지 않고(_tell) 바뀐 것으로 처음부터
    // 다시 만든다.
    async _fresh(work, job) {
      for (;;) {
        while (this.relisting && !this.running.get(work.id).stopped)
          await new Promise(resolve => setTimeout(resolve, 100))
        // 보낸 뒤에 다시 만들 때도, 만드는 사이 바뀐 것을 알아챈다(_shift)
        this._settle(work)
        this.running.get(work.id).sending = true
        try {
          return await job()
        } catch (error) {
          if (!error.stale || this.running.get(work.id).stopped) throw error
        }
      }
    }
    // 지난 대화를 잇지 않고 요약과 함께 새로 시작한다.
    _drop(work) {
      this.dropped.add(work.id)
      this.nameless.delete(work)
      if (work.session) work.past = [...(work.past || []), work.session]
      Object.assign(work, {session: null, recap: true})
    }
    // 에이전트의 스킬이면 어느 화면이나 대화에서 지우든 정해 둔 AI와 교사가 넣은 캐릭터도 함께 지운다.
    forget(item) {
      this.hermes.forget(item, () => this._unlearn())
      const seat = item.kind === 'skill' && /^role-([a-z0-9][a-z0-9-]{0,30})$/.exec(item.text)?.[1]
      const role = this.hermes.roles().find(r => r.seat === seat)
      // 꺼 둔 옛 글만 지웠고 같은 자리의 에이전트가 살아 있으면 그대로 둔다
      if (!seat || seat === 'athena' || role?.skill) return
      this.agentUses(seat, '')
      if (!role) this.app?.faces.drop(seat) // 기본 셋은 처음 모습으로 돌아가고 캐릭터는 그대로 둔다
    }
    // 학교 규칙과 교사의 말에 근거가 없는 기억은 교사가 저장을 눌렀을 때만 앱이 기억에 적는다. 일이 끝나지 못해도 물음은
    // 남기고, 이미 저장한 것은 묻지 않는다.
    propose(work, rule) {
      // 다른 일에서 이미 묻고 있으면 또 묻지 않는다
      if (
        [...this.works.values()].some(w => w.rules?.includes(rule)) ||
        this.hermes.memory().some(m => m.text === rule)
      )
        return
      work.rules = [...(work.rules || []), rule]
      this._raised(work, rule)
      this.save(work)
    }
    // 이 말에서 띄운 묻는 상자. 고쳐서 다시 보낼 때 함께 거둔다(_cutFrom)
    _raised(work, box) {
      const said = work.messages.findLast(m => m.who === 'teacher')
      if (said) said.raised = [...(said.raised || []), box]
    }
    rule({id, rule, no}) {
      const work = this.get(id)
      if (!work.rules?.includes(rule)) throw new WorkError('이미 답한 물음입니다.')
      if (!no) this.hermes.remember(rule)
      work.rules = work.rules.filter(text => text !== rule)
      this.save(work)
      if (!no) this.awake() // 기억이 쌓였으면 정리를 넣는다
    }
    // 말투를 저장하거나 처음대로 돌린다. 헤르메스는 대화를 열 때의 글을 그 대화에서 끝까지 쓰므로 하던 대화도 새로
    // 잇는다.
    async saveSoul(text, tell) {
      // tell: 교사가 화면에서 저장해 걸린 말을 보여도 되는지(_caught)
      try {
        await this.hermes.saveSoul(text)
      } catch (error) {
        const words = tell && error.held && (await this._caught(text))
        if (words) error.message = error.message.replace(' 해당 부분을 지우고 다시 저장해 주세요.', words)
        throw error
      }
      this._unlearn()
      return true
    }
    resetSoul() {
      this.hermes.resetSoul()
      this._unlearn()
    }
    // 기억이 바뀐 내역에서 AI가 뺀 기억을 교사가 다시 넣는다. 검사가 뺀 것(학생 정보, 누르지 않은 학교 규칙)은 넣지
    // 않는다.
    restoreMemory({text}) {
      const last = text && this.hermes.history().find(h => h.text === text)
      if (!last || last.add || last.by !== 'AI' || this.hermes.memory().some(m => m.text === text))
        throw new WorkError('이미 다시 넣었거나 넣을 수 없는 기억입니다.')
      this.hermes.remember(text, last.id === 'USER.md' ? 'USER.md' : 'MEMORY.md') // 빠지기 전의 자리로
      this.awake()
    }
    // 저장하지 않은 까닭에 붙일 걸린 말. 교사가 화면에서 저장할 때만 붙인다. 대화로 부른 AI에게는 가려야 할 말이 가므로
    // 주지 않는다.
    async _caught(text, before = '') {
      const {found} = await document({do: 'check', texts: [text], before: [before], roster: this.hermes.roster()})
      const words = [...new Set([...found, ...this._hidden().filter(word => text.includes(word))])]
      return words.length
        ? ` 걸린 말: ${words.slice(0, 3).join(', ')}${words.length > 3 ? ` 외 ${words.length - 3}개` : ''}. 지우고 다시 저장해 주세요.`
        : ''
    }
    // 교사가 기억 하나를 직접 고쳐 쓴다. 학생 정보로 보이는 말은 다음 검사에서 말없이 빠지므로 저장하기 전에 알린다.
    async rewrite({item, text}) {
      const next = String(text ?? '').trim()
      if (!next || next.length > 1000 || next.includes('§'))
        throw new WorkError(
          next
            ? '기억 하나는 천 자까지 적을 수 있고 § 표시는 쓸 수 없습니다.'
            : '비워 둘 수는 없습니다. 필요 없는 기억은 지우기를 눌러 주세요.'
        )
      // 자동으로 찾지 못해 교사가 가리라고 알려 준 말도 본다.
      if ((await this.guard.scan([next])).bad.length || this._hidden().some(word => next.includes(word)))
        throw new WorkError(
          '학생이나 보호자의 이름, 연락처로 보이는 말이 있어 저장하지 않았습니다. 기억에는 학생 정보를 넣지 않습니다.' +
            (await this._caught(next))
        )
      this.hermes.rewrite(item, next, () => this._unlearn())
      // 묻고 있던 규칙과 같아졌으면 물음을 거둔다
      for (const work of this.works.values())
        if (work.rules?.includes(next)) {
          work.rules = work.rules.filter(rule => rule !== next)
          this.save(work, work.updated)
        }
    }
    // 교사가 배운 스킬의 글을 직접 고친다. 다음 검사(vet)와 같은 기준으로 먼저 살펴, 저장한 뒤 말없이 되돌아가는 일이
    // 없게 한다.
    async rewriteSkill({item, about, body}) {
      const words = {
        about: String(about ?? '')
          .replace(/\s+/g, ' ')
          .trim(),
        body: String(body ?? '')
          .replace(/\r/g, '')
          .trim()
      }
      if ((!words.about && item.about) || !words.body)
        throw new WorkError('설명과 내용을 비워 둘 수는 없습니다. 필요 없는 스킬은 지우기를 눌러 주세요.')
      if (words.about.length > 1000 || words.body.length > 90000)
        throw new WorkError('스킬의 설명은 천 자, 내용은 9만 자까지 적을 수 있습니다.')
      // 아직 검사하지 않은 글이 있으면 먼저 거른다. 그대로 두면 저장한 글까지 다음 검사에서 함께 되돌아간다
      await this.hermes.vet(item.id)
      const {file, before, next} = this.hermes.skillText(item, words)
      const text = `${file}\n${next}`
      if (
        (await this.guard.scan([text], [`${file}\n${before}`])).bad.length ||
        this._hidden().some(word => text.includes(word))
      )
        throw new WorkError(
          '학생이나 보호자의 이름, 연락처로 보이는 말이 있어 저장하지 않았습니다. 스킬에는 학생 정보를 넣지 않습니다.' +
            (await this._caught(text, `${file}\n${before}`))
        )
      return this.hermes.rewriteSkill(item, next, () => this._unlearn())
    }
  }

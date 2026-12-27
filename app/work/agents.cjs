// 에이전트를 더하고 고친다
const {randomUUID} = require('node:crypto')
const path = require('node:path')
const {WorkError, keep, load} = require('../document.cjs')

module.exports = Base =>
  class extends Base {
    // 에이전트마다 정한 AI {자리: AI}. 연결은 PC마다 다르므로 다른 PC로 옮기지 않고, 스킬의 글에도 적지 않는다.
    _agentAis(change) {
      const file = path.join(this.root, '..', '에이전트.json')
      // 아직 정하지 않았거나 깨졌으면 지금 고른 AI로 한다
      const said = load(file, {})
      const kept = said && typeof said === 'object' && !Array.isArray(said) ? said : {}
      if (change) {
        change(kept)
        keep(file, JSON.stringify(kept))
      }
      return kept
    }
    // 새 일을 할 AI. 에이전트에 정해 둔 AI의 연결을 끊었으면 교사가 확인하지 않은 다른 AI로 넘기지 않는다.
    _aiFor(seat, usual = this.using()) {
      const kept = seat ? this._agentAis() : {}
      const ai = Object.hasOwn(kept, seat) ? kept[seat] : usual
      if (!this.known(ai))
        throw new WorkError(
          '이 에이전트에 정해 둔 AI의 연결이 끊겨 있습니다. 설정에서 다시 연결하거나 에이전트 화면에서 다른 AI를 골라 주세요.'
        )
      return ai
    }
    // 에이전트 화면에 보일 목록. 정해 둔 AI의 연결을 끊었으면 lost로 알린다.
    agents() {
      const kept = this._agentAis()
      return this.hermes.agents().map(a => {
        const ai = Object.hasOwn(kept, a.seat) ? kept[a.seat] : ''
        return {...a, ai, lost: Boolean(ai) && !this.known(ai)}
      })
    }
    // 에이전트를 새로 두거나(seat가 비었을 때) 고친다. 배운 스킬을 직접 고칠 때와 같은 기준으로 먼저 살핀다. 자리를
    // 돌려준다. tell: 교사가 화면에서 저장해 걸린 말을 보여도 되는지(_caught)
    async keepAgent({seat = '', title, does, tone, how, uses, ai = ''}, tell = false) {
      const line = value =>
        String(value ?? '')
          .replace(/\s+/g, ' ')
          .trim()
      const long = value =>
        String(value ?? '')
          .replace(/\r/g, '')
          .trim()
      const all = this.hermes.agents()
      const old = all.find(a => a.seat === seat)
      if (seat && !old) throw new WorkError('그새 지웠거나 끈 에이전트입니다.')
      const base = Boolean(old && !old.made) // 자료, 문서, 검토는 나눠 맡기는 약속이라 이름을 바꾸지 않는다
      const next = {
        title: base ? old.title : line(title),
        does: line(does),
        tone: long(tone),
        how: long(how),
        uses: [...new Set((Array.isArray(uses) ? uses : []).map(String))]
      }
      if (!next.title || !next.does) throw new WorkError('이름과 맡길 일을 적어 주세요.')
      if (next.title.length > 12 || /[:：\[\]|'"\\]| [–—-] /.test(next.title))
        throw new WorkError('이름은 열두 자까지이고 쌍점, 따옴표, 대괄호는 쓸 수 없습니다.')
      const bare = name => name.replace(/\s*담당$/, '')
      if (
        !bare(next.title) ||
        bare(next.title) === '아테나' ||
        all.some(a => a.seat !== seat && a.label === bare(next.title))
      )
        throw new WorkError('이미 있는 이름입니다. 다른 이름을 적어 주세요.')
      if (next.uses.length > 20 || next.uses.some(name => !/^[\w.-]{1,80}$/.test(name)))
        throw new WorkError('쓰는 스킬은 스무 개까지 고를 수 있습니다.')
      if (ai && !this.known(ai) && this._agentAis()[seat] !== ai) throw new WorkError('연결하지 않은 AI입니다.')
      const at =
        seat ||
        randomUUID()
          .slice(0, 8)
          .replace(/\d/g, d => 'ghijklmnop'[d]) /* 숫자가 이어지면 번호로 보여 검사에 걸린다 */
      const same =
        ['title', 'does', 'tone', 'how'].every(k => next[k] === old?.[k]) && next.uses.join() === old?.uses.join()
      if (!same) {
        // AI만 바꿨으면 글은 건드리지 않는다
        if (next.does.length > 200 || next.tone.length > 1000 || next.how.length > 8000)
          throw new WorkError('맡길 일은 200자, 말투는 천 자, 일하는 방법은 8천 자까지 적을 수 있습니다.')
        await this.hermes.vet() // 아직 검사하지 않은 글이 있으면 먼저 거른다(rewriteSkill과 같다)
        const made = this.hermes.agentText({seat: at, ...next})
        const text = `${made.file}\n${made.next}`
        if (
          (await this.guard.scan([text], made.before ? [`${made.file}\n${made.before}`] : [])).bad.length ||
          this._hidden().some(word => text.includes(word))
        )
          throw new WorkError(
            '학생이나 보호자의 이름, 연락처로 보이는 말이 있어 저장하지 않았습니다. 에이전트에는 학생 정보를 넣지 않습니다.' +
              (tell ? await this._caught(text, made.before && `${made.file}\n${made.before}`) : '')
          )
        this.hermes.keepAgent(made, () => this._unlearn())
      }
      this.agentUses(at, ai)
      if (!base) this.app?.faces.name(at, '') // 더한 에이전트는 이름이 하나다. 따로 지어 둔 이름이 있으면 비운다
      return at
    }
    // 에이전트가 쓸 AI를 정한다. 비우면 지금 고른 AI로 한다.
    agentUses(seat, ai) {
      this._agentAis(kept => {
        if (ai) kept[seat] = ai
        else delete kept[seat]
      })
    }
    // 에이전트를 지운다. 기본 셋은 처음 모습으로 돌아간다. 지운 스킬의 글은 다른 스킬처럼 "지운 것"에 남는다.
    dropAgent(seat) {
      const old = this.hermes.agents().find(a => a.seat === seat)
      if (old?.item) this.forget(old.item)
      else this.agentUses(seat, '')
    }
    // 교사가 부르는 대로의 에이전트. 기본 셋에 따로 지은 이름(아바타)이 있으면 그 이름을 앞세운다.
    _team() {
      const faces = this.app?.faces?.list() || []
      return this.hermes.roles().map(r => {
        const nick = !r.made && faces.find(f => f.seat === r.seat)?.name
        return nick ? {...r, nick} : r
      })
    }
  }

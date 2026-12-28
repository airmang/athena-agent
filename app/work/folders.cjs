// 보호를 끈 일의 작업 폴더와 권한
const {WorkError, now} = require('../document.cjs')
const {undone} = require('../folders.cjs')
const {rewindable, refolder} = require('../folders.mjs')
const exam = require('./exam.cjs')
const {redone} = require('./messages.cjs')

module.exports = Base =>
  class extends Base {
    // 보호를 끈 일의 작업 폴더를 바꾸고, 바꾼 파일을 되돌린다.
    setFolders({id, folders}) {
      const work = this.get(id)
      if (work.protect) throw new WorkError('보호를 켠 일은 원본을 만지지 않고 사본으로 일합니다.')
      if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 바꿔 주세요.')
      const shown = this.folders.of(work)
      if (folders.some(f => !shown.includes(f))) folders = this.folders.fine(folders)
      this._refolder(work, refolder(work, this.bases[work.project], folders))
      this.save(work, work.updated)
    }
    _refolder(work, {folders, without}) {
      if (folders.length) work.folders = folders
      else delete work.folders
      if (without.length) work.without = without
      else delete work.without
    }
    // 되돌리며 바꾼 것(edit)의 back은 되돌렸으면 true, 되돌리기를 취소했으면 'off'다
    async undoFolder({id, n, at = now()}) {
      const work = this.get(id)
      if (this.running.has(id) || this.folders.busy.has(id)) throw new WorkError('지금 하는 일이 끝나면 되돌려 주세요.')
      const folders = this.folders.since(work, n)
      if (this.folders.taken(folders))
        throw new WorkError('다른 일이 같은 폴더에서 일하고 있습니다. 끝나면 되돌려 주세요.')
      const letGo = this.folders.hold(work, folders)
      try {
        const calmed = await this._calm(work)
        const back = work.edits?.find(e => e.n === n)?.back === true
        const out = await this.folders.undo(work, n, () => this.save(work, work.updated))
        // to: 여기까지 다 되돌렸다
        await this.folders.after(work, {
          did: out.did,
          at,
          back: back ? 'off' : true,
          ...(!out.failed.length && {to: n})
        })
        work.rolled = true
        out.done ||= work.edits.some(e => e.at === at) // 앞서 하다 만 되돌리기를 잇는다
        work.messages.push({who: 'app', at, text: undone(out, back) + (calmed ? '\n뒤에서 돌던 명령은 껐습니다.' : '')})
        return out.failed.length
      } finally {
        letGo()
        this.folders.late(work)
        this.save(work)
      }
    }
    // 그 일의 PC 명령을 언제 물을지. always: 할 때마다, never: 묻지 않기, 비우면 위험할 때만. 헤르메스의 설정은 모든 일에
    // 걸려서 쓰지 않는다.
    // 묻지 않기는 앱이 물음마다 이번만 허락한다. 헤르메스에 남는 것이 없어 다시 묻기로 바꾸면 바로 묻고, 헤르메스가 늘
    // 막는 명령은 그대로 막힌다.
    setPermission({id, way}) {
      const work = this.get(id)
      if (work.protect || work.timed || !['', 'always', 'never'].includes(way))
        throw new WorkError(
          work.timed
            ? '예약한 일은 물어야 하는 명령을 하지 않습니다.'
            : work.protect
              ? 'PC 명령은 개인정보 보호를 끈 일에서만 씁니다.'
              : '고를 수 없는 방식입니다.'
        )
      if (way) work.permission = way
      else delete work.permission
      const line = this.running.get(id)?.line
      if (line?.turn) line.asking(way === 'always') // 하던 말에도 바로 걸린다
      this.save(work, work.updated)
    }
    // 앞의 말(at)을 고쳐 보내기 전에, 그 말부터 AI가 바꾼 폴더의 파일과 문서를 그 앞으로 되돌린다. 알리는 줄(rewound)은
    // 대화를 지울 때도 남아, 거기서 다시 되돌린다.
    // 다 되돌리지 못하면 던져서 말도 보내지 않는다. 섞인 채로 이어 하지 않고, 막힌 것을 풀고 다시 보내면 이어서 되돌린다.
    // 그때는 못 끝낸 알림(unfinished: 폴더를 두고 한 말)을 새 알림으로 바꾸고, 때(at)를 이어받아 거기서 모두 취소한다.
    // 문서는 앞의 판을 새 판으로 올리고, 교사가 그 뒤에 손댄 것은 그대로 둔다.
    async rewindFiles(id, at) {
      const work = this.get(id)
      // 말을 보낼 때 껐다고 알린다(_cutFrom)
      if (await this._calm(work)) work.messages.find(m => redone(m, at)).stilled = true
      this.absorb(work)
      if (this._held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
      // 하던 중에 앱이 꺼졌다
      await this.folders.busy.get(id)?.done
      if (work.editing) {
        const letGo = this.folders.hold(work)
        try {
          await this.folders.after(work, {late: true})
        } finally {
          letGo()
        }
      }
      let {n, docs} = rewindable(work, at)
      const back = []
      const left = []
      if (!n && !docs.length) return
      const last = work.messages.at(-1)
      const old = last.unfinished === undefined ? null : last
      const when = old?.at || now()
      const stuck = n && (await this.undoFolder({id, n, at: when}))
      if (!n) work.messages.push({who: 'app', at: when, text: old?.unfinished || ''})
      const told = work.messages.at(-1)
      const folder = [told.text, n && '작업 폴더 밖에서 명령으로 바꾼 파일은 사본이 없어 되돌리지 못합니다.']
        .filter(Boolean)
        .join('\n')
      Object.assign(told, {rewound: true, documents: old?.documents || [], unfinished: folder})
      work.messages = work.messages.filter(m => m !== old)
      this.save(work)
      if (stuck)
        throw new WorkError(
          '되돌리지 못한 파일이 있어 말을 보내지 않았습니다. 까닭은 대화에 적어 두었습니다. 파일을 닫고 다시 보내거나, 되돌리기 체크를 풀고 보내 주세요.'
        )
      if (n) {
        // 폴더를 되돌리는 사이 교사가 저장한 문서가 있을 수 있다
        this.absorb(work)
        docs = rewindable(work, at).docs
        if (this._held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
      }
      // 시험지의 한 문서를 교사가 손댔으면 함께 짠 문서도 둔다. 하나만 앞의 것이 되지 않는다
      const twins = docs.filter(d => !d.mine && docs.some(o => o.mine && o.name === exam.mates(d.name)?.other))
      for (const twin of twins) twin.mine = true
      const raised = now()
      for (const {name, old, mine} of docs) {
        const doc = this._doc(work, name)
        const version = doc.versions.at(-1).n
        if (!mine)
          try {
            const halt = this._stuck(work, name)
            if (halt) throw new WorkError('함께 짠 시험지가 열려 있거나 그사이 바뀌었습니다.')
            this._raise(work, doc, old, {ai: true, at: raised})
            exam.rewind(this, work, doc)
            back.push({name, version})
          } catch (error) {
            console.error(error)
            left.push(`"${name}" 문서를 되돌리지 못했습니다. ${error instanceof WorkError ? error.message : ''}`.trim())
          }
      }
      const mine = docs.filter(d => d.mine).map(d => d.name)
      told.documents = [...told.documents, ...back]
      if (!left.length) delete told.unfinished
      Object.assign(told, {
        text: [
          folder,
          told.documents.length &&
            `문서를 그 말 앞의 내용으로 되돌렸습니다: ${told.documents.map(d => d.name).join(', ')}. 되돌리기 전 버전은 아래에서 다시 고를 수 있습니다.`,
          mine.length &&
            `직접 고친 문서${twins.length ? '와 함께 짠 시험지' : ''}는 그대로 두었습니다: ${mine.join(', ')}.`,
          ...left
        ]
          .filter(Boolean)
          .join('\n')
      })
      this.save(work)
      if (left.length)
        throw new WorkError(
          `${left.join('\n')}\n그래서 말을 보내지 않았습니다. 문서를 닫고 다시 보내거나, 되돌리기 체크를 풀고 보내 주세요.`
        )
    }
  }

// 교사의 말을 받아 줄 세우고, 고치고, 다시 하게 한다
const fs = require('node:fs')
const {claude} = require('../ais.cjs')
const {WorkError, hash, now, SOURCES} = require('../document.cjs')
const {MAIN, PICTURES, PHOTO, hidable} = require('./common.cjs')
const {isExam} = require('./exam.cjs')
const {confirmedTitle, firstTitle, settled, picks, planOnly, GO_ON, redone, prompted} = require('./messages.cjs')

const said = p => ({...p, text: p.shown || p.text, was: p.text})

module.exports = Base =>
  class extends Base {
    // 이 일이 끝나면 저절로 나갈 말이 있는지
    _waiting(work) {
      return Boolean(work.queued?.length && !work.queued[0].held && !work.paused)
    }
    // 줄 맨 앞의 말을 전한다. 메인 대화의 끝난 뒤에 전할 말은 시킨 일이 모두 끝나 결과를 받은 뒤에 전하고, 바로 전하려던
    // 말(soon, why)은 메인의 답만 끝나면 전한다.
    // asked: 교사가 지금 보내라고 했으면 멈추거나 끝내지 못한 일이어도, 시킨 일을 기다리는 메인 대화여도 전한다
    _next(w, asked = false) {
      if (w?.id === MAIN && !w.queued?.length) return this._carry(w)
      const list = w?.queued || []
      const at = w?.id === MAIN && this.running.size && !asked ? list.findIndex(q => q.soon || q.why) : 0
      const next = list[at]
      const rest = list.filter((_, n) => n !== at)
      // 멈춘 일을 다른 AI로 넘길 수 있는지 보는 중이다
      if (next !== undefined && w.id === MAIN && this.passing) return void this.passing.then(() => this._next(w, asked))
      if (
        next === undefined ||
        list[0].held ||
        w.paused ||
        (w.state !== 'done' && !asked) ||
        this.closing ||
        this.relisting ||
        this.running.has(w.id) ||
        this.cutting.has(w.id)
      )
        return
      // 살펴본 뒤 자료나 문서가 바뀌었으면 받지 않는다. 그 말은 줄 맨 앞에 남기고 뒤의 말도 전하지 않는다. 교사가 입력
      // 칸에 다시 놓아 보내거나 뺀다.
      const hold = error => {
        w.queued = [
          {
            text,
            spot,
            files,
            letters,
            hide,
            free,
            ignored,
            ...(plan && {plan}),
            carry,
            called,
            told,
            held: error instanceof WorkError ? error.message : '전하지 못했습니다.'
          },
          ...rest
        ]
        this._record(w)
        this._arrived(w)
        this.emit('held', w)
      }
      const {
        text,
        spot = null,
        files = [],
        letters = [],
        carry,
        hide,
        free,
        ignored,
        called,
        checked,
        view,
        ai,
        sums,
        plan,
        via,
        told
      } = typeof next === 'string' ? {text: next} : next
      try {
        if (w.protect && !via) {
          if (!checked) throw new WorkError('입력칸에 다시 넣어 확인한 뒤 보내 주세요.')
          this.absorb(w)
          if (this._edited(w).length)
            throw new WorkError('그사이 고쳐 저장하신 문서가 있습니다. 문서와 함께 다시 확인해 주세요.')
          if (view !== undefined && w.id === MAIN && ai !== this.ai)
            throw new WorkError('살펴본 뒤에 쓰는 AI가 바뀌었습니다. 다시 확인해 주세요.')
        }
        if (sums && files.some((file, k) => fs.existsSync(file) && hash(file) !== sums[k]))
          throw new WorkError('줄 세운 뒤에 자료가 바뀌었습니다. 다시 넣어 주세요.')
        w.queued = rest
        this.say(w.id, text, spot, files, {
          letters,
          carry,
          hide,
          free,
          ignored,
          called,
          checked,
          view,
          plan,
          via
        }).catch(console.error)
      } catch (error) {
        hold(error)
      }
    }
    // again: 앱이 끊긴 일을 이으려고 대신 한 말이면 참
    // passed: 앞의 AI가 도중에 멈춘 일을 다른 AI에게 넘기며 앱이 한 말이면, 화면에 그 말 대신 보일 글
    // checked: 글만 보낸 말이라 확인 창 없이 가려서 보내도 된다. 확인 창에서 보았으면 view는 그때의 가린 모습이고, 보낼
    // 때(_send) 그만큼 가려졌는지 견준다
    // timed: 예약한 일이 앞 회차에 이어 하는 말. lack: 붙인 자료 가운데 넣지 못한 것과 까닭. 답 끝에 붙인다 unread:
    // 넣었지만 속의 그림을 살피지 못한 것도 그렇게 한다
    // auto: 앱이 교사 대신 여는 차례면 {auto: 화면에 보일 까닭, round: 교사의 말 뒤로 이어 간 횟수}(_onward)
    // soon: 일하는 중이면 끝나기를 기다리지 않고 하는 일에 끼워 넣는다(_cutIn). 아니면 일이 끝난 뒤에 전한다
    // redo: 고쳐서 다시 보내는 앞의 말(그 말의 at). 그 말과 뒤에 나눈 말을 지우고 그 자리부터 다시 한다. 만든 문서와 넣은
    // 자료는 남는다
    // letters: 글자만 보내기로 한 사진. 새로 넣은 것은 경로로, 앞말에 넣은 것은 자료의 이름으로 적는다. carry: 덜 가려져
    // 멈췄던 말을 다시 보낼 때 함께 가는 그 말의 자료 이름
    say(
      id,
      text,
      spot = null,
      files = [],
      {
        via = false,
        ai = this.using(),
        hide = [],
        free = [],
        ignored = [],
        seen = null,
        checked = false,
        view = seen?.view,
        again = false,
        redo = null,
        plan = false,
        letters = [],
        carry = [],
        timed = false,
        lack = '',
        unread,
        soon = false,
        passed = '',
        called = [],
        auto = null
      } = {}
    ) {
      const work = this.get(id)
      if (work.remote)
        throw new WorkError('원격 에이전트와 하는 일입니다. 왼쪽 메뉴의 그 에이전트 대화에서 말해 주세요.')
      if (again) plan = planOnly(work) // 이어서 하는 말은 앞의 말이 하던 대로 한다
      if (id === MAIN && !via && !again) this.dawn(true)
      try {
        if (redo && (spot || !work.messages.some(m => redone(m, redo))))
          throw new WorkError(
            spot ? '선택한 곳을 풀고 다시 보내 주세요.' : '고칠 말을 찾지 못했습니다. 새 말로 보내 주세요.'
          )
        if (this.closing || this.relisting)
          throw new WorkError(
            this.closing ? '앱을 끝내는 중입니다.' : '학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 보내 주세요.'
          )
        if (spot && id === MAIN && work.protect)
          throw new WorkError(
            '보호를 켠 아테나와의 대화에서는 문서를 고치지 않습니다. 답 아래 "여기까지 복사해 새 일 열기"를 누르면 문서를 들고 새 일로 이어집니다.'
          )
        this._here(called)
        if (!this.running.has(id) && this._held(work))
          throw new WorkError(
            `"${this._held(work).name}" 문서에 확인을 기다리는 바꿀 내용이 있습니다. 먼저 적용하거나 버려 주세요.`
          )
        if (spot && this._doc(work, spot.document).versions.at(-1).localRoster)
          throw new WorkError('명단을 채운 문서는 AI에게 보내지 않습니다. 선택한 곳을 직접 고쳐 주세요.')
        // 고친 말은 줄 세우지 않는다. 부르는 쪽이 먼저 멈춘다(halt)
        if (redo && this.running.has(id)) throw new WorkError('하는 일이 아직 멈추지 않았습니다. 다시 보내 주세요.')
        // 일하는 중에 한 말은 줄 세워 두었다가 지금 일이 끝나면 차례로 전한다. 멈추거나 끝내지 못하면 남겨 두고 다음에
        // 끝났을 때 전한다.
        // 줄을 멈춰 두었으면 일이 끝난 뒤에 한 말도 줄 끝에 선다. 멈춘 말보다 먼저 가지 않게 한다.
        // 앞서 끼워 넣으려던 말을 아직 가리는 중이면 그 말 뒤에 선다. 멈춘 일은 줄을 전하지 않으므로 기다리지 않는다.
        const holding =
          !again &&
          !redo &&
          !this.running.has(id) &&
          ((work.paused && work.queued?.length > 0) || (this.cutting.has(id) && work.state === 'done'))
        if (this.running.has(id) || holding) {
          // 메인 대화가 시킨 말은 줄 세우지 않는다. 가린 이름과 결과 보고가 그 자리에서 이어져야 한다
          if (via) throw new WorkError('지금 하는 일이 끝나면 말해 주세요.')
          // 확인 창에서 본 글은 줄 세웠다가 그대로일 때만 전한다(_next). 자료나 고친 문서의 초안은 지금 하는 일의 이름표와
          // 부딪혀 줄 세우지 않는다
          if (work.protect && !seen && !checked) throw new WorkError('보낼 내용을 다시 확인해 주세요.')
          if (seen)
            throw new WorkError(
              holding && work.paused
                ? '멈춰 둔 말이 있습니다. 다시 전하기를 누르거나 줄을 비운 뒤에 보내 주세요. 쓰신 글은 입력칸에 남겨 두었습니다.'
                : '자료를 넣은 말은 지금 하는 일이 끝난 뒤에 보내 주세요. 쓰신 글은 입력칸에 남겨 두었습니다.'
            )
          // 자료는 교사가 확인 창에서 본 것(seen)과, 짚은 자리는 그때의 판과 함께 둔다. 전할 때 그대로가 아니면 보내지 않고
          // 남겨 알린다.
          if (spot && this._doc(work, spot.document).versions.at(-1).n !== spot.version)
            throw new WorkError('문서가 그사이 바뀌었습니다. 다시 선택해 주세요.')
          if (spot && picks(spot).length > 20) throw new WorkError('한 번에 스무 곳까지 선택할 수 있습니다.')
          this._readable(files, work.protect)
          // 확인 창이 없는 일(보호를 끈 일)의 자료도 줄 세운 때의 내용을 적어 두고, 확인한 AI가 무엇이었는지도 함께 둔다
          if (!work.queued?.length) delete work.paused // 줄이 비었다가 새로 서면 멈춤은 풀린다
          work.queued = [
            ...(work.queued || []),
            checked ||
            spot ||
            files.length ||
            carry.length ||
            hide.length ||
            free.length ||
            ignored.length ||
            plan ||
            called.length ||
            soon
              ? {
                  text,
                  spot,
                  files,
                  ...(letters.length && {letters}),
                  ...(carry.length && {carry}),
                  hide,
                  free,
                  ignored,
                  ...(plan && {plan}),
                  called,
                  ai: this.ai,
                  sums: files.map(file => hash(file)),
                  ...(checked && {checked, view}),
                  ...(soon &&
                    (this.running.has(id) || this.cutting.has(id)) &&
                    prompted({spot, files, hide, free, ignored, called, view, plan}, work))
                }
              : text
          ]
          this.save(work, work.updated)
          this._took(files)
          this._cutIn(id)
          return Promise.resolve(work)
        }
        if (spot && this._doc(work, spot.document).versions.at(-1).n !== spot.version)
          throw new WorkError('문서가 그사이 바뀌었습니다. 다시 선택해 주세요.')
        if (spot && picks(spot).length > 20) throw new WorkError('한 번에 스무 곳까지 선택할 수 있습니다.')
        this._readable(files, work.protect)
      } catch (error) {
        if (seen) this._discard(seen)
        throw error
      } // 받지 않은 말의 확인 창 이름표에는 실제 이름이 있으니 남기지 않는다
      try {
        for (const word of hide) hidable(word)
      } catch (error) {
        if (seen) this._discard(seen)
        throw error
      }
      const taken = this._accept(work, files, seen, letters)
      const enter = () => {
        this._choose(work, {hide, free, ignored})
        if (this._lent(called).length) work.borrowed = [...new Set([...(work.borrowed || []), ...this._lent(called)])]
        if (id === MAIN) this._turnTo(work, ai)
        if (!via && !again) delete work.waits
        if (!via && !again && !timed) delete work.bare // 교사가 직접 이어 말하면 여느 일과 같다
        work.messages.push({
          who: 'teacher',
          text,
          via,
          files: [
            ...this._bring(
              work,
              carry.filter(name => work.photos?.[name]),
              taken,
              letters
            ),
            ...taken
          ],
          ...settled(called, files, taken),
          spot: spot && {...said(spot), more: spot.more?.map(said)},
          at: now(),
          ...(timed && {timed}),
          ...(lack && {lack}),
          ...(unread && {unread}),
          ...(plan && {plan}),
          ...auto,
          ...(passed && {passed}),
          ...(work.protect && (view !== undefined ? {view} : checked && {plain: true}))
        })
        if (redo) this._cutFrom(work, redo, letters)
        this._textOnly(work, taken)
        this.save(work)
      }
      // 확인 창을 거친 말은 가명을 확정한 뒤에 대화에 적는다(_turn). 그 전에 실패하거나 꺼지면 일은 받기 전 그대로고, 쓴
      // 글과 가릴 말은 입력 칸에 남는다.
      if (!work.pendingReview) enter()
      return this._go(work, text, spot, enter)
    }
    // 교사가 가리거나 풀기로 한 말을 일에 적는다.
    _choose(work, {hide = [], free = [], ignored = []}) {
      // 지난 대화에 있던 말일 수 있어 대화를 새로 잇는다
      for (const word of hide) if (!work.hide?.includes(word)) this._hide(work, word)
      if (free.length) work.free = [...new Set([...(work.free || []), ...free])]
      if (ignored.length) work.ignored = [...new Set([...(work.ignored || []), ...ignored])]
    }
    // 멈춘 일을 잇기 전에, 그새 한글에서 고친 문서를 살펴본 대로(approve) 확정한다. 새 말이 없어 say를 거치지 않는다.
    async confirmEdited(id, {seen, ...words}) {
      const work = this.get(id)
      if (!seen) return
      if (seen.scope !== id || this.running.has(id) || this.relisting) {
        this._discard(seen)
        throw new WorkError('살펴본 뒤에 이 일이 바뀌었습니다. 다시 확인해 주세요.')
      }
      try {
        this._choose(work, words)
        await this.guard.commit(id, seen.draft)
        for (const {version} of this._edited(work)) if (seen.edited.includes(version.file)) version.reviewed = true
        work.remask = true
        this.save(work, work.updated)
      } finally {
        this._clean(seen)
      }
    }
    // 앞의 말을 고쳐 보내기 전에 하는 일을 멈추고, 멈춘 것을 메인 대화에 알리기까지 기다린다. 고칠 말이 없으면 멈추지
    // 않는다.
    async halt(id, redo) {
      if (!this.get(id).messages.some(m => redone(m, redo)))
        throw new WorkError('고칠 말을 찾지 못했습니다. 새 말로 보내 주세요.')
      // 풀어 둔 말을 옛 명단으로 들고 있다
      if (this.relisting) throw new WorkError('학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 보내 주세요.')
      this.halting = (this.halting || 0) + 1 // 고친 말을 보내는 중이다(relist)
      try {
        while (this.running.has(id)) {
          const {over} = this.running.get(id)
          this.stop(id)
          await over
          await new Promise(resolve => setImmediate(resolve))
        }
      } finally {
        this.halting--
      }
    }
    // 고친 말(대화의 맨 끝에 있다) 앞에서, 고치기 전의 그 말부터 뒤에 나눈 말을 뺀다. 함께 넣었던 자료는 고친 말에
    // 옮긴다. 메인 대화가 시킨 일은 그대로 있으므로 그 줄은 남기고, 결과는 다시 알린다. 보호를 바꾼 것도 그대로라 그 줄을
    // 남긴다.
    // AI의 대화도 다음 말을 보내기 전에 그 앞으로 되돌린다(_rewind). 지금 대화에서 보낸 말이 아니면 새 대화로 잇는다.
    _cutFrom(work, at, letters) {
      const said = work.messages.findLast(m => m.who === 'teacher')
      const n = work.messages.findIndex(m => redone(m, at))
      const tail = work.messages.slice(n).filter(m => m !== said)
      const sent = tail.filter(m => m.who === 'teacher' && m.sent?.length)
      // 되돌린 말에 붙인 그림은 AI가 잊는다
      for (const p of Object.values(work.photos || {})) if (sent.length && p.n >= sent[0].sent[0]) delete p.shown
      if (work.rewind || sent.some(m => m.talk !== work.session || m.resent)) {
        delete work.rewind
        this._renew(work)
      } else if (sent.length)
        work.rewind = {
          session: work.session,
          turns: sent.reduce((sum, m) => sum + m.sent.length, 0),
          sent: sent[0].sent[0],
          recap: sent.some(m => m.recap),
          guide: sent.some(m => m.guide),
          brief: sent.some(m => m.brief),
          direction: sent.find(m => m.direction)?.direction
        }
      work.messages = [
        ...work.messages.slice(0, n),
        ...tail
          .filter(m => m.who === 'told' || m.who === 'work' || m.rewound || m.shield !== undefined)
          .map(m => (m.who === 'work' ? {...m, read: false} : m)),
        said
      ]
      if (!n && work.id !== MAIN && !confirmedTitle(work)) work.title = firstTitle(said.text)
      // 고치기 전의 말에 함께 보낸 결과(with, left)는 AI의 대화에서도 지워지므로 다시 보낸다
      for (const m of work.messages)
        if (m.who === 'work' && tail.some(t => t.who === 'teacher' && t.at === m.with)) m.read = false
      work.left = [...new Set([work.left, ...tail.map(m => m.left)].filter(Boolean))].join('\n\n') || undefined
      // 고치기 전의 말에서 띄운 묻는 상자도 거두고, 앞의 상자를 바꾼 것(before)이면 그 상자로 되돌린다. 막 누른 것은
      // 끝까지 한다
      const raised = tail.flatMap(m => m.raised || [])
      const left = list => (list?.length ? list : undefined)
      const kept = c => (!c || !raised.includes(c.id) || this.settling?.has(c.id) ? c : kept(c.before))
      work.changes = left(work.changes?.map(kept).filter(Boolean))
      work.rules = left(work.rules?.filter(rule => !raised.includes(rule)))
      // 고치기 전의 말에서 이어서 하기로 한 것과 뒤에서 돌리던 명령은 거둔다
      for (const m of tail) if (m.who === 'told') delete m.then
      if (this.still(work.id) || tail.some(m => m.stilled))
        work.messages.splice(-1, 0, {
          who: 'app',
          at: now(),
          text: '말을 고쳐 다시 보내셔서 뒤에서 돌던 명령을 껐습니다.'
        })
      this.back.delete(work.id)
      if (!work.protect) fs.rmSync(this._note(work, 'ended'), {force: true})
      said.files = [
        ...this._bring(
          work,
          tail.flatMap(m => (m.who === 'teacher' ? m.files || [] : [])),
          said.files,
          letters
        ),
        ...said.files
      ]
    }
    // 글자만으로 새로 넣은 사진(taken)을 앞에서 그림째 보냈으면 앞의 것도 글자만으로 바꾼다. 새 대화로 이을 때 앞의
    // 사본이 다시 나가지 않게 한다.
    _textOnly(work, taken) {
      const mark = name => {
        try {
          return hash(this.folder(work, SOURCES, name))
        } catch {
          return null
        }
      }
      const only = new Set(taken.filter(name => work.photos?.[name]?.letters).map(mark))
      const same = only.size
        ? Object.keys(work.photos).filter(name => !work.photos[name].letters && only.has(mark(name)))
        : []
      this._bring(work, same, [], same)
    }
    // 앞말에 넣은 자료(names)를 이번 말로 옮긴다. 글자만으로 고른 사진은 그림을 거두고, 같은 사진을 새로 넣었으면(taken)
    // 앞의 것은 치운다. 옮긴 이름을 돌려준다.
    _bring(work, names, taken, letters) {
      const mark = name => hash(this.folder(work, SOURCES, name))
      const anew = new Set(taken.filter(name => PHOTO.test(name)).map(mark))
      return names.filter(name => {
        if (!work.photos?.[name] || !fs.existsSync(this.folder(work, SOURCES, name))) return true
        const twice = anew.has(mark(name))
        if (!twice && !(work.protect && letters.includes(name))) return true
        if (work.pictures?.[name]) fs.rmSync(this.folder(work, PICTURES, work.pictures[name]), {force: true})
        delete work.desk.sources[name] // 읽은 글에 붙인 말(_aboutPhoto)도 달라져 다시 놓는다
        if (!twice) {
          work.photos[name] = {letters: true}
          return true
        }
        fs.rmSync(this.folder(work, SOURCES, name), {force: true})
        delete work.photos[name]
        delete work.dated?.[name]
        return false
      })
    }
    // 헤르메스의 /undo로 AI의 대화를 되돌린다. 지웠다고 알려 온 말이 고친 그 말이 아니면 믿지 않고, 남은 대화를 요약해 새
    // 대화로 잇는다.
    async _rewind(work, line) {
      const {session, turns, sent, recap, guide, brief, direction} = work.rewind
      const plain = text => String(text).replace(/\s+/g, ' ').trim()
      delete work.rewind
      if (session !== work.session) return line
      let told = ''
      try {
        const {text, pictures} = JSON.parse(fs.readFileSync(this.folder(work, '보낸 것', `${sent}.json`), 'utf8'))
        const undone = plain((await this._order(line, `/undo ${turns}`, work.protect)).text)
        // 그림을 붙인 말은 뒤에 이름표가 이어진다
        told = pictures ? undone.includes(plain(text)) : undone.endsWith(plain(text))
      } catch (error) {
        console.error(error)
      }
      // 지난 대화의 요약이나 안내, 에이전트의 글, 지침을 함께 보냈던 말을 지웠으면 그것도 다시 보낸다
      if (told) {
        line.unsay(turns)
        if (recap) work.recap = true
        if (guide) delete work.guided
        if (brief) delete work.briefed
        if (direction) work.direction = direction
        this.save(work)
        return line
      }
      await line.close()
      this._drop(work)
      this.save(work)
      return this._connect(work)
    }
    // 엔진에 시키는 명령(/undo, /usage, /compress). AI에게 하는 말이 아니라서 답인지 가리는 값(spent)은 그대로 둔다. 다만
    // 되돌리거나 줄이면 헤르메스가 0부터 다시 센다. 제때 답이 없으면 그 대화를 닫아 다음 말이 새로 열게 한다.
    async _order(line, text, protect, limit = 20) {
      const spent = line.spent
      let timer
      try {
        return await Promise.race([
          line.say(text, {tools: null, protect}),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${text}: 답이 없습니다.`)), limit * 1000)
          })
        ])
      } catch (error) {
        line.close()
        throw error
      } finally {
        clearTimeout(timer)
        line.spent = /^\/(undo|compress)/.test(text) ? 0 : spent
      }
    }
    _go(work, text, spot, enter = () => {}) {
      return this._turn(
        work,
        async () => {
          if (work.id === MAIN && work.protect) return this._fresh(work, () => this._main(work, text))
          if (!spot) return this._general(work, text)
          // 세특은 짚어 고친 말도 교사의 패턴으로 배워야 해서, 도구를 쓰는 보통 대화에 어느 학생인지 붙여 보낸다.
          if (this._doc(work, spot.document).versions.at(-1).n !== spot.version)
            throw new WorkError('문서가 그사이 바뀌었습니다. 다시 선택해 주세요.')
          if (planOnly(work) || isExam(work, this._doc(work, spot.document))) {
            // 짚어 고치기는 앱이 바로 바꾸는 길이다. 계획만 세울 때는 도구가 막힌 보통 대화로 보내고, 시험지는 원고를 고쳐
            // 문항지와 정답 표시본을 함께 다시 짜게 한다
            work.messages.findLast(m => m.who === 'teacher').setuk = true
            return this._general(
              work,
              `("${spot.document}"에서 ${picks(spot)
                .map(p => `"${p.text}" (${p.spot})`)
                .join(', ')}을 선택하고 한 말)\n${text}`
            )
          }
          const rows = /\.xlsx$/i.test(spot.document) ? (await this._setuk(work, spot.document)).rows : []
          const line = ref => ref.match(/\d+$/)[0]
          const found = picks(spot).map(p => [
            p,
            rows.find(r => r.spot.split('!')[0] === p.spot.split('!')[0] && line(r.spot) === line(p.spot))
          ])
          if (!found.some(([, row]) => row)) return this._spot(work, text, spot)
          if (!found.every(([, row]) => row)) throw new WorkError('세특 칸과 다른 칸은 따로 선택해 주세요.')
          const front = `("${spot.document}"에서 ${found.map(([p, row]) => `${row ? `${row['학번']} ${row['이름']} 학생의 ` : ''}${p.spot.split('!')[1]} 칸`).join(', ')}을 선택하고 한 말)`
          // 도구로 고치는 일이라 끊기면 처음부터가 아니라 이어서 한다. 다른 AI가 이어받으면 어느 칸인지도 알려 준다(_halfway)
          Object.assign(
            work.messages.findLast(m => m.who === 'teacher'),
            {setuk: true, front}
          )
          return this._general(work, `${front}\n${text}`)
        },
        enter
      )
    }
    // 끝내지 못한 일을 다시 한다. AI가 일을 시작했으면 이어서 하고, 아니면 같은 말을 그대로 다시 보낸다.
    // to: 사용량이 찬 AI 대신 이을 AI. left: 도중에 멈춘 일이면 그 AI에게 할 말. 둘 다 handoff만 준다.
    retry(id, to, left) {
      const work = this.get(id)
      const fail = work.state === 'failed' && work.fail
      if (this.closing || this.running.has(id) || !fail?.again) throw new WorkError('다시 할 일이 없습니다.')
      if (this.relisting) throw new WorkError('학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 해 주세요.')
      if (this._held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
      // 메인 대화의 같은 말은 처음 받은 AI에게만 다시 보낸다. 맡긴 일은 그 일의 AI가 받는다(move)
      const asked = work.messages.findLast(m => m.who === 'teacher')
      const main = this.get(MAIN)
      const ai = to || (id !== MAIN && work.ai) || fail.ai || 'chatgpt'
      // 예약한 일이면 이어 한 말도 예약한 말이고, 넣지 못한 것은 그 답에 알린다
      const same = {
        via: asked.via,
        ai,
        timed: asked.timed,
        lack: asked.lack,
        unread: asked.unread,
        auto: asked.auto && {auto: asked.auto, round: asked.round}
      }
      if (to) this._turnTo(work, ai)
      if (fail.kind === 'long') this._renew(work) // 같은 대화로 또 보내면 또 넘친다
      let done
      if (fail.resume) {
        // 짚은 문서는 이미 고쳤다. 남은 것만 시킨다. 그새 그 문서를 되돌리거나 고쳤으면 지난 변경을 다시 퍼뜨리지 않는다.
        this.absorb(work)
        const {text, document: name, version} = fail.resume
        if (work.documents.find(d => d.name === name)?.versions.at(-1).n !== version) {
          const text = '그 뒤에 문서가 바뀌어 이어서 맞추지 않았습니다. 필요하면 다시 말해 주세요.'
          this._fail(work, 'other', text, false)
          this.save(work)
          throw new WorkError(text)
        }
        done = this.say(id, text, null, [], {...same, again: true})
        this.running.get(id).resume = fail.resume // 또 끝내지 못해도 남은 것만 다시 시킨다
      } else if (left) done = this.say(id, left.text, null, [], {...same, again: true, passed: left.passed})
      else if (fail.began) done = this.say(id, GO_ON, null, [], {...same, again: true})
      else {
        const told = work.messages.findLast(m => m.who === 'app' && m.fail)
        this._turnTo(work, ai)
        work.messages = [...work.messages.filter(m => m !== asked && m !== told), asked]
        done = this._go(
          work,
          asked.text,
          asked.spot && {...asked.spot, text: asked.spot.was, more: asked.spot.more?.map(p => ({...p, text: p.was}))}
        )
      }
      this.emit('count', 'retry')
      // 메인 대화에 알렸던 실패면 거두고, 다시 끝났을 때 알린다(_arrived).
      const old = main.messages.findLast(m => m.who === 'work' && m.work === id)
      const told =
        old?.fail?.at === fail.at &&
        main.messages.findLast(m => m.who === 'told' && m.work === id && !this._lined(work, m))
      // 그 실패 하나로 함께 알렸던 말은 모두 다시 연다. 하나라도 닫힌 채 두면 그 말 뒤에 이어서 하기로 한 것을 거두게
      // 된다(_due).
      if (told) {
        main.messages = main.messages.filter(m => m !== old)
        for (const m of main.messages)
          if (m === told || (m.who === 'told' && m.work === id && old.turns?.includes(m.turn) && !m.missed))
            m.open = true
        this.save(main)
      }
      return done
    }
    // 로그인을 새로 했다. 전 계정으로 열어 둔 대화를 닫고, 로그인이 풀려 멈춘 일을 이어서 한다.
    // resume: 멈춘 일을 이을지. 목록에서 고른 AI는 주소를 바꿔 다시 연결할 수 있어, 교사가 그 일의 "다시 연결하기"로
    // 연결했을 때만 잇는다.
    // 잇지 않을 때는 멈춘 일에 다시 연결됐다고만 적어 둔다(joined). 그 일은 멈춘 채 남고, 새 일은 막지 않는다.
    async rejoin(ai = 'chatgpt', resume = true) {
      // 다른 계정일 수 있으니 새 일은 고른 AI로 다시 해 본다
      if (this.away?.from === ai) {
        this.away = null
        this._keep()
        this.emit('ais')
      }
      if (!resume)
        for (const work of this._cut(ai)) {
          work.fail.joined = true
          this.save(work, work.updated)
        }
      const again = () => {
        if (resume)
          for (const work of this._cut(ai))
            if (work.id !== MAIN && (work.ai || 'chatgpt') !== ai) {
              work.fail.joined = true
              this.save(work, work.updated)
            } /* 그새 다른 AI로 바꾼 일은 교사가 누를 때 한다 */ else
              try {
                this.retry(work.id).catch(console.error)
              } catch (error) {
                console.error(error)
              }
      }
      const found = claude.find()
      const same = found === this.found
      this.found = found
      // 로그인은 Claude Code가 부를 때마다 읽는다. 앱을 켠 뒤에 설치했으면 엔진을 다시 켜야 찾는다
      if (ai === 'claude' && same) return again()
      // 앞의 로그인이 엔진을 끄는 중이면 그 뒤에 한다. 겹치면 새로 연 일을 끈다
      while (this.switching) await this.switching
      await this._switch(async () => {
        // 그사이 맡긴 일은 새 계정으로 열릴 때까지 기다린다
        for (const run of [...this.running.values()]) await Promise.race([run.over, run.parked])
        await this._putOut('AI를 다시 연결하느라')
      })
      if (this.closing) return
      again()
      this.prepare()
    }
  }

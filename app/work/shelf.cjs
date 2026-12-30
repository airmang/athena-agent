// 일을 지우고, 보관하고, 이름을 바꾼다
const fs = require('node:fs')
const path = require('node:path')
const {claude} = require('../ais.cjs')
const {WorkError, document} = require('../document.cjs')
const {settled} = require('../drawn.cjs')
const {TROD, SEEN, MAIN, GONE} = require('./common.cjs')
const {cut} = require('./messages.cjs')

// 앱 자료 폴더에서 일(works) 말고 앱이 만든 것. 새로 만들면 여기에 더한다.
const OURS = [
  '가리개',
  'AI.json',
  '프로젝트.json',
  '프로젝트 지침.json',
  '사본 폴더.json',
  '프로젝트 폴더.json',
  '사본 지문.txt',
  '학교 양식',
  '시간표.json',
  '교시 시각.json',
  '페이지.json',
  '페이지',
  '에이전트.json',
  '학사일정.json',
  '업무분장.txt',
  '업무분장 적은 일.txt',
  '맡은 일.json',
  '게이트웨이 기록.jsonl',
  '개발자 모드.json',
  '정해 둔 때.json',
  '학생 명단.json',
  '학교 AI.json',
  '꺼 둔 것',
  '지운 것',
  '견본',
  '확인한 것',
  '설정.json',
  '쓰던 글.json',
  '아바타',
  '목록 표시.json',
  '실행 승인.json',
  '실행 사본',
  '상자',
  '사용 기록.json',
  '파일.json',
  'shell',
  '브라우저',
  '스킬 찾기',
  '폴더 사본',
  '메모.json',
  '수업 메모.json',
  '깨진 파일'
]

module.exports = Base =>
  class extends Base {
    // 일을 지운다. 받은 자료, 만든 문서와 지난 판, 보낸 기록, 이름표, AI가 보던 사본을 이 PC에서 없앤다. 되돌릴 수 없다.
    // 메인 대화에 보였던 그 일의 결과도 함께 뺀다.
    async remove(ids) {
      const list = [...new Set(ids)].map(id => this.get(id))
      const main = this.get(MAIN)
      if (!list.length || list.includes(main)) throw new WorkError('아테나와의 대화는 지울 수 없습니다.')
      // 일을 지우면 이름표도 없어진다. 지침이 있으면 그 일이 알던 이름을 먼저 받아 둔다. 지침 파일이 깨졌어도 적힌 글자와
      // 견준다.
      const names = new Map()
      let told
      try {
        told = this._directionText()
        if (told !== '{}')
          for (const work of list)
            if (work.protect || work.tagged)
              names.set(
                work,
                (await this.guard.review(work.id)).pairs.map(p => p.real)
              )
      } catch (error) {
        console.error(error)
        if (error.torn)
          throw new WorkError(
            '이름표 파일이 깨진 일이라, 이 일에 나온 이름이 프로젝트 지침에도 있는지 확인할 수 없어 지우지 않았습니다. 프로젝트 지침을 비우고 이 일을 지운 뒤 지침을 다시 적어 주세요.'
          )
        throw new WorkError(
          '이 일에 나온 이름이 프로젝트 지침에도 있는지 확인하지 못해 지우지 않았습니다. 잠시 뒤 다시 해 주세요.'
        )
      }
      // 거두던 문서가 지운 일을 되살리지 않게 하고, 보호를 막 바꾼 일은 다시 준비하기를 기다린다
      for (const work of list) {
        await this.reaping.get(work.id)
        await this.seating.get(work.id)?.catch(() => {})
      }
      await settled()
      if (
        this.closing ||
        list.some(
          work =>
            this.running.has(work.id) ||
            this.folders.busy.has(work.id) ||
            this.cutting.has(work.id) ||
            this.seating.has(work.id)
        ) ||
        this.undoing
      )
        throw new WorkError('하는 중인 일은 끝나거나 멈춘 뒤에 지울 수 있습니다.')
      // 기다리는 사이 그 일에 새 말이 오지 않게, 목록에서 빼는 데까지는 한 번에 한다.
      // 폴더 이름부터 바꾼다. 문서가 한글에서 열려 있으면 여기서 멈추고 그 일은 그대로 둔다.
      const gone = []
      for (const work of list) {
        try {
          fs.renameSync(this.folder(work), path.join(this.root, GONE + work.id))
        } catch (error) {
          console.error(error)
          break
        }
        this.still(work.id)
        for (const item of work.queued || []) if (item.seen) this._discard(item.seen) // 줄 세운 말의 확인 창 이름표
        this.works.delete(work.id)
        gone.push(work)
      }
      if (gone.length) {
        this._shift()
        // 일을 지워도 프로젝트 이름과 지침은 남는다. 거기에 아직 들어 있는 가림말과 이름만 메인에 남긴다.
        const hidden = [...(main.projectHide || []), ...gone.flatMap(w => [...(w.hide || []), ...(names.get(w) || [])])]
        if (hidden.length) main.projectHide = this._projectWords([...this.projects(), told], [...new Set(hidden)])
        this._unsee(
          main,
          gone.map(work => work.id)
        )
        main.messages = main.messages.filter(m => !gone.some(work => work.id === m.work))
        // 하는 중인 다른 일이 있으면 새로 생긴 사진과 담당 기록은 누구의 것인지 아직 모른다. 다 끝난 뒤 다시 본다
        if (this.running.size) this._owe(main, {})
        this.save(main)
      }
      if (gone.some(work => work.hide?.length || names.get(work)?.length)) this.hermes.syncGuard()
      let left = false
      let kept = false
      for (const work of gone) {
        const line = this.lines.get(work.id)
        this.lines.delete(work.id)
        await line?.close()
        await this.rooms.get(work.id)?.close()
        this.rooms.delete(work.id)
        // 엔진에 남은 대화. 놓친 이름이 들어 있을 수 있다. 앞의 엔진이 아직 쥐고 있으면 다음에 켤 때 지운다
        for (const session of [...(work.past || []), work.session].filter(Boolean))
          if ((await this.hermes.dropSession(this.command, session)) !== 0) {
            if (this.running.size) kept = true
            this._owe(main, {sessions: [session]})
            this.save(main, main.updated)
          }
        try {
          if (work.protect || work.tagged) await this.guard.delete(work.id)
          this.folders.drop(work)
          fs.rmSync(path.join(this.root, '..', '브라우저', work.id), {
            recursive: true,
            force: true,
            maxRetries: 5,
            retryDelay: 200
          })
          for (const at of this.desks(work.id))
            if (fs.existsSync(at)) fs.renameSync(at, path.join(this.deskRoot, GONE + path.basename(at)))
          for (const place of [...this.desks(GONE + work.id), path.join(this.root, GONE + work.id)])
            fs.rmSync(place, {recursive: true, force: true, maxRetries: 5, retryDelay: 200})
        } catch (error) {
          console.error(error)
          left = true
        } // 남은 것은 다음에 켤 때 다시 지운다
      }
      if (
        gone.some(work => work.past?.length || work.session) &&
        (await this.hermes.dropReplies(this.command, this._began())) !== 0
      )
        kept = true
      if ((await this.sweepUp()) === false) kept = true
      if (gone.length < list.length)
        throw new WorkError(
          `${gone.length ? `${gone.length}개는 지웠습니다. ` : ''}"${list[gone.length].title}"의 문서가 다른 프로그램에서 열려 있어 지우지 못했습니다. 닫고 다시 해 주세요.`
        )
      if (left)
        throw new WorkError(
          '목록에서는 지웠지만 다른 프로그램에서 쓰고 있는 파일이 남았습니다. 그 프로그램을 닫고 아테나를 다시 켜면 마저 지웁니다.'
        )
      if (kept)
        throw new WorkError(
          '일은 지웠지만 이 PC에 남은 AI 대화 기록 일부를 지우지 못했습니다. 설정의 "모두 지우기"로 지울 수 있습니다.'
        )
      return gone.map(work => work.id)
    }
    // 메인의 AI가 이미 읽은 결과는 화면에서 빼도 AI의 대화에 남아 말할 때마다 다시 나간다. 메인을 새 대화로 잇고, 그
    // 결과를 함께 보낸 기록과 지난 대화를 지운다.
    _unsee(main, ids) {
      // 메인에 간 일의 글에는 늘 그 일의 번호가 함께 적혀 있다. 결과로 받았든, 찾아 읽었든, 보내다 실패했든 보낸 기록에서
      // 번호로 찾는다
      const kinds = ['보낸 것', TROD].map(kind => this.folder(main, kind)).filter(at => fs.existsSync(at))
      const met = new Set(
        kinds
          .flatMap(at =>
            fs.readdirSync(at).filter(name => {
              const text = fs.readFileSync(path.join(at, name), 'utf8')
              return ids.some(id => text.includes(id))
            })
          )
          .map(name => parseInt(name, 10))
      )
      // 지금 답하며 읽은 것은 답이 끝나야 보낸 기록에 적힌다. 아직은 대화의 도구 기록에만 있다
      const run = this.running.get(main.id)
      if (run?.trail?.n && this.lines.get(main.id)?.saw(row => ids.some(id => JSON.stringify(row).includes(id))))
        met.add(run.trail.n)
      if (!met.size) return
      let since = false
      const past = new Set() // 지금 대화보다 앞의 대화에서 보낸 것. 여기에만 있으면 지금 대화는 끊지 않는다
      // recap: 지난 대화를 요약해 함께 보낸 말
      for (const m of main.messages)
        if (m.who === 'teacher')
          for (const n of [].concat(m.sent ?? [])) {
            since ||= met.has(n)
            if (since && m.recap) met.add(n)
            if (m.talk && m.talk !== main.session) past.add(n)
          }
      if (run?.trail && met.has(run.trail.n)) run.trail.to = null // 아직 도는 말의 과정은 끝나며 적힌다
      for (const n of met) {
        for (const at of kinds) fs.rmSync(path.join(at, `${n}.json`), {force: true})
        fs.rmSync(this.folder(main, SEEN, String(n)), {recursive: true, force: true})
      }
      this._owe(main, {main: true})
      if ([...met].some(n => !past.has(n))) this._renew(main)
      else this.save(main, main.updated)
    }
    // 지우며 미룬 것을 메인 대화의 기록에 적는다. 앱이 꺼져도 다음에 켤 때 마저 한다.
    _owe(main, {sessions = [], books = [], main: past = false}) {
      const owed = main.owed || {sessions: [], books: [], main: false}
      main.owed = {sessions: [...owed.sessions, ...sessions], books: [...owed.books, ...books], main: owed.main || past}
    }
    // 미룬 것을 지운다. 켤 때와 하던 일이 다 끝났을 때 부른다. 그사이 새 일이 시작해도 그 일의 것은 건드리지 않는다.
    // 못 지운 대화는 다음에 켤 때(start) 한 번 더 해 본다. 이미 없는 대화도 못 지웠다고 답하므로 되풀이하지 않는다. 못
    // 지운 것이 있으면 거짓.
    async sweepUp(start = false) {
      const main = this.works.get(MAIN)
      const owed = main.owed
      if (!owed || (owed.again && !start) || this.sweeping || this.closing || this.running.size) return
      this.sweeping = true
      // 다 지울 때까지 적어 둔다. 지우는 사이 앱이 꺼지거나 오류가 나도 다음에 마저 한다
      const taken = {sessions: [...owed.sessions, ...(owed.main ? main.past || [] : [])], books: owed.books}
      const failed = []
      main.owed = {...owed, ...taken, main: false}
      if (owed.main) main.past = []
      try {
        for (const session of taken.sessions)
          if (
            (await this.hermes.dropSession(this.command, session).catch(error => {
              console.error(error)
              return 1
            })) !== 0
          )
            failed.push(session)
        for (const id of taken.books)
          try {
            await this.guard.delete(id)
          } catch (error) {
            console.error(error)
          }
        await this.hermes.dropReplies(this.command, this._began())
        const more = main.owed
        const again = failed.length && !owed.again // 지우는 사이 새로 미룬 것과, 한 번 더 해 볼 대화
        const left = {
          sessions: [...more.sessions.filter(s => !taken.sessions.includes(s)), ...(again ? failed : [])],
          books: more.books.filter(b => !taken.books.includes(b)),
          main: more.main
        }
        delete main.owed
        if (left.sessions.length || left.books.length || left.main) main.owed = {...left, ...(again && {again: true})}
        this.save(main, main.updated)
        return !failed.length
      } catch (error) {
        console.error(error)
        return false
      } finally {
        this.sweeping = false
      }
    }
    _began() {
      return Math.min(Date.now(), ...[...this.running.values()].map(run => run.since ?? 0))
    }
    // 줄 세워 둔 말을 뺀다.
    // 뺐으면 참. 그새 전해져 줄에 없으면 거짓이라 화면이 입력 칸에 되살리지 않는다.
    // 그새 앞의 말이 전해져 차례가 당겨졌을 수 있다
    unqueue(id, n, text) {
      const work = this.get(id)
      const list = work.queued || []
      const said = item => item?.text ?? item
      const at = said(list[n]) === text ? n : list.findIndex(item => said(item) === text)
      if (at < 0) return false
      if (list[at]?.seen) this._discard(list[at].seen)
      work.queued = list.filter((_, k) => k !== at)
      this.save(work, work.updated)
      this._arrived(work, list[at]?.told)
      setImmediate(() =>
        this.running.has(id) ? this._cutIn(id) : (list[at]?.held || !work.queued.length) && this._next(work)
      )
      return true
    }
    // 줄 세운 말을 잠시 붙잡아 둔다. 일이 끝나도 전하지 않고, 풀면 그때 차례로 전한다.
    holdQueue(id, on) {
      const work = this.get(id)
      if (on) work.paused = true
      else delete work.paused
      this.save(work, work.updated)
      if (!on)
        setImmediate(() => {
          this._next(work, true)
          this._cutIn(id)
        })
    }
    // 선생님이 일의 이름을 바꾼다.
    rename(id, title) {
      // 띄어 쓰지 않은 긴 이름
      const work = this.get(id)
      const given = String(title || '')
        .replace(/\s+/g, ' ')
        .trim()
      const short = cut(given, 60)
      const name = short === '…' ? given.slice(0, 60) : short
      if (id === MAIN || !name) throw new WorkError('이름을 적어 주세요.')
      Object.assign(work, {title: name, named: true})
      this.save(work, work.updated)
      return work
    }
    // AI 연결을 끊는다. ChatGPT는 앱의 엔진에 둔 로그인을 빼고, Claude는 Claude Code가 맡은 로그인이라 Claude Code에서
    // 로그아웃한다.
    async disconnect(ai) {
      if (!this.known(ai)) throw new WorkError('없는 AI입니다.')
      if (this.running.size || this.switching) throw new WorkError('지금 하는 일이 끝나면 끊어 주세요.')
      if (process.env.SCHOOL_ENGINE_HOME)
        throw new WorkError('개발용으로 따로 정한 폴더를 쓰는 중이라 끊지 않았습니다.')
      let done
      await this._switch(async () => {
        // 그사이 맡긴 일은 끊긴 뒤에 시작해 로그인이 없다고 알린다
        // 미리 열던 대화가 끊은 뒤에 다시 붙지 않게 다 열린 뒤 닫는다
        await Promise.allSettled([this.spare?.ready, this.warm.get(MAIN)?.ready])
        await this._putOut('AI 연결을 끊느라', async () => {
          // 켜져 있던 엔진이 전 로그인을 들고 있지 않게 한다
          done =
            ai === 'claude'
              ? await claude.logout()
              : ai === 'chatgpt'
                ? await this.hermes.disconnect(this.command)
                : await this.hermes.unjoin(this.command, ai)
          // 다시 연결해도 교사가 새로 고르기 전에는 넘기지 않는다
          if (done) {
            if (this.backup === ai) this.backup = ''
            this.away = null
            this._keep()
          }
          // 메인 대화는 늘 지금 고른 AI가 받는다
          if (done && this.picks[ai]) {
            delete this.picks[ai]
            if (this.ai === ai) {
              this.ai = 'chatgpt'
              this._turnTo(this.get(MAIN))
            }
            this._keep()
          }
        })
      }).finally(() => this.awake())
      if (!done) throw new WorkError('연결을 끊지 못했습니다. 조금 뒤 다시 해 주세요.')
    }
    // 지운 스킬과 학교 양식, 공통 자료는 '지운 것' 폴더에 남는다. 몇 개 남았는지 세고, 교사가 비우면 아주 지운다.
    kept() {
      try {
        return fs.readdirSync(path.join(this.root, '..', '지운 것')).length
      } catch (error) {
        if (error.code === 'ENOENT') return 0
        console.error(error)
        throw new WorkError('휴지통 폴더를 읽지 못했습니다.')
      }
    }
    emptyKept() {
      // .curator_backups: 헤르메스가 스킬을 지울 때 따로 남기는 원문
      try {
        for (const place of [path.join(this.root, '..', '지운 것'), this.hermes.home('.curator_backups')])
          fs.rmSync(place, {recursive: true, force: true, maxRetries: 5, retryDelay: 200})
      } catch (error) {
        console.error(error)
        throw new WorkError(
          '다른 프로그램에서 열려 있는 파일이 있어 휴지통을 다 비우지 못했습니다. 닫고 다시 해 주세요.'
        )
      }
    }
    // 앱이 이 PC에 둔 것을 모두 지운다: 맡긴 일, 기억한 것, 학교 양식과 설정, 엔진의 대화와 로그인. 지우지 못한 자리를
    // 돌려준다.
    // 개발할 때 따로 정한 엔진 자리(SCHOOL_ENGINE_HOME)는 앱의 것이 아니라서 건드리지 않는다.
    // 옮길 파일 만들기, 가져오기, 모두 지우기는 한 번에 하나만 한다. 하나가 끝나거나 그만둘 때까지 다른 것은 받지 않는다.
    async alone(job) {
      if (this.moving) throw new WorkError('옮기거나 모두 지우는 중입니다. 끝난 뒤에 해 주세요.')
      this.moving = true
      try {
        return await job()
      } finally {
        this.moving = false
      }
    }
    // more: 앱이 일 밖에 둔 자리. 붙여 넣은 글과 그림, 견본이 넘긴 기록이 있는 임시 폴더다.
    async wipe(more = []) {
      if (process.env.SCHOOL_ENGINE_HOME)
        throw new WorkError('개발용으로 따로 정한 폴더를 쓰는 중이라 지우지 않았습니다.')
      await this.stopAll()
      document.rest()
      await this.hermes.stop(this.command)
      const data = path.join(this.root, '..')
      const left = []
      // 도중에 꺼지면 화면에 일이 남아 다시 누를 수 있게 일 폴더를 맨 끝에 지운다. 엔진 폴더의 대화와 키가 먼저다
      for (const place of [
        this.deskRoot,
        ...more,
        ...OURS.flatMap(name => [name, name + '.tmp']).map(name => path.join(data, name)),
        this.root
      ])
        try {
          fs.rmSync(place, {recursive: true, force: true, maxRetries: 10, retryDelay: 300})
        } catch (error) {
          console.error(error)
          left.push(place)
        }
      return left
    }
  }

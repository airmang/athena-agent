// 새 일을 만들고 자료를 받는다
const fs = require('node:fs')
const path = require('node:path')
const pdf = require('../pdf/read.cjs')
const {spread, named, parted, ZIP} = require('../intake.cjs')
const {foldersOf} = require('../folders.mjs')
const protection = require('../protect.cjs')
const {WorkError, same, hash, now, put, reason, SOURCES, RESULTS, VERSIONS} = require('../document.cjs')
const {MAIN, PHOTO, unmasked, placedAs, SHELF, newId} = require('./common.cjs')
const {firstTitle, settled} = require('./messages.cjs')

module.exports = Base =>
  class extends Base {
    // 어제 끈 메인은 켜고 시작한다. 메인에는 여러 일과 빠른 입력창의 말이 모여, 끈 것을 잊은 채 다른 학생 이야기를 하기
    // 쉽다. 일은 그대로 둔다.
    // 사용량을 기다리는 말이 있으면 시킨 대로 끈 채 하게 두고, 선생님이 새로 말할 때(said) 그 기다림을 거두고 켠다.
    // 모두 지우거나 다른 PC의 자료를 가져와 다시 켜는 동안에는 메인이 없다. 10분마다 도는 자리에서 던지면 오류 창이 뜬다.
    dawn(said = false) {
      const main = this.works.get(MAIN)
      if (
        !main ||
        this.running.has(MAIN) ||
        this.relisting ||
        !protection.forgotten(main) ||
        (main.fail?.until && !said)
      )
        return
      delete main.fail?.until
      this._shield(main, true, protection.AGAIN)
    }
    _create(work, more) {
      Object.assign(
        work,
        {
          project: '',
          link: 'acp',
          veiled: true,
          protect: true,
          desk: {files: {}, sources: {}},
          sent: 0,
          state: 'ready',
          status: '',
          messages: [],
          documents: [],
          created: now(),
          updated: now()
        },
        more
      )
      for (const name of [SOURCES, RESULTS, VERSIONS]) fs.mkdirSync(this.folder(work, name), {recursive: true})
      fs.mkdirSync(this.desk(work), {recursive: true})
      this.works.set(work.id, work)
      return work
    }
    // 받은 자료의 사본을 일의 폴더에 둔다. 같은 이름이 있으면 번호를 붙인다. sealed는 교사가 확인 창에서 본 내용의
    // 지문이다. 사본이 그와 다르면 받지 않는다.
    _take(work, files, sealed) {
      const taken = []
      const dated = {}
      try {
        for (const [n, file] of files.entries()) {
          const {name, ext} = parted(this._nameOf(file))
          let as = name + ext
          // 놓일 이름끼리 겹치지 않게 한다
          const clash = n => fs.readdirSync(this.folder(work, SOURCES)).some(f => same(placedAs(f), placedAs(n)))
          for (let n = 2; clash(as); n++) as = `${name} (${n})${ext}`
          taken.push(as)
          put(file, this.folder(work, SOURCES, as), true)
          if (sealed && hash(this.folder(work, SOURCES, as)) !== sealed[n])
            throw new WorkError('살펴본 뒤에 자료가 바뀌었습니다. 다시 확인해 주세요.')
          // 사본은 넣은 때가 고친 때로 남아, 숫자가 어긋날 때 알리려고 원본 파일의 것을 적어 둔다. 메인 대화가 넘긴
          // 자료는 이미 사본이라 메인이 적어 둔 것을 잇고, 없으면 모르는 채로 둔다
          const held = this._from(file)
          dated[as] = held ? held.dated?.[path.basename(file)] : fs.statSync(file).mtime.toISOString()
        }
      } catch (error) {
        // 남기면 다음 말에 딸려 나간다
        console.error(error)
        for (const name of taken) fs.rmSync(this.folder(work, SOURCES, name), {force: true})
        if (error instanceof WorkError) throw error
        throw new WorkError(reason(error, '자료를 읽지 못해 보내지 않았습니다. 열려 있으면 닫고 다시 넣어 주세요.'))
      }
      return Object.assign(taken, {dated})
    }
    // 이 파일이 다른 일의 자료 폴더에 있는 것이면 그 일. 메인 대화가 시킨 일에 넘긴 자료다
    _from(file) {
      return [...this.works.values()].find(w => path.dirname(file) === this.folder(w, SOURCES))
    }
    _nameOf(file) {
      return named(file, this.whence.get(file))
    }
    // 고른 파일과 폴더, 압축 파일을 넣을 파일로 펴고, 넣을 수 있는 것과 없는 것을 가른다. 화면은 folders로 폴더 하나를 한
    // 줄로 접어 보인다.
    async open({files: paths, protect = true, room}) {
      const got = await spread(paths, {protect, room})
      for (const file of got.files) if (got.from[file]) this.whence.set(file, got.from[file])
      for (const file of got.sealed) this.sealed.add(file)
      for (const [file, zip] of Object.entries(got.zips)) this.zips.set(file, zip)
      const out = this.sift({files: got.files, protect})
      return {
        ...out,
        why: [...got.why, out.why].filter(Boolean).join('\n'),
        folders: Object.fromEntries(
          out.files.filter(f => this.whence.has(f)).map(f => [f, this.whence.get(f).split('/')[0]])
        )
      }
    }
    // 일이 받았거나 받을 차례를 기다리는 자료. 압축 파일은 교사가 넣은 그 파일로 알린다. 오늘 화면의 새로 받은
    // 파일(files.cjs)에서 빠진다
    _took(files) {
      if (files.length) this.emit('took', [...new Set(files.map(file => this.zips.get(file) || file))])
    }
    // 살펴본 자료를 일에 받는다. 사본이 본 것과 같고 이 일의 이름표가 살필 때 그대로일 때만 받는다. 아니면 사본도
    // 이름표도 남기지 않는다.
    // letters: 교사가 글자만 보내기로 한 사진(files에 든 경로). 원본은 어느 길로도 AI에 보내지 않는다.
    _accept(work, files, seen, letters = []) {
      let taken
      try {
        taken = this._take(work, files, seen?.files)
      } catch (error) {
        if (seen) this._discard(seen)
        throw error
      }
      try {
        this._seen(work, seen, taken)
      } catch (error) {
        for (const name of taken) fs.rmSync(this.folder(work, SOURCES, name), {force: true})
        throw error
      }
      if (work.protect) {
        const what = taken.map(name => unmasked(this.folder(work, SOURCES, name)))
        // 원본 그대로 놓을 자료. 살필 때 정해진 대로 하고, 메인 대화가 넘긴 자료는 메인에서 정한 것을 잇는다
        const raw = taken.filter((name, n) =>
          seen
            ? seen.raw.includes(n)
            : what[n] === '형식' || this._from(files[n])?.raw?.includes(path.basename(files[n]))
        )
        // 확인 창 없이 온 자료라 아직 알리지 않았다
        if (raw.length && !seen && files.some(file => !this._from(file))) this._warn(work, '형식')
        if (raw.length || work.raw) work.raw = [...(work.raw || []).filter(name => !taken.includes(name)), ...raw]
        // 넣을 때 화면이 이미 알렸다. 쓸 때(_warn) 또 알리지 않는다
        if (what.some(Boolean) || raw.length)
          work.warned = [...new Set([...(work.warned || []), ...what.filter(Boolean), ...(raw.length ? ['형식'] : [])])]
      }
      for (const [n, name] of taken.entries())
        if (PHOTO.test(name))
          (work.photos ??= {})[name] = work.protect && letters.includes(files[n]) ? {letters: true} : {}
      work.dated = JSON.parse(JSON.stringify({...work.dated, ...taken.dated})) // 모르는 것(undefined)은 적지 않는다
      this._took(files)
      return [...taken]
    }
    // 넣지 못할 파일이 있으면 그 파일(bad)과 까닭을 함께 던진다. 함께 넣은 다른 파일까지 막지 않도록 화면이 그것만 뺀다.
    // 보호를 끈 일은 가릴 것이 없으므로 어떤 형식이든 그대로 받는다.
    _readable(files, protect = true, shelf = false) {
      const {bad, why} = this.sift({files, protect, shelf})
      if (bad.length) throw Object.assign(new WorkError(why), {bad})
    }
    // 고른 파일 가운데 넣을 수 있는 것(files)과 넣지 못하는 것(bad), 그 까닭.
    sift({files, protect = true, shelf = false}) {
      const bad = []
      const why = []
      const refuse = (test, say) => {
        const out = files.filter(test)
        if (!out.length) return
        bad.push(...out)
        why.push(`${out.map(f => path.basename(f)).join(', ')}: ${say}`)
        files = files.filter(f => !out.includes(f))
      }
      if (shelf) refuse(f => !PHOTO.test(f) && !SHELF.test(f), '아테나가 읽지 못하는 형식이라 넣지 않았습니다.')
      // 풀 수 있는 압축 파일은 펴서(open) 넣는다. 펴지 않고 온 것을 그대로 두면 가릴 수 있는 문서가 가려지지 않은 채
      // 나간다
      if (protect)
        refuse(
          f => ZIP.test(f) && !this.sealed.has(f) && !this._from(f)?.raw?.includes(path.basename(f)),
          '압축 파일은 넣지 않았습니다. 압축을 풀어 안에 든 파일을 넣어 주세요.'
        )
      // 다른 프로그램이 잠근 파일은 명단인지, 이름과 내용이 같은지 볼 수 없고 사본도 뜨지 못한다.
      const heads = new Map()
      refuse(f => {
        if (!fs.existsSync(f)) return false
        try {
          const fd = fs.openSync(f, 'r')
          const data = Buffer.alloc(5)
          try {
            fs.readSync(fd, data, 0, 5, 0)
          } finally {
            fs.closeSync(fd)
          }
          heads.set(f, data)
          return false
        } catch {
          return true
        }
      }, '읽지 못해 넣지 않았습니다. 열려 있으면 닫고 다시 넣어 주세요.')
      if (files.length) {
        // 명단 파일뿐 아니라 채운 판을 직접 첨부하거나 이름과 확장자를 바꿔 다시 넣어도 보내지 않는다. 큰 파일까지 다
        // 읽지 않게 크기가 같은 것만 지문을 견준다.
        const local = new Map()
        const size = f => fs.statSync(f, {throwIfNoEntry: false})?.size
        for (const work of this.works.values())
          for (const doc of work.documents) {
            for (const v of doc.versions)
              if (v.localRoster) local.set(v.hash, size(this.folder(work, VERSIONS, v.file)))
          }
        const roster = this.school.rosterMark()
        if (roster) local.set(roster, size(this.school.rosterFile()))
        const sizes = new Set(local.values())
        if (local.size)
          refuse(
            f => heads.has(f) && (sizes.has(size(f)) || sizes.has(undefined)) && local.has(hash(f)),
            '등록한 학생 명단과 그 명단으로 채운 문서는 AI에게 보낼 수 없습니다.'
          )
      }
      // 이름과 내용이 다른 PDF는 글로 바꾸는 길을 건너뛰어 원본째 나간다.
      if (shelf)
        refuse(
          f => heads.has(f) && pdf.isPdf(heads.get(f)) !== /\.pdf$/i.test(f),
          '파일 이름과 내용의 형식이 달라 넣지 않았습니다.'
        )
      const raw = protect ? files.flatMap(file => (unmasked(file) ? [{file, what: unmasked(file)}] : [])) : []
      return {files, bad, why: why.join('\n'), ...(raw.length && {raw})}
    }
    // via: 메인 대화가 전한 말이면 참
    // agent: 이 일을 맡을 에이전트의 자리(hermes.cjs의 roles). 정해 둔 AI가 있으면 그 AI로 한다
    start(
      text,
      files = [],
      {
        protect = true,
        via = false,
        agent = '',
        ai = this._aiFor(agent),
        hide = [],
        free = [],
        ignored = [],
        seen = null,
        checked = false,
        view = seen?.view,
        timed = '',
        bare = false,
        lack = '',
        skip = [],
        project = '',
        folders = [],
        without = [],
        plan = false,
        permission = '',
        letters = [],
        called = []
      } = {}
    ) {
      if (this.closing || this.relisting)
        throw new WorkError(
          this.closing ? '앱을 끝내는 중입니다.' : '학생 명단을 바꾸는 중입니다. 잠시 뒤에 다시 보내 주세요.'
        )
      if (agent && !this.hermes.roles().some(r => r.seat === agent))
        throw new WorkError('그새 지웠거나 끈 에이전트입니다. 다른 에이전트를 골라 주세요.')
      this._readable(files, protect)
      if (protect && folders.length)
        throw new WorkError(
          '보호를 켠 일은 원본을 만지지 않고 사본으로 일합니다. 작업 폴더는 보호를 끈 일에서 골라 주세요.'
        )
      const selected = this._selectedProject(project)
      folders = this.folders.fine(folders)
      if (!protect) this.folders.fine(foldersOf({folders, without}, this.bases[selected]))
      if (seen && seen.project !== selected) {
        this._discard(seen)
        throw new WorkError('살펴본 뒤에 프로젝트가 바뀌었습니다. 다시 확인해 주세요.')
      }
      try {
        this._here(called)
      } catch (error) {
        if (seen) this._discard(seen)
        throw error
      }
      if (selected && !via) this.addProject(selected)
      // 확인 창을 거친 일은 그 창이 빌려 간 자리일 때만 잇는다. 다른 확인 창이 빌려 간 자리는 건드리지 않는다.
      const spare =
        this.spare && protect && (seen ? seen.scope === this.spare.work.id : this.lent?.id !== this.spare.work.id)
          ? this.spare
          : null
      if (spare) this.spare = null
      if (spare) {
        this.warm.set(spare.work.id, spare)
        this._turnTo(spare.work, ai)
      }
      const work = this._create(spare?.work || {id: seen?.scope || newId(), session: null, ai}, {
        title: firstTitle(text),
        protect
      })
      // 메인 대화가 고른 것(via)은 교사가 고른 것처럼 굳히지 않는다
      if (selected)
        Object.assign(work, {project: selected}, via ? {aimed: true} : {projectChosen: true, shareable: false})
      if (agent) work.agent = agent
      // 뒤에 고른 모델을 바꿔도 이 일은 시작한 모델로 한다. 이 일에서 바꾸면(move) 그때부터 바뀐다
      work.model = this.modelOf(ai)
      if (hide.length) Object.assign(work, {hide, shareable: false})
      if (free.length) work.free = free
      if (ignored.length) work.ignored = ignored
      this._refolder(work, {folders, without})
      if (this._lent(called).length) work.borrowed = this._lent(called)
      if (skip.length) work.skip = skip // 이번 일에는 놓지 않기로 한 학교 양식과 공통 자료
      if (permission && !protect && !timed) this.setPermission({id: work.id, way: permission})
      // bare: 교사가 없는 사이 여는 일이라 학교 양식, 공통 자료, 시간표, 학사일정, 다른 일의 프로젝트 이름이 저절로
      // 따라가지 않는다
      if (timed) Object.assign(work, {timed, ...(bare && {bare})})
      try {
        const taken = this._accept(work, files, seen, letters)
        work.messages.push({
          who: 'teacher',
          text,
          via,
          files: taken,
          ...settled(called, files, taken),
          at: now(),
          ...(plan && {plan}),
          ...(timed && {timed: true}),
          ...(lack && {lack}),
          ...(protect && (view !== undefined ? {view} : checked && {plain: true}))
        })
        this.save(work)
      } catch (error) {
        // 받지 못한 일은 목록에도 폴더에도 남기지 않는다. 넣은 자료의 사본이 있다
        this.works.delete(work.id)
        if (seen) this._discard(seen)
        const scrap = () => {
          if (!this.works.has(work.id)) this._scrap(work)
        }
        // 여는 도중에 닫으면 함께 쓰는 연결까지 물린다
        if (spare) {
          this.warm.delete(work.id)
          spare.ready.then(scrap)
        } else scrap()
        throw error
      }
      if (hide.length) this.hermes.syncGuard()
      return {
        work,
        done: this._turn(
          work,
          () => this._general(work, text),
          () => {}
        )
      }
    }
  }

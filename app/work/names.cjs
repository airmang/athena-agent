// 이름을 가리고 되돌린다
const fs = require('node:fs')
const path = require('node:path')
const {realDay} = require('../school.cjs')
const pdf = require('../pdf/read.cjs')
const {paged} = require('../paged.cjs')
const {parted} = require('../intake.cjs')
const {WorkError, hash, now, document, SOURCES, RESULTS, DRAFTS, FORMS, SHARED} = require('../document.cjs')
const {wanted, pack} = require('../photos.cjs')
// MASKED: AI 폴더에서 말을 보낼 때마다 다시 읽고 가리는 파일이기도 하다
const {MASKED, isTool} = require('../results.cjs')
const {MAIN, PICTURES, PERSON, ORIGINAL, placedAs, SCANNED, EMPTY_PHOTO, hidable} = require('./common.cjs')
const {words, halted} = require('./messages.cjs')

module.exports = Base =>
  class extends Base {
    // AI가 누구인지 몰라 막힌 이름(change.cjs의 "가린 말"). 오류 글은 AI가 읽으므로 이름을 적지 않는다.
    // 등록한 명단의 이름과 교사가 가리라고 한 말은 풀지 않는다. 자료의 명단은 시인을 적은 표일 수도 있어 상자에서
    // 알리기만 한다(met).
    async veiled(work, names) {
      if (!work.protect) throw new WorkError('개인정보 보호를 끈 일이라 이름을 가리지 않는다.')
      if (work.id === MAIN)
        throw new WorkError(
          '메인 대화에서는 이름을 풀지 않는다. 표시를 그대로 적어 일에 시키면, 그 일에서 누구인지 알아야 할 때 교사에게 묻는다.'
        )
      const marks = [
        ...new Set(
          [].concat(names ?? []).map(m =>
            String(m)
              .trim()
              .replace(/^\[(\D+)이름(\d+)\]$/, '[$1$2]')
          )
        )
      ]
      const {pairs} = await this.guard.review(work.id)
      const found = marks.map(mark => pairs.find(p => p.fake === mark && PERSON.includes(p.kind)))
      const bare = text => text.replace(/\s/g, '')
      if (!marks.length || found.includes(undefined))
        throw new WorkError(
          '이 일에서 가린 이름의 표시([학생1], [교사1] 꼴)만 names에 준다. 연락처, 학번, 주소 같은 표시는 풀지 못한다.'
        )
      const reals = found.map(p => p.real)
      const {listed} = this.school.rosterMark()
        ? await document({do: 'roster', roster: this.school.rosterFile(), books: []})
        : {listed: []}
      const kept = new Set([...listed, ...this._known(work).hide].map(bare))
      if (reals.some(real => kept.has(bare(real))))
        throw new WorkError(
          '등록한 학생 명단에 있거나 교사가 가리라고 한 이름이 들어 있어 풀지 못한다. 교사에게 그렇게 알리고, 표시 그대로 할 수 있는 데까지 한다.'
        )
      if (reals.every(real => work.free?.includes(real)))
        throw new WorkError('이미 풀었다. app_read의 "가린 말"에서 누구인지 본다.')
      const met = new Set()
      const folder = this.folder(work, SOURCES)
      for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : [])
        if (/\.(xlsx?|cell|csv|hwpx?)$/i.test(name))
          for (const p of (await document({do: 'roster', path: path.join(folder, name)}).catch(() => ({}))).people ||
            [])
            met.add(bare(p.name))
      return {marks, reals, met: reals.filter(real => met.has(bare(real)))}
    }
    async unveiled(work) {
      return work.protect && work.free?.length
        ? (await this.guard.review(work.id)).pairs.filter(p => work.free.includes(p.real))
        : []
    }
    // 이번 말에서 이름을 묻고 멈췄는지. 앞의 말에서 띄운 상자를 두고 다른 것을 시켰으면 아니다
    _naming(work) {
      const raised = work.messages.findLast(m => m.who === 'teacher')?.raised
      return Boolean(work.changes?.some(c => c.what === '가린 말' && raised?.includes(c.id)))
    }
    // 교사가 상자에서 눌렀다. 이미 쓴 표시는 그대로 되돌아오고(privacy.Book), 놓은 사본과 대화는 이름이 보이게 새로
    // 만들어 하던 일을 잇는다.
    async unveil(work, marks, reals) {
      if (this.running.has(work.id)) throw new WorkError('지금 하는 일이 끝난 뒤에 눌러 주세요.')
      this.absorb(work) // 막 저장한 것도 본다
      // 풀어 놓고 이어서 하지 못하면 상자만 사라진다
      if (this._held(work)) throw new WorkError('확인을 기다리는 문서를 먼저 적용하거나 버린 뒤에 눌러 주세요.')
      if (this._edited(work).length)
        throw new WorkError(
          '고쳐 저장하신 문서가 있습니다. 그 일의 입력칸에서 할 말을 보내 문서를 확인한 뒤에 눌러 주세요.'
        )
      await this.guard.extra(work.id, 'free', {marks})
      work.free = [...new Set([...(work.free || []), ...reals])]
      work.reopen = true
      this._renew(work)
      this.say(
        work.id,
        `이 이름은 이 일에서 가리지 않아도 됩니다: ${reals.join(', ')}. 하던 일을 이어서 해 주세요.`,
        null,
        [],
        {again: true, checked: true}
      ).catch(console.error)
    }
    // 넣은 워드는 글(.md)로 놓지만, "이 양식 그대로 채워 줘"는 원본이 있어야 된다. 글과 같은 이름표로 가린 원본의 사본을
    // 옆에 놓는다. 원본을 가리지 못하면 글만 간다.
    async _words(work, known) {
      const placed = []
      for (const name of Object.keys(work.desk.sources).filter(
        key =>
          /\.docx$/i.test(key) && !work.desk.sources[key + ORIGINAL] && fs.existsSync(this.folder(work, SOURCES, key))
      )) {
        const file = {path: this.folder(work, SOURCES, name), name, folder: this.desk(work, SOURCES)}
        // 보호를 끈 일에는 원본을 이미 놓았다. 같은 자리에 다시 놓으며 보낸 내용에 남긴다
        if (!work.protect) fs.rmSync(path.join(file.folder, name), {force: true})
        const out = await (
          work.protect
            ? this.guard.mask(work.id, {...known, files: [file]})
            : document({do: 'plain', texts: {}, files: [file]}, this.running.get(work.id))
        ).catch(error => {
          if (this.running.get(work.id)?.stopped) throw error
          console.error(error)
        })
        if (!out) continue
        work.desk.sources[name + ORIGINAL] = out.files[0].name
        if (out.added?.length) work.remask = true // 머리말이나 메모에서 이름을 더 배웠다
        placed.push({...out.files[0], at: SOURCES})
      }
      return placed
    }
    // PDF와 사진, 워드는 글로, hwp는 hwpx로 바꿔서 놓는다. 바꾼 것은 보내고 나면 지운다. 읽지 못한 것은 다음 말에 딸려
    // 가지 않게 뺀다.
    // 바로 읽지 못하는 자료(PDF, 그림, hwp, docx)를 읽을 수 있는 것으로 바꿔 folder에 둔다. 원본은 건드리지 않는다.
    async _plain(from, folder, run = null, say = () => {}) {
      const name = path.basename(from)
      const file = path.join(folder, placedAs(name))
      fs.mkdirSync(folder, {recursive: true})
      try {
        if (/\.(xls|cell|xlsm|xlt[xm]|pptm|pps[xm]|pot[xm])$/i.test(name)) {
          say('문서를 여는 중')
          await document({do: 'modern', path: from, target: file}, run)
        } else if (/\.hwp$/i.test(name)) {
          say('한글 문서를 여는 중')
          await document({do: 'hwpx', path: from, target: file}, run)
        } else if (/\.(doc[xm]|dot[xm])$/i.test(name)) {
          say('워드 문서를 읽는 중')
          await document({do: 'docx', path: from, target: file}, run)
        } else {
          const read = () => this._letters(from, run, say)
          fs.writeFileSync(file, /\.pdf$/i.test(name) ? await this._once(from, run, read) : await read())
        }
        if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
      } catch (error) {
        if (run?.stopped) throw error // 멈춘 것은 읽지 못한 것이 아니다
        throw error instanceof WorkError
          ? Object.assign(new WorkError(`${name}: ${error.message} 이 파일은 넣지 않았습니다.`), {
              lost: error.lost,
              broken: error.broken
            })
          : error
      }
      return file
    }
    // PDF와 사진의 글
    async _letters(from, run, say) {
      const isPdf = /\.pdf$/i.test(from)
      if (isPdf) say('PDF를 읽는 중')
      let {text, pages = [], scan} = isPdf ? await pdf.read(from, run) : {scan: null}
      if (run?.stopped) throw new WorkError('일을 멈췄습니다.')
      if (!scan || scan.length) {
        say('그림 속 글자를 읽는 중')
        const seen = isPdf
          ? (await document({do: 'scan', path: from, pages: scan}, run)).pages
          : Object.fromEntries((await this._readPhoto(from, run)).map(({text}, n) => [n + 1, text]))
        const had = Object.fromEntries(pages.map(p => [p.n, p.text]))
        // 글자가 조금 든 쪽은 그림에서 훨씬 많이 읽었을 때만 그쪽을 쓴다.
        const all = [...new Set([...Object.keys(had), ...Object.keys(seen)])]
          .sort((a, b) => a - b)
          .map(n => [n, (seen[n] || '').length > (had[n] || '').length * 2 ? seen[n] : had[n] || ''])
        const blank = !all.some(([, t]) => t.trim()) // 글자가 없는 사진은 문서에 넣을 수 있어 받는다
        if (blank && isPdf) throw Object.assign(new WorkError('읽을 수 있는 글자를 찾지 못했습니다.'), {broken: true})
        text =
          SCANNED +
          (blank
            ? EMPTY_PHOTO
            : all
                .map(
                  ([n, t]) =>
                    (isPdf || all.length > 1 ? `## ${n}쪽\n\n` : '') +
                    (t || '(이 쪽은 글자가 없거나 읽지 못했다. 원본을 확인해야 한다.)')
                )
                .join('\n\n'))
      } else text = paged(text, pages)
      return text
    }
    // 읽는 데 오래 걸리는 PDF와 사진은 내용마다 한 번만 읽는다. 넣을 때 읽은 것을 확인하고 보낼 때 다시 쓴다. 실명이
    // 들었으므로 메모리에만 둔다. 일이 읽는 것(run)은 멈출 수 있어야 하므로 확인 창끼리만 읽는 중인 것을 함께 기다린다.
    async _once(file, run, read) {
      const key = hash(file)
      const all = (this.readings ??= new Map())
      const busy = (this.reading ??= new Map())
      // 그쪽이 읽지 못했으면 기다리던 하나가 다시 읽는다
      while (!run && !all.has(key) && busy.has(key)) await busy.get(key).catch(() => {})
      if (!all.has(key)) {
        const reading = read()
        if (!run) busy.set(key, reading)
        try {
          all.set(key, await reading)
        } finally {
          if (busy.get(key) === reading) busy.delete(key)
        }
      }
      const found = all.get(key)
      all.delete(key) // 가장 오래 쓰지 않은 것부터 버린다
      all.set(key, found)
      if (all.size > 20) all.delete(all.keys().next().value)
      return found
    }
    // 가리지 못하는 자료도 이름은 가려서 놓는다. 이름만 같은 빈 글 파일을 가리개에 넣고, 가린 이름으로 원본을
    // 놓는다(_lay).
    _stub(folder, name) {
      const at = path.join(folder, name + '.txt')
      fs.mkdirSync(folder, {recursive: true})
      fs.writeFileSync(at, '')
      return {path: at, name: name + '.txt'}
    }
    _lay(from, folder, stub) {
      const {name, ext} = parted(stub.slice(0, -4))
      let as = name + ext
      for (let n = 2; fs.existsSync(path.join(folder, as)); n++) as = `${name} (${n})${ext}`
      fs.copyFileSync(from, path.join(folder, as), fs.constants.COPYFILE_EXCL)
      fs.rmSync(path.join(folder, stub), {force: true})
      return as
    }
    // 원본 그대로 놓은 자료의 자리. 이름만 가렸다
    _raws(work) {
      return ((work.protect && work.raw) || [])
        .map(name => work.desk.sources[name])
        .filter(Boolean)
        .map(as => this.desk(work, SOURCES, as))
    }
    // 사진에서 읽은 글 끝에 붙이는 말
    _aboutPhoto(work, name) {
      if (work.photos?.[name]?.letters)
        return '> 교사가 이 사진은 글자만 보내기로 했다. 그림은 볼 수도 문서나 코드에 쓸 수도 없다. 그림이 있어야 하는 일이면 교사에게 사진을 다시 넣고 "그림째 보냄"으로 두어 달라고 한다.'
      const label = this._picture(work, name)
      return (
        `> 이 사진의 이름표는 ${label}이다.` +
        (/\.(png|jpe?g)$/i.test(name)
          ? ` 이 사진을 문서에 넣으려면 계획이나 원고의 그림 경로 자리에 ${label} 라고만 적는다. 사진 파일은 문서 도구가 넣는다.`
          : '') +
        (work.protect
          ? ' 작업 폴더에는 사진 파일이 없다.'
          : ` 원본은 ${SOURCES}/${name}에 있어 vision_analyze로 다시 볼 수 있다.`)
      )
    }
    // 사진에서 읽은 글과 글자의 자리
    async _readPhoto(file, run) {
      return (await this._once(file, run, () => document({do: 'photo', path: file}, run))).seen
    }
    // AI가 볼 그림을 folder에 만든다. 보호를 켠 일에서는 읽은 이름과 번호의 자리에 글에서와 같은 표시([학생1])를 적는다.
    // 가리지 못하면 그림을 만들지 않는다.
    async _coverPhoto(work, file, folder, run) {
      if (!work.protect) return document({do: 'show', path: file, folder}, run)
      const seen = await this._readPhoto(file, run)
      const via = work.messages.findLast(m => m.who === 'teacher')?.via
      const texts = Object.fromEntries(seen.map(({text}, n) => ['photo' + n, text]))
      const out = await this.guard.mask(work.id, {...this._maskOptions(work, via), texts})
      if (out.added.length) {
        run.learned = true
        if (work.id !== MAIN) work.remask = true
      }
      const masked = seen.map((_, n) => out.texts['photo' + n])
      return document({do: 'show', path: file, folder, seen, masked}, run)
    }
    // 이번 말에 붙일 그림. 붙일 것이 없으면 null
    async _pictures(work, text) {
      const run = this.running.get(work.id)
      const names = wanted(work, text, halted).filter(
        name => !run.eyed?.has(name) && fs.existsSync(this.folder(work, SOURCES, name))
      )
      if (!names.length) return null
      this._step(work, '사진을 보낼 크기로 줄이는 중')
      const room = this.folder(work, '보낼 그림')
      const order = work.id === MAIN ? this._given(work) : []
      // 메인 대화는 자료의 번호로 일에 넘긴다
      const label = name => this._picture(work, name) + (work.id === MAIN ? `(f${order.indexOf(name) + 1})` : '')
      try {
        return await pack(
          names,
          label,
          async name => {
            if (run.stopped) throw Object.assign(new WorkError('일을 멈췄습니다.'), {stopped: true})
            fs.rmSync(room, {recursive: true, force: true})
            fs.mkdirSync(room, {recursive: true})
            return this._coverPhoto(work, this.folder(work, SOURCES, name), room, run).catch(error => {
              throw Object.assign(error, {stopped: run.stopped})
            })
          },
          work.protect
        )
      } finally {
        fs.rmSync(room, {recursive: true, force: true})
      }
    }
    // 그림이 간 대화를 적고, 다 보내지 못했으면 교사에게 알린다.
    _looked(work, run, pictures) {
      if (run.line?.blind) this._unsent(work)
      run.eyed = new Set([...(run.eyed || []), ...pictures.sent])
      for (const name of pictures.sent) Object.assign(work.photos[name], {shown: work.session, n: work.sent})
      const told =
        !pictures.blocks.length || (pictures.went && !run.line?.blind)
          ? pictures.told
          : [
              work.eyeless || pictures.went
                ? '지금 쓰는 AI가 그림을 보지 못해 사진은 읽은 글자만 전했습니다. 그림을 보여 주려면 그림을 볼 수 있는 AI로 바꿔 주세요.'
                : '이번에는 사진의 그림을 보내지 못해 읽은 글자만 전했습니다. 조금 뒤 "사진1 다시 봐 줘"처럼 말씀해 주세요.'
            ]
      for (const text of told) work.messages.push({who: 'app', at: now(), text})
    }
    // 사진의 원본을 이름표로 일의 그림 폴더에 둔다. 이름표에는 원래 파일 이름을 넣지 않는다.
    _picture(work, name) {
      const all = (work.pictures ??= {})
      const label = all[name] || `사진${Object.keys(all).length + 1}${path.extname(name).toLowerCase()}`
      const to = this.folder(work, PICTURES, label)
      if (!fs.existsSync(to)) {
        fs.mkdirSync(path.dirname(to), {recursive: true})
        fs.copyFileSync(this.folder(work, SOURCES, name), to)
      }
      return (all[name] = label)
    }
    // 기억과 스킬은 모든 일이 함께 쓰므로 가릴 말도 모든 일에서 모은다. 순서나 중복만 달라지면 다시 검사하지 않는다.
    _hidden() {
      const all = [...this.works.values()].flatMap(w => w.hide || [])
      return [...new Set([...all, ...(this.works.get(MAIN)?.projectHide || [])])].sort()
    }
    // 다른 일에서 가린 말 중 이 글들(프로젝트 이름, 지침)에 있는 것만 이 일의 이름표에 추가한다.
    _projectWords(texts, hide) {
      const compact = texts.join('\n').replace(/[ \u00a0]/g, '')
      return hide.filter(word => compact.includes(word.replace(/[ \u00a0]/g, '')))
    }
    // 프로젝트 지침처럼 여러 일이 함께 보는 글에는 어느 일에 나온 이름이든 적혀 있을 수 있다. 그 일이 지금 어느
    // 프로젝트에 있는지와 상관없이 모든 일이 아는 이름과 견준다.
    // 이 글만 견준다. 일의 자료까지 함께 견주면 다른 반 학생의 이름과 같은 낱말이 자료에서 가려지고, 다른 일이 이름을
    // 배울 때마다 확인 창에서 살핀 것이 헛일이 된다.
    _everyone(work, texts) {
      return {
        hide: this._projectWords(texts, this._hidden()),
        known: [...this.works.values()].filter(w => w !== work && (w.protect || w.tagged)).map(w => w.id)
      }
    }
    // 이 글이 거쳐 온 다른 대화가 이미 아는 이름. 메인에는 모든 일의 이야기가 오고, 메인이 전한 말에는 다른 일의 이야기가
    // 섞일 수 있다.
    // via: 이번 말이 메인이 전한 말인가. 보내기 전에 살필 때는 아직 그 말이 대화에 없어 따로 알려 준다.
    // 가리지 말라고 한 말(free)과 이름이 아니라고 답한 말(ignored)은 그 말을 한 일에서만 쓴다. 다른 일에서는 같은 글자가
    // 학생 이름일 수 있다.
    // called: 아직 보내지 않은 말에서 @로 고른 것. 보낸 뒤에는 이 일(borrowed)에 적혀 있다. 빌린 제목과 문서에는 그 일이
    // 자료나 명단에서 알게 된 이름이 있다.
    _known(work, via = work.messages.findLast(m => m.who === 'teacher')?.via, called = []) {
      const all = work.id === MAIN || via
      const lent = [...(work.borrowed || []), ...this._lent(called)]
      const others = [...this.works.values()].filter(
        w =>
          w !== work &&
          (all ||
            (!w.pendingReview?.fresh &&
              (w.protect || w.tagged) &&
              ((work.projectChosen && work.project && w.project === work.project) || lent.includes(w.id))))
      )
      const hide = all ? this._hidden() : [work, ...others].flatMap(w => w.hide || [])
      if (work.project && !all) hide.push(...this._projectWords([work.project], this._hidden()))
      // 껐어도 켰을 때 알아 둔 이름은 켠 일에서 계속 가린다
      return {
        hide: [...new Set(hide)],
        free: work.free || [],
        titles: this._unnamed(work),
        known: others.filter(w => w.protect || w.tagged).map(w => w.id)
      }
    }
    // 교사가 이름이 아니라고 답한 말 가운데 자료의 이름에 있는 것. 메인의 글에는 자료의 이름이 다시 실려 이름을 한 번 더
    // 찾는다.
    // 자료의 이름 칸이나 "성명:" 뒤에 그 말이 있으면 사람이므로 가리개가 풀지 않는다(privacy.py의 _signed).
    // 자료 속의 말("한결같은")에 한 답은 다시 묻지 않는 데만 쓴다. 풀어 두면 나중에 받은 명단의 이름 칸에 있는 "한결"도
    // 나간다. 명단에 있는 이름과 같은 말도 풀지 않는다.
    _unnamed(work) {
      if (!work.ignored?.length) return []
      const {lists, words} = this.school.roster()
      const listed = [...lists.flatMap(l => l.people.map(p => p.name)), ...words]
      const parts = this._given(work).flatMap(name => name.split(/[^가-힣]+/))
      return work.ignored.filter(word => parts.includes(word) && !listed.some(name => name.endsWith(word)))
    }
    // 새 일은 아직 일 번호가 없으므로 고른 프로젝트로만 같은 일들의 이름표를 찾는다.
    _reviewKnown(work, project, called) {
      return this._known(work || {project, projectChosen: true}, false, called)
    }
    // @로 고른 일이 지워졌으면 그 일이 알던 이름을 가릴 수 없으므로 보내지 않는다.
    _here(called) {
      if (called.some(c => c.work && !this.works.has(c.work)))
        throw new WorkError('@로 고른 일이 지워졌습니다. 그 부분을 지우고 다시 보내 주세요.')
    }
    // @로 고른 다른 일 가운데 알아 둔 이름이 있는 것
    _lent(called) {
      return [...new Set(called.map(c => c.work))].filter(
        id => id !== MAIN && (this.works.get(id)?.protect || this.works.get(id)?.tagged)
      )
    }
    // 학교 양식과 공통 자료를 넣을 때 만든 이름표. 그 자료가 놓이는 일과 그 이야기를 하는 메인 대화에서는 살필 때와 보낼
    // 때 모두 이 이름표가 아는 말을 종류 그대로 가린다.
    _sharedScopes(work) {
      return work.protect ? this.school.scopes() : []
    }
    _maskOptions(work, via) {
      const options = this._known(work, via)
      options.known.push(...this._sharedScopes(work))
      return options
    }
    // 도구와 담당도 이 일의 이름표와 가리개 대기열을 함께 쓴다. mask는 가명을 포함한 최종 글까지 검사한다.
    // seen은 놓을 때 이미 살핀 자료나 앱의 스킬 글을 도구가 읽은 것이다. 거기서 새 이름을 또 찾으면 "원안지" 같은 말이 일
    // 도중 이름이 되어, AI가 그 파일을 부르지 못한다.
    async _maskTool(id, texts, marked, seen, more = {hide: [], known: []}) {
      const work = this.get(id)
      const run = this.running.get(id)
      if (this.closing || !run || run.stopped || !work.protect || !Array.isArray(texts))
        throw new WorkError('이 일의 도구 요청을 처리할 수 없습니다.')
      const options = this._maskOptions(work)
      options.hide.push(...more.hide)
      options.known = [...new Set([...options.known, ...more.known])]
      const out = await this.guard.mask(id, {...options, marked, seen, texts})
      // 여기서 돌려주는 글은 늘 새로 가린 것이다. 먼저 보낸 글과 사본은 다음 말을 보내기 전에 다시 살피고, 하던 일은
      // 멈추지 않는다.
      // 이어 전하는 말은 다시 살핀 뒤에 보내게 다음 말로 미룬다
      if (out.added.length) {
        run.learned = true
        if (id !== MAIN) work.remask = true
      }
      if (out.sensitive) work.messages.findLast(m => m.who === 'teacher').sensitive = true
      return texts.map((_, i) => out.texts[i])
    }
    // 수업을 바꿀 자리. 모든 교사의 시간표를 이 PC에서 견주고, 나온 교사 이름은 보호를 켠 일이면 가명으로 준다.
    async _swap(work, ask) {
      if (work.bare) throw new WorkError('"함께 보기"를 끈 예약 일이라 시간표를 보지 않는다.')
      if (
        !Number.isInteger(ask.period) ||
        ask.period < 0 ||
        ask.period > 8 ||
        ![ask.day, ask.first, ask.last].every((day, i) => (i && !day) || realDay(day))
      )
        throw new WorkError('날짜는 2026-12-16처럼 달력에 있는 날로, 교시는 0부터 8까지로 준다.')
      const run = this.running.get(work.id)
      const {text, added} = await this.school.swap(ask, work.protect ? work.id : null)
      if (added?.length) {
        run.learned = true
        if (work.id !== MAIN) work.remask = true
      } // _maskTool과 같다
      // 과목과 반 이름에도 교사가 가리라고 한 말이 있을 수 있다
      return work.protect ? (await this._maskTool(work.id, [text], true, true))[0] : text
    }
    // 다른 일의 이름표와 가릴 말이 바뀌면 달라진다.
    _namesMark(work) {
      return JSON.stringify([this._hidden(), this.school.scopes(), [...this.names].filter(([id]) => id !== work.id)])
    }
    // AI가 쓰다 만 파일 하나 때문에 그 일의 말이 모두 막히지 않게, 읽지 못하는 것은 files에서 빼고 다시 한다. 앱은 읽어
    // 본 것만 놓으므로 읽지 못하는 것은 AI가 쓴 것이고, AI는 이름표의 이름만 안다.
    async _legible(work, files, act) {
      try {
        return await act(files)
      } catch (error) {
        if (error.code !== -32005) throw error
        const bad = new Set()
        for (const file of files)
          await this.guard.check(work.id, {}, [file]).catch(failed => {
            if (failed.code !== -32005) throw failed
            bad.add(file)
          })
        if (!bad.size) throw error
        files.splice(0, files.length, ...files.filter(file => !bad.has(file)))
        return act(files)
      }
    }
    _placed(work) {
      const folders = [SOURCES, FORMS, SHARED, RESULTS, DRAFTS]
      const raws = new Set([...this._raws(work), ...(work.loose || []).map(f => this.desk(work, f))])
      // 화면 도구의 코드는 가리지 않는다
      const tools = work.documents
        .filter(d => isTool(d))
        .map(d => work.desk.files[d.name])
        .filter(Boolean)
        .map(copy => this.desk(work, RESULTS, copy.name))
      return folders
        .flatMap(name => fs.readdirSync(this.desk(work, name), {recursive: true}).map(f => this.desk(work, name, f)))
        .filter(
          f => !raws.has(f) && !tools.includes(f) && fs.statSync(f).isFile() && (MASKED.test(f) || this.guard.takes(f))
        )
    }
    async underline({id = null, project = '', text, hide = [], free = [], called = [], at, protect = true}) {
      const work = id && this.get(id)
      if (this.closing || !protect || (work && !work.protect)) return {spans: []}
      if (this.relisting || this.checks.size > this.checked.size) return {busy: true}
      const selected = work ? work.project : this._selectedProject(project)
      const known = this._reviewKnown(work, selected, called)
      const checked = this.checked.get(at)
      const seen = checked?.project === selected ? checked : null
      return this.guard.underline({
        id,
        text,
        hide: [...known.hide, ...hide],
        free: [...known.free, ...known.titles, ...free],
        known: [...known.known, ...this._sharedScopes(work || {protect: true})],
        at: seen?.scope,
        draft: seen?.draft
      })
    }
    plain({id = null, files = [], protect = true, hide = [], free = [], ignored = []}) {
      if (id === MAIN) this.dawn(true)
      if (id ? !this.get(id).protect : !protect) return {}
      if (this.toSee({id, files})) throw new WorkError('함께 보낼 문서가 있습니다. 보낼 내용을 다시 확인해 주세요.')
      return {hide: words(hide), free: words(free, true), ignored: words(ignored, true), checked: true}
    }
    _clean(seen) {
      if (seen.room && path.dirname(seen.room) === this.root && path.basename(seen.room).startsWith('.확인-'))
        // 못 지워도 일은 잇는다. 다시 켤 때 치운다
        try {
          fs.rmSync(seen.room, {recursive: true, force: true})
        } catch (error) {
          console.error(error)
        }
    }
    _discard(seen) {
      this._clean(seen)
      if (seen.draft)
        (seen.drop ? this.guard.delete(seen.scope) : this.guard.discard(seen.scope, seen.draft)).catch(() => {})
    }
    hide(id, word) {
      hidable(word)
      if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 추가해 주세요.')
      this._hide(this.get(id), word)
    }
    _hide(work, word) {
      const name = hidable(word)
      work.hide = [...new Set([...(work.hide || []), name])]
      work.shareable = false
      // AI 답이나 도구 결과에만 나온 이름일 수도 있으니 지난 대화를 잇지 않고 바꾼 요약으로 새로 시작한다.
      this._drop(work)
      this.save(work)
      this.hermes.syncGuard()
    }
    // 원래 이름과 가명의 짝. 이 PC의 화면에만 보인다.
    async pairs(id) {
      const work = this.get(id)
      const sent = this.folder(work, '보낸 것')
      if (!work.protect || !fs.existsSync(sent)) return []
      const all = fs
        .readdirSync(sent)
        .map(name => fs.readFileSync(path.join(sent, name), 'utf8'))
        .join('\n')
      const {pairs} = await this.guard.review(work.id)
      // free: 이 일에서 풀어 지금은 가리지 않는 말
      return pairs
        .filter(
          p =>
            p.kind !== this.guard.literalKind &&
            (p.fake.startsWith('[') ? all.includes(p.fake) : new RegExp(`(?<![A-Z])${p.fake}(?![A-Z])`).test(all))
        )
        .map(({real, fake, sent}) => ({real, fake: sent || fake, ...(work.free?.includes(real) && {free: true})}))
    }
  }

// 보내기 전에 살핀다
const fs = require('node:fs')
const path = require('node:path')
const {unread} = require('../intake.cjs')
const {WorkError, hashOf, hash, reason, document} = require('../document.cjs')
const {masked, given: givenName} = require('../guard.cjs')
const {guides, MAIN, PHOTO, unmasked, placedAs, SHELF, RAW, SCANNED, newId} = require('./common.cjs')
const {words} = require('./messages.cjs')

const PEOPLE = /^\[(?:학생|교사|보호자|이름)\d+\]$/ // 사람 이름의 가명. 확인 창에서 찾은 이름 수를 셀 때 쓴다

module.exports = Base =>
  class extends Base {
    async _checkPast(work, listed) {
      // 판 표시에는 이 일의 실제 이름표의 SHA-256이 있다. 판 표시가 없으면 매번 검사한다.
      const marker = this.folder(work, '이름표.json')
      // 없거나 깨졌다. 가리개가 이름표를 열 때 다시 만든다
      let revision
      try {
        revision = this.guard.athena && JSON.parse(fs.readFileSync(marker, 'utf8')).revision
      } catch {}
      const stamp = revision && JSON.stringify([revision, listed, work.project])
      if (!stamp || this._checked.get(work)?.stamp !== stamp) this._checked.delete(work)
      const previous = this._checked.get(work)
      const records = new Map()
      const copies = new Map()
      // 일의 번호에 이어진 숫자를 학번으로 보면 말할 때마다 대화를 새로 열게 된다
      const folder = this.folder(work, '보낸 것')
      const past = []
      const bare = text => text.replace(/[0-9a-f]{8}/g, id => (this.works.has(id) ? ' ' : id))
      for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
        if (!(parseInt(name, 10) > (work.checkedThrough || 0))) continue
        // 보낸 기록은 말할 때마다 하나씩 늘어난다. 살핀 뒤 크기와 시각이 그대로면 다시 읽지 않는다. 방금 바뀐 것은 같은
        // 시각에 또 바뀔 수 있어 다음에 한 번 더 읽는다.
        const file = path.join(folder, name)
        const {mtimeMs, ctimeMs, size} = fs.statSync(file)
        const at = [mtimeMs, ctimeMs, size].join()
        const was = previous?.records.get(name)
        if (was?.at === at) {
          records.set(name, was)
          continue
        }
        const text = fs.readFileSync(file, 'utf8')
        const mark = hashOf(text)
        if (stamp) records.set(name, {at: Date.now() - Math.max(mtimeMs, ctimeMs) > 100 && at, mark})
        // 앱의 안내는 빼고 본다. 가려 달라고 한 말이 안내에 있으면("지도") 말할 때마다 대화를 새로 열게 된다.
        if (was?.mark !== mark)
          past.push(Object.values(guides).reduce((rest, guide) => rest.replaceAll(guide.raw, ''), bare(text)))
      }
      const placed = this._placed(work).filter(file => {
        if (stamp) copies.set(file, hash(file))
        return !previous || previous.copies.get(file) !== copies.get(file)
      })
      let left = []
      const raws = this._raws(work)
      if (!previous || previous.projectDirty || past.length || placed.length) {
        left = (
          await this._legible(work, placed, files =>
            this.guard.check(
              work.id,
              {
                project: work.project,
                past: past.join('\n'),
                ...Object.fromEntries(raws.map(file => [file, path.basename(file).replace(/_/g, ' ')]))
              },
              files
            )
          )
        ).left
      }
      const projectDirty = left.includes('project')
      if (projectDirty) work.shareable = false
      // checkedThrough는 실제로 끊은 대화의 끝이다. 깨끗한 기록도 새 이름을 알면 다시 본다.
      if (left.includes('past')) {
        this._drop(work)
        work.checkedThrough = work.sent
        records.clear()
      }
      const dirty = new Set([
        ...placed.filter((file, n) => left.includes('f' + n)),
        ...raws.filter(file => left.includes(file))
      ])
      for (const file of dirty) copies.delete(file)
      if (stamp) this._checked.set(work, {stamp, records, copies, projectDirty})
      return dirty
    }
    // 대화의 첫머리에 넣은 기억과 스킬 목록은 헤르메스가 그대로 이어 쓴다. 그 뒤로 다른 일이 알게 된 이름이 거기 있으면
    // 새 대화로 잇는다.
    // 다른 일이 새 이름을 알았을 때와 앱을 다시 켰을 때만 살핀다. 살피는 사이 알게 된 이름은 다음에 본다.
    async _checkAired(work) {
      const mark = this._namesMark(work)
      if (this.airedMark.get(work) === mark) return
      const texts = []
      for (let n = (work.checkedThrough || 0) + 1; work.session && n <= work.sent; n++) {
        const file = this.folder(work, '보낸 것', `${n}.json`)
        if (fs.existsSync(file)) texts.push(...(JSON.parse(fs.readFileSync(file, 'utf8')).aired || []))
      }
      const bare = await this._nameless(work.id, texts)
      if (bare.some((text, n) => text !== texts[n])) {
        this._drop(work)
        work.checkedThrough = work.sent
      }
      this.airedMark.set(work, mark)
    }
    // 보내기 전에 교사의 글, 새 자료와 고친 판을 이 PC에서만 가려 본다. 이름표는 확정하지 않는다.
    // hide는 더 가릴 말, free는 가리지 말 말. 돌려주는 seal은 교사가 본 것 그대로 보내는지 견주는 값이다.
    // at: 확인 창의 이름. 일마다 하나씩 함께 떠 있을 수 있다
    async check(
      {
        id = null,
        project = '',
        agent = '',
        text = '',
        files = [],
        protect = true,
        hide = [],
        free = [],
        ignored = [],
        called = [],
        materials = false,
        looked = false,
        at = ''
      },
      kit = false
    ) {
      const work = id ? this.get(id) : null
      // 보호를 막 켰으면 이름표를 다 만든 뒤에 살핀다. 아니면 쉬지 않고 checks에 올려, 겹친 창이 알고 기다리게 한다
      if (work?.turned || this.seating.has(id) || this.reaping.has(id)) await this._reseat(work)
      if (work ? !work.protect : !protect)
        throw new WorkError('보호를 끈 일은 가리지 않고 그대로 보내므로 미리 살필 것이 없습니다.')
      this._readable(files, true, !materials)
      if (work && !this.running.has(id)) this.absorb(work)
      // 하는 중인 일에 줄 세울 글이다. 그 일의 이름표에는 아직 확정하지 않은 초안이 있을 수 있어 빌려만 보고, 고친 문서는
      // 전할 때(_next) 본다.
      const aside = Boolean(work && this.running.has(id))
      const edited = aside ? [] : this._edited(work)
      this.uncheck(at) // 다시 살피면 그 창에서 앞서 본 것은 쓰지 않는다
      if (this.closing) throw new WorkError('앱을 끝내는 중입니다.')
      const turn = {}
      const options = {id, project, agent, text, files, hide, free, called, materials}
      const seal = this._seal(options, edited, []) // 읽는 동안 AI나 명단이 바뀌면 답을 버린다
      // bad: 읽지 못한 파일과 까닭. raws: 가리지 못해 원본 그대로 갈 파일의 차례와 까닭
      const room = fs.mkdtempSync(path.join(this.root, '.확인-'))
      const list = []
      const scanned = []
      const read = []
      const settings = new Map()
      const configs = []
      const bad = new Map()
      const raws = new Map()
      // 새 일에 넣을 자료면 미리 열어 둔 자리에서 가려 본다. 보내면 그 대화를 바로 이어 쓴다. 자리는 남겨야 하므로 창을
      // 닫아도 폴더째 지우지 않고 초안만 버린다.
      // 글만 있는 말은 초안을 치우고 보내므로(approve) 빌리지 않아도 이어받고, 학교 양식과 공통 자료에는 빌려주지 않는다.
      // 닫은 창이 아직 그 자리에서 가려 보고 있으면 빌리지 않는다. 가리개는 자리마다 초안을 하나만 둬, 늦게 끝난 쪽이 이
      // 창의 초안을 지운다.
      const lent =
        !id &&
        !kit &&
        files.length &&
        (materials || text.trim()) &&
        !this.lent &&
        this.spare &&
        this.lending !== this.spare.work.id
          ? this.spare.work.id
          : null
      if (lent) {
        this.lending = lent
        this.lent = {at, id: lent}
      }
      const scope = id && !aside ? id : lent || newId()
      const fresh = scope !== id && !lent
      for (const [other, old] of this.checks) if (old.scope === scope) this.uncheck(other)
      turn.scope = scope
      this.checks.set(at, turn)
      // 읽지 못하는 자료는 이름만 가리려고 빈 글 파일을 대신 세운다. 학교 양식과 공통 자료는 모든 일에 놓이므로 받지
      // 않는다
      const give = (
        n,
        why = `${path.basename(files[n])}: ${SHELF.test(files[n]) ? '파일이 망가졌거나 암호가 걸려 넣지 않았습니다. 열리는지 확인하고 다시 저장한 뒤 넣어 주세요.' : '아테나가 읽지 못하는 형식이라 넣지 않았습니다.'}`
      ) => {
        if (!materials) return void bad.set(files[n], why)
        raws.set(n, why)
        list[n] = {
          ...this._stub(path.join(room, String(n)), this._nameOf(files[n])),
          folder: path.join(room, '가린 자료')
        }
      }
      try {
        for (const [n, from] of files.entries()) {
          // 원본을 한 번 떠 놓고 그 사본만 읽는다. 살피는 사이 원본이 바뀌어도 교사가 본 것과 지문을 뜬 것이 같은
          // 내용이다.
          const file = path.join(room, `원본${n}`, this._nameOf(from))
          try {
            fs.mkdirSync(path.dirname(file))
            fs.copyFileSync(from, file)
            read.push(hash(file))
          } catch (error) {
            bad.set(
              from,
              `${path.basename(from)}: ${error.code === 'ENOENT' ? '그 자리에 파일이 없습니다. USB를 뺐으면 다시 꽂고 다시 넣어 주세요.' : reason(error, '읽지 못해 넣지 않았습니다. 열려 있으면 닫고 다시 넣어 주세요.')}`
            )
            continue
          }
          if (kit && file.endsWith('.json')) {
            // 설정의 글은 항목과 함께 읽는다. 조판 치수를 학번으로 새로 배우지 않게 숫자는 따로 두고 아래에서 같은 자리에
            // 보인다.
            const values = []
            settings.set(n, values)
            const text = JSON.stringify(
              JSON.parse(fs.readFileSync(file, 'utf8')),
              (_, v) => {
                if (v !== null && typeof v !== 'number') return v
                values.push(v)
                return null
              },
              2
            )
            // 가린 글만 본 AI가 적은 설정에서 이름을 새로 찾으면 "소문자", "바탕"이 이름이 되어 그 뒤 모든 일에서
            // 가려진다. 아는 말만 가린다
            if (looked) {
              configs.push(text)
              continue
            }
            fs.writeFileSync(file + '.txt', text)
            list[n] = {path: file + '.txt', name: path.basename(file) + '.txt', folder: path.join(room, '가린 자료')}
            continue
          }
          if (unmasked(file) === '형식') {
            give(n)
            continue
          }
          let made
          try {
            made =
              placedAs(path.basename(file)) !== path.basename(file) &&
              (await this._plain(file, path.join(room, String(n))))
          } catch (error) {
            // 읽지 못한 사진은 원본을 놓지 않는다. 그림째 보내는 길은 따로 있고, 글자만 보내기로 했을 수 있다
            if (error.broken && !PHOTO.test(file)) give(n, error.message)
            else {
              console.error(error)
              bad.set(from, unread(from))
            } // 디스크나 엔진의 탓이면 원본째 보내지 않고 뺀다
            continue
          }
          if (made && fs.readFileSync(made, 'utf8').startsWith(SCANNED)) scanned.push(path.basename(file))
          list[n] = {path: made || file, name: placedAs(path.basename(file)), folder: path.join(room, '가린 자료')}
        }
        const refuse = () => {
          if (bad.size) throw Object.assign(new WorkError([...bad.values()].join('\n')), {bad: [...bad.keys()]})
        }
        refuse()
        for (const doc of edited) list.push({path: doc.path, name: doc.name, folder: path.join(room, '고친 문서')})
        const selected = work ? work.project : this._selectedProject(project)
        const known = this._reviewKnown(work, selected, called)
        // 자료를 읽는 사이 닫은 창이다. 가려 보면 새로 연 창의 초안이 지워진다
        if (turn !== this.checks.get(at)) {
          this._discard({room, scope, drop: fresh})
          return {gone: true}
        }
        const words = {
          hide: [...known.hide, ...hide],
          free: [...known.free, ...free],
          titles: known.titles,
          known: [...known.known, ...(aside ? [id] : []), ...this._sharedScopes(work || {protect: true})]
        }
        const attempt = (texts, files) => this.guard.mask(scope, {marked: false, draft: true, texts, files, ...words})
        const texts = materials ? {} : {text, ...(configs.length && {label: JSON.stringify(configs)})}
        const out = await attempt(texts, list).catch(async error => {
          // 가리개는 어느 파일인지 말하지 않는다. 먼저 하나씩 열어 보아 정말 읽을 수 없는 것만 원본 그대로 두고, 모두
          // 열리면 하나씩 가려 보아 다 가리지 못하는 것을 뺀다.
          if (kit || ![-32004, -32005, -32008, -32009].includes(error.code)) throw error
          const rest = [...files.keys()].filter(n => !raws.has(n))
          const failed = []
          for (const n of rest)
            await document({do: 'shown', files: [list[n].path]}).catch(cause => {
              if (cause.broken)
                give(
                  n,
                  `${path.basename(files[n])}: 파일을 열지 못해 넣지 않았습니다. 암호가 걸렸거나 망가졌는지 확인해 주세요.`
                )
              else bad.set(files[n], unread(files[n]))
              failed.push(n)
            })
          if (materials && !failed.length) {
            for (const n of rest)
              await attempt({}, [list[n]]).catch(cause => {
                if (!cause.guard || ![-32004, -32005, -32008, -32009].includes(cause.code)) throw cause
                bad.set(
                  files[n],
                  [-32004, -32005].includes(cause.code)
                    ? `${path.basename(files[n])}: 이름과 개인정보를 다 가리지 못해 넣지 않았습니다.`
                    : unread(files[n])
                )
                failed.push(cause.code)
              })
            // 파일이 아니라 가리개가 멎은 것이다. 다시 살피게 한다
            if (failed.length === rest.length && failed.every(code => code < -32005)) throw error
          }
          const found = failed.length
          refuse()
          if (!found) throw error
          return attempt(texts, list)
        })
        // 그 창의 초안을 남기지 않는다
        if (turn !== this.checks.get(at) || seal !== this._seal(options, edited, [])) {
          this._discard({room, scope, draft: out.draft, drop: fresh})
          return {gone: true}
        }
        // 글로 읽어 보이지만 원본의 사본도 간다(_words)
        for (const [n, file] of kit ? [] : files.entries())
          if (/\.docx$/i.test(file)) {
            const {unread} = await document({do: 'unread', path: file}).catch(() => ({unread: []}))
            if (unread.length) out.files[n].unread = unread
          }
        const {pairs} = out // 가리개가 초안을 미리 보며 준 짝
        // 설정은 양식 뒤에 온다(pendingKit)
        if (configs.length) out.files.push(...JSON.parse(out.texts.label).map(text => ({text})))
        for (const [n, values] of settings) {
          const file = out.files[n]
          const masked = new Map(pairs.map(p => [p.real, p.sent || p.fake]))
          let i = 0
          file.name = path.basename(files[n])
          file.text = JSON.stringify(
            JSON.parse(file.text),
            (_, v) => {
              if (v !== null) return v
              const original = values[i++]
              return masked.get(String(original)) ?? original
            },
            2
          )
        }
        // unsure: 이름 칸이나 호칭 없이 찾은 애매한 말. 창에서 먼저 보이고, 교사가 풀지 않으면 가린 채 간다.
        // 역사 인물로 보이는 이름. 가린 채 두고, 교사가 창에서 고른 것만 푼다
        const historic = new Map((out.historic || []).map(({fake, ...seen}) => [fake, seen]))
        const shown = pairs
          .filter(p => p.kind !== this.guard.literalKind && !givenName.test(p.fake))
          .map(p => (out.unsure.includes(p.fake) ? {...p, unsure: true} : p))
          .map(p => (historic.has(p.fake) ? {...p, historic: historic.get(p.fake)} : p))
        const stamp = this._seal(options, edited, read)
        const answered = new Set(
          [known.free, known.titles, known.hide, hide, free, ignored, work?.ignored || []].flat()
        )
        const questions = (out.questions || []).filter(q => !answered.has(q.key || q.word))
        const remaining = (out.questions || []).map(q => q.word).filter(w => hide.includes(w) || known.hide.includes(w))
        const marks = new Set(out.marks)
        if (materials)
          for (const file of out.files)
            file.people = [...masked(marks, [file.name, file.text])].filter(m => PEOPLE.test(m)).length
        this.checked.set(at, {
          seal: stamp,
          project: selected,
          room,
          scope,
          remaining: remaining.length,
          ...(!materials && {view: out.texts.text}),
          draft: out.draft,
          base: this._revision(scope),
          before: out.before,
          copies: materials && !edited.length && !files.some(f => PHOTO.test(f)) && out.files,
          sensitive: out.sensitive,
          files: read,
          edited: edited.map(d => d.version.file),
          raw: [...raws.keys()],
          words: kit && pairs.filter(p => p.kind !== this.guard.literalKind).map(p => p.real),
          inputs: list.map(f => f.path),
          refused: out.refused,
          fresh: !id,
          drop: fresh,
          // 교사가 적어 더 가린 말은 자동으로 찾은 것이 아니다
          found: shown.filter(p => PEOPLE.test(p.fake) && !hide.includes(p.real)).length
        })
        const raw = [...raws.keys()].map(n => ({file: files[n], what: '형식'}))
        return {
          seal: stamp,
          ai: this.nameOf(this._aiOf(id, agent)),
          text: out.texts.text || '',
          files: out.files.map((f, n) => (raws.has(n) ? {...f, name: f.name.slice(0, -4), text: RAW, raw: true} : f)),
          ...(raw.length && {raw}),
          questions,
          remaining,
          pairs: shown,
          count: out.count,
          marks: out.marks,
          refused: out.refused.filter(word => free.includes(word)),
          sensitive: out.sensitive,
          scanned
        }
      } catch (error) {
        fs.rmSync(room, {recursive: true, force: true})
        if (fresh) this.guard.delete(scope).catch(() => {})
        throw error
      } finally {
        if (lent && this.lending === lent) this.lending = null
        if (this.checks.get(at) === turn && !this.checked.has(at)) this.uncheck(at)
      }
    }
    // 이 말을 받을 AI. 확인 창에 이름을 보인 그 AI에게만 보낸다
    _aiOf(id, agent) {
      return id && id !== MAIN ? this.works.get(id)?.ai || 'chatgpt' : this._aiFor(id ? '' : agent)
    }
    _seal(
      {id = null, project, agent, text, files, hide = [], free = [], called = [], materials},
      edited,
      hashes = files.map(f => hash(f))
    ) {
      const work = id && this.works.get(id)
      const selected = work ? work.project : this._selectedProject(project)
      const context = (selected || this._lent(called).length) && this._reviewKnown(work, selected, called)
      return hashOf(
        JSON.stringify([
          id,
          selected,
          context,
          this._aiOf(id, agent),
          materials ? null : [text],
          files,
          hashes,
          edited.map(d => [d.name, d.version.n, d.version.hash]),
          hide,
          free,
          this.school.rosterMark(),
          work?.hide || [],
          work?.free || [],
          this.school.scopes()
        ])
      )
    }
    // 새로 넣은 자료나 밖에서 고친 결과 문서가 있으면 그 자리에서 미리 살핀다.
    toSee({id = null, files = []}) {
      const work = id ? this.get(id) : null
      if (work && !this.running.has(id)) this.absorb(work)
      return Boolean(files?.length || (work && !this.running.has(id) && this._edited(work).length))
    }
    // 확인 창에서 본 것은 본 그대로일 때만 받는다. 글은 초안을 치우고 보낼 때 같은 이름표로 다시 가린다.
    approve(
      {
        id = null,
        project = '',
        agent = '',
        text,
        files = [],
        protect = true,
        hide = [],
        free = [],
        ignored = [],
        called = [],
        materials = false,
        seal,
        unsure = {},
        at = ''
      },
      shared = false
    ) {
      const work = id ? this.get(id) : null
      if (work ? !work.protect : !protect) return {}
      if (!seal) throw new WorkError('보낼 내용을 다시 확인해 주세요.')
      let now
      if (work && !this.running.has(id)) this.absorb(work)
      const seen = this.checked.get(at)
      try {
        now = this._seal(
          {id, project, agent, text, files, hide, free, called, materials},
          work && this.running.has(id) ? [] : this._edited(work)
        )
      } catch {
        this.uncheck(at)
        throw new WorkError('자료를 읽지 못해 보내지 않았습니다. 열려 있으면 닫고 다시 넣어 주세요.')
      }
      this.checked.delete(at) // 한 번 본 것으로 한 번만 보낸다
      this.uncheck(at)
      if (seen?.seal !== seal || seal !== now) {
        if (seen) this._discard(seen)
        throw new WorkError('살펴본 뒤에 자료나 AI가 바뀌었습니다. 다시 확인해 주세요.')
      }
      if (seen.remaining > 0) {
        this._discard(seen)
        throw new WorkError('가리기로 한 말이 남아 있어 보내지 않았습니다. 내용을 고친 뒤 다시 확인해 주세요.')
      }
      const result = {
        hide: words(hide),
        free: words(free, materials).filter(word => !seen.refused.includes(word)),
        seen,
        ...(materials && {ignored: words(ignored, true), checked: true})
      }
      if (!work && seen.project) result.project = seen.project
      if (!files.length && !seen.edited.length) {
        this._discard(seen)
        delete result.seen
        Object.assign(result, {checked: true, view: seen.view})
      }
      if (!shared) {
        // 베타에서 이름 찾기가 놓친 비율을 잰다. 자동으로 찾은 이름, 교사가 더 가린 말, 애매하다고 보인 말과 그 가운데 푼
        // 말의 수만 센다(말은 세지 않는다)
        const n = v => Math.min(Number.isInteger(v) && v > 0 ? v : 0, 200)
        const shown = n(unsure.shown)
        this.emit('counts', {
          review: 1,
          review_added: Number(result.hide.length > 0),
          review_freed: Number(result.free.length > 0),
          names_found: n(seen.found),
          names_added: n(result.hide.length),
          names_unsure: shown,
          unsure_freed: Math.min(n(unsure.freed), shown)
        })
      }
      return result
    }
  }

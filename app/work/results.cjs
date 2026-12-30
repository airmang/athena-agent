// AI가 만든 결과를 거두어 문서로 둔다
const {randomUUID} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const prompts = require('../prompts.cjs')
const steps = require('../steps.cjs')
const {finish, remaining} = require('../finish.cjs')
const {
  WorkError,
  same,
  hashOf,
  hash,
  undated,
  now,
  aside: setAside,
  put,
  keep,
  swap,
  flush,
  document,
  SOURCES,
  RESULTS,
  VERSIONS
} = require('../document.cjs')
const {peek} = require('../peek.cjs')
const {drawn, dayOf} = require('../drawn.cjs')
const {placeholder} = require('../guard.cjs')
const exam = require('./exam.cjs')
// MASKED: AI 폴더에서 말을 보낼 때마다 다시 읽고 가리는 파일이기도 하다
const {MASKED, MEDIA, TOOL, isTool, toolMeta, whole, inside, folderMark, forExcel} = require('../results.cjs')
const {TROD, SEEN, MAIN, ORIGINAL, placedAs, localRoster, sealed, safe, draftKind, inFilename} = require('./common.cjs')
const {cut, confirmedTitle, status, summary, leftover, spoken, planOnly, untaken} = require('./messages.cjs')

const PAGES = 1.5e8 // 그려 둔 미리보기를 메모리에 두는 양(글자)
const SEALED =
  '문서에 암호가 걸려 있거나 형식이 달라 새로 저장한 내용을 읽지 못합니다. 암호를 풀고 원래 형식으로 다시 저장해 주세요.'

module.exports = Base =>
  class extends Base {
    // 옛 이름표 자리에는 판 표시만 있다. 내용은 읽지 않고, 실제 짝과 입력의 변경 여부는 commit이 검사한다.
    _revision(scope) {
      const stat = fs.statSync(path.join(this.root, scope, '이름표.json'), {throwIfNoEntry: false})
      return stat ? stat.mtimeMs + '/' + stat.size : null
    }
    _seen(work, seen, taken) {
      if (!seen) return
      if (seen.scope !== work.id || this._revision(work.id) !== seen.base) {
        this._discard(seen)
        throw new WorkError('살펴본 뒤에 이 일이 바뀌었습니다. 다시 확인해 주세요.')
      }
      work.pendingReview = {
        draft: seen.draft,
        room: seen.room,
        files: [...taken],
        fresh: seen.fresh,
        edited: seen.edited
      }
      // 확정할 때까지 임시 폴더에 둔다. 미리 본 긴 글은 일의 기록에 적지 않는다.
      if (
        work.id !== MAIN &&
        seen.copies &&
        taken.length &&
        taken.every(
          (name, n) => (seen.raw.includes(n) ? name + '.txt' : placedAs(name)) === path.basename(seen.inputs[n])
        )
      ) {
        const copies = new Map(
          taken.map((name, n) => [
            name,
            {...seen.copies[n], path: path.join(seen.room, '가린 자료', seen.copies[n].name), input: seen.inputs[n]}
          ])
        )
        Object.defineProperty(work.pendingReview, 'copies', {value: copies})
        work.pendingReview.sensitive = seen.sensitive
      }
    }
    // 확정하지 못한 말을 받기 전으로 되돌린다. 대화에는 아직 적지 않았으므로 자료의 사본과 상태만 돌려놓는다.
    _rollback(work, pending) {
      for (const name of pending.files) {
        if (path.basename(name) !== name) continue
        fs.rmSync(this.folder(work, SOURCES, name), {force: true})
        delete work.dated?.[name]
        delete work.photos?.[name]
      }
      Object.assign(work, {status: '', steps: [], todo: []}, pending.was)
      delete work.crew
      delete work.clocked
      delete work.pendingReview
    }
    // 확정하지 못한 새 일은 남기지 않는다.
    _scrap(work) {
      this.works.delete(work.id)
      this.warm.delete(work.id)
      this.lines.get(work.id)?.close()
      this.lines.delete(work.id)
      this.guard.delete(work.id).catch(() => {})
      for (const folder of [this.folder(work), this.desk(work)])
        try {
          fs.rmSync(folder, {recursive: true, force: true, maxRetries: 5, retryDelay: 200})
        } catch (error) {
          console.error(error)
        }
      if (work.hide?.length) this.hermes.syncGuard()
    }
    // 일한 과정을 차례대로. sent가 없으면 지금 하는 일의 것이다. 적어 두기 전의 일은 쓴 도구의 기록에서 만든다(도중에 한
    // 말은 없다). 원래 이름은 여기서만 채운다.
    async steps(id, sent) {
      const work = this.get(id)
      const run = this.running.get(id)
      const read = file => fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8'))
      const all = steps.short(
        []
          .concat(sent ?? work.messages.findLast(m => m.who === 'teacher')?.sent ?? [])
          .map(Number)
          .flatMap(n =>
            run?.trail?.n === n
              ? run.trail.read()
              : read(this.folder(work, TROD, `${n}.json`)) ||
                (read(this.folder(work, '보낸 것', `${n}.json`)).used || [])
                  .filter(u => !u.after)
                  .map(steps.row)
                  .filter(Boolean)
          )
      )
      const texts = Object.fromEntries(
        all.flatMap((r, k) =>
          Object.entries({said: r.said, head: !r.said && !r.cut && steps.head(r, status), code: r.code, tail: r.tail})
            .filter(([, text]) => text)
            .map(([key, text]) => [`${k}/${key}`, text])
        )
      )
      // 보호를 끈 뒤에도 켜 두었을 때 한 과정에는 가린 이름이 있다
      const shown = Object.keys(texts).length
        ? (await this.guard.restore(work.protect || work.tagged ? work.id : null, texts, [])).texts
        : {}
      return all.map(({on, bad, cut}, k) =>
        cut
          ? {cut}
          : {
              ...Object.fromEntries(
                ['said', 'head', 'code', 'tail']
                  .filter(key => `${k}/${key}` in shown)
                  .map(key => [key, shown[`${k}/${key}`]])
              ),
              ...(on && {on}),
              ...(bad && {bad})
            }
      )
    }
    // 스킬과 도구 안내도 가린 내용이 있으면 보여 준다.
    sentItem(id, n) {
      const file = this.folder(this.get(id), '보낸 것', `${Number(n)}.json`)
      if (!fs.existsSync(file)) throw new WorkError('보낸 기록을 찾지 못했습니다.')
      const item = JSON.parse(fs.readFileSync(file, 'utf8'))
      return {
        ...item,
        ...(item.ai && {to: this.nameOf(item.ai)}),
        used: (item.used || [])
          .filter(u => u.masked || !/^(skills?_(list|view)|tool_(search|describe))$/.test(u.name))
          .map(u => ({...u, label: status(u.name) + (u.after ? ' (답한 뒤에)' : '')}))
      }
    }
    // 이번 말에 붙여 보낸 그림을 그대로 남긴다. 남기지 못해도 보내는 일은 멈추지 않는다
    _keepPictures(work, blocks) {
      try {
        const folder = this.folder(work, SEEN, String(work.sent))
        fs.mkdirSync(folder, {recursive: true})
        blocks
          .filter(b => b.type === 'image')
          .forEach(({mimeType, data}, n) =>
            fs.writeFileSync(path.join(folder, `${n + 1}.${mimeType.split('/')[1]}`), data, 'base64')
          )
      } catch (error) {
        console.error(error)
      }
    }
    // 엔진이 그림을 빼고 보냈다. "보낸 내용 보기"에 보낸 것으로 나오지 않게 한다
    _unsent(work) {
      fs.rmSync(this.folder(work, SEEN, String(work.sent)), {recursive: true, force: true})
      const file = this.folder(work, '보낸 것', `${work.sent}.json`)
      if (fs.existsSync(file))
        keep(file, JSON.stringify({...JSON.parse(fs.readFileSync(file, 'utf8')), blind: true}, null, 1))
    }
    // 그림을 읽지 못해도 보낸 글은 보인다
    sentPictures(id, n) {
      const folder = this.folder(this.get(id), SEEN, String(Number(n)))
      if (!fs.existsSync(folder)) return []
      try {
        return fs
          .readdirSync(folder)
          .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
          .map(
            name =>
              `data:image/${path.extname(name).slice(1)};base64,${fs.readFileSync(path.join(folder, name), 'base64')}`
          )
      } catch (error) {
        console.error(error)
        return []
      }
    }
    async _restoreTexts(work, texts, files = []) {
      // 보호를 막 바꿨으면 AI 폴더는 아직 앞의 상태다
      return this.guard.restore((work.turned ? !work.protect : work.protect) ? work.id : null, texts, files)
    }
    // AI가 만들거나 고친 문서에 실명을 채워 새 판으로 올린다.
    async _collect(work, note) {
      // 지난번 결과, 이번 결과, 중단 시 복구까지 한 차례에 모은 판을 함께 알린다.
      const collected = this.running.get(work.id)?.collected || {changed: [], unknown: new Set(), skipped: new Set()}
      const folder = this.desk(work, RESULTS)
      const {changed, unknown} = collected
      if (!fs.existsSync(folder)) return collected
      this.absorb(work)
      // 형식과 상관없이 모두 거둔다. 거두지 못한 것은 한 번 알린다. 도구는 맨 뒤에 거둔다. 같은 때 만든 엑셀을 읽겠다고
      // 적었으면 그 엑셀이 먼저 올라가 있어야 이을 수 있다
      // 이미 아는 사본을 먼저 거둔다. 같은 문서를 새 이름으로도 만들었으면 앞 사본의 고침이 앞 판으로 남고, 그 뒤에 앞
      // 사본을 치운다
      // 다른 PC에서 가져온 뒤 다른 이름으로 놓아 주었던 도구나 이름을 더 가린 문서를 AI가 원래 이름으로 다시 만들었으면
      // 앞의 사본은 치운다. 남기면 새것으로 거두어진다. 폴더는 묶은 zip과 따로 두고 이어 고치는 것이라 치우지 않는다
      const clear = (title, name) => {
        const prior = work.desk.files[title]
        if (prior && !prior.folder && !same(prior.name, name))
          fs.rmSync(this.desk(work, RESULTS, prior.name), {force: true})
      }
      const scripts = new Map() // 이번에 새로 짠 시험지의 원고
      const placed = name => Object.values(work.desk.files).some(copy => same(copy.name, name))
      for (const [name] of fs
        .readdirSync(folder)
        .map(name => [name, TOOL.test(name), !placed(name)])
        .sort((a, b) => a[1] - b[1] || a[2] - b[2] || (a[0] < b[0] ? -1 : 1))) {
        if (!fs.existsSync(path.join(folder, name))) continue
        // 폴더째 만든 것은 zip 하나로 묶어 거둔다
        const file = path.join(folder, name)
        const bundled = fs.statSync(file).isDirectory()
        if (/^[~.]|^__pycache__$/.test(name) || (bundled && !inside(file).length)) continue
        const data = bundled ? null : fs.readFileSync(file)
        const digest = bundled ? folderMark(file) : hashOf(data)
        const known = Object.entries(work.desk.files).find(([, copy]) => same(copy.name, name))
        if (known?.[1].made === digest || work.desk.skipped?.[name] === digest) continue
        const tool = !bundled && TOOL.test(name) && toolMeta(data.toString('utf8'))
        const restored = await this._restoreTexts(work, {name: known?.[0] ?? name})
        const title = known?.[0] ?? safe(restored.texts.name) + (bundled ? '.zip' : '')
        const skip = () => {
          ;(work.desk.skipped ??= {})[name] = digest
          this.save(work)
          collected.skipped.add(title)
        }
        if (data && !whole(name, data)) {
          skip()
          continue
        }
        let doc = work.documents.find(d => same(d.name, title))
        // 연동 요청은 앞에서 짚은 문서를 다시 발행하지 않는다. 작업 사본도 다음 전송 때 다시 맞춘다.
        if (doc && doc === this.running.get(work.id)?.linked?.doc) {
          if (known) {
            known[1].sent = null
            known[1].made = digest
            work.messages.push({
              who: 'app',
              at: now(),
              text: `앞에서 이미 고친 "${doc.name}"의 추가 변경은 건너뛰었습니다.`
            })
          }
          continue
        }
        const latest = doc?.versions.at(-1)
        // AI가 일하는 사이 교사가 한글에서 저장했거나 같은 이름의 파일을 두었으면 교사 것을 남기고, AI 것은 다른 이름으로
        // 올린다.
        // 이름을 더 가려 사본의 이름이 바뀐 뒤("3반 17번"이 [학번자리2]로) AI가 처음 쓴 이름으로 다시 만든 것도 그 문서의
        // 다음 판이다
        const twin = !bundled && !work.desk.files[title]?.folder && work.desk.files[title]
        const was = doc
        const there = this.folder(work, RESULTS, title)
        const taken =
          !tool &&
          (doc
            ? (doc.pending || latest).hash !== (known?.[1] || twin)?.sent
            : fs.existsSync(there) && !this._halved(there))
        if (taken) {
          const {name: stem, ext} = path.parse(title)
          let other
          for (let n = 1; ; n++) {
            other = `${stem} (아테나 ${n})${ext}`
            if (!work.documents.some(d => same(d.name, other)) && !fs.existsSync(this.folder(work, RESULTS, other)))
              break
          }
          // 정한 점수도 따라간다
          if (work.grades?.[doc.name]) work.grades = {...work.grades, [other]: work.grades[doc.name]}
          doc = {name: other, versions: []}
        }
        const fresh = !doc || !doc.versions.length
        doc ??= {name: title, versions: []}
        // 이름에 실명을 되돌려 넣은 도구. 파일로 저장할 때 알린다(webtool.cjs)
        if (tool && restored.texts.name !== name) doc.named = true
        if (fresh && !tool) {
          const from = this.copied(work, name)
          if (from) doc.from = from
        }
        const made = this._nextFile(work, doc)
        fs.mkdirSync(path.dirname(this.folder(work, VERSIONS, made.file)), {recursive: true})
        const target = this.folder(work, VERSIONS, made.file)
        let body = []
        try {
          if (bundled) body = await this._bundle(work, file, target)
          else if (tool)
            fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL) // 도구의 코드에는 실명을 되돌려 넣지 않는다
          else body = await this._fill(work, [{path: file, target}])
        } catch (error) {
          if (error.code !== -32005) throw error // 가리개가 읽지 못한 파일 하나 때문에 다른 결과까지 놓치지 않는다
          fs.rmSync(target, {force: true})
          skip()
          continue
        }
        // AI 폴더의 사본에서 이름만 더 가려진 것이라 묶으면 같다
        if (bundled && hash(target) === known?.[1].sent) {
          fs.rmSync(target, {force: true})
          known[1].made = digest
          this.save(work)
          continue
        }
        // 놓은 뒤 적기 전에 꺼졌던 결과다. 딴 이름으로 또 올리지 않고 놓인 것을 그대로 쓴다.
        if (
          taken &&
          !bundled &&
          !was?.pending &&
          undated(target) === undated(was ? this.folder(work, VERSIONS, latest.file) : there)
        ) {
          if (was) {
            fs.rmSync(target, {force: true})
            Object.assign(latest, {ai: true, note})
            delete latest.reviewed
            clear(title, name)
            work.desk.files[title] = {name, sent: latest.hash, made: digest}
            this.save(work)
            changed.push({name: was.name, version: latest.n})
            for (const mark of body) unknown.add(mark)
            continue
          }
          doc.name = title
          fs.copyFileSync(there, target)
        }
        const kept = known ? inFilename(work, doc, latest) : []
        const left = [...new Set([...restored.unknown, ...kept, ...body])]
        const meta = {}
        if (bundled) {
          meta.made = made.file + ' 폴더'
          fs.cpSync(file, this.folder(work, VERSIONS, meta.made), {recursive: true})
        }
        if (/\.xlsx$/i.test(doc.name)) {
          const path = this.folder(work, VERSIONS, made.file)
          // 분류에 실패해도 만든 파일은 보존한다. 사본과 내보내기는 판을 다시 읽어 확인해야 한다.
          try {
            const drafts = latest?.setuk === true ? {} : await document({do: 'setuk', path})
            meta.setuk = latest?.setuk || draftKind(drafts)
            // AI가 본 사본, 보낸 때처럼 가린 말과 견주어 줄의 자리만 받고, 답안의 지문으로 적는다. 판이 바뀌어도 그
            // 답안이면 알린다
            if (drafts.grade) {
              let said = work.messages
                .filter(m => m.who === 'teacher')
                .map(m => m.text)
                .join('\n')
              if (work.protect)
                said +=
                  '\n' +
                  (await this.guard.mask(work.id, {...this._maskOptions(work), texts: {said}, seen: true})).texts.said
              const {astray} = await document({do: 'astray', path: file, given: this.desk(work, SOURCES), said})
              meta.astray = drafts.grade.rows.filter(row => astray.includes(row.spot)).map(row => hashOf(row['답안']))
            }
          } catch {
            /* 미분류 */
          }
        }
        const notice = this._publish(work, doc, made, {
          note,
          hold: true,
          ...exam.take(this, work, name, scripts),
          halt: this._stuck(work, title),
          ...meta,
          ...(left.length && {unknown: left}),
          ...(tool && {about: tool.about, uses: await this._uses(work, tool.uses)})
        })
        if (notice) work.messages.push({who: 'app', at: now(), text: notice})
        if (taken && doc.name !== title)
          work.messages.push({
            who: 'app',
            at: now(),
            warn: true,
            text: `그사이 고치신 "${title}" 문서가 있어, 아테나가 만든 것은 "${doc.name}"로 따로 두었습니다.`
          })
        for (const mark of left) unknown.add(mark)
        if (fresh) {
          work.documents.push(doc)
          this.emit('count', `made_${path.extname(doc.name).slice(1).toLowerCase()}`)
        }
        if (known && known[0] !== doc.name) delete work.desk.files[known[0]]
        let as = name
        // AI가 보는 이름도 같아야 "계획.hwpx 고쳐 줘"가 교사의 계획.hwpx를 고친다
        if (known && known[0] !== doc.name && !bundled && !work.protect)
          try {
            fs.renameSync(file, this.desk(work, RESULTS, doc.name))
            as = doc.name
          } catch (error) {
            console.error(error)
          }
        clear(doc.name, as)
        work.desk.files[doc.name] = {
          name: as,
          sent: (doc.pending || doc.versions.at(-1)).hash,
          made: digest,
          ...(bundled && {folder: true})
        }
        this.save(work)
        changed.push({name: doc.name, version: made.n})
      }
      return collected
    }
    // AI가 만든 파일을 교사에게 줄 자리에 둔다. 가명을 되돌리지 못하는 형식은 그대로 두고, 글로 남은 표시를 찾아 알린다.
    async _fill(work, files) {
      const text = files.filter(f => MASKED.test(f.path))
      const {unknown} = text.length ? await this._restoreTexts(work, {}, text) : {unknown: []}
      for (const {path: from, target} of files.filter(f => !text.includes(f))) {
        fs.copyFileSync(from, target, fs.constants.COPYFILE_EXCL)
        if (work.protect && !MEDIA.test(from))
          unknown.push(
            ...[...fs.readFileSync(from, 'utf8').matchAll(placeholder)]
              .filter(m => this.guard.kinds.has(m[1]))
              .map(m => m[0])
          )
      }
      for (const {target} of files) forExcel(target)
      return unknown
    }
    // 폴더째 만든 프로그램 등은 안의 파일마다 이름을 채워 zip 하나로 묶는다. 묶음은 파일 하나라 판, 저장, 되돌리기가 다른
    // 결과와 같다.
    async _bundle(work, from, target) {
      const room = fs.mkdtempSync(path.join(path.dirname(target), '.묶음-'))
      const names = inside(from)
      try {
        const {texts, unknown} = await this._restoreTexts(
          work,
          Object.fromEntries(names.map((name, n) => [n, name.split('/').join('\n')]))
        )
        const placed = new Set()
        const files = names.map((name, n) => {
          const target = path.join(room, ...texts[n].split('\n').map(safe))
          const {dir, name: stem, ext} = path.parse(target)
          let free = target
          // 이름을 다듬으면 같아지는 파일이 있다
          for (let k = 2; placed.has(free.normalize().toLowerCase()); k++) free = path.join(dir, `${stem} (${k})${ext}`)
          placed.add(free.normalize().toLowerCase())
          return {path: path.join(from, name), target: free}
        })
        for (const {target} of files) fs.mkdirSync(path.dirname(target), {recursive: true})
        const left = await this._fill(work, files)
        await document({do: 'bundle', folder: room, target}, this.running.get(work.id))
        return [...unknown, ...left]
      } finally {
        fs.rmSync(room, {recursive: true, force: true})
      }
    }

    // AI 폴더의 결과 문서 as가 받은 문서의 사본에서 시작했으면 그 받은 문서의 이름. 받은 문서를 고치는 길은 사본을 만드는
    // 이 세 도구뿐이라, 쓴 도구의 기록으로 안다.
    copied(work, as) {
      const file = this.folder(work, '보낸 것', `${work.sent}.json`)
      const base = at =>
        String(at || '')
          .split(/[/\\]/)
          .at(-1)
      const draft = at => /작업[/\\]/.test(at)
      for (const {name, args, result: told} of (
        (fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).used) ||
        []
      ).reverse()) {
        let result = told?.result ?? told
        // 진짜 엔진은 도구의 답을 JSON 글로 적는다. 글로 답하는 도구는 그대로 둔다
        try {
          result = JSON.parse(result)
        } catch {}
        const given = args?.arguments || args
        const tool = /(form_copy|copy_document|renew_document)$/.exec(name === 'tool_call' ? args?.name : name)?.[1]
        const source = given?.form || given?.source_filename || given?.source_file
        if (
          !tool ||
          !JSON.stringify(result ?? '').includes(as) ||
          draft(given.destination_filename) ||
          ![
            given.name,
            given.destination_filename,
            ...(tool === 'renew_document' ? Object.values(result?.파일 || {}) : [])
          ].some(at => same(base(at), as))
        )
          continue
        return /[/\\]/.test(source) && !/자료[/\\][^/\\]+$/.test(source)
          ? undefined
          : Object.entries(work.desk.sources)
              .find(([, placed]) => same(placed, base(source)))?.[0]
              .replace(ORIGINAL, '')
      }
    }

    _general(work, text, prior = []) {
      return this._fresh(work, () => this._general_(work, text, prior))
    }
    async _general_(work, text, prior) {
      if (!this.warm.has(work.id)) this._early(work) // 미리 열어 둔 대화가 없으면 글을 가리는 동안 연결부터 켠다
      await this._collect(work, '아테나가 만듦') // 지난번에 올리지 못한 것이 있으면 먼저 올린다
      const linked = this.running.get(work.id).linked
      const held = work.documents.find(d => d.pending && d.pending !== linked?.pending)
      if (held)
        throw new WorkError(`"${held.name}" 문서에 확인을 기다리는 바꿀 내용이 있습니다. 먼저 적용하거나 버려 주세요.`)
      if (linked && (linked.doc.pending || linked.doc.versions.at(-1)).n !== linked.version)
        throw new WorkError('그사이 선택한 문서가 바뀌어 연동을 멈췄습니다.')
      // main: 보호를 끈 메인 대화가 직접 한다
      const main = work.id === MAIN
      const first = !main && !work.projectChosen && (!work.project || work.aimed)
      const ended = main ? work.messages.filter(m => m.who === 'work' && !m.read) : []
      // 이어서 하기로 한 것 가운데 이번 말에 결과가 함께 가는 것
      const next = main
        ? this._due(work)
            .ready.map(m => m.then)
            .join('\n')
        : ''
      const pasts = this._pasts(work)
      const hidden = work.protect ? this._hidden() : []
      const projects = [...new Set(pasts.filter(w => w.shareable && w.project).map(w => w.project))].filter(
        name => !this._projectWords([name], hidden).length
      )
      // 교사가 되돌리거나 고치거나 버린 것을 모르면, AI가 앞서 만든 것을 기억하는 대로 다시 넣는다. 답을 받은 말마다
      // 그때의 판(saw)을 적어 두고 그 뒤의 것을 알린다.
      // 말에 적으므로 답을 못 받았으면 다시 알리고, 앞의 말을 고쳐 보내면 그 앞에서부터 다시 센다.
      const asking = work.messages.findLast(m => m.who === 'teacher')
      const knew =
        work.messages.findLast(m => m.saw)?.saw ||
        (work.messages.some(m => m !== asking && m.sent) && {
          at: '',
          docs: Object.fromEntries(work.documents.map(d => [d.name, d.versions.findLast(v => v.ai)?.n || 0]))
        })
      const saw = {at: now(), docs: Object.fromEntries(work.documents.map(d => [d.name, d.versions.at(-1).n]))}
      const turnedBack = knew
        ? work.documents
            .map(doc => ({
              doc,
              version: doc.versions.findLast(v => v.ai === false && v.n > (knew.docs[doc.name] || 0)),
              rejected: work.messages.some(m => m.rejected === doc.name && m.at > knew.at)
            }))
            .map(({doc, version, rejected}) => ({
              doc,
              how: [
                rejected && '네가 고친 것 가운데 교사가 버린 것이 있음',
                version && version.note + (version.hand ? ' (교사가 직접 고친 내용이 든 버전)' : '')
              ]
                .filter(Boolean)
                .join(', ')
            }))
            .filter(c => c.how)
        : []
      const past = [this._past(work), work.halfway && this._halfway(work, work.halfway)].filter(Boolean).join('\n\n')
      this._step(work, '기억과 스킬을 살피는 중')
      await this.hermes.vet()
      // 고쳐서 다시 보낼 때 본다(_cutFrom)
      if (work.left) work.messages.findLast(m => m.who === 'teacher').left = work.left
      // 담당 설명도 전문을 이 일의 이름표로 가린 뒤에 줄인다. 이름을 가린 담당은 위임 표시에도 같은 번호를 쓴다.
      // 이 일을 맡은 에이전트가 있으면 그 글도 앱의 안내가 아니라 밖에서 온 글로 보아 함께 가린다. 자기에게 다시 맡기지
      // 않게 목록에서는 뺀다.
      const mine = work.agent && this.hermes.agents().find(a => a.seat === work.agent)
      const team = this.hermes.roles().filter(r => !r.made || r.seat !== work.agent)
      const direction = this._directionOf(work)
      const over = work.messages.findLast(m => m.who === 'agent')?.skipped
      const texts = {
        text,
        past,
        ...(over && {넘긴것: over.join('\n')}),
        ...(work.left && {뒤에서: work.left}),
        ...(next && {이어서: next}),
        projects: projects.join(', '),
        project: work.project,
        direction: direction || ''
      }
      ;(
        await this._veil(
          ended.map(m => ({text: `${m.row.slice(m.work.length + 3)}\n${spoken(m)}`, shut: this._shut(work, m)}))
        )
      ).forEach((row, n) => {
        texts['일 결과 ' + n] = row.text
      })
      // 멈춘 첫 말의 앞머리도 목록에만 둔다. 분류가 없는 답을 받은 뒤에도 임시 제목은 보내지 않는다.
      if (work.named) texts.title = work.title
      else if (!first) texts.label = confirmedTitle(work)
      team.forEach(({label, does, skill}, i) => {
        if (skill) Object.assign(texts, {['담당' + i]: label, ['설명' + i]: does, ['스킬' + i]: skill})
      })
      // 맡았던 에이전트를 지웠거나, 그 글에 가릴 말이 있어 검사(vet)가 뺐다. 아테나가 잇고 한 번 알린다
      if (work.agent && !mine) {
        delete work.agent
        this.running.get(work.id).alone = true
      }
      if (mine)
        Object.assign(texts, {
          agent: mine.title,
          own: `role-${mine.seat}`,
          brief:
            `맡은 일: ${mine.does}\n\n${mine.item ? this.hermes.learned().skills.find(s => s.id === mine.item.id).own : ''}`.trim()
        })
      const taught = Object.keys(texts).filter(key => /^(담당|설명|스킬)\d+$|^(agent|brief)$/.test(key))
      // 에이전트의 글도 배운 스킬이다. 모든 일의 이름표를 보므로, 이 일에 이미 준 글이고 그 뒤로 다른 일이 새 이름을 알지
      // 않았으면(names) 그때 지운 것을 다시 쓴다.
      if (work.protect && taught.length) {
        const list = taught.map(key => texts[key])
        const mark = hashOf(JSON.stringify([list, this._namesMark(work)]))
        if (this.nameless.get(work)?.mark !== mark)
          this.nameless.set(work, {mark, list: await this._nameless(work.id, list)})
        this.nameless.get(work).list.forEach((text, n) => {
          texts[taught[n]] = text
        })
      }
      const out = await this._send(work, texts)
      const roles = team.map((role, i) => {
        if (!role.skill) return role
        const does = out.texts['설명' + i]
        return {
          seat: role.seat,
          label: out.texts['담당' + i] === role.label ? role.label : '담당' + (i + 1),
          does: work.protect ? cut(does, 80) : does.slice(0, 80),
          skill: out.texts['스킬' + i] === role.skill ? role.skill : undefined
        }
      })
      await this._ready(work)
      const recap = work.recap && out.texts.past
      // recap은 고쳐서 다시 보낼 때 본다(_cutFrom)
      if (recap) {
        work.messages.findLast(m => m.who === 'teacher').recap = true
        await this.carry(work)
      }
      work.recap = false
      const forms = Object.values(work.desk.forms)
        .filter(f => !f.shared)
        .map(f => f.as)
      const shared = Object.values(work.desk.forms)
        .filter(f => f.shared)
        .map(f => f.as)
      // 메인이 시킨 일은 메인이 지난 일을 이미 보았다. 바로 연 일은 첫 말에 스스로 보게 한다.
      const spoke = work.messages.filter(m => m.who === 'teacher')
      const look = !main && spoke.length === 1 && !spoke[0].via && pasts.length > 0
      // 에이전트의 글은 그 대화에 아직 주지 않았거나 바뀌었을 때만 보내고, 나머지 말에는 누구인지만 붙인다.
      this._squeezed(work)
      const brief = mine && hashOf(`${work.session}\n${texts.agent}\n${texts.brief}`)
      const fresh = mine && work.briefed !== brief
      if (fresh) work.messages.findLast(m => m.who === 'teacher').brief = true // 고쳐서 다시 보낼 때 본다(_cutFrom)
      // 다시 보낼 때는 이미 놓여 있어 이번에 놓은 것(out)으로 세지 않는다
      const asked = work.messages.findLast(m => m.who === 'teacher')
      const newer =
        !first || work.messages.some(m => m.who === 'teacher' && m !== asked)
          ? asked.files.map(name => work.desk.sources[name]).filter(Boolean)
          : []
      const turned = this._newDirection(work, direction)
      const prompt = prompts.general({
        out,
        work,
        recap,
        first,
        forms,
        shared,
        filled: work.documents
          .filter(d => d.versions.at(-1).localRoster && work.desk.files[d.name])
          .map(d => work.desk.files[d.name].name),
        raws: this._raws(work).map(file => path.basename(file)),
        roles,
        look,
        changed: turnedBack
          .filter(({doc}) => work.desk.files[doc.name]?.sent === doc.versions.at(-1).hash)
          .map(({doc, how}) => ({name: work.desk.files[doc.name].name, how})),
        fresh: newer,
        timed: Boolean(asked.timed),
        called: this._called(work, text, team),
        late: this._unguided(work),
        place: this.folders.told(work, this.running.get(work.id).beside),
        main: main
          ? {
              files: this._given(work).map((name, n) => `f${n + 1} ${name}`),
              ended: ended.map((m, n) => prompts.numbered(m.work, out.texts['일 결과 ' + n]))
            }
          : null,
        agent: mine && {fresh, skill: out.texts.own === texts.own ? texts.own : ''},
        plan: planOnly(work),
        planned: Boolean(work.messages.filter(m => m.who === 'teacher').at(-2)?.plan),
        direction: turned && out.texts.direction,
        passed: out.texts.넘긴것,
        left: out.texts.뒤에서,
        next: out.texts.이어서,
        auto: asked.auto
      })
      this._step(work, 'AI의 답을 기다리는 중')
      // 메인의 도구는 답하는 동안만 받는다(_reply)
      const run = this.running.get(work.id)
      const options = {budget: this.budget, text, roles, live: true, ...(turned && {direction})}
      run.open = main
      const {raw, left, failed} = await finish(
        run,
        await this._tell(work, prompt, out, options).catch(error => {
          run.open = false
          throw error
        }),
        {
          asks: raw => summary(raw).asks.length > 0,
          // 명단이나 기억이 바뀌었으면 이 대화로 더 보내지 않고, 줄 세운 말이 있으면 그 말이 먼저다. 도구가 새 이름을 찾은
          // 것(learned)은 막지 않는다. 이어 시키는 말에는 밖에서 온 글이 없다
          // 계획만 세우는 말의 할 일은 시작하라고 한 뒤에 할 것이다. 보호를 바꾸기로 했으면 앞의 상태로 더 보내지 않는다.
          able: () =>
            !work.stale &&
            !this._naming(work) &&
            !this._waiting(work) &&
            !planOnly(work) &&
            work.shieldNext === undefined,
          again: () => {
            this._step(work, '남은 할 일을 이어서 하는 중')
            return this._tell(
              work,
              prompts.more(),
              {...out, texts: {}, files: []},
              {...options, direction: undefined, text: '', more: true}
            )
          }
        }
      ).finally(() => {
        run.open = false
      })
      ended.forEach(m => {
        m.read = true
        m.with = asked.at
      })
      delete work.left
      asking.saw = saw
      if (mine) work.briefed = brief
      const back = await this._restoreTexts(work, {raw, ...left})
      let {text: answer, missed, ...more} = summary(back.texts.raw)
      const later = work.messages.some(m => m.who === 'agent')
      // 첫 답에는 [분류] 자리에 [세특]처럼 업무 이름을 적을 때가 있다. 그 뒤의 "[1교시] 국어 | 3-2"는 답의 글이다
      const found = answer.match(
        first && !later
          ? /(?:^|\n)\[[^\]\n]+\][ \t]*([^|\n]+)\|[ \t]*([^|\n]+)\s*$/
          : /\n?\[분류\]\s*([^|\n]+)\|\s*([^\n]+)\s*$/
      )
      if (found && !main && (first || !found.index || found[0][0] === '\n')) {
        answer = answer.slice(0, found.index).trim()
        // 분류는 첫 답에서만 받는다. 그 뒤에 옮기는 것은 교사가 화면에서 하거나 app_change로 확인받는다. 답 끝의 한 줄로 바꾸면
        // 교사가 정한 프로젝트가 말없이 바뀌고, 실명 문서의 사본이 그 프로젝트의 폴더로 간다.
        if (first) {
          if (!work.aimed) work.project = this._projectName(found[1])
          delete work.aimed
          // 이름이 든 프로젝트 이름은 다른 일을 맡길 때 보내지 않는다.
          work.shareable = raw.includes(`] ${work.project}`)
        }
        if ((first || !work.classifiedTitle) && !work.named)
          Object.assign(work, {title: cut(found[2].trim(), 60), classifiedTitle: true})
        if (!first && !answer) answer = `프로젝트는 "${work.project}", 일 이름은 "${work.title}"입니다.`
        // 분류 줄만 적고 옮겼다고 말한 것. 옮기는 상자를 띄웠으면 그 상자가 말해 준다
        else if (
          !first &&
          later &&
          this._projectName(found[1]) !== work.project &&
          !work.changes?.some(c => 'project' in c.args)
        )
          answer += `\n\n(${work.project ? `이 일은 아직 "${work.project}" 프로젝트에 있습니다.` : '이 일은 아직 프로젝트에 넣지 않았습니다.'} 옮기려면 이 일의 "⋯"에서 "다른 프로젝트로 옮기기"를 누르세요.)`
      }
      if (!answer.trim())
        answer = missed
          ? '맞추지 못한 문서가 있습니다.'
          : '일은 끝났지만 답 글이 비어 있습니다. 필요하면 다시 물어봐 주세요.'
      await this.hermes.vet()
      answer += this._vetted()
      if (this.running.get(work.id).alone)
        answer += '\n\n이 일을 맡았던 에이전트가 없어 아테나가 이어서 했습니다. 지웠거나 꺼 둔 에이전트입니다.'
      const {changed, unknown: marks, skipped} = await this._collect(work, '아테나가 만듦')
      const unknown = [...new Set([...prior, ...back.unknown, ...marks])]
      // AI가 만들었다고 답할 때가 있다
      if (run.broke && !changed.length) answer += '\n\n문서 도구가 실패했고, 이번에 새로 만들거나 고친 문서는 없습니다.'
      const undone = remaining(planOnly(work) ? [] : left.map((_, n) => back.texts[n]), run.full)
      return {
        text: answer + leftover(unknown) + untaken(skipped),
        ...more,
        documents: changed,
        ...(missed && {missed}),
        ...(failed ? {failed} : undone && {left: undone})
      }
    }
    _doc(work, name) {
      const doc = work.documents.find(d => d.name === name)
      if (!doc) throw new WorkError('없는 문서입니다.')
      return doc
    }
    _nextFile(work, doc) {
      // 이미 있는 파일은 지우지 않고 다음 번호를 쓴다. 기록되지 못한 판일 수 있다.
      for (let n = (doc.versions.at(-1)?.n || 0) + 1; ; n++) {
        const file = path.join(doc.name, `${n}${path.extname(doc.name)}`)
        if (!fs.existsSync(this.folder(work, VERSIONS, file))) return {n, file}
      }
    }
    // 새 판을 결과 폴더의 최신본으로 올린다. 지금 파일을 먼저 옆으로 옮겨 확인하므로
    // 그 사이 한글에서 저장한 내용을 덮어쓰지 않는다.
    // hold: AI가 고친 것. 고치기 전에 묻기를 켰고 있던 문서를 고친 것이면, 교사의 파일도 판 목록도 그대로 두고 문서에
    // 기다리는 판(doc.pending)으로만 적어 둔다.
    // 판 목록에는 교사의 파일에 들어간 판만 있어, 검산, 도구, 내보내기, 다음 요청은 적용된 것만 본다.
    // 새 문서, 예약한 일, 도구, 교사가 직접 누른 되돌리기는 묻지 않는다.
    _publish(work, doc, made, {hold = false, halt, ...extra}) {
      const source = this.folder(work, VERSIONS, made.file)
      const target = this.folder(work, RESULTS, doc.name)
      const latest = doc.versions.at(-1)
      if (latest?.n > made.n) {
        fs.rmSync(source, {force: true})
        throw new WorkError(
          '그사이 다른 프로그램에서 저장한 새 버전이 있어 바꾸지 않았습니다. 확인하고 다시 해 주세요.'
        )
      }
      flush(source) // 전원이 나가도 판이 빈 파일로 남지 않게 한다
      const version = {
        n: made.n,
        file: made.file,
        hash: hash(source),
        at: now(),
        ai: hold,
        ...(latest?.setuk && {setuk: latest.setuk}),
        ...exam.keep(latest),
        ...extra
      }
      const tool = isTool(doc, version)
      const canHold = hold && latest && !work.timed && !tool
      const linked = this.running.get(work.id)?.linked
      if (canHold && linked?.pending?.reason && !this.confirming?.())
        version.after = {name: linked.doc.name, n: linked.pending.n}
      if (canHold && (linked?.pending || this.confirming?.())) {
        if (fs.existsSync(target) && hash(target) !== latest.hash && !this._halved(target)) {
          fs.rmSync(source, {force: true})
          throw new WorkError(
            '다른 프로그램에서 저장한 내용이 있어 바꾸지 않았습니다. 새 버전을 확인하고 다시 말해 주세요.'
          )
        }
        doc.pending = version
        this.save(work)
        return
      }
      try {
        if (canHold && halt) throw halt
        this._place(work, doc, source, latest, !canHold)
      } catch (error) {
        if (!canHold || !error.placement) throw error
        const why = this._later(work, doc, error)
        doc.pending = {...version, locked: error.placement === 'locked', reason: error.placement, why}
        this.save(work)
        return why
      }
      doc.versions.push(version)
      this._copyOut(work, doc, version)
      // 도구는 교사의 결과 폴더에 두지 않는다. 거기서 눌러 열면 브라우저에서 가두지 않은 채 돈다
      if (tool) fs.rmSync(target, {force: true})
      this.save(work)
    }
    // 새 판을 교사의 결과 폴더에 놓는다. 그 자리의 파일이 latest와 다르면(한글에서 저장함) 바꾸지 않는다. drop: 못 놓았을
    // 때 새 판 파일을 지울지.
    _place(work, doc, source, latest, drop) {
      const target = this.folder(work, RESULTS, doc.name)
      const aside = this.folder(work, VERSIONS, doc.name, `옮김-${randomUUID()}`)
      let moved = false
      try {
        if (fs.existsSync(target)) {
          if (!latest && hash(target) === hash(source)) return // 놓은 뒤 적기 전에 꺼졌던 것이다
          if (this._halved(target)) {
            setAside(target)
            work.waiting = work.waiting?.filter(name => !same(name, doc.name))
            work.messages.push({
              who: 'app',
              at: now(),
              text: `"${doc.name}" 파일이 저장하다 만 채로 깨져 있어, 결과 폴더의 "깨진 파일" 폴더로 옮기고 새로 놓았습니다.`
            })
          } else {
            fs.renameSync(target, aside)
            moved = true
          }
          if (moved && hash(aside) !== latest?.hash)
            throw new WorkError(
              '다른 프로그램에서 저장한 내용이 있어 바꾸지 않았습니다. 새 버전을 확인하고 다시 말해 주세요.'
            )
        }
        put(source, target, true)
      } catch (error) {
        if (drop) fs.rmSync(source, {force: true})
        this._recover(work, doc)
        if (error instanceof WorkError) throw work.locked?.includes(doc.name) ? new WorkError(SEALED) : error
        const [placement, reason] = ['EBUSY', 'EPERM', 'EACCES'].includes(error.code)
          ? ['locked', '문서가 열려 있거나 쓰기 권한이 없습니다. 문서를 닫고 권한을 확인한 뒤']
          : error.code === 'ENOSPC'
            ? ['space', '저장 공간이 부족합니다. 공간을 확보한 뒤']
            : ['other', '파일을 바꾸지 못했습니다. 저장 위치를 확인한 뒤']
        throw Object.assign(
          new WorkError(reason + (drop ? ' 다시 시도해 주세요.' : ' 적용을 눌러 주세요. 새 버전은 보관했습니다.')),
          {placement, lead: reason}
        )
      }
      // 그 사이 달라졌으면 남겨 두고 다음에 판으로 올린다
      if (moved && hash(aside) === latest.hash) fs.rmSync(aside, {force: true})
    }
    // 못 넣은 새 판이 기다리는 까닭과 할 일. 저절로 다시 넣는 것(_putPending)과 교사가 적용할 시험지를 나눠 적는다
    _later(work, doc, {lead, message}) {
      return lead && !exam.isExam(work, doc)
        ? `${lead} 아테나로 돌아오시면 고친 내용이 저절로 들어갑니다. 새 버전은 보관했습니다.`
        : message
    }
    // 결과 파일을 지금 바꿀 수 있는지. 한글에서 열려 있으면 윈도는 이름도 바꾸지 못하게 한다. 함께 바꿀 문서 가운데 하나만
    // 바뀌지 않게 먼저 본다
    _movable(work, doc) {
      const target = this.folder(work, RESULTS, doc.name)
      const aside = this.folder(work, VERSIONS, doc.name, `옮김-${randomUUID()}`)
      if (!fs.existsSync(target) || this._halved(target)) return
      if (hash(target) !== doc.versions.at(-1)?.hash)
        throw new WorkError(
          `다른 프로그램에서 "${doc.name}" 문서에 저장한 내용이 있어 바꾸지 않았습니다. 새 버전을 확인하고 다시 말해 주세요.`
        )
      try {
        fs.renameSync(target, aside)
        swap(aside, target, true)
      } catch (error) {
        this._recover(work, doc)
        console.error(error)
        throw Object.assign(
          new WorkError(`"${doc.name}" 문서가 열려 있거나 쓰기 권한이 없습니다. 문서를 닫고 다시 눌러 주세요.`),
          {placement: 'locked'}
        )
      }
    }
    // 시험지의 두 문서 가운데 하나라도 지금 바꿀 수 없으면 그 까닭. 둘 다 기다리게 한다
    _stuck(work, name) {
      const {other} = exam.mates(name) || {}
      try {
        for (const doc of work.documents.filter(d => other && [name, other].includes(d.name))) this._movable(work, doc)
      } catch (error) {
        if (!error.placement) return error
        return Object.assign(
          new WorkError(`${error.message.replace('다시 눌러', '적용을 눌러')} 새 버전은 보관했습니다.`),
          {placement: error.placement}
        )
      }
    }
    // 저장하다 전원이 나가 깨진 결과 파일인지. 교사가 저장한 것은 온전한지로 가린다. 한글이 저장하는 도중이면 윈도에서는
    // 옮겨지지 않지만, 방금 바뀐 것은 도중으로 보고 그대로 둔다.
    _halved(file) {
      const data = fs.readFileSync(file)
      return (
        !whole(path.basename(file), data) && !sealed(data) && Math.abs(Date.now() - fs.statSync(file).mtimeMs) > 60000
      )
    }
    // 옮겨 둔 파일이 남아 있으면 제자리에 돌려놓는다. 그 자리에 새 파일이 있으면 덮어쓰지 않고,
    // 옮겨 둔 것이 아직 판에 없는 내용이면 판으로 남긴다. 이번에 안 되면 다음에 다시 한다.
    _recover(work, doc) {
      const folder = this.folder(work, VERSIONS, doc.name)
      const target = this.folder(work, RESULTS, doc.name)
      if (!fs.existsSync(folder)) return
      for (const name of fs.readdirSync(folder).filter(n => n.startsWith('옮김-'))) {
        const aside = path.join(folder, name)
        try {
          const digest = hash(aside)
          let back = true
          try {
            swap(aside, target, true)
          } catch (error) {
            if (error.code !== 'EEXIST') throw error
            back = false
          }
          if (!back && !doc.versions.some(v => v.hash === digest)) {
            const made = this._nextFile(work, doc)
            fs.copyFileSync(aside, this.folder(work, VERSIONS, made.file), fs.constants.COPYFILE_EXCL)
            flush(this.folder(work, VERSIONS, made.file))
            doc.versions.push({
              n: made.n,
              file: made.file,
              hash: digest,
              at: now(),
              note: '다른 프로그램에서 고쳐 저장함',
              ai: false,
              reviewed: false,
              ...localRoster(doc.versions.at(-1)),
              ...(doc.versions.at(-1)?.setuk && {setuk: doc.versions.at(-1).setuk}),
              ...exam.keep(doc.versions.at(-1))
            })
            this.save(work)
          }
          fs.rmSync(aside, {force: true})
        } catch (error) {
          console.error(error)
        }
      }
    }

    async view(id, name, n) {
      const work = this.get(id)
      const doc = this._doc(work, name)
      // 기다리는 판은 그 번호로 물을 때만 보인다
      const version =
        doc.pending && doc.pending.n === n ? doc.pending : doc.versions.find(v => v.n === n) || doc.versions.at(-1)
      if (isTool(doc, version))
        return {
          version: version.n,
          html: null,
          tool: {about: version.about || '', uses: (version.uses || []).map(u => u?.name || null)}
        }
      if (!/\.(hwpx|xlsx|pptx)$/i.test(name)) {
        const seen = await peek(this.folder(work, VERSIONS, version.file))
        return {version: version.n, html: null, media: seen.media, peek: seen}
      }
      const {html, spots, setuk, grade} = await this._opened(work, version)
      const kind = draftKind({setuk, grade})
      if (kind && !version.setuk) {
        version.setuk = kind
        this.save(work, work.updated)
      }
      // 교사가 고친 뒤 AI가 옛 글로 되돌리면 다시 확인받는다. 최신 판에 없는 글의 확인은 거둔다.
      if (setuk && work.sure?.[name] && version === doc.versions.at(-1)) {
        const now = setuk.rows.map(row => this._sureMark(row))
        work.sure[name] = work.sure[name].filter(mark => now.includes(mark))
      }
      for (const row of setuk?.rows || [])
        row.sure = !row.noEvidence && Boolean(row['세특']) && Boolean(work.sure?.[name]?.includes(this._sureMark(row)))
      const changes = await this._changes(work, doc, version)
      // 점수는 기다리는 것이 다 끝난 뒤에 잇는다. 그 사이 교사가 정한 점수가 빠진 채 화면에 가지 않게 한다.
      if (grade) {
        const astray = version.astray || doc.versions.findLast(v => v.astray)?.astray || []
        for (const row of this._scored(work, name, grade.rows)) row.astray = astray.includes(hashOf(row['답안']))
      }
      return {
        version: version.n,
        html,
        spots,
        setuk,
        grade,
        changes,
        prior: this._base(doc, version)?.n
      }
    }
    // 교사가 넣은 자료. 이 PC에 둔 사본을 보이기만 하고 AI에는 가지 않는다.
    viewGiven(id, name) {
      return peek(this.folder(this.get(id), SOURCES, path.basename(name)))
    }
    // 긴 문서는 그리는 데 수십 초가 들어, 그린 것을 두고 다시 열 때 쓴다. 최근 것부터 PAGES 글자까지만 둔다.
    _opened(work, version) {
      const path = this.folder(work, VERSIONS, version.file)
      const file = path + '|' + version.hash + dayOf(path)
      const old = this.pages.get(file)
      const made = old || {size: 0, page: drawn(this.folder(work), {do: 'open', path}, ['path'])}
      this.pages.delete(file)
      this.pages.set(file, made)
      if (!old)
        made.page.then(
          ({html}) => {
            made.size = html?.length || 0
            let left = PAGES
            for (const [key, {size}] of [...this.pages].reverse())
              if ((left -= size) < 0 && key !== file) this.pages.delete(key)
          },
          () => {
            if (this.pages.get(file) === made) this.pages.delete(file)
          }
        )
      return made.page
    }
    // 교사가 확인한 세특. 본 내용을 그대로 적어 두어, 문장이나 근거가 바뀌면 확인이 저절로 풀린다.
    // 같은 글이라도 영역이 바뀌면 다시 확인받는다. 세특은 전에 한 확인이 풀리지 않게 예전 표시 그대로 둔다.
    _sureMark(row) {
      return hashOf(
        JSON.stringify([
          row.spot,
          ...['학번', '이름', '세특', '근거'].map(k => row[k]),
          ...(row.area && row.area !== '세특' ? [row.area] : [])
        ])
      )
    }
    // 짚은 자리의 날짜, 인원, 금액이 다른 문서에도 적혀 있는지 미리 알린다.
    async spread(id, name, text) {
      const work = this.get(id)
      return (await document({do: 'spread', text: String(text), ...this._others(work, this._doc(work, name))})).list
    }
  }

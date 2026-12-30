// AI에게 보내는 글을 만들고 보낸다
const fs = require('node:fs')
const path = require('node:path')
const protection = require('../protect.cjs')
const {
  WorkError,
  hash,
  now,
  keep,
  document,
  SOURCES,
  RESULTS,
  VERSIONS,
  DRAFTS,
  FORMS,
  SHARED
} = require('../document.cjs')
const {masked, tally, placeholder} = require('../guard.cjs')
const {REFUSED} = require('../photos.cjs')
// MASKED: AI 폴더에서 말을 보낼 때마다 다시 읽고 가리는 파일이기도 하다
const {MASKED, isTool, folderMark} = require('../results.cjs')
const {
  TIDY,
  guideOf,
  TROD,
  MAIN,
  PICTURES,
  PHOTO,
  placedAs,
  RAW,
  needsReview,
  SCANNED,
  EMPTY_PHOTO
} = require('./common.cjs')
const {join, planOnly, prompted} = require('./messages.cjs')

// 지금 가린 글(now)이 교사가 본 글(view)만큼은 가려졌는지. 번호가 달라지거나 더 가려진 것은 괜찮다. 교사가 글(text)에
// 직접 적은 [학생1] 꼴은 가린 것이 아니다.
function covers(now, view, text) {
  const blank = s => s.replace(placeholder, mark => (text.includes(mark) ? mark : '\0'))
  const seen = blank(view)
  const [first, ...more] = blank(now).split('\0')
  const last = more.pop()
  if (last === undefined) return now === seen
  let at = first.length
  if (!seen.startsWith(first)) return false
  for (const part of more) {
    const found = seen.indexOf(part, at + 1)
    if (found < 0) return false
    at = found + part.length
  }
  return seen.length - last.length > at && seen.endsWith(last)
}

module.exports = Base =>
  class extends Base {
    // 기억한 것을 켜거나 끈다.
    turn({item, on}) {
      this.hermes.turn(item, on, () => this._unlearn())
    }
    // 꺼 둔 스킬은 살핀 뒤에 켠다. 이름으로 보이는 말이 있으면 ask(찾은 말)가 참일 때만 켠다. 켜지 않았으면 false.
    async turnChecked({item, on}, ask) {
      if (on && item.kind === 'skill') {
        const found = await this.hermes.suspect(item)
        if (found.length && !ask(found)) return false
      }
      this.turn({item, on}) // 살피는 사이 대상이 바뀌었으면 여기서 멈춘다
      return true
    }

    // 교사의 말, 받은 자료, 최신 문서를 가명으로 바꿔 AI 폴더에 놓는다. 돌려주는 글만 AI에게 보낸다.
    async _send(work, texts, {files = true, refreshed = 0} = {}) {
      if (this.running.get(work.id)?.stopped) throw new WorkError('일을 멈췄습니다.')
      if (this._edited(work).length)
        throw new WorkError('고쳐 저장하신 문서가 있습니다. 이 일의 입력칸에서 다시 보내 문서를 확인해 주세요.')
      // 다 나갈 때까지 명단을 바꾸지 않는다(relist)
      if (this.running.has(work.id)) this.running.get(work.id).sending = true
      this._step(work, work.protect ? '이름과 연락처를 바꾸는 중' : '자료를 놓는 중')
      for (const name of [SOURCES, FORMS, SHARED, RESULTS, DRAFTS])
        fs.mkdirSync(this.desk(work, name), {recursive: true})
      // 지침의 이름을 먼저 이 일의 이름표에 둔다. 새로 안 이름이 있으면 살필 때 만든 사본과 이미 놓은 사본에도 가려야
      // 한다.
      const first =
        work.protect &&
        texts.direction &&
        (await this.guard.mask(work.id, {
          ...this._everyone(work, [texts.direction]),
          texts: {direction: texts.direction}
        }))
      const learned = first && first.added.length > 0
      if (learned) work.remask = true
      // 한 번 살핀 글은 다시 알리지 않는다(privacy._send). 이번 말에서 먼저 살피거나 다시 만들기 전에 본 것을 잊지 않는다
      const run = this.running.get(work.id)
      if (run && first?.sensitive) run.sensitive = true
      // 공통 자료도 양식처럼 놓되 제 폴더에 둔다
      const forms = (work.desk.forms ??= {})
      const dir = f => (f.shared ? SHARED : FORMS)
      const list = []
      const placed = []
      const coded = []
      const review = this.running.get(work.id)?.review
      // reopen: 가린 이름을 풀어 사본을 새로 놓는다
      const listed = this.school.rosterMark()
      const relist = work.protect && (work.reopen || (listed && work.listed !== listed))
      if (relist) {
        // 명단이 바뀌거나 이름을 풀면 원본을 다시 읽는다. 편집 중인 원고와 등록 중인 양식은 사본이 최신이다.
        work.remask = true
        if (work.id !== MAIN) files = true
        for (const key of Object.keys(forms)) delete forms[key]
        for (const doc of work.documents) {
          const copy = work.desk.files[doc.name]
          if (copy && MASKED.test(doc.name) && !isTool(doc)) delete copy.sent
        }
      }
      // 이름을 바꾸다 끊기면 사본의 이름이 기록과 달라진다. 기록한 이름으로 없는 사본은 다시 놓는다. 남은 것은 아래에서
      // 치운다.
      for (const [key, name] of Object.entries(work.desk.sources))
        if (!fs.existsSync(this.desk(work, SOURCES, name))) delete work.desk.sources[key]
      for (const [key, form] of Object.entries(forms))
        if (!fs.existsSync(this.desk(work, dir(form), form.as))) delete forms[key]
      const ready = this.folder(work, '보낼 양식') // 보내는 사이 교사가 양식을 빼도 멈추지 않게 먼저 복사한다
      const read = this.folder(work, '읽은 자료')
      if (files) {
        // 이름표의 번호는 교사가 넣은 차례다
        for (const [name, {letters}] of Object.entries(work.photos || {}))
          if (!letters && fs.existsSync(this.folder(work, SOURCES, name))) this._picture(work, name)
        for (const name of fs.readdirSync(this.folder(work, SOURCES))) {
          if ((work.desk.sources[name] && !relist) || work.unseen?.includes(name)) continue
          const run = this.running.get(work.id)
          const from = this.folder(work, SOURCES, name)
          const raw = work.protect && work.raw?.includes(name) && this._stub(read, name)
          if (raw) {
            list.push({...raw, folder: this.desk(work, SOURCES)})
            placed.push({source: name, raw: from})
            continue
          }
          const made =
            review?.copies.get(name)?.input ||
            (placedAs(name) !== name &&
              (await this._plain(from, read, run, status => {
                work.status = status
                this.save(work)
              }).catch(error => {
                if (!work.protect && !run?.stopped) return false // 보호를 끈 일은 글로 바꾸지 못해도 원본을 그대로 놓는다
                // 끈 동안 받은 것이라 원본을 지우지 않고 빼기만 한다
                if (!run?.stopped && work.carried?.includes(name)) return (protection.unseen(work, name), null)
                // 처음 넣다 실패한 자료만 빼고, 명단 재검사 때는 원본을 남긴다
                if (!run?.stopped && !work.desk.sources[name] && !relist && !refreshed) {
                  fs.rmSync(from, {force: true})
                  if (work.pictures?.[name]) fs.rmSync(this.folder(work, PICTURES, work.pictures[name]), {force: true})
                }
                fs.rmSync(read, {recursive: true, force: true})
                throw error
              })))
          if (made === null) continue
          if (made && (PHOTO.test(name) || /\.pdf$/i.test(name))) {
            // 가리기 전의 원문을 일의 폴더에만 둔다. 자료 폴더를 순회할 때 AI 첨부로 섞이지 않는다.
            const raw = fs.readFileSync(made, 'utf8')
            if (raw.startsWith(SCANNED)) {
              const cache = this._ocr(work, name)
              fs.mkdirSync(path.dirname(cache), {recursive: true})
              const body = raw.slice(SCANNED.length)
              fs.writeFileSync(cache, body === EMPTY_PHOTO ? '' : body)
            }
          }
          if (made && PHOTO.test(name)) fs.appendFileSync(made, `\n\n${this._aboutPhoto(work, name)}\n`)
          list.push({
            path: made || this.folder(work, SOURCES, name),
            name: made ? placedAs(name) : name,
            folder: this.desk(work, SOURCES)
          })
          placed.push({source: name})
        }
        // 짚은 곳을 고칠 때('given')는 이번에 넣은 자료만 놓는다. skip: 교사가 이번 일에서 뺀 것
        const shelf = [
          ...this.school.forms(),
          ...this.school.shared().map(f => ({...f, shared: true, key: `${SHARED}/${f.name}`}))
        ]
        const all = files === true && !work.bare
        const skip = work.skip || []
        for (const name of all ? Object.keys(forms) : [])
          if (skip.includes(name) || !shelf.some(f => (f.key || f.name) === name && f.hash === forms[name].hash)) {
            fs.rmSync(this.desk(work, dir(forms[name]), forms[name].as), {force: true})
            delete forms[name]
          }
        for (const form of all ? shelf : []) {
          const from = path.join(ready, dir(form), form.name)
          if (forms[form.key || form.name] || skip.includes(form.key || form.name)) continue
          fs.mkdirSync(path.dirname(from), {recursive: true})
          if (!(form.shared ? this.school.copyShared(form.name, from) : this.school.copyForm(form.name, from))) continue
          if (work.desk.torn?.[form.key || form.name] === hash(from)) continue // 깨져서 뺀 것. 다시 넣으면 놓는다
          list.push({path: from, name: form.name, folder: this.desk(work, dir(form)), form: true})
          placed.push({form})
        }
        for (const doc of all || relist ? work.documents : []) {
          const latest = doc.versions.at(-1)
          const copy = work.desk.files[doc.name]
          // 코드에는 학생 자료가 없어 가리지 않고 그대로 놓는다. 되돌렸거나 다른 PC에서 가져온 뒤에도 AI가 최신 코드를
          // 읽는다
          if (isTool(doc)) {
            const as =
              copy?.name ||
              (work.protect ? `화면 도구 ${work.documents.filter(d => isTool(d)).indexOf(doc) + 1}.html` : doc.name)
            if (work.unseen?.includes(latest.hash)) continue
            // 끈 동안 만든 코드에는 이름이 들어 있을 수 있다
            if (work.protect && work.bared && copy?.sent !== latest.hash) {
              coded.push({doc, latest, as})
              continue
            }
            if (copy?.sent !== latest.hash) {
              fs.copyFileSync(this.folder(work, VERSIONS, latest.file), this.desk(work, RESULTS, as))
              work.desk.files[doc.name] = {name: as, sent: latest.hash, made: latest.hash}
            }
            continue
          }
          // 폴더째 만들어 묶은 것은 묶을 때의 AI 폴더(표시가 든 그대로)를 판 옆에 두었다. 교사가 판을 되돌렸으면 그
          // 폴더로 바꾼다
          if (copy?.folder) {
            const from = latest.made && this.folder(work, VERSIONS, latest.made)
            const at = this.desk(work, RESULTS, copy.name)
            if (from && copy.sent !== latest.hash && fs.existsSync(from)) {
              fs.rmSync(at, {recursive: true, force: true})
              fs.cpSync(from, at, {recursive: true})
              Object.assign(copy, {sent: latest.hash, made: folderMark(at)})
            }
            continue
          }
          // 가릴 수 없는 것은 보호를 켠 일이면 이 폴더에서 AI가 만든 것만, 교사가 되돌린 판으로 바꾼다. 교사가 고쳐 저장한
          // 판과 보호를 끈 적이 있는 일의 판에는 이름이 들었을 수 있어 놓지 않는다
          if (!MASKED.test(doc.name)) {
            const fit = !work.protect || (copy && !work.bared && !needsReview(latest))
            if (fit && copy?.sent !== latest.hash) {
              const as = copy?.name || doc.name
              fs.copyFileSync(this.folder(work, VERSIONS, latest.file), this.desk(work, RESULTS, as))
              work.desk.files[doc.name] = {...copy, name: as, sent: latest.hash, made: latest.hash}
            }
            continue
          }
          // 명단을 채운 판은 보호를 꺼도 PC에서만 쓴다. AI 폴더에는 채우기 전 빈틀만 남긴다.
          if (latest.localRoster || copy?.sent === latest.hash) continue
          if (copy) fs.rmSync(this.desk(work, RESULTS, copy.name), {force: true})
          list.push({path: this.folder(work, VERSIONS, latest.file), name: doc.name, folder: this.desk(work, RESULTS)})
          placed.push({doc: doc.name, sent: latest.hash})
        }
      }
      // 지난번에 놓다 만 사본은 치우고 다시 놓는다.
      if (relist) work.desk.sources = {}
      // 보호를 끈 일에는 글로 바꾼 것 옆에 원본도 놓는다
      const kept = [...Object.values(work.desk.sources), ...(work.protect ? [] : Object.keys(work.desk.sources))]
      const photos = () => (work.protect ? [] : Object.keys(work.desk.sources).filter(name => PHOTO.test(name)))
      for (const name of fs.readdirSync(this.desk(work, SOURCES)))
        if (!kept.includes(name)) fs.rmSync(this.desk(work, SOURCES, name), {force: true})
      for (const at of [FORMS, SHARED])
        for (const name of fs.readdirSync(this.desk(work, at)))
          if (!Object.values(forms).some(f => dir(f) === at && f.as === name))
            fs.rmSync(this.desk(work, at, name), {force: true})
      const asked = work.messages.findLast(m => m.who === 'teacher')
      // 받은 뒤에 지웠을 수 있다. 다시 하기도 모두 여기를 거친다. 한 번 보낸 말은 이 일의 이름표가 이름을 안다
      if (!asked?.sent?.length) this._here(asked?.called || [])
      const known = this._maskOptions(work)
      // 같은 일에서 방금 확정한 일반 첨부만, 놓일 이름이 모두 비어 있을 때 옮겨 쓴다.
      const copies =
        review &&
        !refreshed &&
        !learned &&
        !this.school.campus()?.url &&
        placed.filter(p => !p.form).map(p => review.copies.get(p.source))
      const reuse =
        copies &&
        copies.length === review.copies.size &&
        copies.every(f => f && !fs.existsSync(this.desk(work, SOURCES, f.name)))
          ? copies
          : null
      const send = () =>
        work.protect
          ? this.guard.mask(work.id, {marked: false, texts, files: list, reuse, ...known})
          : document({do: 'plain', texts, files: list}, this.running.get(work.id))
      // 저절로 함께 놓는 양식이 깨졌으면 그것만 빼고 다시 가린다. 다른 까닭이면 보내지 않는다
      const out = await send()
        .catch(async error => {
          const torn = []
          for (const [n, {form}] of placed.entries())
            if (
              form &&
              (await document({do: 'shown', files: [list[n].path]}, this.running.get(work.id)).then(
                () => false,
                error => !error.lost
              ))
            )
              torn.unshift(n)
          if (!torn.length || this.running.get(work.id)?.stopped) throw error
          for (const n of torn) {
            const [{form}] = placed.splice(n, 1)
            const [{path: from}] = list.splice(n, 1)
            ;(work.desk.torn ??= {})[form.key || form.name] = hash(from)
            work.messages.push({
              who: 'app',
              at: now(),
              text: `${form.shared ? '공통 자료' : '학교 양식'} "${form.name}" 파일이 깨져 읽지 못해 빼고 했습니다. "학교 양식" 창에서 다시 넣어 주세요.`
            })
          }
          return send()
        })
        .finally(() => {
          if (review) {
            this._clean(review)
            delete this.running.get(work.id).review
          }
          for (const folder of [ready, read]) fs.rmSync(folder, {recursive: true, force: true})
        })
      // 자료를 가리며 안 이름까지 견준 뒤에 놓는다
      for (const {doc, latest, as} of coded) {
        const from = this.folder(work, VERSIONS, latest.file)
        const code = fs.readFileSync(from, 'utf8')
        if (
          !(await this.guard.scan([code])).clean ||
          !(await this.guard.check(work.id, {code})).clean ||
          this._hidden().some(word => code.includes(word))
        ) {
          protection.unseen(work, latest.hash, doc.name)
          continue
        }
        fs.copyFileSync(from, this.desk(work, RESULTS, as))
        work.desk.files[doc.name] = {name: as, sent: latest.hash, made: latest.hash}
      }
      if (reuse && review.sensitive) out.sensitive = true
      // 확인한 뒤 푼 말, 학생 명단, 공통 자료가 바뀌면 덜 가려질 수 있다. 까닭마다 막지 않고, 실제로 나갈 글을 교사가 본
      // 모습과 여기서 한 번 견준다. 앞에 앱이 붙인 줄은 뺀다.
      const last = work.messages.findLast(m => m.who === 'teacher')
      if (
        work.protect &&
        last?.view !== undefined &&
        texts.text?.endsWith(last.text) &&
        !covers(out.texts.text.split('\n').slice(-last.view.split('\n').length).join('\n'), last.view, last.text)
      )
        throw Object.assign(
          new WorkError('확인하셨을 때보다 덜 가려지게 되어 보내지 않았습니다. 다시 확인해 주세요.'),
          {
            uncovered: true
          }
        )
      // 확인 창이 없는 길이라 답에 알린다
      const blind = last?.timed ? out.files.flatMap((file, i) => (file.unread && placed[i].source) || []) : []
      if (blind.length) last.unread = blind
      out.files.forEach((file, i) => {
        const from = placed[i].source && this.folder(work, SOURCES, placed[i].source)
        if (placed[i].raw) Object.assign(file, {name: this._lay(from, this.desk(work, SOURCES), file.name), text: RAW})
        else if (from && !work.protect && file.name !== placed[i].source && !PHOTO.test(from))
          fs.copyFileSync(from, this.desk(work, SOURCES, placed[i].source))
        file.of = placed[i].source || placed[i].doc || placed[i].form
        const where = placed[i].source ? SOURCES : placed[i].doc ? RESULTS : dir(placed[i].form)
        file.path = this.desk(work, where, file.name)
        file.at = placed[i].source ? SOURCES : placed[i].doc ? RESULTS : '' // 자료와 결과의 이름이 같을 수 있다
        if (placed[i].source) work.desk.sources[placed[i].source] = file.name
        else if (placed[i].form) {
          const form = placed[i].form
          file.form = true
          forms[form.key || form.name] = {as: file.name, hash: form.hash, ...(form.shared && {shared: true})}
          file.name = `${form.shared ? '공통 자료' : '학교 양식'}: ${file.name}`
        } else
          work.desk.files[placed[i].doc] = {
            name: file.name,
            sent: placed[i].sent,
            made: hash(this.desk(work, RESULTS, file.name))
          }
      })
      for (const name of photos()) fs.copyFileSync(this.folder(work, SOURCES, name), this.desk(work, SOURCES, name))
      if (relist) {
        const originals = new Set([
          ...Object.values(work.desk.sources).map(name => this.desk(work, SOURCES, name)),
          ...Object.values(forms).map(form => this.desk(work, dir(form), form.as)),
          ...Object.values(work.desk.files).map(copy => this.desk(work, RESULTS, copy.name))
        ])
        const mine = this._placed(work).filter(file => !originals.has(file))
        await this._legible(work, mine, files => this.guard.reapply(work.id, files))
      }
      if (work.protect && out.added.length) work.remask = true
      const parked = []
      if (work.remask && work.protect) {
        this.save(work)
        parked.push(...(await this.school.remask(this.desk(work), work.id, this.folder(work, '치운 양식'))))
        delete work.remask
      }
      if (files) out.files.push(...(await this._words(work, known)))
      if (files === true && !work.bare)
        out.files.push(...(await this.school.place(work, this.desk(work), work.protect ? work.id : null, known)))
      if (work.protect) {
        if (work.remask) {
          // 새로 놓은 킷에서 짝을 더 배웠다. 먼저 가려 둔 말에도 그 이름이 있을 수 있다.
          Object.assign(
            out.texts,
            (await this.guard.mask(work.id, {...known, texts: out.texts, marked: true, seen: true})).texts
          )
          parked.push(...(await this.school.remask(this.desk(work), work.id, this.folder(work, '치운 양식'))))
          delete work.remask
        }
        // 이 일에서 만든 양식도 학교 양식에 넣었으면 위에서 새로 놓였다. 놓이지 않은 것만 알린다.
        const lost = [...new Set(parked)]
          .filter(name => !fs.existsSync(this.desk(work, '학교양식', name)))
          .map(name => `"${path.basename(name)}"`)
        if (lost.length)
          work.messages.push({
            who: 'app',
            at: now(),
            text: `이 일에서 만든 양식 ${lost.join(', ')}에서 이름을 다 가리지 못해 AI가 쓰지 못하게 치웠습니다. 계속 쓰려면 다시 등록해 주세요.`
          })
        // 응답 직후 앱이 꺼졌어도 과거 기록과 사본을 빠뜨리지 않도록 보내기 직전에 다시 본다.
        await this._checkAired(work)
        const dirty = await this._checkPast(work, listed)
        work.listed = listed
        delete work.reopen
        // 원본이 있는 자료·양식·결과는 원본으로 다시 가린다. 작업 중인 원고는 사본 자체가 최신이다.
        let again = false
        const renew = (where, name, clear) => {
          const file = this.desk(work, where, name)
          if (!dirty.delete(file)) return
          if (refreshed === 5) throw new WorkError('가리지 못한 자료가 있어 보내지 않았습니다.')
          fs.rmSync(file, {force: true})
          clear()
          again = true
          out.files = out.files.filter(f => f.path !== file)
        }
        for (const [key, name] of Object.entries(work.desk.sources))
          renew(SOURCES, name, () => {
            delete work.desk.sources[key]
          })
        for (const [key, form] of Object.entries(forms))
          renew(dir(form), form.as, () => {
            delete forms[key]
          })
        for (const [key, copy] of Object.entries(work.desk.files))
          renew(RESULTS, copy.name, () => {
            delete work.desk.files[key]
          })
        if (dirty.size) await this.guard.reapply(work.id, [...dirty])
        if (again) {
          this.save(work)
          // 다시 가리다 새로 안 이름이 다른 사본에 또 있을 수 있다. 더 나오지 않을 때까지 한다. 다시 놓지 않은 것도
          // 이번에 보낸 것으로 남긴다.
          const next = await this._send(work, texts, {files: true, refreshed: refreshed + 1})
          const key = f => f.of && `${f.at}/${f.of.key || f.of.name || f.of}`
          const renewed = new Set(next.files.map(key))
          next.files.unshift(...out.files.filter(f => !f.of || !renewed.has(key(f))))
          next.sensitive ||= out.sensitive
          next.local ||= out.local
          return next
        }
      }
      delete work.since
      this.save(work)
      if (run) out.sensitive = run.sensitive ||= out.sensitive
      return out
    }
    // AI에게 말하고, 나간 글을 그대로 남긴다. 보내기 전에 막히면 남기지 않는다.
    // files는 AI가 열 수 있게 놓은 자료, used는 AI가 실제로 열거나 찾은 것이다.
    async _tell(work, {text: prompt, told}, out, options) {
      const last = work.messages.findLast(m => m.who === 'teacher')
      // kept: 한 번 적은 뒤에 없어졌으면 그 안의 일을 교사가 지운 것이라(_unsee) 다시 적지 않는다
      let file
      let item
      let kept = false
      const note = more => {
        if (file && (!kept || fs.existsSync(file))) {
          keep(file, JSON.stringify(Object.assign(item, more), null, 1))
          kept = true
        }
      }
      if (work.protect) {
        const {mine, text} = this.hermes.soulText()
        // 앱이 쓴 안내문은 빼고 밖에서 온 글만 본다(prompts.cjs)
        const {left} =
          !told.length && !mine
            ? {left: []}
            : await this.guard.check(work.id, {
                ...Object.fromEntries(told.map((text, n) => ['told' + n, text])),
                ...(mine && {soul: text})
              })
        if (mine && (left.includes('soul') || !(await this.hermes.safeText(text)))) {
          this._unlearn(true) // 같은 말투로 미리 열어 둔 대화도 고친 뒤에는 잇지 않는다
          throw new WorkError(
            '저장된 말투와 태도에 가릴 말이 있어 보내지 않았습니다. 설정에서 "말투와 태도"를 고친 뒤 다시 해 주세요.',
            'again'
          )
        }
        if (left.some(key => key !== 'soul')) throw new WorkError('가리지 못한 말이 있어 보내지 않았습니다.')
      }
      // 이번에 보내는 글(text)이 교사가 직접 친 그 말일 때만 교사의 말로 적는다. 메인 대화가 시킨 말(via), 앱이 이어서
      // 시키는 말(다른 문서 맞추기),
      // 앱이 넣어 둔 기억 정리 글은 적지 않는다. 교사가 적어 둔 예약 글은 교사의 말이다.
      const own = last && !last.via && !last.passed && last.text !== TIDY && options.text === last.text
      // 보내지 않고 다시 만들면(_fresh) 먼저 놓은 자료는 또 놓지 않는다. 그것도 이번에 보낸 것으로 남긴다
      const run = this.running.get(work.id)
      const placed = (run.placed ??= new Map())
      for (const {at = '', name, text, form, unread} of out.files)
        placed.set(`${at}/${name}`, {name, text, form, unread})
      // 초안에서 찾은 수 대신 이번에 나갈 안내와 사본에 실제로 쓰인 짝만 센다.
      let marks, shared
      if (work.protect) {
        const all = [...placed.values()]
        // 안내문 자체에도 가명 예시가 있다. 가리개가 돌려준 글 중 실제로 붙인 것만 본다.
        const sent = Object.values(out.texts).filter(
          s => s.includes('[') && (prompt.includes(s) || prompt.includes(JSON.stringify(s)))
        )
        const going = [...sent, ...all.flatMap(f => [f.name, f.text])]
        let known
        if (this.guard.features?.has('review') === false) {
          // 핵심 가리개도 전에 내준 표기는 되돌리고, 내준 적 없는 표기는 unknown으로 알려 준다.
          known = new Set(
            going.flatMap(text =>
              [...text.matchAll(placeholder)]
                .filter(m => m[1] !== this.guard.literalKind && this.guard.kinds.has(m[1]))
                .map(m => m[0])
            )
          )
          if (known.size) for (const mark of (await this.guard.restore(work.id, [...known])).unknown) known.delete(mark)
        } else {
          const {pairs} = await this.guard.review(work.id)
          known = new Set(pairs.filter(p => p.kind !== this.guard.literalKind).map(p => p.fake))
        }
        shared = masked(
          known,
          all.filter(f => f.form).flatMap(f => [f.name, f.text])
        )
        marks = masked(known, going)
        out.count = tally(marks, this.guard.literalKind)
      }
      const pictures = last ? await this._pictures(work, last.text) : null
      const changed = () => {
        if (work.stale || (options.more && last.talk !== work.session))
          throw Object.assign(new WorkError('기억이나 학생 명단이 바뀌어 다시 준비합니다.', 'again'), {stale: true})
      } // _fresh가 받아 다시 만든다. 이어 시키는 말(more)은 앞의 답을 받은 대화에만 보낸다
      const answer = await this.ask(work, prompt, {
        ...options,
        pictures,
        onAgain: changed,
        said: own ? out.texts?.text || '' : '',
        passed: last?.via && !last.auto && options.text === last.text ? out.texts?.text || '' : '',
        onUsed: used => note({used}),
        onSend: (left = []) => {
          changed()
          run.sending = false
          // 앱이 갑자기 꺼져 옮기지 못한 것은 지난번에 쓴 도구다.
          this._addUsed(work, left)
          file = this.folder(work, '보낸 것', `${++work.sent}.json`)
          fs.mkdirSync(path.dirname(file), {recursive: true})
          if (run.trail) Object.assign(run.trail, {n: work.sent, to: this.folder(work, TROD, `${work.sent}.json`)})
          this.running.get(work.id).added = (text, via) => note(join(item, text, via))
          // 기억과 스킬 목록에서 이름을 지워 준 글(_checkAired)
          run.aired = texts => note({aired: [...new Set([...(item.aired || []), ...texts])]})
          item = {at: now(), ...(pictures?.went && {pictures: pictures.labels}), ai: work.ai || 'chatgpt'}
          // opened: 이 대화를 열며 안내를 따로 준 차례
          const {text: guide, mark} = guideOf(work)
          const inside = prompt.includes(guide)
          const opened = !inside && work.guided === mark && work.told !== work.session
          note({
            ...(!inside && {guide: opened ? guide : ''}),
            text: prompt,
            said: out.texts?.text,
            files: [...placed.values()].map(({name, text, unread}) => ({name, text, unread})),
            count: out.count,
            used: []
          })
          if (pictures?.went) this._keepPictures(work, pictures.blocks)
          placed.clear()
          // 보내지 않고 다시 만든 것은 세지 않는다
          if (marks) {
            run.marks = new Set([...(run.marks || []), ...marks])
            run.shared = new Set([...(run.shared || []), ...shared])
          }
          const count = {...(run.marks ? tally(run.marks, this.guard.literalKind) : out.count)}
          // 다시 할 때는 이미 놓은 자료를 세지 않는다
          if (last.sent)
            for (const [kind, n] of Object.entries(last.count || {})) count[kind] = Math.max(n, count[kind] || 0)
          Object.assign(last, {
            sent: [...(last.sent || []), work.sent],
            talk: work.session,
            count,
            sharedCount: run.shared?.size,
            sensitive: last.sensitive || out.sensitive,
            local: out.local,
            answered: false
          })
          if (inside) {
            work.guided = mark
            last.guide = true
          }
          if (inside || opened) work.told = work.session
          // 말에는 그 앞의 것을 적어 두어, 고쳐서 다시 보낼 때 거기로 되돌린다(_cutFrom)
          if (options.direction !== undefined) {
            last.direction ||= work.direction || {}
            work.direction = {talk: work.session, text: options.direction}
          }
          this.save(work)
        }
      }).catch(error => {
        if (run.blinded) {
          delete work.eyeless
          delete run.blinded
        } // 글자만 보내도 안 됐으니 그림 때문이 아니다
        else if (pictures?.went && !run.began && !run.stopped && REFUSED.test(run.line?.failed()?.reason)) {
          // 그림이 든 말이 남은 대화로는 다음 말도 거절당한다. 새 대화로 글자만 다시 보낸다(_fresh)
          work.eyeless = this.modelFor(work)
          run.blinded = last.resent = true
          this._renew(work)
          throw Object.assign(new WorkError('그림을 빼고 다시 준비합니다.', 'again'), {stale: true})
        }
        throw error
      })
      delete run.blinded
      if (pictures) this._looked(work, run, pictures)
      last.answered = true
      this.save(work)
      return answer
    }
    // 바로 전할 말(soon)을 보낸 차례대로 하는 일에 끼워 넣는다. AI가 도구를 쓰기 시작할 때마다, 그리고 줄이 바뀔 때
    // 부른다. 지금 넣을 수 없으면 그대로 두고 다음 도구를 기다린다.
    // 끝난 뒤에 전하기로 한 말은 앞질러 간다. 교사가 나중에 하라고 한 말이라 지금 하는 일에 덧붙인 말이 기다릴 까닭이
    // 없다.
    // 바로 전하려 했지만 자료나 새 이름 때문에 기다리는 말(why)은 앞지르지 않는다. 뒤의 말이 그 말이나 자료를 가리킬 수
    // 있다.
    _cutIn(id) {
      const work = this.works.get(id)
      const list = work?.queued || []
      const n = list.findIndex(q => q.soon || q.why || q.held)
      if (
        !list[n]?.soon ||
        list[n].held ||
        work.paused ||
        this.closing ||
        this.relisting ||
        this.cutting.has(id) ||
        !this.running.get(id)?.line?.using
      )
        return
      this.steer(id, n, list[n].text).catch(error => {
        if (!error.wait) console.error(error)
      })
    }
    // 줄에 선 말을 지금 전할지(on) 하는 일이 끝난 뒤에 전할지 바꾼다. 지금 전하기로 고른 말은 기다리는 다른 말보다 앞에
    // 둔다.
    hurry(id, n, text, on = true) {
      const work = this.get(id)
      const list = work.queued || []
      const item = list[n]
      if (!item || (item.text ?? item) !== text || item.held) return // 그새 전해졌다
      const {soon, why, ...rest} = typeof item === 'string' ? {text: item} : item
      const others = list.filter((_, k) => k !== n)
      const next = {...rest, ...(on && prompted(rest, work))}
      if (on) {
        const at = others.findLastIndex(q => q.soon) + 1
        others.splice(at, 0, next)
      } else others.splice(n, 0, next)
      work.queued = others
      this.save(work, work.updated)
      this._cutIn(id)
    }
    // 줄 세운 말 하나를 하는 일에 지금 끼워 넣는다. 보호를 켠 일은 보내는 말과 똑같이 가리고, 나간 글도 남긴다. 전하지
    // 못하면 줄에 까닭과 함께 되돌린다.
    // AI가 도구를 쓰는 동안에만 받는다. 답을 쓰는 중에 넣으면 헤르메스가 쓰던 답에 새 답을 이어 붙인다. 새 이름이 나온
    // 말은 앞의 대화도 다시 살펴야 해 다음 말로 보낸다.
    // AI가 보기 전에 일을 멈춘 말은 헤르메스가 들고 있다가 다음 말과 함께 전한다. 대화를 새로 열면 지난 대화(_past)에
    // 넣어 전한다.
    async steer(id, n, text) {
      const work = this.get(id)
      const run = this.running.get(id)
      const list = work.queued || []
      const item = list[n]
      if (!item || (item.text ?? item) !== text || item.held || item.files?.length || item.carry?.length || item.spot)
        throw new WorkError('이 말은 일이 끝난 뒤에 전합니다.')
      // why: 이 일이 끝나기 전에는 전할 수 없는 까닭. 없으면 다음 도구를 쓸 때 다시 해 본다
      const later = why =>
        Object.assign(new WorkError('지금은 끼워 넣을 수 없어 이 일이 끝나면 바로 전합니다.'), {wait: true, why})
      const put = why => ({...(typeof item === 'string' ? {text} : item), soon: undefined, why})
      // 가리는 사이 줄이 바뀔 수 있어 자리를 다시 찾는다. 그새 빼거나 미룬 말이면 거짓이고 줄은 그대로 둔다
      const swap = (...to) => {
        const at = (work.queued || []).indexOf(item)
        if (at < 0) return false
        work.queued = work.queued.toSpliced(at, 1, ...to)
        this.save(work)
        return true
      }
      const never = why => {
        if (item.soon) swap(put(why))
        return later(why)
      }
      // 일반 전송에서만 대화를 새로 잇고 저장 검사를 동기화하며, 확인한 모습과 견준다.
      if (
        item.hide?.length ||
        item.free?.length ||
        item.ignored?.length ||
        item.called?.length ||
        item.view !== undefined
      )
        throw later()
      if (work.shieldNext) throw later() // 켜기로 했으면 켠 뒤에 가려서 보낸다
      if (!run?.added || run.stopped || run.steering) throw later()
      // 계획만 세우는 동안 끼워 넣은 시킬 말은 도구가 막히고, 하는 일에 끼워 넣은 계획만 세우라는 말은 막히지 않는다
      if (Boolean(item.plan) !== planOnly(work)) throw never('진행 방식이 달라')
      if (run.learned) throw never('일하는 중에 새 이름이 나와')
      if (this._pointed(work)) throw never('선택한 곳을 고치는 중이라')
      // 바뀐 지침은 다음 말에 함께 간다
      if (this._newDirection(work, this._directionOf(work))) throw never('프로젝트 지침이 바뀌어')
      // 새 AI에게 다음 말로 보낸다. 교사가 바꿨거나, 사용량이 차서 정해 둔 AI가 대신한다
      if (id === MAIN && ((work.ai || 'chatgpt') !== this.using() || (item.ai || this.ai) !== this.ai))
        throw never('쓰는 AI가 바뀌어')
      // 늘 묻기의 물음은 도구가 시작했다는 소식보다 먼저 온다
      const using = () => run.line?.using || this.permits.get(id)?.length
      if (!using() && !run.line?.saying) throw later() // 아직 답을 쓰지 않는다
      if (!using()) throw new WorkError('지금은 답을 쓰고 있어 이 답이 끝나면 바로 전합니다.')
      // 한 번에 하나씩 전한다. 가리는 사이 일이 끝나도 뒤에 선 말이 먼저 가지 않는다
      let gone = false
      run.steering = true
      this.cutting.add(id)
      try {
        let sent = text
        let out = null
        if (work.protect) {
          out = await this.guard.mask(id, {...this._maskOptions(work, item.via), marked: false, texts: {text}})
          sent = out.texts.text
          if (out.added.length) {
            run.learned = true
            if (id !== MAIN) work.remask = true
            throw later('처음 나온 이름이 있어')
          }
          if ((await this.guard.check(id, {prompt: sent})).left.includes('prompt'))
            throw new WorkError('가리지 못한 말이 있어 보내지 않았습니다.')
        }
        // 가리는 사이 명단이나 기억이 바뀌었으면 바뀐 것으로 다음에 전한다
        if (run.learned || work.stale) throw later('가릴 이름이 바뀌어')
        if (run.stopped || work.paused || this.running.get(id) !== run || !using()) throw later()
        // 가리는 데 오래 걸릴 수 있어 줄에서는 이제야 뺀다. 그사이 앱이 꺼져도 말이 남는다
        if (!(gone = swap())) throw later()
        run.steered = true
        run.added(sent, Boolean(item.via)) // 보내기 전에 적는다. 보내다 끊겨도 나갔을 수 있다
        await run.line.steer(
          `(${item.via ? '메인 대화가' : '교사가'} 일하는 중에 덧붙인 말)\n${sent}`,
          item.via ? '' : sent
        )
        const last = work.messages.findLast(m => m.who === 'teacher')
        const count = {...last.count}
        for (const [kind, k] of Object.entries(out?.count || {})) count[kind] = (count[kind] || 0) + k
        Object.assign(join(last, text, Boolean(item.via)), {
          count,
          sensitive: last.sensitive || Boolean(out?.sensitive)
        })
        this.save(work)
      } catch (error) {
        if (error.wait) {
          if (error.why) swap(put(error.why))
          throw error
        }
        if (!(error instanceof WorkError)) console.error(error)
        if (!gone && !swap()) return // 그새 뺐거나, 멈춘 일의 말이라 끝난 뒤에 전할 말로 돌아갔다
        work.queued = [
          {
            ...(typeof item === 'string' ? {text} : item),
            held: error instanceof WorkError ? error.message : '전하지 못했습니다.'
          },
          ...(work.queued || [])
        ]
        this.save(work)
        this.emit('held', work)
      } finally {
        run.steering = false
        this.cutting.delete(id)
        this._arrived(work)
        setImmediate(() => (this.running.has(id) ? this._cutIn(id) : this._next(work)))
      }
    }
    // 한글 등에서 저장한 최신 판만 확인한다. 이미 확인한 판은 다시 첨부하지 않는다.
    _edited(work) {
      if (!work?.protect) return []
      return work.documents.flatMap(doc => {
        const version = doc.versions.at(-1)
        return !version.localRoster && MASKED.test(doc.name) && !isTool(doc) && needsReview(version)
          ? [{name: doc.name, version, path: this.folder(work, VERSIONS, version.file)}]
          : []
      })
    }
  }

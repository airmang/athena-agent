// 채점과 세특, 글자 확인
const fs = require('node:fs')
const path = require('node:path')
const {WorkError, same, hashOf, now, document, SOURCES, RESULTS, VERSIONS} = require('../document.cjs')
const {PHOTO, safe, draftKind} = require('./common.cjs')

// 정한 점수는 줄의 자리가 아니라 학생과 항목으로 잇고, 정할 때 본 답안과 배점, 기준의 지문을 함께 적는다. 달라지면 다시
// 볼 것이 된다. AI의 제안은 지문에 넣지 않는다.
const scoreKey = row => JSON.stringify(['학번', '이름', '항목'].map(k => row[k]))
const scoreMark = row => hashOf(JSON.stringify(['학번', '이름', '항목', '답안', '배점', '채점 기준'].map(k => row[k])))
const cannotScore = (row, score) =>
  row.blocked ||
  (typeof score === 'number' && score >= 0 && score <= row.배점
    ? ''
    : `점수는 0점부터 ${row.배점}점까지 정할 수 있습니다.`)

module.exports = Base =>
  class extends Base {
    sure({id, name, row, on}) {
      if (on && (row.noEvidence || !row['근거']?.trim() || !row['세특']?.trim()))
        throw new WorkError('근거와 초안이 있는 학생만 확인할 수 있습니다.')
      const work = this.get(id)
      const mark = this._sureMark(row)
      const rest = (work.sure?.[name] || []).filter(m => m !== mark)
      this._doc(work, name)
      work.sure = {...work.sure, [name]: on ? [...rest, mark] : rest}
      this.save(work)
    }
    // 교사가 채점표에서 정한 점수. AI가 쓰는 엑셀이 아니라 일 기록에 적으므로 AI는 바꿀 수 없다. 화면에서 교사가 누를
    // 때만 부른다. off면 지운다.
    score({id, name, row, score, off}) {
      const no = !off && cannotScore(row, score)
      if (no) throw new WorkError(no)
      const work = this.get(id)
      const key = scoreKey(row)
      const before = {grades: work.grades, asked: work.asked}
      const {[key]: had, ...rest} = work.grades?.[name] || {}
      this._doc(work, name)
      work.grades = {
        ...work.grades,
        [name]: off ? rest : {...rest, [key]: {score, mark: scoreMark(row), hint: row['제안 점수'], at: now()}}
      }
      // 말로 올려 둔 점수보다 직접 정한 것이 먼저다
      if (work.asked?.[name]) work.asked = {...work.asked, [name]: work.asked[name].filter(a => scoreKey(a) !== key)}
      try {
        this.save(work)
      } catch (error) {
        Object.assign(work, before) // 저장하지 못했다고 알린 점수가 다음 저장에 섞이지 않게 한다
        throw error
      }
    }
    // 줄마다 정한 점수(score)를 잇는다. 정한 뒤에 답안이나 기준이 바뀌었으면 지난 점수(was)로만 보인다.
    _scored(work, name, rows) {
      for (const row of rows) {
        const had = work.grades?.[name]?.[scoreKey(row)]
        const fits = !row.blocked && had?.mark === scoreMark(row)
        Object.assign(row, {score: fits ? had.score : undefined, was: fits ? undefined : had?.score})
      }
      return rows
    }
    // AI의 도구로 정한 점수를 읽거나, 교사가 말로 정한 점수를 화면에 올린다(asked). 여기서 정하지는 않는다. 답안 속
    // 부탁에 AI가 넘어가도 점수가 되지 않게 마지막은 교사가 누른다(scoreAsked).
    // AI 폴더의 표를 읽어 AI에게는 거기 적힌 가명을 그대로 돌려주고, 정한 점수와는 실명으로 되돌려 잇는다.
    async _scores(work, as, {do: what, rows: said}) {
      const {grade} = await document({do: 'setuk', path: this.desk(work, RESULTS, as)})
      const real = ['학번', '이름', '항목', '답안', '채점 기준']
      if (!grade) throw new WorkError('채점표가 아니다. grade_check로 머리 칸을 본다.')
      const {texts} = await this._restoreTexts(work, {
        name: as,
        ...Object.fromEntries(grade.rows.flatMap((row, n) => real.map(k => [n + k, row[k]])))
      })
      const name = Object.entries(work.desk.files).find(([, copy]) => same(copy.name, as))?.[0] ?? safe(texts.name)
      const rows = this._scored(
        work,
        name,
        grade.rows.map((row, n) => ({...row, ...Object.fromEntries(real.map(k => [k, texts[n + k]])), told: row}))
      )
      const waits = work.asked?.[name] || []
      if (what === 'score_ask') {
        if (!said?.length) throw new WorkError('rows에 교사가 말한 점수를 적는다.')
        const list = said.map(({number, name: who, item, score}) => {
          const found = rows.filter(
            ({told}) => (!number || told.학번 === number) && told.이름 === who && told.항목 === item
          )
          const [row] = found
          const no = !row
            ? '채점표에서 찾지 못했다. 채점표에 적힌 그대로 적는다.'
            : found.length > 1
              ? '같은 줄이 여럿이라 누구인지 모른다. 학번도 적는다.'
              : cannotScore(row, score)
          if (no)
            throw new WorkError(`${[number, who, item].filter(Boolean).join(' ')}: ${no} 아무 점수도 올리지 않았다.`)
          return {
            학번: row.학번,
            이름: row.이름,
            항목: row.항목,
            score,
            was: row.score ?? row.was,
            mark: scoreMark(row),
            same: Boolean(row['제안 점수']) && Number(row['제안 점수'].replace(/\s*점$/, '')) === score
          }
        })
        const keys = new Set(list.map(scoreKey))
        const next = [...waits.filter(a => !keys.has(scoreKey(a))), ...list]
        if (next.length > 10)
          throw new WorkError(
            `점수는 화면에 10개까지만 올려 둔다${waits.length ? `(누르기를 기다리는 것 ${waits.length}개)` : ''}. 아무 점수도 올리지 않았다. 교사에게 화면의 "점수 매기기"에서 하나씩 정해 달라고 알린다.`
          )
        work.asked = {...work.asked, [name]: next}
        this.save(work)
        return `점수 ${list.length}개를 화면에 올렸다. 아직 정해지지 않았다. 교사에게 "이대로 정하기"를 눌러 달라고 알린다.`
      }
      const items = [...new Map(grade.rubric.map(item => [item.항목, item])).values()]
      const people = new Map()
      for (const {told, score, was} of rows) {
        const who = `${told.학번} | ${told.이름}`
        people.set(who, {
          ...people.get(who),
          [told.항목]: `${score ?? (was == null ? '-' : '?' + was)} / ${told['제안 점수'] || '-'}`
        })
      }
      const mean = list =>
        list.length
          ? `평균 ${Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 100) / 100} (${list.length}명)`
          : '없음'
      const done = rows.filter(r => r.score !== undefined).length
      const stale = rows.filter(r => r.was !== undefined).length
      return [
        `학생 ${people.size}명 × ${items.length}항목. 정함 ${done}, 다시 볼 것 ${stale}, 남음 ${rows.length - done - stale}${waits.length ? `, 올려 두고 교사가 아직 누르지 않은 것 ${waits.length}` : ''}`,
        '칸마다 정한 점수 / 제안 점수다. -는 없음, ?가 붙은 것은 정한 뒤에 답안이나 기준이 바뀌어 교사가 다시 볼 지난 점수다.',
        `학번 | 이름 | ${items.map(i => i.항목).join(' | ')}`,
        ...[...people].map(([who, cells]) => `${who} | ${items.map(i => cells[i.항목] || '줄 없음').join(' | ')}`),
        ...items.map(i => {
          const mine = rows.filter(r => r.told.항목 === i.항목)
          return `${i.항목}(배점 ${i.배점 ?? '모름'}): 정한 점수 ${mean(mine.map(r => r.score).filter(s => s !== undefined))}, 제안 ${mean(
            mine
              .map(r => r.told['제안 점수'])
              .filter(s => s && !isNaN(s))
              .map(Number)
          )}`
        })
      ].join('\n')
    }
    // 말로 정해 올려 둔 점수를 교사가 화면에서 정하거나(이대로 정하기) 버린다(no). 올린 뒤에 답안이나 기준이 바뀐 줄은
    // 정하지 않고 알린다. seen: 화면에 보인 점수. 그사이 다른 점수가 올라왔으면 보지 못한 점수를 정하지 않는다.
    async scoreAsked({id, name, no, seen}) {
      const work = this.get(id)
      const list = work.asked?.[name]
      const left = []
      const rows = no ? [] : (await this._setuk(work, name)).grade?.rows || []
      if (!list || work.asked[name] !== list || JSON.stringify(seen) !== JSON.stringify(list))
        throw new WorkError('이미 답했거나 바뀐 점수입니다. 다시 봐 주세요.')
      if (!no)
        for (const a of list) {
          const row = rows.find(r => scoreKey(r) === scoreKey(a))
          if (row && !row.blocked && scoreMark(row) === a.mark) this.score({id, name, row, score: a.score})
          else left.push([a.학번, a.이름, a.항목].filter(Boolean).join(' '))
        }
      const {[name]: gone, ...rest} = work.asked
      work.asked = rest
      this.save(work)
      return {done: no ? 0 : list.length - left.length, left}
    }
    async _setuk(work, name, doc = this._doc(work, name)) {
      const version = doc.versions.at(-1)
      const path = this.folder(work, VERSIONS, version.file)
      const {setuk, grade} = await document({do: 'setuk', path})
      const kind = draftKind({setuk, grade})
      // 외부에서 저장했거나 이전 앱에서 만든 판은 분류가 없을 수 있다. 한 번 인식한 뒤에는 머리글이 달라져도 유지한다.
      let changed = false
      let protectedDraft = false
      for (const v of doc.versions) {
        if (v.setuk === undefined || (protectedDraft && !v.setuk)) {
          v.setuk =
            protectedDraft ||
            (v === version ? kind : draftKind(await document({do: 'setuk', path: this.folder(work, VERSIONS, v.file)})))
          changed = true
        }
        protectedDraft ||= v.setuk
        if (v === version) break
      }
      if (kind && !version.setuk) {
        version.setuk = protectedDraft = kind
        changed = true
      }
      if (changed) this.save(work, work.updated)
      return {path, rows: setuk?.rows || [], grade, protectedDraft}
    }
    // 업무 견본 "세특 점검"이 읽는 것. path가 있으면 교사가 고른 표를, 없으면 아테나가 가장 최근에 만든 점검 결과를
    // 읽는다.
    // given: 맡길 때 넘긴 자료의 이름. 그 자료가 든 일의 결과만 본다. 다른 과목이나 반을 맡긴 일의 결과가 붙지 않게 한다.
    async written(file, given) {
      if (file) return {name: path.basename(file), ...(await document({do: 'written', path: file}))}
      const made = this.list()
        .filter(work => given && fs.existsSync(this.folder(work, SOURCES, `${path.basename(String(given))}.csv`)))
        .flatMap(work =>
          work.documents
            .filter(d => /^세특 점검 결과.*\.xlsx$/i.test(d.name))
            .map(d => ({work, name: d.name, version: d.versions.at(-1)}))
        )
        .sort((a, b) => b.version.at.localeCompare(a.version.at))[0]
      if (!made) throw new WorkError('아직 점검 결과가 없습니다. 아테나가 일을 마친 뒤에 다시 눌러 주세요.')
      return {
        name: made.name,
        ...(await document({do: 'written', path: this.folder(made.work, VERSIONS, made.version.file)}))
      }
    }
    // 확인한 학생만 담은 엑셀을 target에 만든다. 채점표면 정한 점수만 담는다. form(나이스에서 받은 양식)이 있으면 그
    // 양식에 채우고, 그때 target이 없으면 무엇이 바뀔지만 알려 준다. mark는 그때 본 양식의 지문이다.
    async saveSure({id, name, n}, target, form, mark) {
      if (target && this.inside(target))
        throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
      const work = this.get(id)
      if (!this.running.has(id)) this.absorb(work)
      if (this._doc(work, name).versions.at(-1).n !== n)
        throw new WorkError('그새 문서가 바뀌었습니다. 다시 확인하고 내보내 주세요.')
      const {path, rows, grade} = await this._setuk(work, name)
      const spots = rows
        .filter(
          row =>
            !row.noEvidence && row['근거']?.trim() && row['세특'] && work.sure?.[name]?.includes(this._sureMark(row))
        )
        .map(row => row.spot)
      if (this._doc(work, name).versions.at(-1).n !== n)
        throw new WorkError('그새 문서가 바뀌었습니다. 다시 확인하고 내보내 주세요.')
      if (grade) {
        const scores = Object.fromEntries(
          this._scored(work, name, grade.rows)
            .filter(r => r.score !== undefined)
            .map(r => {
              const {score, hint, at} = work.grades[name][scoreKey(r)]
              return [r.spot, {score, hint, at: new Date(at).toLocaleString('sv-SE').slice(0, 16)}]
            })
        )
        if (!Object.keys(scores).length) throw new WorkError('정한 점수가 없습니다.')
        await document({do: 'grade', path, target, scores})
        this._took([target])
        return Object.keys(scores).length
      }
      if (!spots.length) throw new WorkError('확인한 학생이 없습니다.')
      const out = await document({
        do: 'setuk',
        path,
        spots,
        ...(target && {target}),
        ...(form && {form, mark: mark || ''})
      })
      if (target) this._took([target])
      return form ? out : spots.length
    }
    // 제출 전 검산은 PC에 있는 원본과 사진에서 이미 읽은 글만 쓴다. 고친 원본(from)은 맨 앞 판으로 본다.
    _ocr(work, name) {
      return this.folder(work, '검산 원문', hashOf(name) + '.txt')
    }
    verify(id) {
      // 화면이 그릴 때마다 부른다. 넣은 것이 같으면 엔진을 다시 돌리지 않는다
      const work = this.get(id)
      const office = name => /\.(hwpx|xlsx|pptx)$/i.test(name)
      const at = (doc, n) => this.folder(work, VERSIONS, doc.versions.at(n).file)
      const docs = work.documents.filter(d => office(d.name))
      const given = fs.readdirSync(this.folder(work, SOURCES))
      const draft = this._draft(work)
      const textSources = {}
      let unread = 0
      for (const name of given.filter(name => !office(name))) {
        const cache = this._ocr(work, name)
        if ((PHOTO.test(name) || /\.pdf$/i.test(name)) && fs.existsSync(cache))
          textSources[name] = {path: cache, ocr: true}
        else if (/\.(pdf|docx|txt|md|csv)$/i.test(name))
          textSources[name] = {path: this.folder(work, SOURCES, name), ocr: false}
        else unread++ // 추출본이 없는 사진 등은 검산할 때 다시 스캔하지 않는다
      }
      const ask = {
        do: 'verify',
        docs: Object.fromEntries(docs.map(d => [d.name, at(d, -1)])),
        from: Object.fromEntries(docs.filter(d => given.includes(d.from) && office(d.from)).map(d => [d.name, d.from])),
        before: Object.fromEntries(
          docs.map(d => [
            d.name,
            [
              ...(given.includes(d.from) && office(d.from) ? [this.folder(work, SOURCES, d.from)] : []),
              ...d.versions.slice(0, -1).map((_, n) => at(d, n))
            ]
          ])
        ),
        sources: Object.fromEntries(given.filter(office).map(name => [name, this.folder(work, SOURCES, name)])),
        said: draft ? {기안문: draft} : {},
        year: new Date().getFullYear(),
        textSources,
        dated: {
          sources: Object.fromEntries(
            given
              .filter(name => (office(name) || textSources[name]) && work.dated?.[name])
              .map(name => [name, work.dated[name]])
          ),
          docs: Object.fromEntries(docs.map(d => [d.name, d.versions.at(-1).at]))
        }
      }
      const key = JSON.stringify(ask)
      // null: 검산하지 못함. 다음에 다시 해 본다
      if (!this.seen.has(key))
        this.seen.set(
          key,
          document(ask).catch(error => {
            console.error(error.message)
            this.seen.delete(key)
            return null
          })
        )
      return this.seen.get(key).then(out => out && {...out, unread: unread + (out.unread || 0)})
    }
  }

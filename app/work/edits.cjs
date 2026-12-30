// 문서를 고치고, 되돌리고, 받아들인다
const fs = require('node:fs')
const path = require('node:path')
const prompts = require('../prompts.cjs')
const {WorkError, same, hashOf, now, document, SOURCES, RESULTS, VERSIONS} = require('../document.cjs')
const {drawn, dayOf} = require('../drawn.cjs')
const exam = require('./exam.cjs')
const {OFFICE, isTool, whole} = require('../results.cjs')
const {localRoster, needsReview, sealed, inFilename} = require('./common.cjs')
const {cut, numbers, leftover, picks} = require('./messages.cjs')

// 답에 든 기안문 본문. AI가 기안문이라고 적은 블록만 본다
const DRAFT = /^[ \t]*```기안문[ \t]*\n([^]*?)\n[ \t]*```[ \t]*$/gm
const parsed = why => {
  try {
    return numbers(JSON.parse(why || '[]'))
  } catch (error) {
    console.error(error)
    return []
  }
}
const FORMAT = new Set([
  'spot',
  'text',
  'size',
  'bold',
  'italic',
  'underline',
  'strike',
  'color',
  'highlight',
  'font',
  'align',
  'line_spacing'
])
// 이름표 안의 번호는 사실이 아니다. 단위는 문장에 남기고 날짜는 연도 유무와 관계없이 한 자리로 본다.
function factParts(text) {
  const token =
    /\[[^\]]+\]|((?:\d{4}\s*년\s*)?\d{1,2}\s*월\s*\d{1,2}\s*일|(?:\d{4}\s*[./-]\s*)?\d{1,2}\s*[./-]\s*\d{1,2}(?!\d))|(\([월화수목금토일]\)|[월화수목금토일]요일)|\d+(?:,\d{3})*(?:\.\d+)?/g
  const values = []
  const frame = text.replace(token, (part, date, day) => {
    if (part.startsWith('[')) return part
    if (day) return '\0요일'
    if (date) {
      const [d, m, year] = date.match(/\d+/g).map(Number).reverse()
      values.push({value: m + '-' + d, year})
      return '\0날짜'
    }
    values.push({value: part.replaceAll(',', '')})
    return '\0수'
  })
  return {frame, values}
}
function factChanges({before, after}, selected) {
  if (before.trimStart().startsWith('=') || after.trimStart().startsWith('=')) return false
  const a = factParts(before)
  const b = factParts(after)
  // 인원에 따른 총액처럼 다른 수치도 바뀔 수 있지만 선택 밖에서는 본문과 이름표가 같아야 한다.
  if (!selected) return a.frame === b.frame
  return (
    a.values.length === b.values.length &&
    a.values.some(({value, year}, i) => {
      const next = b.values[i]
      return value !== next.value || (year && next.year && year !== next.year)
    })
  )
}
function parseEdits(text, spots, picked) {
  const body = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  let plan
  try {
    plan = JSON.parse(body)
  } catch {
    throw new WorkError('AI의 답을 읽지 못했습니다. 문서는 그대로입니다.', 'again')
  }
  if (plan.unsupported) return {edits: [], formats: [], note: String(plan.unsupported), unsupported: true}
  if (!Array.isArray(plan.edits)) throw new WorkError('AI의 답을 읽지 못했습니다. 문서는 그대로입니다.', 'again')
  const edits = plan.edits.map(({spot, before, after}) => ({spot, before, after}))
  for (const e of edits) {
    if (![e.spot, e.before, e.after].every(v => typeof v === 'string') || spots[e.spot] !== e.before)
      throw new WorkError('AI가 문서에 없는 글을 고치려 해서 멈췄습니다. 문서는 그대로입니다.', 'again')
  }
  // 글자 모양과 문단 모양. 고칠 모양만 받고, 자리는 보낸 문서에 있는 것만 받는다. 값은 엔진(edit.py)이 따진다.
  const formats = (Array.isArray(plan.formats) ? plan.formats : []).map(f =>
    Object.fromEntries(Object.entries(f || {}).filter(([k, v]) => FORMAT.has(k) && v !== null))
  )
  if (
    formats.some(
      f => typeof f.spot !== 'string' || !(f.spot in spots) || (f.text !== undefined && typeof f.text !== 'string')
    )
  )
    throw new WorkError('AI가 문서에 없는 자리의 모양을 바꾸려 해서 멈췄습니다. 문서는 그대로입니다.', 'again')
  if (picked) {
    const selected = new Set(picked.map(p => p.spot))
    const inside = e => selected.has(e.spot)
    const linked =
      typeof plan.related === 'string' && plan.related.trim() && edits.some(e => inside(e) && factChanges(e, true))
    const allowed = e => inside(e) || e.before === e.after || (linked && factChanges(e, false))
    if (!edits.every(allowed) || !formats.every(inside))
      throw new WorkError('AI가 선택하지 않은 곳까지 고치려 해서 멈췄습니다. 문서는 그대로입니다.', 'again')
  }
  return {
    edits: edits.filter(e => e.before !== e.after),
    formats,
    note: String(plan.note || ''),
    paste: typeof plan.paste === 'string' ? plan.paste.replace(/^```.*\n|\n```\s*$/g, '').trim() : '',
    related: typeof plan.related === 'string' ? plan.related.trim() : '',
    why: Array.isArray(plan.why) ? JSON.stringify(plan.why) : ''
  }
}

module.exports = Base =>
  class extends Base {
    // 짚은 곳을 고치고, 인원이나 금액처럼 다른 문서에도 적힌 사실이 바뀌었으면 이어서 다른 문서도 맞춘다.
    async _spot(work, text, spot) {
      const {related, paste, unknown, unsupported, ...done} = await this._fresh(work, () =>
        this._edit(work, text, spot)
      )
      // 줄이나 문단을 넣는 것처럼 선택한 곳의 글만 고쳐서는 안 되는 말. 고른 곳을 알려 주고 도구를 쓰는 보통 대화로 이어
      // 한다
      if (unsupported) {
        work.messages.findLast(m => m.who === 'teacher').setuk = true // _go와 같다. 도구로 고치는 일이라 끊기면 이어서 한다
        return this._general(
          work,
          `("${spot.document}"에서 ${picks(spot)
            .map(p => `"${cut(p.shown || p.text, 200)}" (${p.spot})`)
            .join(', ')}을 선택하고 한 말)\n${text}`,
          unknown
        )
      }
      const own = paste ? `\n\n**고친 기안문 본문**\n\`\`\`기안문\n${paste}\n\`\`\`` : ''
      if (!related) return {...done, text: done.text + leftover(unknown) + own}
      const ask = [
        `방금 "${spot.document}"에서 ${spot.more?.length ? `${picks(spot).length}곳` : '한 곳'}을 선택해 고쳤고 그 문서는 끝났다. 바뀐 사실: ${related}`,
        ...done.changes.map(c => `- ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`),
        '이 일의 다른 문서와 앞에서 준 기안문에 같은 사실이 있으면 거기서 나온 금액까지 맞춰 고쳐 줘. 이 변경과 상관없는 곳은 그대로 둬.',
        '고쳐야 하는데 끝내 고치지 못한 문서가 있으면 답 끝의 정리 블록에 "못 맞춘 문서": ["파일 이름"]을 넣어 줘. 같은 사실이 없어 고칠 것이 없던 문서는 넣지 않아.',
        // 검증 1차: 못 고친 문서 대신 새 파일이 결과에 남고, 시키지 않은 기안문 본문이 붙었다
        '고치지 못한 문서를 대신할 새 문서나 앞에서 준 적 없는 기안문은 만들지 마.'
      ].join('\n')
      const resume = {text: ask, document: spot.document, version: done.documents[0].version}
      const doc = this._doc(work, spot.document)
      this.running.get(work.id).linked = {doc, version: resume.version, pending: doc.pending}
      try {
        const rest = await this._general(work, ask, unknown)
        return {
          ...done,
          text: `${done.text}\n\n${rest.text}${rest.text.match(DRAFT) ? '' : own}`,
          asks: rest.asks,
          ...(rest.next && {next: rest.next}),
          numbers: [
            ...done.numbers,
            ...rest.numbers.filter(n => !done.numbers.some(d => d.what === n.what && d.after === n.after))
          ],
          documents: [...done.documents, ...rest.documents],
          ...(rest.missed && {missed: rest.missed, resume}),
          ...(rest.left && {left: rest.left}),
          ...(rest.failed && {failed: Object.assign(rest.failed, {resume})})
        }
      } catch (error) {
        if (this.running.get(work.id).stopped) throw error
        const known = error instanceof WorkError
        if (!known) console.error(error)
        // 짚은 문서는 고친 대로 보이고, 일은 끝내지 못한 것으로 남긴다. 다시 하면 같은 말로 다른 문서만 맞춘다.
        const collected = this.running.get(work.id).collected
        work.messages.push({
          who: 'agent',
          at: now(),
          ...done,
          text: done.text + leftover(unknown.filter(mark => !collected.unknown.has(mark))) + own
        })
        throw Object.assign(
          new WorkError(
            `선택한 문서는 고쳤지만 다른 문서는 맞추지 못했습니다. ${known ? error.message : '앱에 문제가 생겼습니다.'}`,
            (known && error.kind) || 'again'
          ),
          {resume}
        )
      }
    }
    async _edit(work, text, spot) {
      const doc = this._doc(work, spot.document)
      const current = doc.versions.at(-1)
      if (current.n !== spot.version)
        throw new WorkError('다른 프로그램에서 저장한 새 버전이 있습니다. 확인하고 다시 선택해 주세요.')
      const source = this.folder(work, VERSIONS, current.file)
      const {spots} = await document({do: 'read', path: source}, this.running.get(work.id))
      const picked = picks(spot)
      const many = picked.length > 1
      if (picked.some(p => spots[p.spot] !== p.text))
        throw new WorkError('선택한 곳의 글이 달라졌습니다. 다시 선택해 주세요.')
      let keys = Object.keys(spots).filter(key => spots[key] || picked.some(p => p.spot === key))
      // 긴 명단이나 예산표는 맨 앞과 짚은 곳 둘레만 보낸다
      const at = picked.map(p => keys.indexOf(p.spot))
      const cut = keys.length > 1500
      if (cut) keys = keys.filter((_, i) => i < 100 || at.some(a => Math.abs(i - a) < 700 / at.length))
      const sheet = /\.xlsx$/i.test(doc.name)
      const formulas = picked.filter(p => sheet && p.text.startsWith('='))
      const shown = many
        ? formulas.map(p => `${p.spot} 칸은 ${p.shown || ''}`).join(', ')
        : String(formulas[0]?.shown || '')
      const given = work.messages.findLast(m => m.who === 'teacher').files || []
      // 앞에서 준 기안문 본문. 짚어 고친 숫자가 거기에도 있으면 함께 고친다.
      const draft = this._draft(work)
      const others = work.documents
        .filter(d => d !== doc)
        .map(d => d.name)
        .join(', ')
      const direction = this._directionOf(work)
      const out = await this._send(
        work,
        {
          text,
          direction: direction || '',
          name: doc.name,
          shown,
          draft,
          others,
          ...Object.fromEntries(keys.map(key => ['자리 ' + key, spots[key]]))
        },
        {files: given.length ? 'given' : false}
      )
      const masked = Object.fromEntries(keys.map(key => [key, out.texts['자리 ' + key]]))
      // 함께 넣은 자료는 AI 폴더에 놓인 가린 사본을 글로 읽어 안내문에 넣는다. 잘라 보내면 틀린 값을 옮길 수 있어 길면
      // 보내지 않는다.
      const material = []
      for (const name of given) {
        const as = work.desk.sources[name]
        if (!as) throw new WorkError(`${name}: 자료를 읽지 못했습니다. 다시 넣어 주세요.`)
        material.push({
          name: as,
          text: (
            await document({do: 'text', path: this.desk(work, SOURCES, as)}, this.running.get(work.id)).catch(error => {
              if ((work.protect && !work.raw?.includes(name)) || this.running.get(work.id)?.stopped) throw error
              // 보호를 끈 일과 원본 그대로 넣은 자료는 읽지 못하는 파일도 있다
              return {text: '(글로 읽지 못하는 파일이다. 내용을 짐작하지 않는다.)'}
            })
          ).text
        })
      }
      if (material.reduce((n, f) => n + f.text.length, 0) > 30000)
        throw new WorkError(
          '자료가 길어 선택한 곳과 함께 볼 수 없습니다. 넣은 자료는 이 일에 남아 있으니 선택을 해제하고 말로 시켜 주세요.'
        )
      work.status = '고칠 글을 정하는 중'
      this.save(work)
      this._squeezed(work)
      const fresh = this._newDirection(work, direction)
      const prompt = prompts.edit({
        out,
        work,
        picked,
        masked,
        sheet,
        shown,
        draft,
        others,
        cut,
        material,
        direction: fresh && out.texts.direction
      })
      prompt.text +=
        '\n선택 밖은 문맥이다. 같은 문서에서 선택한 곳과 똑같은 사실을 함께 바꾸는 경우에만 그 값도 고치고 JSON의 "related"에 바뀐 사실을 명시하라. 선택 밖의 문장이나 모양은 바꾸지 않는다.'
      await this.hermes.vet()
      const plan = parseEdits(
        await this._tell(work, prompt, out, {budget: 180, tools: false, ...(fresh && {direction})}),
        masked,
        picked
      )
      const {texts: real, unknown} = await this._restoreTexts(work, {
        note: plan.note,
        why: plan.why || '',
        paste: plan.paste || '',
        related: plan.related || '',
        ...Object.fromEntries(plan.edits.map(e => ['자리 ' + e.spot, e.after])),
        ...Object.fromEntries(plan.formats.map((f, k) => ['모양 ' + k, f.text || '']))
      })
      plan.note = real.note
      plan.edits = plan.edits
        .map(e => ({spot: e.spot, before: spots[e.spot], after: real['자리 ' + e.spot]}))
        .filter(e => e.before !== e.after)
      // 가린 이름을 짚었으면 실제 문서의 이름으로
      plan.formats = plan.formats.map((f, k) => ({...f, text: real['모양 ' + k]}))
      if (!plan.edits.length && !plan.formats.length)
        return {text: plan.note || '고칠 곳이 없습니다.', unknown, documents: [], unsupported: plan.unsupported}
      this.absorb(work)
      if (doc.versions.at(-1).n !== current.n)
        throw new WorkError('고치는 동안 다른 프로그램에서 문서가 바뀌었습니다. 다시 선택해 주세요.')
      work.status = '새 버전을 만드는 중'
      this.save(work)
      const made = this._nextFile(work, doc)
      // 엔진의 글은 AI가 고쳐 적으라고 쓴 것이다
      const result = await document(
        {
          do: 'apply',
          path: source,
          target: this.folder(work, VERSIONS, made.file),
          edits: plan.edits,
          formats: plan.formats
        },
        this.running.get(work.id)
      ).catch(error => {
        throw /^(쓸 수 없는 (함수|수식)입니다|엑셀이 읽지 못하는 수식입니다|여러 시트에 걸친 범위는)/.test(
          error.message
        )
          ? new WorkError(
              '아테나가 엑셀에 넣을 수 없는 수식을 적어 고치지 못했습니다. 문서는 그대로입니다. 바꿀 값을 다시 말씀해 주세요.'
            )
          : error
      })
      if (this.running.get(work.id).stopped) {
        fs.rmSync(this.folder(work, VERSIONS, made.file), {force: true})
        throw new WorkError('일을 멈췄습니다.')
      }
      const body = unknown.filter(
        mark => plan.edits.some(e => e.after.includes(mark)) || plan.formats.some(f => f.text.includes(mark))
      )
      const left = [...new Set([...inFilename(work, doc, current), ...body])]
      const notice = this._publish(work, doc, made, {
        note: text,
        changes: result.changed,
        hold: true,
        ...(left.length && {unknown: left})
      })
      if (notice) plan.note = notice
      const run = this.running.get(work.id)
      for (const mark of left) run.collected.unknown.add(mark)
      run.done = ' 선택한 문서는 이미 고쳤습니다.'
      return {
        text: plan.note,
        unknown: [...new Set([...unknown, ...left])],
        paste: real.paste,
        related: others && real.related,
        documents: [{name: doc.name, version: made.n}],
        changes: result.changed,
        numbers: parsed(real.why)
      }
    }

    _draft(work) {
      return (
        work.messages
          .filter(m => m.who === 'agent')
          .flatMap(m => [...m.text.matchAll(DRAFT)].map(c => c[1]))
          .at(-1) || ''
      )
    }
    quickEdit({id, name, version, spot, op, text = ''}) {
      return this._direct(id, name, {do: 'quick', spot, op, text}, version)
    }
    fillRoster({id, name, listId = ''}) {
      return this._direct(id, name, {do: 'roster_fill', roster: this.school.rosterFile(), listId})
    }
    async _direct(id, name, ask, version) {
      const work = this.get(id)
      const filling = ask.do === 'roster_fill'
      if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 고쳐 주세요.')
      if (this.undoing) throw new WorkError('앞의 수정이 끝나면 다시 눌러 주세요.')
      this.absorb(work)
      if (this._held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
      if (!filling && !['replace', 'add_paragraph', 'delete_paragraph', 'add_row', 'delete_row'].includes(ask.op))
        throw new WorkError('직접 고치기에서는 글자를 바꾸거나 표 줄과 문단을 추가하거나 삭제할 수 있습니다.')
      const doc = this._doc(work, name)
      const last = doc.versions.at(-1)
      if (!filling && last.n !== version) throw new WorkError('그사이 새 버전이 생겼습니다. 다시 눌러 주세요.')
      this.undoing = true
      try {
        const made = this._nextFile(work, doc)
        const target = this.folder(work, VERSIONS, made.file)
        const {filled, changed} = await document({...ask, path: this.folder(work, VERSIONS, last.file), target})
        if (this.running.has(id) || this.works.get(id) !== work || doc.versions.at(-1) !== last || this._held(work)) {
          fs.rmSync(target, {force: true})
          throw new WorkError('그사이 일이 바뀌었습니다. 확인하고 다시 눌러 주세요.')
        }
        const note = filling ? '학생 명단으로 채움' : '직접 고침'
        // 직접 입력한 글은 다음 전송 전에 다시 가려 본다. 빈 줄 추가와 삭제는 앞 판의 확인 상태를 잇는다.
        const reviewed = !['replace', 'add_paragraph'].includes(ask.op) && !needsReview(last)
        this._publish(work, doc, made, {
          note,
          hold: false,
          reviewed,
          ...(filling ? {localRoster: true} : localRoster(last))
        })
        work.messages.push({
          who: 'app',
          at: now(),
          text: filling
            ? `"${name}" 문서에 학생 ${filled}명의 명단을 채웠습니다.`
            : `"${name}" 문서에서 선택한 곳을 직접 고쳤습니다.`
        })
        this.save(work)
        return {version: made.n, ...(filling && {filled}), ...(changed?.[0]?.loose && {loose: true})}
      } finally {
        this.undoing = false
      }
    }
    // 확인을 기다리던 판을 교사의 파일에 적용한다.
    accept(id, name) {
      const work = this.get(id)
      if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 적용해 주세요.')
      this.absorb(work) // 그 사이 한글에서 고쳐 저장했으면 기다리던 판은 여기서 버려진다
      const doc = this._doc(work, name)
      const held = doc.pending
      if (!held)
        throw new WorkError('적용할 내용이 없습니다. 그사이 문서가 바뀌었으면 새 버전을 확인하고 다시 시켜 주세요.')
      const names = this._applyPending(work, doc)
      work.messages.push({
        who: 'app',
        at: now(),
        text: `${names.map(n => `"${n}"`).join(', ')} 문서에 바꾼 내용을 적용했습니다.`,
        applied: true
      })
      this.save(work)
      this._resume()
    }
    // 시험지는 한 벌을 함께 적용한다. 하나라도 바꿀 수 없으면 모두 그대로 둔다
    _applyPending(work, doc) {
      const docs = exam.waiting(work, doc)
      if (docs.length > 1) for (const d of docs) this._movable(work, d)
      for (const d of docs) {
        const held = d.pending
        this._place(work, d, this.folder(work, VERSIONS, held.file), d.versions.at(-1), false)
        delete d.pending
        delete held.locked
        delete held.reason
        delete held.why
        delete held.after
        d.versions.push(held)
        this._copyOut(work, d, held)
      }
      return docs.map(d => d.name)
    }
    // 파일이 열려 있거나 공간이 모자라 넣지 못한 것을 다시 넣어 본다. 교사가 정하기를 기다리는 것(고치기 전에 묻기)은 두고,
    // 이번에도 못 넣은 것은 그대로 기다린다. 시험지 한 벌은 도중에 막히면 한쪽만 바뀌므로 교사가 직접 적용한다.
    // after: 함께 고친 앞 문서를 넣지 못해 따라 기다린 것. 앞 문서가 들어갔을 때만 넣는다
    _putPending(work) {
      const missed = d => d.pending?.reason || d.pending?.locked
      const followed = ({pending}) => {
        const {name, n} = pending?.after || {}
        return name && this._doc(work, name).versions.at(-1).n === n
      }
      if (this.running.has(work.id) || !work.documents.some(d => missed(d) || followed(d))) return
      this.absorb(work) // 그사이 교사가 고쳐 저장했으면 여기서 버려진다
      const applied = []
      const waiting = work.documents.filter(d => d.pending)
      for (const doc of [...waiting.filter(missed), ...waiting.filter(d => !missed(d))]) {
        if (!(missed(doc) || followed(doc)) || exam.isExam(work, doc)) continue
        try {
          applied.push(...this._applyPending(work, doc))
        } catch (error) {
          if (!(error instanceof WorkError)) console.error(error)
          // 앞 문서는 들어갔으므로 이제 이 문서가 막힌 까닭으로 기다린다
          if (error.placement && doc.pending)
            Object.assign(doc.pending, {
              locked: error.placement === 'locked',
              reason: error.placement,
              why: this._later(work, doc, error)
            })
        }
      }
      if (!applied.length) return
      work.messages.push({
        who: 'app',
        at: now(),
        text: `넣지 못했던 고친 내용을 ${applied.map(n => `"${n}"`).join(', ')} 문서에 적용했습니다.`,
        applied: true
      })
      this.save(work)
    }
    acceptAll(id) {
      const work = this.get(id)
      if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 적용해 주세요.')
      const beforePending = work.documents.filter(d => d.pending).map(d => d.name)
      this.absorb(work)
      if (!beforePending.length) throw new WorkError('적용할 내용이 없습니다.')
      const applied = []
      const failed = []
      for (const name of beforePending) {
        const doc = this._doc(work, name)
        if (applied.includes(name)) continue
        if (!doc.pending) {
          failed.push({name, error: '다른 프로그램에서 저장한 새 버전이 있어 대기하던 내용을 적용하지 않았습니다.'})
          continue
        }
        try {
          applied.push(...this._applyPending(work, doc))
        } catch (error) {
          failed.push({name, error: error.message})
        }
      }
      if (applied.length) {
        work.messages.push({
          who: 'app',
          at: now(),
          text: `문서 ${applied.length}개에 바꾼 내용을 적용했습니다.`,
          applied: true
        })
        this.save(work)
        this._resume()
      }
      return {applied, failed}
    }
    // 확인을 기다리던 판을 버린다. 판 파일은 지우지 않고 기록에서만 뺀다.
    reject(id, name) {
      const work = this.get(id)
      const doc = this._doc(work, name)
      if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 버려 주세요.')
      if (!doc.pending) throw new WorkError('버릴 내용이 없습니다.')
      this._dropHeld(work, exam.waiting(work, doc))
      this.save(work)
      this._resume()
    }
    // 기다리던 한 벌(docs)을 버린다. told: 버렸다고 알릴 문서
    _dropHeld(work, docs, told = docs) {
      for (const d of docs) this._unhold(work, d)
      for (const d of told) {
        // AI의 작업 사본에는 버린 내용이 남아 있다. 다음에 보낼 때 적용된 판으로 다시 맞춘다
        if (work.desk?.files?.[d.name]) work.desk.files[d.name].sent = null
        work.messages.push({
          who: 'app',
          at: now(),
          rejected: d.name,
          text: `"${d.name}" 문서를 바꾸지 않고 그대로 두었습니다.`
        })
      }
      exam.rewind(this, work, docs[0])
    }
    // 결과 폴더에서 새로 생기거나 달라진 문서를 새 판으로 이어받는다.
    // quick: 창으로 돌아올 때마다 보는 것이라, 지난번에 본 뒤로 시각과 크기가 그대로인 문서는 다시 읽지 않는다.
    absorb(work, note = '다른 프로그램에서 고쳐 저장함', quick = false) {
      const changed = []
      const waiting = []
      const folder = this.folder(work, RESULTS)
      for (const doc of work.documents) this._recover(work, doc)
      const locked = [] // 다시 봐도 읽을 수 없는 것
      for (const name of fs.readdirSync(folder).sort()) {
        const file = path.join(folder, name)
        // 앱이 올린 것은 어느 형식이든 고친 것을 이어받고, 교사가 새로 둔 것은 문서만 받는다
        if (
          /^[~.]/.test(name) ||
          (!/\.(hwpx?|xlsx?|pptx?|docx?|pdf)$/i.test(name) && !work.documents.some(d => same(d.name, name)))
        )
          continue
        const stat = fs.statSync(file)
        const stamp = `${stat.mtimeMs}/${stat.ctimeMs}/${stat.size}`
        if (!stat.isFile() || (quick && this.looked.get(file) === stamp)) continue
        let doc = work.documents.find(d => same(d.name, name))
        let data
        try {
          data = fs.readFileSync(file)
        } catch {
          waiting.push(name)
          continue
        } // 저장 중인 파일은 다음에 본다
        if (!whole(name, data)) {
          waiting.push(name)
          if (sealed(data)) locked.push(name)
          continue
        }
        if (doc?.versions.at(-1)?.hash === hashOf(data)) {
          this.looked.set(file, stamp)
          continue
        }
        if (doc?.pending) {
          // 시험지는 함께 짠 다른 문서의 기다리던 내용도 버린다
          const held = exam.waiting(work, doc)
          this._dropHeld(
            work,
            held,
            held.filter(d => d !== doc)
          )
          setImmediate(() => this._resume())
          work.messages.push({
            who: 'app',
            at: now(),
            warn: true,
            text: `"${doc.name}" 문서를 다른 프로그램에서 고쳐 저장하셔서, 저장하신 문서를 쓰고 기다리던 고친 내용은 버렸습니다. 고친 내용이 필요하면 다시 시켜 주세요.`
          })
        }
        const fresh = !doc
        doc ??= {name, versions: []}
        const made = this._nextFile(work, doc)
        const target = this.folder(work, VERSIONS, made.file)
        fs.mkdirSync(path.dirname(target), {recursive: true})
        // 적지 못했으면 본 것으로 치지 않고 다음에 다시 본다
        fs.writeFileSync(target, data, {flag: 'wx', flush: true})
        this.looked.set(file, stamp)
        doc.versions.push({
          n: made.n,
          file: made.file,
          hash: hashOf(data),
          at: now(),
          note,
          ai: false,
          reviewed: false,
          ...localRoster(doc.versions.at(-1)),
          ...(doc.versions.at(-1)?.setuk && {setuk: doc.versions.at(-1).setuk}),
          ...exam.keep(doc.versions.at(-1))
        })
        // 함께 저장할 폴더에 고치기 전 것이 남지 않게 한다. 교사가 새로 둔 파일은 내보내지 않는다
        if (!fresh) this._copyOut(work, doc, doc.versions.at(-1))
        if (fresh) {
          work.documents.push(doc)
          this.emit('count', `made_${path.extname(doc.name).slice(1).toLowerCase()}`)
        }
        changed.push({name: doc.name, version: made.n})
      }
      const before = JSON.stringify([work.waiting || [], work.locked || []])
      work.waiting = waiting
      work.locked = locked
      if (changed.length || before !== JSON.stringify([waiting, locked])) this.save(work)
      return changed
    }
    // 바로 앞 판과 달라진 곳. 말로 고쳤거나 한글에서 고친 판도 볼 때 견준다.
    // 견줄 앞 판. 바뀐 곳 하나를 되돌려 만든 판은 되돌리기 전 판이 견주던 판과 견주어, 남은 바뀐 곳을 이어서 볼 수 있다.
    _base(doc, version) {
      return version === doc.pending
        ? doc.versions.at(-1)
        : (version.base && doc.versions.find(v => v.n === version.base)) ||
            doc.versions[doc.versions.indexOf(version) - 1]
    }
    // 바뀐 곳 하나만 앞 판의 글로 되돌린 새 판을 만든다. 같은 자리의 글을 바꾼 곳만 되돌린다.
    async undo(id, name, n, index, spot) {
      const work = this.get(id)
      const no = () =>
        new WorkError(
          '이곳은 따로 되돌릴 수 없습니다. 문단이나 표의 줄, 열을 넣거나 지운 곳과 수식 칸은 말로 시키거나 버전 전체를 되돌려 주세요.'
        )
      if (this.running.has(id) || this.undoing)
        throw new WorkError(
          this.undoing ? '앞의 되돌리기가 끝나면 다시 눌러 주세요.' : '지금 하는 일이 끝나면 되돌려 주세요.'
        )
      this.undoing = true // 한 번에 하나씩만 되돌린다. 둘이 같은 판에서 시작하면 뒤의 것이 앞의 것을 덮는다
      try {
        return await this._undo(work, name, n, index, no, spot)
      } finally {
        this.undoing = false
      }
    }
    async _undo(work, name, n, index, no, spot) {
      this.absorb(work)
      const doc = this._doc(work, name)
      const last = doc.versions.at(-1)
      const prior = this._base(doc, last)
      const sheet = /\.xlsx$/i.test(name)
      if (this._held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
      if (last.n !== n) throw new WorkError('그사이 새 버전이 생겼습니다. 다시 눌러 주세요.')
      const c = prior && (await this._changes(work, doc, last))?.[index]
      // 엑셀은 날이 바뀌면 TODAY()가 든 칸이 바뀐 곳에 끼어 차례가 밀린다. 화면에서 본 칸이 아니면 고치지 않는다
      if (spot !== undefined && c?.spot !== spot)
        throw new WorkError('날이 바뀌어 바뀐 곳을 다시 셈했습니다. 목록을 다시 보고 눌러 주세요.')
      const was = c && (c.was === undefined ? c.spot : c.was)
      if (!c?.spot || !was || c.revertable === false) throw no() // 넣거나 지운 문단과 줄은 한쪽에 자리가 없다
      const [mine, old] = await Promise.all([last, prior].map(v => this._opened(work, v)))
      const before = mine.spots?.[c.spot] ?? (sheet ? '' : undefined)
      const whole = old.spots?.[was] ?? (sheet ? '' : undefined)
      let after = whole
      if (c.line != null && typeof before === 'string' && typeof whole === 'string') {
        // 문단 안의 한 줄만 되돌린다
        const lines = before.split('\n')
        const olds = whole.split('\n')
        if (lines.length !== olds.length) throw no()
        lines[c.line] = olds[c.line]
        after = lines.join('\n')
      }
      if (typeof before !== 'string' || typeof after !== 'string' || (!sheet && before === after)) throw no()
      if (this.running.has(work.id) || doc.versions.at(-1) !== last)
        throw new WorkError('그사이 새 버전이 생겼습니다. 다시 눌러 주세요.')
      const made = this._nextFile(work, doc)
      const edit = {
        spot: c.spot,
        before,
        after,
        undo: true,
        ...(sheet && {was, restore: this.folder(work, VERSIONS, prior.file)})
      }
      await document({
        do: 'apply',
        path: this.folder(work, VERSIONS, last.file),
        target: this.folder(work, VERSIONS, made.file),
        edits: [edit]
      })
      // 짚어 고친 판은 적어 둔 바뀐 곳에서 이것만 뺀다
      this._publish(work, doc, made, {
        note: '바뀐 곳 하나를 되돌림',
        reviewed: !needsReview(last) && !needsReview(prior),
        ...localRoster(last),
        ...localRoster(prior),
        base: prior.n,
        ...(last.changes && {changes: last.changes.filter((_, k) => k !== index)})
      })
      const restored = c.line != null ? c.before : after
      const detail =
        last.localRoster || prior.localRoster ? '.' : `: ${restored.slice(0, 40)}${restored.length > 40 ? '…' : ''}`
      work.messages.push({
        who: 'app',
        at: now(),
        text: `"${name}" 문서에서 바뀐 곳 하나를 이전 버전의 글로 되돌렸습니다${detail}`,
        restored: true
      })
      this.save(work)
      return made.n
    }
    async _changes(work, doc, version) {
      const before = this._base(doc, version)
      if (!before || (version.changes && !/\.xlsx$/i.test(doc.name))) return version.changes || []
      const files = [before, version].map(v => this.folder(work, VERSIONS, v.file))
      const key = files.join('|') + dayOf(files[1])
      // null: 견주지 못함
      if (!this.seen.has(key))
        this.seen.set(
          key,
          await drawn(this.folder(work), {do: 'changes', old: files[0], new: files[1]}, ['old', 'new']).then(
            out => out.list,
            error => {
              console.error(error)
              return null
            }
          )
        )
      return this.seen.get(key)
    }
    _others(work, doc) {
      const draft = this._draft(work)
      return {
        others: Object.fromEntries(
          work.documents
            .filter(d => d !== doc && /\.(hwpx|xlsx|pptx)$/i.test(d.name))
            .map(d => [d.name, this.folder(work, VERSIONS, d.versions.at(-1).file)])
        ),
        said: draft ? {기안문: draft} : {}
      }
    }
    // 앞의 판(old)을 새 판으로 올린다
    _raise(work, doc, old, more) {
      const made = this._nextFile(work, doc)
      fs.copyFileSync(
        this.folder(work, VERSIONS, old.file),
        this.folder(work, VERSIONS, made.file),
        fs.constants.COPYFILE_EXCL
      )
      this._publish(work, doc, made, {
        note: `버전 ${old.n} 상태로 되돌림`,
        reviewed: !needsReview(old),
        ...localRoster(old),
        ...(old.unknown && {unknown: old.unknown}),
        ...(old.uses && {about: old.about, uses: old.uses}),
        ...(old.made && {made: old.made}),
        script: old.script,
        hand: old.hand ?? !old.ai, // 교사가 직접 고친 내용이 든 판. AI에게 알린다
        ...more
      })
      return made
    }
    async restore(id, name, n) {
      // 도구의 판은 문서끼리 견준 물음과 무관하다
      const work = this.get(id)
      const versions = () =>
        work.documents
          .filter(d => !isTool(d))
          .map(d => d.versions.at(-1).n)
          .join()
      if (this.running.has(id)) throw new WorkError('지금 하는 일이 끝나면 되돌려 주세요.')
      this.absorb(work)
      if (this._held(work)) throw new WorkError('확인을 기다리는 내용을 먼저 적용하거나 버려 주세요.')
      const doc = this._doc(work, name)
      const old = doc.versions.find(v => v.n === n)
      if (!old) throw new WorkError('없는 버전입니다.')
      const was = doc.versions.at(-1)
      // 시험지는 함께 짠 것도 같이 되돌리고, AI의 원고도 그때 것으로 둔다
      const twin = exam.twin(work, doc, old)
      const pair = twin && !twin.there
      if (pair) for (const d of [doc, twin.doc]) this._movable(work, d)
      const when = {at: now()}
      const made = this._raise(work, doc, old, when)
      if (pair) this._raise(work, twin.doc, twin.old, when)
      const wrote = exam.rewind(this, work, doc)
      const both =
        (pair ? ` 함께 짠 "${twin.doc.name}" 문서도 같이 되돌렸습니다.` : '') +
        (exam.isExam(work, doc) && !wrote
          ? ' 그때의 원고는 남아 있지 않아, 다음에 고칠 때 아테나가 원고를 문서에 맞춥니다.'
          : '')
      this.emit('count', 'restore')
      if (isTool(doc)) return made.n // 도구는 다른 문서와 값을 견주지 않는다
      // 되돌렸다는 줄은 늘 남긴다. 없으면 대화 끝의 답과 문서가 서로 다른 말을 한다
      work.messages.push({
        who: 'app',
        at: now(),
        text: `"${name}" 문서를 버전 ${n} 상태로 되돌렸습니다.${both}`,
        restored: true
      })
      this.save(work)
      const at = versions()
      const said = work.messages.length
      // 다른 문서는 저절로 고치지 않고, 어긋난 곳을 알려 어느 쪽에 맞출지 묻는다.
      const rest = this._others(work, doc)
      const {list} = !OFFICE.test(name)
        ? {list: []}
        : await document({
            do: 'differ',
            old: this.folder(work, VERSIONS, was.file),
            new: this.folder(work, VERSIONS, made.file),
            ...rest
          }).catch(error => {
            console.error(error)
            return {list: null}
          })
      const still = !this.running.has(id) && versions() === at && work.messages.length === said
      const blind = !list && Object.keys({...rest.others, ...rest.said}).length
      // 살필 것이 생기면 위의 줄을 물음이 달린 답으로 바꾼다. 지난 판끼리 견준 물음은 이어 가지 않는다
      if (still && (blind || list?.length)) {
        const {asks: open = [], skipped} = work.messages.findLast(m => m.who === 'agent') || {}
        const asks = open.filter(a => !a.differ)
        const told = {
          who: 'agent',
          at: now(),
          text: `"${name}" 문서를 버전 ${n} 상태로 되돌렸습니다.${both}${blind ? ' 다른 문서와 값이 어긋나는지는 확인하지 못했습니다. 날짜, 인원, 금액을 직접 확인해 주세요.' : ''}`,
          asks,
          ...(skipped && {skipped})
        }
        if (list?.length) {
          // 다른 문서는 저절로 고치지 않고, 어긋난 곳을 알려 어느 쪽에 맞출지 묻는다
          const kinds = [...new Set(list.map(d => d.kind))].join(', ')
          const rows = list
            .map(d => `- ${d.kind}: "${name}"에는 ${d.mine}, ${d.names.map(x => `"${x}"`).join(', ')}에는 ${d.theirs}`)
            .join('\n')
          const choice = (label, side) => ({
            label,
            say: `"${name}" 문서를 버전 ${n} 상태로 되돌려서 문서마다 값이 다르다.\n${rows}\n${side}에 모두 맞춰 줘. 여기서 나온 금액도 다시 계산해 줘.`
          })
          told.differ = list
          told.asks = [
            {
              differ: at,
              ask: `문서마다 ${kinds} 값이 다릅니다.`,
              why: '정해 주시기 전에는 고치지 않습니다.',
              choices: [
                choice(
                  list.length > 1 ? '다른 문서에 맞추기' : `${list[0].theirs}에 맞추기`,
                  '되돌린 문서를 다른 문서'
                ),
                choice(list.length > 1 ? '되돌린 문서에 맞추기' : `${list[0].mine}에 맞추기`, '다른 문서를 되돌린 문서')
              ]
            },
            ...asks
          ]
        }
        work.messages.splice(-1, 1, told)
        this.save(work)
      }
      return made.n
    }
  }
Object.assign(module.exports, {parseEdits})

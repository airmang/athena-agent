// 지난 일을 찾아 읽는다
const {randomUUID} = require('node:crypto')
const {rule, bodyOf, findIn, spotOf, around} = require('../find.mjs')
const {WorkError, document} = require('../document.cjs')
const {MAIN, dayOf} = require('./common.cjs')
const {halted, reading, whose, asked} = require('./messages.cjs')

// 가린 글에서 가명을 비운 것. AI가 적은 낱말은 여기서만 맞춰 본다.
const bared = masked => masked.replace(/[\[〔]\p{L}+[1-9]\d{0,5}[\]〕]/gu, mark => '\0'.repeat(mark.length))

module.exports = Base =>
  class extends Base {
    _tagged() {
      return [...[...this.works.values()].filter(w => w.protect || w.tagged).map(w => w.id), ...this.school.scopes()]
    }
    // 기억과 배운 스킬은 보호를 끈 일도 적고 모든 일이 읽는다. 켠 일의 AI에 줄 때 어느 일이든 아는 이름을 "(학생)"처럼
    // 지운다.
    // 적을 때 빼면 나중에 알게 된 이름이 남고 멀쩡한 기억까지 사라진다. 이 일의 이름표에 넣으면 기억에 있는 낱말이 이
    // 일의 자료에서도 가려진다.
    // learnt가 스킬 이름이면 처음 모양 그대로인 것은 두고 배우거나 고친 것만 지운다. 새 이름은 찾지 않는다(검사할 때 이미
    // 찾았다).
    async _nameless(id, texts, learnt = true) {
      if (
        !this.get(id).protect ||
        !Array.isArray(texts) ||
        !texts.length ||
        (typeof learnt === 'string' && this.hermes.untouched(learnt))
      )
        return texts
      // 읽는 사이 다른 일의 이름표가 바뀌었으면 이번에는 차례를 기다린다
      return this._bare(texts, true).catch(() => this._bare(texts))
    }
    async _bare(texts, apart = false) {
      const scope = 'past-' + randomUUID()
      try {
        const {texts: made, added} = await this.guard.mask(scope, {
          marked: true,
          seen: true,
          texts: {...texts},
          hide: this._hidden(),
          known: this._tagged(),
          apart
        })
        // 사람과 학번만 지운다. "[표1]"이나 코드의 "[row1]"은 원래 글이고, 학교 전화 같은 것은 되돌려 이 일의 이름표에
        // 맡긴다.
        const gone = added.filter(mark => /^\[(학생|교사|보호자|이름|학번)/.test(mark))
        const bare = Object.fromEntries(
          Object.entries(made).map(([key, text]) => [
            key,
            gone.reduce((rest, mark) => rest.replaceAll(mark, `(${mark.match(/^\[(\p{L}+?)(?:이름)?\d/u)[1]})`), text)
          ])
        )
        const back = added.length > gone.length ? (await this.guard.restore(scope, bare)).texts : bare
        return texts.map((_, i) => back[i])
      } finally {
        await this.guard.delete(scope)
      }
    }
    // 끈 메인의 AI에게 줄 줄들. 보호를 켠 일에서 온 것(shut)만 누구인지 지운다.
    async _veil(rows) {
      const shut = Object.fromEntries(rows.flatMap((row, i) => (row.shut ? [['글' + i, row.text]] : [])))
      const {texts} = Object.keys(shut).length ? await this._faceless(shut) : {texts: {}}
      return rows.map((row, i) => (row.shut ? {...row, text: texts['글' + i]} : row))
    }
    // 일의 대화가 지난 일을 본다. 메인을 거치지 않고 바로 연 일도 작년 기록에서 시행착오를 찾는다(기준.md).
    // 지난 일의 글은 이 일의 이름표와 섞지 않는다. 한 번 쓰고 버리는 이름표로 사람과 연락처를 찾아 "(학생)"처럼 누구인지
    // 지워서 준다.
    // 그래서 이 일의 이름표, 풀어 둔 말, 놓인 자료는 그대로이고, 지난 일의 사람이 이 일의 가명으로 되살아나지도 않는다.
    async _before(work, run, {work: id, find, at}) {
      const pasts = this._pasts(work)
      const one = id ? this.works.get(String(id)) : null
      if (id && !pasts.includes(one))
        throw new WorkError('그런 번호의 지난 일이 없다. works_past를 비워 불러 번호를 확인한다.')
      if (work.bare)
        return '"함께 보기"를 끈 예약이라 이 일에서 볼 수 있는 지난 일이 없다. 예약한 일에서 이 예약을 고쳐 "학교 양식, 공통 자료, 시간표, 학사일정, 지난 대화도 함께 보기"를 켜면 다음부터 볼 수 있다고 알린다.'
      if (!pasts.length) return '이 일에서 볼 수 있는 지난 일이 없다.'
      if (one?.web) work.web = work.messages.length
      if (find)
        return this._find(work, run, find, one ? [one] : pasts, (rows, right) => this._faded(work, run, rows, right))
      return this._faded(work, run, one ? this._talk(one, at) : pasts.map(w => this._row(w)))
    }
    // 지난 일의 글을 누구인지 지워서 준다.
    async _faded(work, run, rows, right = () => true) {
      const {texts, join} = reading('지난 일 ', rows)
      const out = work.protect ? await this._faceless(texts) : await document({do: 'plain', texts, files: []}, run)
      const made = join(out.texts)
      // 지난 일에서 읽은 민감한 내용도 교사의 이번 말에 표시한다. 번호가 붙은 줄은 제목이다. 새 일마다 읽는 목록에 지난 상담
      // 일이 있다고 알리지는 않는다. 찾기가 버리고 다시 고를 줄(right)로도 알리지 않는다
      const said = work.messages.findLast(m => m.who === 'teacher')
      if (said && out.sensitive && !said.sensitive && rows.some(row => !row.id) && right()) {
        said.sensitive = true
        this.save(work)
      }
      return made
    }
    // 대화를 파일로 저장하려고 글의 이름과 연락처를 [학생1]처럼 가린다. 한 번 쓰고 버리는 이름표라 이 일의 이름표와
    // AI에는 닿지 않는다.
    // 가리지 말라고 한 말(free)은 AI에 보낼 때의 뜻이라 건넬 파일에서는 가린다. 주소에 %EA처럼 적힌 이름은 풀어서 가리고,
    // 풀지 못하는 것은 남기지 않는다.
    async veil(id, list) {
      const PACK = /(?:%[0-9a-f]{2})+/gi
      const read = code => {
        try {
          return decodeURIComponent(code)
        } catch {
          return null
        }
      }
      const all = url => {
        for (let was = ''; was !== url;) {
          was = url
          url = url.replace(PACK, code => read(code) ?? '…')
        }
        return url
      }
      // 주소 밖에서는 "45%55명" 같은 수를 건드리지 않는다
      const open = text =>
        text.replace(/https?:\/\/\S+/gi, all).replace(PACK, code => {
          const to = read(code)
          return to && /\P{ASCII}/u.test(to) ? to : code
        })
      this.get(id)
      const scope = 'save-' + randomUUID()
      const texts = Object.fromEntries(list.map((text, n) => ['말 ' + n, open(text)]))
      try {
        const out = await this.guard.mask(scope, {
          marked: false,
          texts,
          hide: this._hidden(),
          known: [
            ...[...this.works.values()].filter(w => w.protect || w.tagged).map(w => w.id),
            ...this.school.scopes()
          ]
        })
        return list.map((_, n) => out.texts['말 ' + n])
      } catch (error) {
        console.error(error)
        throw new WorkError('이름을 가리지 못해 저장하지 않았습니다. 잠시 뒤에 다시 해 주세요.')
      } finally {
        await this.guard.delete(scope).catch(console.error)
      }
    }
    // 지난 대화를 낱말로 찾아, 맞은 일마다 맞은 대목 몇 개를 자리와 함께 준다. view는 줄들을 이 대화에 맞게 가려 글로
    // 만든다.
    // 헤르메스의 session_search는 쓰지 않는다. 엔진의 기록에는 다른 일의 글이 그 일의 가명이나 실명으로 적혀 있어 그대로
    // 나간다.
    // [학생1]은 이 대화의 이름표로 되돌려 원문에서 찾고, AI가 적은 그 밖의 말은 가린 글에서만 찾는다. 원문에서 맞았는지가
    // 답에 드러나면 이름을 짐작해 찾아 보며 알아낼 수 있다.
    // 모두 가리면 오래 걸려, 원문으로 먼저 고르고 고른 것의 근거만 가려 처음부터 다시 고른다. 가린 글에 든 낱말은
    // 원문에도 들었으므로, 근거를 모두 가린 글에서 본 답은 전부 가려 놓고 찾은 답과 같다.
    // 글마다 이름표를 따로 쓴다. 함께 가리면 옆의 글이 무엇이냐에 따라 같은 글이 달리 가려져, 짐작한 이름이 맞았는지가
    // 드러난다.
    async _find(work, run, find, pool, view) {
      const words = await this._sought(work, find)
      const limit = pool.length > 1 ? 3 : 10
      // 메인 대화에서 찾을 때, 찾아 달라는 말 자체는 뺀다. 도중에 다른 AI가 이어받아도 같다
      const asking = new Set(work.messages.slice(work.messages.findLastIndex(asked)).filter(m => m.who === 'teacher'))
      const live = () => {
        if (this.closing || run.stopped) throw new WorkError('이미 끝나거나 멈춘 대화라 하지 않았다.')
      }
      // 가려 볼 양. 짧은 글도 하나에 200자쯤의 시간이 든다. 10초 안팎에서 그친다
      const enough = 50000
      const cost = text => text.length + 200
      const masks = new Map()
      const seen = new Map()
      const gone = new Set() // seen: 고르며 가려 본 글마다 가린 뒤에 보이는 것
      const mask = async text => {
        live()
        if (masks.has(text)) return masks.get(text)
        masks.set(
          text,
          (
            await this._faceless(
              {0: text},
              work.protect && work.id === MAIN ? this._known(work).free : undefined,
              bared
            )
          ).texts[0]
        )
        return masks.get(text)
      }
      const many = '맞는 데가 너무 많아 다 보지 못했다. 다른 낱말을 더해 찾거나, 일의 번호를 work에 주고 찾는다.'
      const talked = w => w.messages.map(m => (halted(m) || asking.has(m) ? null : m))
      // AI가 적은 낱말마다 가린 글에 보이는 데가 있는지 먼저 본다. 끝내 없거나 정한 만큼 보아도 없으면 없는 말로 친다. 그
      // 뒤로는 있는 이름도 없는 이름과 똑같이 셈한다.
      // 본 양은 낱말마다 따로 센다. 함께 세면 다른 낱말의 답에 이름이 있었는지가 드러난다.
      // 보호를 끈 메인에서는 보호를 켠 일에서 온 글만 이렇게 한다(_shut).
      // 찾는 사이에도 일은 답을 마치고 교사는 말한다. 돌 때마다 지금의 글로 다시 만들어, 새로 생긴 글이 가리지 않아도
      // 되는 글로 보이지 않게 한다
      const closed = () =>
        new Set(
          pool.flatMap(one => [
            ...(work.protect || one.protect ? [this._row(one).text] : []),
            ...talked(one)
              .filter(m => m && (work.protect || one.protect || this._shut(work, m)))
              .map(bodyOf)
          ])
        )
      let shut = closed()
      const typed = shut.size ? words.filter(w => w.typed) : []
      for (const w of typed) {
        let spent = 0
        let visible = false
        for (const text of [
          ...new Set(pool.flatMap(one => [this._row(one).text, ...talked(one).filter(Boolean).map(bodyOf).reverse()]))
        ].filter(text => shut.has(text) && rule(w.word).test(text))) {
          if ((visible = rule(w.word).test(await mask(text)))) break
          if ((spent += cost(text)) > enough / typed.length) break
        }
        if (!visible) gone.add(w)
      }
      const has = (text, w) =>
        (!gone.has(w) || !shut.has(text)) && rule(w.word).test(w.typed ? (seen.get(text) ?? text) : text)
      for (let spent = 0, round = 0; ; round++) {
        live()
        shut = closed()
        const found = pool
          .map(w => ({w, row: this._row(w).text, ...findIn(this._row(w).text, talked(w), words, has)}))
          .filter(f => f.all)
        if (!found.length)
          return '그 낱말이 든 지난 대화를 찾지 못했다. 다른 낱말로 한두 번 더 찾아 보고, 없으면 없다고 답한다.'
        // 낱말이 모두 든 일이 있으면 그것만, 없으면 많이 든 일부터 준다. 같으면 한마디에 함께 든 일이 먼저고 그다음은
        // 최근 일이다(sort는 앞선 차례를 지킨다).
        const all = found.some(f => f.all === words.length)
        const picked = found
          .filter(f => !all || f.all === words.length)
          .sort((a, b) => b.all - a.all || (b.hits[0]?.found.length || 0) - (a.hits[0]?.found.length || 0))
          .slice(0, 8)
        // 답의 근거: 일마다 보여 줄 줄과, 낱말마다 그것이 든 첫 말. 아직 가려 보지 않은 것이 있으면 가리고 다시 고른다.
        const need = [
          ...new Set(
            picked.flatMap(({w, row, hits}) => [
              row,
              ...hits
                .filter((hit, i) => i < limit || words.some(word => hits.find(h => h.found.includes(word)) === hit))
                .map(({n}) => bodyOf(w.messages[n]))
            ])
          )
        ].filter(text => shut.has(text) && !seen.has(text))
        if (need.length) {
          if (spent > enough || round > 50) return many
          for (const text of need) {
            seen.set(text, await mask(text))
            spent += cost(text)
          }
          continue
        }
        let right = true
        // 보여 줄 때 이 대화의 이름표로 더 가려진 낱말이 있으면 그것도 빼고 다시 고른다
        const shown = (text, found, make) => ({
          text,
          shut: shut.has(text),
          fit: masked => {
            const plain = bared(masked)
            const typed = found.filter(w => w.typed).map(w => w.word)
            if (shut.has(text) && !typed.every(word => rule(word).test(plain))) {
              right = false
              seen.set(text, plain)
            }
            return make(plain, typed, masked)
          }
        })
        if (picked.some(f => f.w.web)) work.web = work.messages.length
        const out = await view(
          picked.flatMap(({w, row, head, hits}) => [
            {id: w.id, ...shown(row, head, (_, __, masked) => `${w.id} | ${masked}`)},
            ...hits.slice(0, limit).map(({n, found}) => {
              const m = w.messages[n]
              const text = bodyOf(m)
              const named = found.filter(w => !w.typed).map(w => w.word)
              return shown(
                text,
                found,
                (plain, typed, masked) =>
                  `  자리 ${n + 1}, ${dayOf(m.at)}, ${whose(m)}${m.addedVia?.includes(true) ? '와 메인 대화' : ''}: ${around(masked, spotOf(plain, typed, named.length ? spotOf(text, named) / text.length : undefined))}`
              )
            })
          ]),
          () => right
        )
        if (right)
          return `${all ? '' : '찾는 낱말이 모두 든 일은 없어 일부만 든 일을 준다.\n'}${out}\n(앞뒤를 더 읽으려면 work에 일의 번호, at에 자리를 준다.)`
        if (round > 50) return many
      }
    }
    // 이 일이 볼 수 있는 지난 일. 적어 둔 글만 보내기로 한 예약 일은 보지 않는다.
    // 보호를 끈 일에는 보호를 켠 일을 주지 않는다. 그 일에서 가려 보낸 이름과 묶음 이름이 여기서 그대로 나가게 된다.
    _pasts(work) {
      return work.bare ? [] : this.list().filter(w => w.id !== MAIN && w !== work && (work.protect || !w.protect))
    }
  }

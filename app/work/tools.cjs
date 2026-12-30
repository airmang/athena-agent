// AI가 부르는 도구에 답한다
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const webtool = require('../webtool.cjs')
const {WorkError, same, document, SOURCES, RESULTS, VERSIONS, DRAFTS, FORMS, SHARED} = require('../document.cjs')
const {PLAIN} = require('../box.cjs')
// MASKED: AI 폴더에서 말을 보낼 때마다 다시 읽고 가리는 파일이기도 하다
const {MASKED, OFFICE, MEDIA, isTool, toolMeta, whole} = require('../results.cjs')
const {MAIN, PICTURES, placedAs} = require('./common.cjs')

// 코드가 받아 쓸 PyPI 부품. 주소나 옵션은 받지 않는다
const PACKAGE = /^[A-Za-z0-9][\w.-]{0,80}(\[[\w,-]{1,80}\])?(==[\w.!+*]{1,40})?$/
const TOOL_LOG = '도구 기록.jsonl'

module.exports = Base =>
  class extends Base {
    // 도구가 읽겠다고 적은 자료(AI 폴더의 이름)를 교사의 일 폴더에 있는 진짜 파일로 잇는다. 다리(toolRows)는 여기 적힌
    // 것만 읽는다.
    // 엑셀의 시트 이름도 가려져 나갔을 수 있어 원래 이름으로 되돌린다. 시트 이름에는 대괄호를 쓸 수 없어 〔학생1〕로 적혀
    // 있다.
    async _uses(work, uses) {
      const sheets = Object.fromEntries(
        uses
          .slice(0, 8)
          .map((use, k) => [
            k,
            String(use.sheet || '')
              .replaceAll('〔', '[')
              .replaceAll('〕', ']')
          ])
          .filter(([, sheet]) => sheet)
      )
      const real = Object.keys(sheets).length ? (await this._restoreTexts(work, sheets)).texts : {}
      return uses.slice(0, 8).map((use, k) => {
        const [at, ...rest] = use.file.split('/')
        const as = rest.join('/')
        const name =
          at === SOURCES
            ? Object.entries(work.desk.sources).find(([, placed]) => same(placed, as))?.[0]
            : at === RESULTS
              ? Object.entries(work.desk.files).find(([, copy]) => same(copy.name, as))?.[0]
              : null
        return name && /\.(xlsx|csv)$/i.test(placedAs(name))
          ? {at, name, sheet: (real[k] || '').replaceAll('[', '〔').replaceAll(']', '〕')}
          : null
      })
    }
    // 화면 도구의 코드와, 그 도구에 연결된 자료의 실제 값. 값은 도구 창에만 건네고 AI 대화나 기록에 남기지 않는다.
    tool(id, name, n) {
      const work = this.get(id)
      const doc = this._doc(work, name)
      const version = doc.versions.find(v => v.n === n) || doc.versions.at(-1)
      if (!isTool(doc, version)) throw new WorkError('도구가 아닙니다.')
      const html = fs.readFileSync(this.folder(work, VERSIONS, version.file), 'utf8')
      // 보호를 켠 일의 도구는 인터넷 표시를 떼고 준다. 내 페이지에 두는 사본도 여기서 나간다
      return {
        name: doc.name,
        version: version.n,
        savable: !work.protect || !version.uses?.length,
        html: work.protect ? webtool.sealed(html) : html
      }
    }
    // 띄울 도구의 코드와 앞서 적은 것을 어디서 읽고 어디에 적을지 정한다(tool.cjs가 띄울 때 부른다).
    // 도구가 브라우저 저장소에 적은 것은 도구마다 하나다(<data>/페이지/<도구 id>/저장소.json): 일에서 열어도, 내
    // 페이지에서 열어도 같은 기록이고, 같은 일의 다른 도구는 읽지 못한다.
    // 내 페이지에 붙인 도구는 코드 사본도 두어 만든 일을 지워도 띄운다. 일이 남아 있으면 코드는 일의 최신 버전(말로 고친
    // 것)을 쓴다. 견본은 앱이 갖고 온 코드다.
    toolSource({id, name, version, page}) {
      const school = this.school
      if (page !== undefined) {
        const kept = school.pages().find(p => p.id === page && p.kind !== 'base') || school.got(page)
        if (!kept) throw new WorkError('떼어 낸 페이지입니다.')
        if (kept.kind === 'sample')
          return {
            page,
            sample: true,
            name: `${kept.name}.html`,
            version: 0,
            html: school.sample(kept.key),
            store: school.pageStore(page)
          }
        // 남이 짠 코드라 늘 인터넷을 막고, 가둔 창 밖에서 열리는 파일로 꺼내지 않는다
        if (kept.kind === 'got')
          return {
            page,
            name: `${kept.name}.html`,
            version: 0,
            html: school.pageCode(page),
            online: false,
            savable: false,
            store: school.pageStore(page)
          }
        const alive = this._hasTool(kept.key.work, kept.key.name)
        const tool = alive
          ? this.tool(kept.key.work, kept.key.name)
          : {name: kept.key.name, version: 0, html: school.pageCode(page)}
        if (tool.html == null) throw new WorkError('이 도구를 만든 일을 지워서 띄울 코드가 없습니다.')
        if (alive) school.keepPageCode(page, tool.html)
        return {
          ...tool,
          id: alive ? kept.key.work : null,
          page,
          online: webtool.online(tool.html),
          savable: alive ? tool.savable : !toolMeta(tool.html)?.uses.length,
          store: school.pageStore(page)
        }
      }
      const tool = this.tool(id, name, version)
      const own = school.pageIdOf('tool', {work: id, name: tool.name})
      // 붙인 페이지의 사본도 말로 고친 최신 버전으로
      if (
        school.pageOf('tool', {work: id, name: tool.name}) &&
        tool.version === this._doc(this.get(id), tool.name).versions.at(-1).n
      )
        school.keepPageCode(own, tool.html)
      return {...tool, id, page: own, online: webtool.online(tool.html), store: school.pageStore(own)}
    }
    // 인터넷을 켜 둔 도구를 띄운 사이에도 지금 보호를 켰는지 본다
    toolOnline(source) {
      return Boolean(source) && !(source.id && this.works.get(source.id)?.protect)
    }
    _hasTool(id, name) {
      return Boolean(this.works.get(id)?.documents.some(d => d.name === name && isTool(d)))
    }
    toolKeep(source, kept) {
      this.school.keepPageStore(source.page, kept)
    }
    // 내 페이지 목록을 적는다. 도구를 붙이면 그 자리에서 코드 사본을 둔다(못 두면 붙이지 않는다).
    keepPages(list) {
      const fresh = []
        .concat(list || [])
        .filter(p => p?.kind === 'tool' && this._hasTool(p.key?.work, p.key?.name))
        .map(p => [this.school.pageIdOf('tool', p.key), this.tool(p.key.work, p.key.name).html])
      for (const [id, html] of fresh) this.school.keepPageCode(id, html) // 사본을 먼저 둔다. 못 두면 목록을 바꾸지 않는다
      return this.school.keepPages(list)
    }
    // 일을 지우기 전에 부른다. 내 페이지에 붙였던 도구(떼어 둔 것 포함)는 코드 사본을 최신 버전으로 맞추고(못 하면 던져
    // 일을 지우지 않게 한다), 한 번도 붙이지 않은 도구의 기록은 일과 함께 지울 것으로 돌려준다.
    settleTools(id) {
      const work = this.works.get(id)
      const drop = []
      for (const d of work?.documents.filter(d => isTool(d)) || []) {
        const key = {work: id, name: d.name}
        const own = this.school.pageIdOf('tool', key)
        if (this.school.wasPage(own)) this.school.keepPageCode(own, this.tool(id, d.name).html)
        else drop.push(own)
      }
      return drop
    }
    // 도구가 앱에 부탁한 것(자료 읽기, 막힌 부탁)을 일 폴더에 한 줄씩 남긴다. 값은 적지 않는다. 1MB를 넘으면 앞의 것을 "
    // 이전"으로 돌리고 새로 적는다.
    toolLog(id, entry) {
      const work = this.works.get(id)
      if (!work) return
      try {
        const file = this.folder(work, TOOL_LOG)
        if (fs.existsSync(file) && fs.statSync(file).size > 1_000_000)
          fs.renameSync(file, file.replace(/\.jsonl$/, ' 이전.jsonl'))
        fs.appendFileSync(file, JSON.stringify({at: new Date().toISOString(), ...entry}) + '\n')
      } catch (error) {
        console.error(error)
      }
    }
    async toolRows(id, name, n, k) {
      if (!this.works.has(id)) throw new WorkError('이 도구를 만든 일을 지워서 자료를 읽을 수 없습니다.')
      const work = this.get(id)
      const doc = this._doc(work, name)
      const use = doc.versions.find(v => v.n === n)?.uses?.[k]
      // 가져온 기록이 고쳐져 있어도 일의 폴더 밖은 읽지 않는다
      if (
        !isTool(
          doc,
          doc.versions.find(v => v.n === n)
        ) ||
        !use ||
        path.basename(String(use.name)) !== use.name ||
        !/\.(xlsx|csv)$/i.test(placedAs(use.name))
      )
        throw new WorkError('이 도구에 연결되지 않은 자료입니다.')
      const file =
        use.at === SOURCES
          ? this.folder(work, SOURCES, use.name)
          : this.folder(work, VERSIONS, this._doc(work, use.name).versions.at(-1).file)
      if (!fs.existsSync(file)) throw new WorkError('자료를 찾지 못했습니다.')
      // 옛 엑셀은 AI가 본 것처럼 옮겨 읽는다
      const room = placedAs(use.name) === use.name ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'athena-'))
      let out
      try {
        out = await document({do: 'rows', path: room ? await this._plain(file, room) : file, sheet: use.sheet})
      } finally {
        if (room) fs.rmSync(room, {recursive: true, force: true})
      }
      if (!Object.keys(out.sheets).length) throw new WorkError('자료에 그런 시트가 없습니다.')
      return out.sheets
    }
    // 메인 대화의 도구가 물은 것에 답한다. 메인이 말하는 중일 때만 받는다.
    // 이름표를 함께 고치지 않게 하나씩 한다
    _answer(ask, gone) {
      return this._inTurn(MAIN, MAIN, gone, run => this._reply(run, ask))
    }
    // 부탁을 key의 줄에 세워 하나씩 한다. 다른 일의 부탁은 기다리지 않는다.
    // 차례가 왔을 때 부탁한 그 말이 이미 끝났거나 도구가 기다리다 떠났으면(gone) 하지 않는다. 뒤늦게 문서가 바뀌거나 다음
    // 말에 섞이지 않게 한다.
    _inTurn(key, id, gone, job) {
      const run = this.running.get(id)
      const still = () => {
        if (this.closing || !run || run.stopped || this.running.get(id) !== run || gone?.())
          throw new WorkError('이미 끝나거나 멈춘 대화라 하지 않았다.')
      }
      const turn = (this.asking.get(key) || Promise.resolve()).then(() => {
        still()
        return job(run, still)
      })
      const last = turn
        .catch(() => {})
        .then(() => {
          if (this.asking.get(key) === last) this.asking.delete(key)
        })
      this.asking.set(key, last)
      return turn
    }
    // 일의 표 도구가 부탁한 것. 가려진 값이 있어야 하는 정렬과 학번 나누기를 원래 값으로 하고, 결과는 다시 가려 AI 폴더에
    // 둔다.
    _table(id, {path: name, ...ask}, gone) {
      return this._inTurn(ask.do === 'kit' ? '학교 양식' : id, id, gone, async (run, still) => {
        const work = this.get(id)
        const file = this.desk(work, RESULTS, path.basename(String(name)))
        if (ask.do === 'script') return this._script(work, run, ask)
        if (ask.do === 'code') return this._code(work, run, still, ask)
        if (ask.do === 'past') return this._before(work, run, ask)
        if (ask.do === 'swap') return this._swap(work, ask)
        // 등록을 마친 시험지 양식을 학교 양식에 넣는다
        if (ask.do === 'kit')
          return this.school.saveKit(this.desk(work), path.basename(String(name)), work.protect ? work.id : null)
        // AI가 가린 표시로 부른 양식의 원래 이름. 표시를 되돌려 찾으면 AI가 표시를 바꿔 넣어 보며 누구인지 맞혀 볼 수 있다.
        // 그래서 이 일에 놓인 양식의 이름을 도구의 답처럼 가려 보고, AI가 보낸 것과 똑같은 것만 답한다. 교사가 넣은 양식만
        // 본다
        if (ask.do === 'kit_name') {
          if (!work.protect || work.bare) return ''
          const kits = this.school.kits().map(k => k.kit)
          const here = kits.filter(kit => fs.existsSync(this.desk(work, '학교양식', kit, '.놓음')))
          if (!here.length) return ''
          const seen = await this._maskTool(work.id, here, true, true)
          const same = here.filter((_, n) => seen[n] === String(name))
          return same.length === 1 ? same[0] : ''
        }
        if (!/\.xlsx$/i.test(file) || !fs.existsSync(file)) throw new WorkError('결과 폴더에 그런 엑셀 파일이 없다.')
        if (['score_read', 'score_ask'].includes(ask.do)) return this._scores(work, path.basename(file), ask)
        const out = work.protect
          ? await this.guard.extra(work.id, 'table', {path: file, ask}, still)
          : await document({do: 'table', book: '', protect: false, path: file, ask}, run)
        if (out.problem) throw new WorkError(out.problem)
        return out.text
      })
    }
    // 교사가 스킬의 스크립트를 허락하거나 거둔다. 실행 사본을 미리 만들어 두고(처음 한 번 수십 초), 부품 목록이 있으면 다
    // 받은 뒤에야 허락으로 적는다.
    async allowScripts(item, on) {
      if (!on) return this.hermes.allow(item, false)
      const needs = this.hermes.keep(item)
      const revoked = this.hermes.revoked.get(item.id)
      for (const program of new Set(item.scripts.map(name => (/\.py$/i.test(name) ? 'python' : 'node'))))
        this.box.ready(program).catch(console.error)
      try {
        for (const need of needs) {
          const done = await this.box.fetch(need).catch(error => {
            console.error(error)
            return {ok: false}
          })
          if (!done.ok)
            throw new WorkError(
              done.kind === '지원 안 됨'
                ? '이 PC에서는 스킬의 부품을 받을 수 없어 스크립트를 허락하지 않았습니다.'
                : '스킬의 부품을 받지 못해 스크립트를 허락하지 않았습니다. 인터넷 연결을 확인하고 다시 해 주세요. 연결이 되는데도 안 되면 이 앱에서 받을 수 없는 부품입니다.'
            )
        }
        if (this.hermes.revoked.get(item.id) !== revoked)
          throw new WorkError('부품을 받는 사이 스킬을 끄거나 허락을 거두어 허락하지 않았습니다.')
        this.hermes.allow(item, true) // 받는 사이 스킬이 바뀌었으면 여기서 오류가 난다
      } catch (error) {
        this.hermes.drop(item)
        throw error
      }
    }
    // 켜 둔 스킬의 스크립트를 격리 자리에서 돌린다. 교사가 허락한 스킬만, 허락한 때의 사본으로 돈다.
    // 넣는 것은 AI가 작업 폴더에 적어 둔 글 파일뿐이라 스크립트는 AI가 이미 아는 것만 본다. 결과도 글 파일만 작업 폴더로
    // 돌아온다.
    async _script(work, run, {skill, script, files = [], args = []}) {
      const ok = this.hermes.runnable(String(skill), String(script))
      if (ok.why === '없음')
        throw new WorkError('켜 둔 스킬에 그런 스크립트가 없다. skill_view로 스킬과 파일 이름을 확인한다.')
      if (ok.why)
        throw new WorkError(
          '교사가 이 스킬의 스크립트를 돌려도 된다고 하지 않았다. 스크립트 없이 할 수 있으면 그렇게 하고, 아니면 왼쪽 "더 보기"의 기억한 것에서 이 스킬의 스크립트를 허락할 수 있다고 교사에게 알린다.'
        )
      if (
        !Array.isArray(files) ||
        !Array.isArray(args) ||
        args.length > 20 ||
        args.some(a => typeof a !== 'string' || a.length > 200)
      )
        throw new WorkError('files와 args는 짧은 글의 목록으로 적는다.')
      const given = files.map(name => ({
        name: path.basename(String(name)),
        at: this.desk(work, DRAFTS, path.basename(String(name)))
      }))
      if (given.some(f => !PLAIN.test(f.name) || !fs.statSync(f.at, {throwIfNoEntry: false})?.isFile()))
        throw new WorkError(
          '넣을 파일은 작업 폴더 바로 아래의 json, csv, txt, md 파일만 된다. 자료의 내용이 필요하면 file_read로 읽어 필요한 값을 작업 폴더에 적은 뒤 넣는다.'
        )
      const done = await this.box.run(
        {...ok, args, files: given.map(f => ({name: f.name, text: fs.readFileSync(f.at, 'utf8')}))},
        run
      )
      if (!done.ok)
        throw new WorkError(
          {
            '지원 안 됨': '이 PC에서는 스크립트를 돌릴 수 없다. 스크립트 없이 한다.',
            '부품 없음':
              '이 스킬의 부품을 받지 못했다. 왼쪽 "더 보기"의 기억한 것에서 스크립트 허락을 거두었다가 다시 허락하면 받는다고 교사에게 알린다.',
            '시간 초과': '스크립트가 시간 안에 끝나지 않아 멈췄다.',
            '스크립트 오류': '스크립트가 오류로 끝났다. 넣은 파일의 꼴과 인수를 스킬의 설명과 맞춰 본다.',
            '결과 거절':
              '스크립트가 결과를 내지 않았거나 json, csv, txt, md가 아닌 것을 냈다. 문서 파일은 스크립트로 만들지 않고 문서 도구로 만든다.',
            멈춤: '이미 끝나거나 멈춘 대화라 하지 않았다.'
          }[done.kind] || '스크립트를 돌리지 못했다.'
        )
      const out = this.desk(work, DRAFTS, '스크립트 결과')
      fs.mkdirSync(out, {recursive: true})
      for (const file of done.files) fs.writeFileSync(path.join(out, file.name), file.text)
      return `돌렸다. 결과 파일: ${done.files.map(f => `작업/스크립트 결과/${f.name}`).join(', ')}. file_read로 읽는다.`
    }
    // AI가 짠 코드를 격리 자리에서 돌린다. 코드는 AI 폴더(가린 사본)의 사본만 보고 인터넷은 막혀 있어, AI가 이미 볼 수
    // 있는 것보다 더 보지 못한다. 그래서 교사에게 묻지 않는다.
    // 결과와 작업 폴더에서 달라진 파일만 가져온다. 결과 폴더의 문서는 열리는지 먼저 본다. 깨진 문서가 섞이면 이 말의 다른
    // 결과까지 거두지 못한다.
    // pictures: 교사가 넣은 사진의 원본도 함께 놓는다. 원본의 이름은 가리지 않으므로, 보호를 켠 일이면 막지 않고 교사에게
    // 한 번 알린다(_warn).
    async _code(work, run, still, {code, packages = [], seconds = 120, pictures = false}) {
      if (typeof code !== 'string' || !code.trim()) throw new WorkError('code에 돌릴 파이썬 코드를 적는다.')
      if (
        !Array.isArray(packages) ||
        packages.length > 20 ||
        packages.some(p => typeof p !== 'string' || !PACKAGE.test(p))
      )
        throw new WorkError('packages는 "pandas"나 "pandas==2.3.3"처럼 PyPI의 이름과 판으로 적는다.')
      const rooms = Object.fromEntries(
        [SOURCES, FORMS, SHARED, DRAFTS, RESULTS]
          .map(name => [name, this.desk(work, name)])
          .filter(([, at]) => fs.existsSync(at))
      )
      if (pictures === true) {
        if (!fs.existsSync(this.folder(work, PICTURES))) throw new WorkError('이 일에는 교사가 넣은 사진이 없다.')
        rooms[PICTURES] = this.folder(work, PICTURES)
        this._warn(work, '사진 원본')
      }
      const mark = name => {
        const stat = fs.statSync(this.desk(work, name), {throwIfNoEntry: false})
        return stat && `${stat.size} ${stat.mtimeMs}`
      }
      const was = new Map(
        Object.entries(rooms)
          .filter(([name]) => name !== PICTURES)
          .map(([, at]) => at)
          .flatMap(at => fs.readdirSync(at, {recursive: true, withFileTypes: true}))
          .filter(f => f.isFile())
          .map(f => path.relative(this.desk(work), path.join(f.parentPath, f.name)).split(path.sep).join('/'))
          .map(name => [name, mark(name)])
      )
      const done = await this.box.code(
        {code, rooms, back: [DRAFTS, RESULTS], packages, seconds: Math.min(Math.max(Number(seconds) || 120, 1), 1800)},
        async (files, place) => {
          for (const {name, at} of files) {
            const result = name.startsWith(RESULTS + '/')
            if (result && /^[~.]/.test(name.slice(RESULTS.length + 1)))
              return {
                ok: false,
                why: `${name}: 점이나 물결표로 시작하는 이름은 교사에게 보이지 않는다. 다른 이름으로 쓴다. 중간 파일이면 ${DRAFTS} 폴더에 쓴다.`
              }
            // 작업 폴더의 파일도 다음 말을 보낼 때 다시 읽어 가린다(_placed). 그때 읽지 못하면 일이 이어지지 않으므로 같은
            // 읽기로 먼저 본다
            try {
              if (result && OFFICE.test(name)) await document({do: 'read', path: at}, run)
              if ((result || MEDIA.test(name)) && !whole(name, fs.readFileSync(at)))
                throw new Error('다 쓰지 못한 파일')
              if (MASKED.test(name)) await document({do: 'shown', files: [at]}, run)
              // 교사가 넣은 것은 문법이 틀려도 글로 읽지만, AI가 쓴 것은 고치게 한다
              if (/\.json$/i.test(name)) JSON.parse(fs.readFileSync(at, 'utf8').replace(/^\uFEFF/, ''))
            } catch {
              still()
              return {ok: false, why: `${name}: 읽을 수 없는 파일이라 가져오지 않았다. 만드는 코드를 고친다.`}
            }
          }
          still()
          // 모두 두거나 하나도 두지 않는다. 덮을 것을 먼저 코드가 닿지 못한 자리에 떠 두고, 그사이 바뀐 것이 없을 때만
          // 한꺼번에 둔다
          const moves = files.map(({name, at}, n) => ({
            name,
            at,
            to: this.desk(work, name),
            old: was.has(name) && path.join(place, `전${n}`)
          }))
          const put = []
          try {
            for (const {to, old} of moves)
              old ? fs.copyFileSync(to, old) : fs.mkdirSync(path.dirname(to), {recursive: true})
            const moved = moves.find(({name}) => mark(name) !== was.get(name))
            if (moved)
              return {ok: false, why: `코드가 도는 사이 ${moved.name} 파일이 바뀌어 가져오지 않았다. 다시 돌린다.`}
            for (const move of moves) {
              put.push(move)
              fs.copyFileSync(move.at, move.to)
            }
          } catch (error) {
            console.error(error)
            const left = put.filter(({to, old}) => {
              try {
                old ? fs.copyFileSync(old, to) : fs.rmSync(to, {force: true})
              } catch (error) {
                console.error(error)
                return true
              }
            })
            return {
              ok: false,
              why: `파일을 두지 못해 가져오지 않았다. 다른 프로그램에서 열려 있으면 교사에게 닫아 달라고 한다.${left.length ? ` 다음 파일은 전으로 되돌리지 못했으니 열어서 확인한다: ${left.map(f => f.name).join(', ')}` : ''}`
            }
          }
          return {files: files.map(f => f.name)}
        },
        run
      )
      const said = done.text ? `\n찍은 글:\n${done.text}` : ''
      if (done.ok)
        return `돌렸다. ${done.files.length ? `새로 쓰거나 고친 파일: ${done.files.join(', ')}` : '새로 쓰거나 고친 파일은 없다.'}${said}`
      throw new WorkError(
        (done.why ||
          {
            '지원 안 됨': '이 PC에서는 코드를 돌릴 수 없다. 문서 도구로 한다.',
            '부품 없음': 'packages에 적은 것을 받지 못했다. 이름을 확인하거나 이미 있는 것으로 한다.',
            '코드 오류': '코드가 오류로 끝났다. 파일은 바뀌지 않았다.',
            '시간 초과': '시간 안에 끝나지 않아 멈췄다. 파일은 바뀌지 않았다.',
            '출력 초과': '너무 많이 찍거나 써서 멈췄다. 파일은 바뀌지 않았다.',
            '결과 거절': '파일을 너무 많이 만들었거나 링크를 만들어 가져오지 않았다.',
            멈춤: '이미 끝나거나 멈춘 대화라 하지 않았다.'
          }[done.kind] ||
          '코드를 돌리지 못했다. 파일은 바뀌지 않았다.') + said
      )
    }
  }

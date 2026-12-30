// 결과를 교사의 폴더에 저장한다
const fs = require('node:fs')
const path = require('node:path')
const {WorkError, hash, now, put, reason, RESULTS, VERSIONS} = require('../document.cjs')
const {isTool} = require('../results.cjs')
const exam = require('./exam.cjs')

module.exports = Base =>
  class extends Base {
    // 폴더를 고른 때 보던 문서의 지금 판도 바로 둔다.
    async copyNow(id, name) {
      const work = this.get(id)
      const doc = this._doc(work, name)
      const put = await this._copyOut(work, doc, doc.versions.at(-1))
      this.save(work, work.updated)
      return put === true
    }
    setPlace(project, folder) {
      if (!project) throw new WorkError('프로젝트가 정해진 일에서만 함께 저장할 폴더를 고를 수 있습니다.')
      if (folder && this.inside(path.join(folder, 'x')))
        throw new WorkError('아테나가 쓰는 폴더에는 사본을 둘 수 없습니다. 다른 폴더를 골라 주세요.')
      if (folder) this.places[project] = folder
      else if (this.bases[project])
        this.places[project] = '' // 프로젝트의 폴더에도 두지 않는다
      else delete this.places[project]
      this._savePlaces()
    }
    // 프로젝트의 문서를 함께 저장할 폴더. 따로 정하지 않았으면 프로젝트의 폴더다
    placeOf(project) {
      return this.places[project] ?? this.bases[project]
    }
    // 헤르메스가 대화의 앞부분을 요약으로 줄였으면(school-guard가 .squeezed로 알린다) 앞에서 한 번만 준 글을 다음 말에
    // 다시 준다. 무엇을 다시 줄지는 여기서만 정한다.
    // 교사가 한 말은 앱을 거치지 않고 확장이 다시 전한다(.shrunk).
    _squeezed(work) {
      const note = this.hermes.home('school-agent', '대화', `${work.session}.squeezed`)
      if (!fs.existsSync(note)) return
      fs.rmSync(note)
      delete work.briefed // 에이전트의 글
      if (work.direction) work.direction.faded = true // 프로젝트 지침
    }
    // 교사의 결과 폴더에 놓은 판을 프로젝트의 사본 폴더에도 둔다. 거기 같은 이름의 파일이 아테나가 둔 것이 아니면
    // 덮어쓰지 않고 다른 이름으로 둔다.
    _copyOut(work, doc, version) {
      const folder = work.project && this.placeOf(work.project)
      const source = this.folder(work, VERSIONS, version.file)
      if (!folder || isTool(doc)) return
      // 세특 초안은 통째로 내보내지 않는다(다른 곳에 저장과 같다). 엑셀은 열어 보고 세특이 아닐 때만 둔다.
      if (/\.xlsx$/i.test(doc.name))
        return this._setuk(work, doc.name, doc)
          .then(out => {
            if (!version.setuk && doc.versions.at(-1) === version && out.path === source) {
              const put = this._copyTo(work, doc, folder, source)
              try {
                this.save(work)
              } catch (error) {
                console.error(error)
              }
              return put
            }
          })
          .catch(error => {
            console.error(error)
            if (version.setuk || !this.works.has(work.id)) return
            work.messages = work.messages.filter(m => !(m.warn && m.copy === doc.name))
            work.messages.push({
              who: 'app',
              at: now(),
              warn: true,
              copy: doc.name,
              text: `"${doc.name}" 문서를 읽지 못해 사본을 함께 저장할 폴더(${folder})에 두지 못했습니다. 폴더에는 이전 버전이 있을 수 있습니다.`
            })
            this.save(work)
          })
          .catch(console.error)
      return this._copyTo(work, doc, folder, source)
    }
    // 사본 폴더를 예약에 붙여도 앱이 둔 것을 새 파일로 받아 끝없이 돌지 않게, 둔 사본의 크기와 지문을 적어 두고 견준다.
    // 이름을 바꾸거나 일을 지워도 알고, 교사가 고쳐 저장한 것은 새 파일이다.
    _copied() {
      const marks = new Set(fs.existsSync(this.copiesFile) ? fs.readFileSync(this.copiesFile, 'utf8').split('\n') : [])
      const sizes = new Set([...marks].map(mark => mark.split(' ')[0]))
      // 읽지 못하는 파일은 넣을 때(sift) 까닭과 함께 가려낸다
      return file => {
        try {
          const {size} = fs.statSync(file)
          return sizes.has(String(size)) && marks.has(`${size} ${hash(file)}`)
        } catch {
          return false
        }
      }
    }
    _copyTo(work, doc, folder, source) {
      // 폴더를 바꿨으면 거기 있는 것은 아테나가 둔 것이 아니다
      const {files: mine = {}, aside = []} = work.copied?.at === folder ? work.copied : {}
      for (const m of work.messages) if (m.copy === doc.name) delete m.warn // 이 문서의 앞 알림은 지난 일이 된다
      try {
        const {name, ext} = path.parse(doc.name)
        const target = path.join(folder, doc.name)
        let to = target
        let n = 0
        // 앞서 둔 그대로거나, 둔 것이 이 문서의 앞 판으로 돌아가 있으면(작업 폴더를 되돌렸다) 바꾼다. 그 이름의 다른
        // 문서가 있으면 그 문서의 자리다
        const free = at =>
          !fs.existsSync(at) ||
          (at === target && mine[doc.name] && doc.versions.some(v => v.hash === hash(at))) ||
          (hash(at) === mine[path.basename(at)] &&
            (at === target || !work.documents.some(d => d.name === path.basename(at))))
        while (!free(to)) to = path.join(folder, `${name} (아테나 ${++n})${ext}`)
        fs.appendFileSync(this.copiesFile, `${fs.statSync(source).size} ${hash(source)}\n`)
        put(source, to)
        const fresh = !mine[path.basename(to)] // 앞서 따로 둔 그대로인 파일을 바꾼 것이면 또 알리지 않는다
        // files: 둔 파일의 이름과 지문. 그대로면 덮어도 된다. aside: 교사의 파일을 피해 다른 이름으로 둔 문서
        work.copied = {
          at: folder,
          files: {...mine, [path.basename(to)]: hash(source)},
          aside: [...aside.filter(name => name !== doc.name), ...(to === target ? [] : [doc.name])]
        }
        if (to !== target && fresh)
          work.messages.push({
            who: 'app',
            at: now(),
            warn: true,
            copy: doc.name,
            text: `함께 저장할 폴더에 같은 이름의 다른 파일이 있어 "${path.basename(to)}"로 따로 두었습니다.`
          })
        return true
      } catch (error) {
        console.error(error)
        work.messages.push({
          who: 'app',
          at: now(),
          warn: true,
          copy: doc.name,
          text: `"${doc.name}"의 사본을 함께 저장할 폴더(${folder})에 두지 못했습니다. ${error.code === 'ENOSPC' ? '그 자리의 저장 공간이 가득 찼습니다. ' : ''}결과는 그대로 있습니다. 파일이 열려 있으면 닫아 주세요. 폴더가 그대로 있는지도 확인하고, 옮겼으면 문서 위의 "함께 저장" 단추에서 다시 골라 주세요.`
        })
      }
    }
    // 적용하지 않은 판을 기록에서 뺀다. 그 판을 만든 답에서도 빼, 없는 판을 열 수 있는 것처럼 보이지 않게 한다.
    _unhold(work, doc) {
      for (const m of work.messages)
        if (m.documents) m.documents = m.documents.filter(d => d.name !== doc.name || d.version !== doc.pending.n)
      delete doc.pending
    }
    _held(work) {
      return work.documents.find(d => d.pending)
    }
    // 고친 내용을 아직 넣지 않아 다음 말을 받지 못하는 까닭과 할 일. 화면은 이 글 옆에 그 문서를 여는 단추를 둔다
    _heldWhy(work) {
      const doc = work.documents.find(d => d.pending?.reason || d.pending?.locked) || this._held(work)
      const {name, pending} = doc
      if ((pending.reason === 'locked' || (!pending.reason && pending.locked)) && !exam.isExam(work, doc))
        return `"${name}" 파일이 다른 프로그램에 열려 있어 고친 내용을 넣지 못했습니다. 그 프로그램에서 파일을 닫은 뒤 다시 보내 주세요. 직접 고쳐 저장하셨으면 저장하신 문서를 쓰고 아테나가 고친 내용은 버립니다.`
      if (pending.reason) return `"${name}" 문서에 고친 내용을 넣지 못했습니다. ${pending.why}`
      const more = work.documents.filter(d => d.pending).length - 1
      return `"${name}" 문서${more ? ` 외 ${more}개` : ''}에 고친 내용을 넣을지 아직 정하지 않으셨습니다. 문서를 열어 "적용"이나 "버리기"를 누르면 다시 보낼 수 있습니다.`
    }
    // 교사가 지우거나 이름을 바꿔 없어졌으면 최신 판을 다시 놓고 연다.
    file(id, name) {
      const work = this.get(id)
      const doc = this._doc(work, name)
      const target = this.folder(work, RESULTS, doc.name)
      if (isTool(doc)) throw new WorkError('도구는 아테나 안에서만 열 수 있습니다.')
      if (!fs.existsSync(target)) put(this.folder(work, VERSIONS, doc.versions.at(-1).file), target, true)
      return target
    }
    // 작년 문서를 새 일로 다시 만들 때 넘길 파일(n: 지난 판의 번호)과 그 일에서 가려 온 말
    remake(id, name, n) {
      const work = this.get(id)
      const old = n && this._doc(work, name).versions.find(v => v.n === n)
      return {
        file: old ? this.folder(work, VERSIONS, old.file) : this.file(id, name),
        hide: this._known(work, false).hide
      }
    }
    // 다른 곳에 저장할 파일. 저장 창이 열린 사이 바뀌지 않게 지금 최신 판의 파일을 준다. 세특 초안은 확인한 학생만
    // 내보내야 해서(saveSure) 통째로 저장하지 않는다.
    async copyable(id, name) {
      const work = this.get(id)
      this.absorb(work, undefined, true) // AI가 일하는 사이 교사가 한글에서 저장한 것까지
      if (/\.xlsx$/i.test(name)) {
        const file = await this._setuk(work, name)
        if (file.protectedDraft === 'grade')
          throw new WorkError(
            '채점표는 AI의 제안이 들어 있어 통째로 저장하지 않습니다. 점수를 정한 뒤 "정한 점수만 엑셀로 내보내기"로 내보내 주세요.'
          )
        if (file.protectedDraft)
          throw new WorkError(
            '세특, 행발, 창체 초안은 통째로 저장하지 않습니다. 학생별로 확인한 뒤 "확인한 학생만 엑셀로 내보내기"로 내보내 주세요.'
          )
        return file.path
      }
      const doc = this._doc(work, name)
      if (isTool(doc)) throw new WorkError('도구는 아테나 안에서만 열 수 있습니다.')
      return this.folder(work, VERSIONS, doc.versions.at(-1).file)
    }
    async saveBundle(id, folder) {
      const work = this.get(id)
      if (this.inside(path.join(folder, 'x')))
        throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
      this.absorb(work)
      const saved = []
      const renamed = []
      const updated = []
      const skipped = []
      const at = {}
      const docs = work.documents.filter(d => !isTool(d))
      for (const doc of docs) {
        try {
          const source = await this.copyable(id, doc.name)
          const {name, ext} = path.parse(doc.name)
          const had = work.bundled?.[doc.name]
          // 앞서 이 폴더에 저장한 파일이 그때 그대로면 새것으로 바꾼다. 옛 판이 원래 이름으로 남으면 그것을 새것으로 알고
          // 쓴다. 고쳤거나 열려 있어 바꾸지 못하면 옆에 둔다
          if (had && path.dirname(had) === path.resolve(folder))
            try {
              const was = hash(had)
              const file = path.basename(had)
              if (doc.versions.some(v => v.hash === was)) {
                if (was !== hash(source)) {
                  put(source, had)
                  updated.push(file)
                }
                saved.push(file)
                at[doc.name] = had
                continue
              }
            } catch (error) {
              console.error(error)
            }
          for (let n = 0; ; n++) {
            const file = n ? `${name} (아테나 ${n})${ext}` : doc.name
            try {
              put(source, path.join(folder, file), true)
              saved.push(file)
              if (n) renamed.push(file)
              at[doc.name] = path.join(folder, file)
              break
            } catch (error) {
              if (error.code !== 'EEXIST') throw error
            }
          }
        } catch (error) {
          console.error(error)
          skipped.push({
            name: doc.name,
            reason: reason(error, '이 폴더에 저장할 수 없습니다. 다른 폴더를 골라 주세요.', '저장할 곳')
          })
        }
      }
      if (saved.length) {
        work.bundled = {...work.bundled, ...at}
        this.keepSaved(id, at)
      }
      return {saved, renamed, updated, skipped, folder}
    }
    // 다른 곳에 저장한 자리를 문서마다 마지막 것만 적어 두고({문서 이름: 경로}) 다시 열어 준다. 다른 PC로 옮길 때는 두고
    // 간다(move.cjs).
    keepSaved(id, at) {
      const work = this.get(id)
      work.savedTo = {...work.savedTo, ...at}
      this.save(work, work.updated)
      this._took(Object.values(at))
    }
    async savedAt(id, name) {
      const at = this.get(id).savedTo?.[name]
      if (!at) throw new WorkError('다른 곳에 저장한 적이 없습니다.')
      // 끊긴 네트워크 폴더를 오래 기다리지 않는다
      const there = await Promise.race([
        fs.promises.access(at).then(
          () => true,
          () => false
        ),
        new Promise(done => setTimeout(done, 1500, false))
      ])
      if (!there)
        throw new WorkError(
          `저장한 파일을 그 자리에서 찾지 못했습니다. 옮기거나 지웠거나, 연결이 끊긴 폴더일 수 있습니다. 저장했던 곳: ${at}`
        )
      return at
    }
    // 앱이 관리하는 폴더인지. 거기에 저장한 사본은 일을 지울 때 함께 없어진다.
    inside(file) {
      const real = fs.realpathSync(path.dirname(file)).toLowerCase() + path.sep
      return [path.join(this.root, '..'), this.deskRoot].some(root =>
        real.startsWith(fs.realpathSync(root).toLowerCase() + path.sep)
      )
    }
  }

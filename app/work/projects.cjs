// 프로젝트와 그 지침
const fs = require('node:fs')
const {WorkError, keep} = require('../document.cjs')
const {MAIN} = require('./common.cjs')
const {cut, confirmedTitle} = require('./messages.cjs')

module.exports = Base =>
  class extends Base {
    // 빈 프로젝트도 남기는 화면용 목록. AI에 알릴 후보는 _general_에서 따로 고른다.
    projects() {
      return [
        ...new Set([
          ...this.savedProjects,
          ...this.list()
            .filter(w => w.id !== MAIN && w.project)
            .map(w => w.project)
        ])
      ]
    }
    _projectName(name) {
      return cut(
        String(name || '')
          .replace(/\s+/g, ' ')
          .trim(),
        40
      )
    }
    _selectedProject(name) {
      return this._projectName(name) ? this._projectKey(name) : ''
    }
    _projectKey(name) {
      // 예전 자동 분류는 연속 공백도 구별했다. 목록에서 직접 고른 키가 있으면 그 일을 우선한다.
      const next = this._projectName(name)
      if (!next) throw new WorkError('프로젝트 이름을 적어 주세요.')
      const names = this.projects()
      if (names.includes(name)) return name
      if (names.includes(next)) return next
      return names.find(p => this._projectName(p).toLowerCase() === next.toLowerCase()) || next
    }
    _saveProjects(names) {
      keep(this.projectsFile, JSON.stringify(names))
      this.savedProjects = names
    }
    addProject(name) {
      const project = this._projectKey(name)
      if (!this.savedProjects.includes(project)) this._saveProjects([...this.savedProjects, project])
      return project
    }
    _assignProject(work, project) {
      if (!work.named && confirmedTitle(work)) work.classifiedTitle = true
      // 교사가 정한 이름은 직접 입력한 실명일 수 있다. 소속을 뺀 선택도 다음 말에 자동 분류하지 않는다.
      Object.assign(work, {project, projectChosen: true, shareable: false})
      this.save(work, work.updated)
    }
    // 프로젝트의 폴더를 정한다. 비우면 뺀다. 보호를 끈 일은 거기서 바로 일하고, 보호를 켠 일은 원본을 만지지 않으므로
    // 완성한 문서의 사본을 거기에 둔다(copies.cjs의 placeOf).
    setBase(name, folder) {
      const project = this._projectKey(name)
      const members = [...this.works.values()].filter(w => w.id !== MAIN && w.project === project)
      if (members.some(w => this.running.has(w.id) || this.folders.busy.has(w.id)))
        throw new WorkError('이 프로젝트에서 지금 하는 일이 끝난 뒤에 바꿀 수 있습니다.')
      if (folder) this.folders.fine([folder])
      this.addProject(project)
      const next = Object.assign(Object.create(null), this.bases)
      if (folder) next[project] = folder
      else delete next[project]
      this._saveBases(next)
    }
    moveProject(id, project) {
      if (id === MAIN) throw new WorkError('아테나와의 대화는 프로젝트로 옮길 수 없습니다.')
      const work = this.get(id)
      if (work.state === 'working') throw new WorkError('지금 하는 일이 끝난 뒤에 옮길 수 있습니다.')
      const next = this._projectName(project) ? this.addProject(project) : ''
      this._assignProject(work, next)
      return next
    }
    renameProject(from, to) {
      from = this._projectKey(from)
      to = this._projectName(to)
      if (!to) throw new WorkError('프로젝트 이름을 적어 주세요.')
      if (from !== to) this._changeProject(from, to)
      return to
    }
    dropProject(name) {
      this._changeProject(this._projectKey(name), '')
    }
    _changeProject(from, to) {
      const members = [...this.works.values()].filter(w => w.id !== MAIN && w.project === from)
      if (members.some(w => w.state === 'working'))
        throw new WorkError(
          to ? '지금 하는 일이 끝난 뒤에 바꿀 수 있습니다.' : '지금 하는 일이 끝난 뒤에 없앨 수 있습니다.'
        )
      const directions = this.directions // 읽지 못하면 아무것도 바꾸기 전에 거절한다
      if (to && this.projects().some(p => p !== from && this._projectName(p).toLowerCase() === to.toLowerCase()))
        throw new WorkError('같은 이름의 프로젝트가 이미 있습니다.')
      const names = this.savedProjects.map(p => (p === from ? to : p)).filter(Boolean)
      if (to && !names.includes(to)) names.push(to)
      this._saveProjects(names)
      if (Object.hasOwn(this.places, from)) {
        if (to) this.places[to] = this.places[from]
        delete this.places[from]
        this._savePlaces()
      }
      if (Object.hasOwn(directions, from)) {
        if (to) directions[to] = directions[from]
        delete directions[from]
        this._saveDirections()
      }
      if (Object.hasOwn(this.bases, from)) {
        const {[from]: base, ...rest} = this.bases
        this._saveBases(Object.assign(Object.create(null), rest, to && {[to]: base}))
      }
      for (const work of members) this._assignProject(work, to)
      const main = this.get(MAIN)
      if (main.projectHide?.length) {
        main.projectHide = this._projectWords([...this.projects(), this._directionText()], main.projectHide)
        this.save(main, main.updated)
        this.hermes.syncGuard()
      }
      this.emit('settings', {from, to}) // 대화로 바꿔도 화면이 쓰다 만 새 일의 프로젝트를 맞춘다
    }
    _savePlaces() {
      keep(this.placesFile, JSON.stringify(this.places))
    }
    // 적은 뒤에 바꾼다. 적지 못했는데 바뀌면 화면에 없는 폴더를 고치게 된다
    _saveBases(next) {
      keep(this.basesFile, JSON.stringify(next))
      this.bases = next
    }
    _directionText() {
      try {
        return fs.readFileSync(this.directionsFile, 'utf8')
      } catch (error) {
        if (error.code === 'ENOENT') return '{}'
        throw error
      }
    }
    get directions() {
      if (this._directions) return this._directions
      let kept
      try {
        kept = JSON.parse(this._directionText())
        if (Object.values(kept).some(text => typeof text !== 'string')) throw new Error('지침 파일의 모양이 다르다')
      } catch (error) {
        console.error(error)
        throw new WorkError('프로젝트 지침을 적어 둔 파일을 읽지 못했습니다. 파일은 고치지 않고 그대로 두었습니다.')
      }
      return (this._directions = Object.assign(Object.create(null), kept))
    }
    _saveDirections() {
      keep(this.directionsFile, JSON.stringify(this.directions))
    }
    // 프로젝트의 지침을 적는다. 비우면 없앤다. 일이 모두 빠져나가도 지침이 화면에서 사라지지 않게 프로젝트도 목록에
    // 남긴다.
    setDirection(name, text) {
      text = String(text ?? '')
        .replace(/\r/g, '')
        .trim()
      if (text.length > 4000)
        throw new WorkError(
          `지침은 4,000자까지 적을 수 있습니다. 지금 ${text.length.toLocaleString('ko-KR')}자라 저장하지 않았습니다. 줄여서 다시 저장해 주세요.`
        )
      const directions = this.directions
      const project = this.addProject(name)
      if (text) directions[project] = text
      else delete directions[project]
      this._saveDirections()
      return project
    }
    // bare: 적어 둔 글만 보내기로 한 예약 일. 파일을 읽지 못했으면 undefined다. 지침이 없어진 것과 다르다.
    _directionOf(work) {
      if (work.bare) return ''
      try {
        return this.directions[work.project] || ''
      } catch {}
    }
    // 이 대화가 아직 받지 않았거나 그 뒤에 바뀐 지침인지. 지침이 없어졌으면 받은 적이 있을 때만 알린다.
    _newDirection(work, text) {
      const {talk, text: had, faded} = work.direction || {}
      const here = talk === work.session && had
      return text ? here !== text || faded : text === '' && Boolean(here)
    }
  }

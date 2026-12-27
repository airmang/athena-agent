// 뒤에서 도는 명령과 이어서 하기
const fs = require('node:fs')
const {WorkError, now} = require('../document.cjs')
const {MAIN} = require('./common.cjs')

const ROUNDS = 5 // 교사의 말 한 번 뒤에 앱이 스스로 이어 가게 하는 횟수(_onward)

module.exports = Base =>
  class extends Base {
    // 이어서 할 것이 있으면 메인의 차례를 한 번 연다. 메인이 쉬고 줄 세운 말이 없을 때만 온다(_next). 그사이 교사가 한
    // 말에 함께 갔으면 따로 부르지 않는다.
    _carry(main) {
      // 멈춘 일을 다른 AI로 넘길 수 있는지 보는 중이다. 넘기면 그 일이 끝난 뒤에 잇는다
      if (this.passing) return void this.passing.then(() => this._next(main))
      if (
        this.closing ||
        this.relisting ||
        this.running.has(MAIN) ||
        this.cutting.has(MAIN) ||
        main.queued?.length ||
        main.state !== 'done'
      )
        return
      const {ready, lost} = this._due(main)
      if (ready.length && this._expects(main)) return
      if (ready.length) main.left = [main.left, ...ready.map(m => m.then)].filter(Boolean).join('\n')
      for (const told of [...ready, ...lost]) delete told.then // 다시 하기로 되살아나지 않게 한다
      if (lost.length) {
        main.messages.push({
          who: 'app',
          at: now(),
          text: '시킨 일 가운데 끝내지 못한 것이 있어 이어서 하지 않았습니다.'
        })
        this.save(main)
      }
      if (ready.length) this._onward(main, '시킨 일이 끝나 이어서 합니다').catch(console.error)
    }
    // 보호를 끈 일에서 뒤에서 도는 명령을 화면에 보이고, 끝난 것이 있으면 바로 거두었다가 그 일이 쉬고 있을 때 결과를
    // 주어 잇는다. 확장이 적어 준다(school-guard의 _behind).
    // 교사의 줄 세운 말이 있으면 그 말이 먼저 간다. 일하는 중이거나 도는 명령이 있는 동안만 본다. 바꿀 내용이 확인을
    // 기다리면 정한 뒤에 잇고, AI가 정할 것을 물어 두었으면 교사의 답에 함께 보낸다. 앱을 켤 때는 보지 않아 저절로 돌지
    // 않는다.
    _behind() {
      clearTimeout(this.tending)
      if (this.closing) return
      let more = false
      for (const work of this.works.values())
        if (!work.protect)
          try {
            // 되돌리는 사이에도 잇지 않는다
            const on = fs.existsSync(this._note(work, 'behind'))
            const list = this._going(work)
            const busy =
              this.running.has(work.id) ||
              this.cutting.has(work.id) ||
              this.folders.busy.has(work.id) ||
              this.calming.has(work.id)
            if (list.join('\n') !== (work.behind || []).join('\n')) {
              if (list.length) work.behind = list
              else delete work.behind
              this.emit('change', work)
            }
            if (!busy) this._gather(work)
            const waiting = this.back.has(work.id) && work.left && work.state === 'done'
            more ||= on || busy || waiting
            if (!waiting || busy || this.relisting || this._held(work)) continue
            this.back.delete(work.id)
            this._onward(work, '뒤에서 돌던 명령이 끝나 이어서 합니다').catch(console.error)
          } catch (error) {
            more = true
            console.error(error)
          } // 확장이 적는 중이면 다음에 읽는다
      if (more) this.tending = setTimeout(() => this._behind(), 2000).unref()
    }
    // 확장이 적은 결과를 일의 기록(left)으로 옮긴다. 파일은 새 엔진이 켜질 때 지워지므로 오래 두지 않는다. 앱이 곧 이을
    // 일은 back에 적고, 멈췄거나 교사의 답을 기다리는 일은 교사의 다음 말에만 함께 보낸다.
    _gather(work) {
      const ended = this._note(work, 'ended')
      const read = ended + '.read'
      if (work.protect || !fs.existsSync(ended)) return
      fs.renameSync(ended, read) // 읽는 사이 확장이 더 적으면 새 파일에 적힌다
      const done = fs
        .readFileSync(read, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(line => JSON.parse(line))
      fs.rmSync(read)
      work.left = [
        work.left,
        ...done.map(
          ({command, code, output}) =>
            `명령: ${command}\n결과: ${code === 0 ? '잘 끝남' : `오류로 끝남(${code})`}${output ? `\n나온 글:\n${output}` : ''}`
        )
      ]
        .filter(Boolean)
        .join('\n\n')
      if (work.state !== 'stopped' && !this._expects(work)) this.back.add(work.id)
      this.save(work, work.updated)
    }
    _gatherAll() {
      for (const work of this.works.values())
        try {
          this._gather(work)
        } catch (error) {
          console.error(error)
        }
    }
    // 뒤에서 도는 명령들
    _going(work) {
      const at = this._note(work, 'behind')
      return !work.protect && fs.existsSync(at) ? JSON.parse(fs.readFileSync(at, 'utf8')) : []
    }
    // 폴더를 되돌리기 전에 뒤에서 도는 명령을 끄고, 확장이 정말 껐다고(behind를 지웠다고) 할 때까지 기다린다. 도는 채로
    // 되돌리면 그 명령이 되돌린 파일을 또 쓴다.
    // 그새 끝난 결과는 저절로 잇지 않고 교사의 다음 말에 함께 보낸다. 끈 것이 있으면 참
    async _calm(work) {
      // 엔진이 갑자기 꺼졌으면 지워 줄 확장이 없다. 두면 앱을 다시 켤 때까지 되돌리지 못한다
      if (!this.pipes.size) for (const kind of ['behind', 'halt']) fs.rmSync(this._note(work, kind), {force: true})
      const on = this.still(work.id)
      this.calming.add(work.id)
      try {
        for (const until = Date.now() + this.stillWait; on && fs.existsSync(this._note(work, 'behind'));) {
          if (Date.now() > until)
            throw new WorkError('뒤에서 도는 명령이 아직 꺼지지 않아 되돌리지 않았습니다. 잠시 뒤에 다시 해 주세요.')
          await new Promise(resolve => setTimeout(resolve, 100))
        }
        this._gather(work)
        this.back.delete(work.id)
      } finally {
        this.calming.delete(work.id)
      }
      return on
    }
    // 맡긴 것이 끝나 앱이 교사 대신 다음 차례를 연다. 교사의 말로 치지 않으며(via), 교사가 말하지 않는 동안 끝없이 돌지
    // 않게 횟수를 센다.
    // 이을 것은 모두 left에 있다. 횟수를 넘겼으면 한 번만 알리고, 그대로 두어 교사의 다음 말에 함께 보낸다.
    async _onward(work, auto) {
      const last = work.messages.findLast(m => m.who === 'teacher' || m.over)
      const round = (work.messages.findLast(m => m.who === 'teacher')?.round || 0) + 1
      const text = work.left
      if (round <= ROUNDS) {
        delete work.left
        return this.say(work.id, text, null, [], {via: true, again: true, auto: {auto, round}})
      }
      if (!last.over)
        work.messages.push({
          who: 'app',
          at: now(),
          over: true,
          text: `말씀 없이 이어서 하는 것은 ${ROUNDS}번까지라 멈췄습니다. 더 하려면 이어서 하라고 말씀해 주세요.`
        })
      this.save(work)
    }
  }

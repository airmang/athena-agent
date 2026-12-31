// 큰 창의 화면이 부르는 명령의 표. preload.cjs가 넘긴 이름으로 main.cjs가 골라 부른다.
// 창, 대화 상자, 하는 일처럼 앱이 켜져야 생기는 것은 모두 받아 쓴다. 그래서 Electron 없이 시험할 수 있다.
const fs = require('node:fs')
const path = require('node:path')
const {WorkError} = require('./work.cjs')
const {RUNS, GONE} = require('./change.cjs')
const {OPENS, reaches} = require('./results.cjs')
const {claude} = require('./ais.cjs')
const move = require('./move.cjs')
const lessons = require('./lessons.cjs')
const memos = require('./memos.cjs')
const market = require('./market.cjs')
const {MANNERS, WHYS} = require('./look.cjs')
const {spent} = require('./usage.cjs')
const {updates, STORE} = require('./update.cjs')
const webtool = require('./webtool.cjs')
const {Faces, ASK} = require('./face.cjs')
const {document, putSlow, unsaved} = require('./document.cjs')
const {peek, more} = require('./peek.cjs')
const {FILE} = require('./dev/door.cjs')

const BASE =
  '보호를 끈 일은 이 폴더의 파일을 바로 고치고, 보호를 켠 일은 원본을 만지지 않고 완성한 문서의 사본을 여기에 둡니다.'
// 프로젝트마다 문서를 함께 저장하는 폴더
const placesOf = works =>
  Object.fromEntries(
    works
      .projects()
      .map(name => [name, works.placeOf(name)])
      .filter(([, at]) => at)
  )
// 의견을 받는 곳. 설문 폼의 https 주소다. 비어 있으면 복사만 한다.
const TELL = 'https://athena-info.athena-school.workers.dev/tell'
const PLACE = /^https:\/\//.test(TELL)

// electron: app, dialog, shell, clipboard, nativeImage, Menu. win(): 지금 열린 큰 창, 닫혀 있으면 null
// picked: 교사가 고르거나 끌어다 놓거나 붙여 넣은 파일, errors: 최근 오류, sure(글, 설명, 단추): 되돌릴 수 없는 일을
// 묻는 창
// caution(까닭): 가리지 못하는 자료의 경고 창, anew(): 앱을 다시 켤 때 넘길 것,
// unfinished(): 지금 꺼지면 끊길 일이나 보내는 중인 말이 있는지, developer(): 개발자 모드(dev.cjs). beta는 베타 판에만 있다
module.exports = function commandsOf({
  electron,
  works,
  win,
  desk,
  aside,
  float,
  tool,
  web,
  term,
  beta,
  picked,
  errors,
  sure,
  caution,
  anew,
  unfinished,
  developer
}) {
  const {app, dialog, shell, clipboard, nativeImage, Menu} = electron
  const {pasted} = desk // 붙여 넣은 것을 두는 자리
  const look = updates(() => app.getVersion())
  // signin: 지금 기다리는 로그인 주소, signed: 그 로그인에서 헤르메스가 적은 안내
  let signin = ''
  let signed = ''
  let signing = 0
  // 확인 창을 거친 말은 본 그대로일 때만, 글만 보내는 말은 가려서 바로
  const pass = ask => (ask.seal ? works.approve(ask) : works.plain(ask))
  const looked = async ask => {
    if (ask.seal) await works.confirmEdited(ask.id, works.approve(ask))
  }
  // 프로젝트에 둘 폴더를 고른다. 이미 있으면 바꿀지 뺄지 묻는다. 그대로 두면 undefined, 빼면 null
  const folderFor = async (had, {message, detail, off, title}) => {
    const {response} = had
      ? await dialog.showMessageBox(win(), {
          type: 'question',
          message,
          detail: `${had}\n\n${detail}`,
          buttons: ['그대로 두기', '다른 폴더 고르기', off],
          defaultId: 0,
          cancelId: 0,
          noLink: true
        })
      : {response: 1}
    if (response !== 1) return response === 2 ? null : undefined
    const {filePaths} = await dialog.showOpenDialog(win(), {title, properties: ['openDirectory', 'createDirectory']})
    return filePaths[0]
  }
  const bound = new Set() // 예약에 붙이려고 고른 파일과 폴더. 폴더는 일에 바로 넣지 못하므로 picked와 따로 둔다
  const chosen = files => {
    if (!files.every(f => picked.has(f))) throw new WorkError('고른 파일만 넣을 수 있습니다.')
  }
  const shared = () => path.join(app.getPath('documents'), '아테나 문서 도구')
  // keep: 새 일을 맡길 AI는 바꾸지 않는다. true면 끊긴 일을 다시 잇고, 'hold'면 연결만 하고 다시 보내지 않는다(다른
  // 일에서 다시 연결했을 때)
  async function connect({ai, keep, key, address, model}) {
    const turn = ++signing
    signin = signed = ''
    if (ai !== 'chatgpt' && ai !== 'claude') {
      // 헤르메스의 목록에서 고른 AI
      ai = works.idOf(ai, address)
      const result = await works.join(
        {id: ai, key, address, model},
        address => {
          if (turn !== signing || !/^https:/i.test(address)) return
          signin = address
          shell.openExternal(address).catch(console.error)
        },
        said => {
          if (turn === signing) signed = said
        },
        () => turn === signing
      )
      if (turn === signing) signin = signed = ''
      // 엔진을 다시 켜야 새 키와 주소를 읽는다. 멈춘 일은 그 일에서 다시 연결했을 때만 잇는다
      if (result === 'done' && turn === signing) {
        if (!keep) works.use(ai)
        const busy = works.running.size
        const ready = works.rejoin(ai, keep === true).catch(console.error)
        if (!busy) await ready
      }
      return result
    }
    if (ai === 'claude') {
      const result = await works.hermes.connectClaude(works.lost(ai))
      if (result === 'done' && turn === signing) {
        if (!keep) works.use(ai)
        works.rejoin(ai, keep !== 'hold').catch(console.error)
      }
      return result
    }
    const result = await works.hermes.connect(works.command, address => {
      if (turn !== signing || !/^https:/i.test(address)) return
      signin = address
      shell.openExternal(address).catch(console.error)
    })
    if (turn === signing) signin = ''
    // 하는 일이 있으면 끝날 때까지 걸린다
    if (result === 'done' && turn === signing) {
      if (!keep) works.use('chatgpt')
      const busy = works.running.size
      const ready = works.rejoin('chatgpt', keep !== 'hold').catch(console.error)
      if (!busy) await ready
    }
    return result
  }
  // 연결한 서비스의 로그인 화면을 연다. 주소를 서비스가 정하므로 https가 아니면 열지 않는다.
  async function signIn(job) {
    const turn = ++signing
    signin = signed = ''
    try {
      return await job(async address => {
        if (!/^https:/i.test(address))
          throw new WorkError('서비스가 준 로그인 주소가 https로 시작하지 않아 열지 않았습니다.')
        if (turn === signing) {
          signin = address
          await shell.openExternal(address)
          win()?.webContents.send('signing')
        }
      })
    } finally {
      if (turn === signing) signin = ''
    }
  }
  // 명단을 바꾸기 전에 풀어 둔 말은 쓰던 글에서도 함께 거둔다.
  async function relist(change) {
    let listed
    const out = await works.relist(change, words => {
      listed = words
      for (const [, d] of desk.commands.drafts()) d.free = d.free.filter(word => !words.includes(word))
      desk.flush()
    })
    return {...out, listed}
  }
  // 옮기기와 모두 지우기. 작은 입력창이 보내는 중에는 시작하지 않고, 하는 동안에는 작은 입력창이 받지 않는다(desk.cjs).
  const apart = job => {
    if (desk.sending()) throw new WorkError('작은 입력창에서 맡긴 말을 보내는 중입니다. 잠시 뒤에 해 주세요.')
    return works.alone(job)
  }
  // 교무수첩에 적는 것. 옮기거나 모두 지우는 동안에는 가져온 자료를 덮거나 지운 뒤에 다시 적을 수 있어 받지 않는다.
  const writing = job => {
    if (works.moving) throw new WorkError('옮기거나 모두 지우는 중입니다. 끝난 뒤에 적어 주세요.')
    const out = job()
    works.emit('pad') // 띄워 둔 작은 창에도 보인다(float.cjs)
    return out
  }
  let dropped = {} // 마지막에 지운 할 일이나 메모
  let recharged = {} // 업무분장을 바꾸기 전과 바꾼 뒤
  const padMemos = () => {
    try {
      return {memos: memos.read(works.school.data)}
    } catch (error) {
      return {memos: [], unread: error.message}
    }
  }
  // 메모 파일을 읽지 못해도 오늘 화면의 나머지는 보인다. 저장은 lessons.cjs가 거절한다.
  const notes = () => {
    try {
      return {lessons: lessons.read(works.school.data)}
    } catch (error) {
      return {lessons: [], unread: error.message}
    }
  }
  // 일을 지운다. 묻는 것은 부른 쪽이 먼저 한다.
  async function removeWorks(list) {
    // 붙인 페이지는 말로 고친 최신 코드로 남긴다. 사본을 못 두면 일을 지우지 않는다
    const drop = list.map(w => [w.id, works.settleTools(w.id)])
    // 지울 일에서 띄운 도구는 마지막 것까지 적은 뒤 닫는다
    const showing = tool.showing()
    if (showing && !showing.asPage && list.some(w => w.id === showing.id)) await tool.close()
    // 붙이지 않은 도구의 기록은 일과 함께 지운다. 일부만 지웠어도 지운 일의 것은 지운다.
    // 하나를 못 지워도 나머지는 지운다
    const settle = async () => {
      await tool.flushed()
      for (const [work, ids] of drop)
        if (!works.works.has(work))
          for (const id of ids)
            try {
              works.school.dropPageData(id)
            } catch (error) {
              console.error(error)
            }
      aside.gone()
    }
    try {
      return await works.remove(list.map(w => w.id))
    } finally {
      await settle()
      if (!works.running.size && !desk.sending()) desk.sweep(600000)
    }
  }
  // 명단에 넣은 이름과 학번이 고쳐 쓴 말투에 이미 들어 있으면 알린다. 명단은 이미 바뀌었으므로 여기서 실패해도 그대로
  // 둔다
  function soulCheck(out) {
    try {
      const {lists, words} = works.school.roster()
      const found = works.hermes.soulNames(
        [...new Set([...lists.flatMap(list => list.people.flatMap(p => [p.name, p.number])), ...words])]
          .filter(Boolean)
          .map(String)
      )
      if (found.length && win())
        dialog
          .showMessageBox(win(), {
            type: 'warning',
            title: '아테나',
            message: '말투와 태도에 명단의 이름이나 학번이 있습니다.',
            detail: `${found.slice(0, 30).join(', ')}\n\n말투와 태도는 가리지 않고 맡기는 일마다 AI에 그대로 보냅니다. 설정의 "캐릭터와 말투"에서 지우고 저장해 주세요.`,
            buttons: ['확인']
          })
          .catch(console.error)
    } catch (error) {
      console.error(error)
    }
    return out
  }
  const marks = () => path.join(app.getPath('userData'), '목록 표시.json')
  const faces = () =>
    new Faces(
      path.join(app.getPath('userData'), '아바타'),
      async (file, target, seat) => (await document({do: 'face', path: file, target, seat})).poses,
      undefined,
      () => works.spoiled.push('캐릭터와 이름')
    )
  const commands = {
    ...desk.commands,
    list: () => works.list(),
    pick: async () => {
      const {filePaths} = await dialog.showOpenDialog(win(), {
        title: '자료 고르기',
        properties: ['openFile', 'multiSelections']
      })
      filePaths.forEach(f => picked.add(f))
      return filePaths
    },
    pickFolder: async () => {
      // 윈도는 한 창에서 파일과 폴더를 함께 고르지 못한다
      const {filePaths} = await dialog.showOpenDialog(win(), {
        title: '넣을 폴더 고르기',
        properties: ['openDirectory', 'multiSelections']
      })
      filePaths.forEach(f => picked.add(f))
      return filePaths
    },
    // 창에 끌어다 놓거나 탐색기에서 복사해 붙여 넣은 파일과 폴더. 폴더는 sift에서 안의 파일로 편다.
    drop: ({files}) => {
      const list = files.filter(f => typeof f === 'string' && path.isAbsolute(f) && fs.existsSync(f))
      if (list.length < files.length) throw new WorkError('찾을 수 없는 파일이 있어 넣지 않았습니다. 다시 넣어 주세요.')
      list.forEach(f => picked.add(f))
      return list
    },
    // 작년 문서를 새 일의 자료로 넣는다. 그 일의 이름표는 새 일과 달라 잇지 않고, 교사가 고른 파일처럼 넣어 새로
    // 가린다.
    // 지난 판의 파일 이름은 번호뿐이라 문서 이름으로 베껴 넣는다. 그 일에서 가리게 한 말은 이름처럼 저절로 찾지 못하는
    // 것이 있어 함께 넘긴다.
    remake: ({id, name, n}) => {
      let {file, hide} = works.remake(id, name, n)
      if (!fs.existsSync(file)) throw new WorkError('문서 파일을 찾지 못했습니다.')
      if (n) {
        const {name: stem, ext} = path.parse(name)
        const copy = path.join(pasted(), `${stem} 버전 ${n} ${Math.random().toString(36).slice(2, 6)}${ext}`)
        fs.mkdirSync(pasted(), {recursive: true})
        fs.copyFileSync(file, copy)
        file = copy
      }
      picked.add(file)
      return {files: [file], hide}
    },
    // 입력칸의 @에서 고른 다른 일의 문서. 그 일의 최신본을 고른 파일처럼 넣는다.
    lend: ({id, name}) => {
      const file = works.file(id, name)
      picked.add(file)
      return [file]
    },
    // 붙여 넣은 그림(화면을 찍은 것 등)은 파일로 만들어 넣는다.
    // 길게 붙여 넣은 글은 입력 칸을 덮지 않게 글 파일로 만들어 자료로 넣는다.
    pasteText: ({text}) => {
      const file = path.join(
        pasted(),
        `붙여 넣은 글 ${new Date().toLocaleTimeString('ko-KR', {hour12: false}).replace(/:/g, '.')} ${Math.random().toString(36).slice(2, 6)}.txt`
      )
      fs.mkdirSync(pasted(), {recursive: true})
      fs.writeFileSync(file, String(text))
      picked.add(file)
      return [file]
    },
    paste: async () => {
      const item = (await clipboard.read()).find(one => one.types.some(type => type.startsWith('image/')))
      if (!item) return []
      const type = item.types.includes('image/png') ? 'image/png' : item.types.find(one => one.startsWith('image/'))
      const image = nativeImage.createFromBuffer(Buffer.from(await (await item.getType(type)).arrayBuffer()))
      if (image.isEmpty()) return []
      const folder = pasted()
      const file = path.join(
        folder,
        `붙여 넣은 그림 ${new Date().toLocaleTimeString('ko-KR', {hour12: false}).replace(/:/g, '.')} ${Math.random().toString(36).slice(2, 6)}.png`
      )
      fs.mkdirSync(folder, {recursive: true})
      fs.writeFileSync(file, image.toPNG())
      picked.add(file)
      return [file]
    },
    sift: async ({files, protect}) => {
      chosen(files)
      // 다른 교사가 건넨 도구는 자료로 AI에 보내지 않고 "내 도구"에 둔다
      const tools = []
      const whys = []
      const rest = []
      for (const file of files)
        try {
          const got = await webtool.take(file)
          got ? tools.push(works.school.keepGot(got)) : rest.push(file)
        } catch (error) {
          if (!(error instanceof WorkError)) throw error
          whys.push(`${path.basename(file)}: ${error.message}`)
        }
      const out = rest.length
        ? await works.open({files: rest, protect, room: path.join(pasted(), Math.random().toString(36).slice(2, 10))})
        : {files: []}
      out.files.forEach(f => picked.add(f))
      return {...out, tools, why: [...whys, out.why].filter(Boolean).join(' ')}
    },
    caution: ({what}) => {
      caution(what)
    }, // 화면이 가리지 못하는 자료를 넣었을 때
    toSee: ({id, files}) => works.toSee({id, files}),
    // 읽지 못한 파일은 화면이 그것만 빼고 나머지를 다시 살핀다
    check: async ({project, ...ask}) => {
      chosen(ask.files || [])
      try {
        return await works.check({...ask, project: typeof project === 'string' ? project : ''})
      } catch (error) {
        if (error.bad) return {bad: error.bad, why: error.message}
        throw error
      }
    },
    underline: ({project, ...ask}) =>
      works.underline({...ask, project: typeof project === 'string' ? project : ''}).catch(() => ({spans: []})),
    // back: 교사가 확인 창에서 돌아갔다
    uncheck: ({back = true, at} = {}) => {
      works.uncheck(at)
      if (back) beta?.count('review_back')
    },
    start: async ({
      text,
      files,
      protect,
      hide,
      free,
      ignored,
      called,
      seal,
      at,
      unsure,
      skip,
      materials,
      project,
      agent,
      folders = [],
      without = [],
      plan,
      permission,
      letters
    }) => {
      chosen([...files, ...folders])
      const selected = typeof project === 'string' ? project : ''
      const seat = typeof agent === 'string' ? agent : ''
      const {work, done} = works.start(text, files, {
        protect: protect !== false,
        project: selected,
        agent: seat,
        folders,
        without: [].concat(without).filter(f => typeof f === 'string'),
        plan: plan === true,
        permission,
        letters: [].concat(letters || []),
        called,
        skip: (Array.isArray(skip) ? skip : []).filter(s => typeof s === 'string').slice(0, 200),
        ...pass({
          text,
          files,
          protect: protect !== false,
          hide,
          free,
          ignored,
          called,
          seal,
          at,
          unsure,
          materials,
          project: selected,
          agent: seat
        })
      })
      done.catch(console.error)
      await works.taken(work.id) // 확정하지 못하면 화면에 알려 쓴 글과 자료가 입력 칸에 남게 한다
      return work.id
    },
    // 일하는 중에 앞의 말을 고쳤으면 먼저 멈춘다. 받지 못하면 화면에 알려 쓴 글과 자료, 가릴 말이 입력 칸에 남게 한다.
    // after: 하는 일이 끝난 뒤에 전한다
    say: async ({
      id,
      text,
      spot,
      files,
      hide,
      free,
      ignored,
      called,
      seal,
      at,
      unsure,
      materials,
      redo,
      rewind,
      plan,
      letters,
      carry,
      after
    }) => {
      chosen(files)
      if (redo) await works.halt(id, redo)
      if (redo && rewind) await works.rewindFiles(id, redo) // 되돌린 뒤에 보낸다. 되돌리지 못하면 보내지 않는다
      const busy = works.running.has(id)
      works
        .say(id, text, spot, files, {
          ...pass({id, text, files, hide, free, ignored, called, seal, at, unsure, materials}),
          redo,
          plan: plan === true,
          letters: [].concat(letters || []),
          carry: [].concat(carry || []),
          called,
          soon: !after
        })
        .catch(console.error)
      if (!busy) await works.taken(id) // 줄에 세운 말은 바로 받은 것이다. 앞의 말을 받았는지와 섞지 않는다
    },
    stop: ({id}) => works.stop(id),
    shield: ({id, on}) => works.shield(id, on === true), // 대화의 개인정보 보호를 켜고 끈다. 화면에서만 부른다
    still: ({id}) => works.still(id),
    stopOne: ({id, who}) => works.stopOne(id, who),
    setEffort: ({effort}) => works.setEffort(effort),
    effort: () => works.effort || 'default',
    shrink: ({id}) => {
      works.shrink(id).catch(console.error)
    },
    fork: ({id, at}) => works.fork(id, at),
    passAsk: ({id, ask}) => works.passAsk({id, ask: String(ask)}),
    unwait: ({id}) => works.unwait(id),
    // 멈춘 일을 잇는다. 그새 한글에서 고친 문서가 있으면 화면이 먼저 살핀 것(seal)이 함께 온다
    retry: async ({id, ...ask}) => {
      await looked({id, ...ask})
      works.retry(id).catch(console.error)
    },
    handoff: async ({id, ai, ...ask}) => {
      await looked({id, ...ask})
      works.handoff(id, ai).catch(console.error)
    },
    setBackup: ({ai}) => works.setBackup(ai),
    ais: ({all = true}) => works.ais(all),
    use: ({ai}) => works.use(ai),
    move: ({id, ai, model}) => works.move(id, ai, model), // 맡긴 일 하나의 AI와 모델
    // 플러그인. 화면은 열쇠(key)만 주고, 무엇인지는 앱의 확장을 뺀 설치된 목록에서 다시 찾는다
    plugins: () => works.hermes.plugins(works.command),
    runningPlugins: () => works.hermes.runningPlugins(),
    findPlugins: ({word}) => works.hermes.findPlugins(works.command, String(word || '')),
    lookPlugin: async ({name, id, key}) => {
      const old = key && (await works.plugin(key))
      if (old && !old.catalog && !old.source)
        throw new WorkError('어디에서 받은 것인지 적혀 있지 않아 업데이트할 수 없습니다.')
      const seen = await works.hermes.lookPlugin(
        works.command,
        old ? (old.catalog ? {name: old.catalog} : {id: old.source}) : name ? {name: String(name)} : {id: String(id)},
        old
      )
      return seen && {...seen, warn: RUNS[seen.runs] || ''}
    },
    installPlugin: ({id}) => works.refit(() => works.hermes.installPlugin(works.command, id)),
    turnPlugin: async ({key, on}) => {
      const plugin = await works.plugin(key)
      return (
        (!on || !plugin.runs || sure('이 플러그인을 켤까요?', `${plugin.name}\n\n${RUNS[plugin.runs]}`, '켜기')) &&
        works.setPlugin(plugin, on)
      )
    },
    dropPlugin: async ({key}) => {
      const plugin = await works.plugin(key)
      return (
        sure(
          '이 플러그인을 지울까요?',
          `${plugin.name}\n\n플러그인과 그 설정을 이 PC에서 지웁니다. 다시 쓰려면 새로 설치해야 합니다.`
        ) && works.removePlugin(plugin)
      )
    },
    // 남은 사용량은 구독 둘만 보인다. // ChatGPT는 열려 있는 대화 줄로 엔진에 묻는다
    usage: ({ai}) => (ai === 'claude' ? works.hermes.usage(works.command) : ai === 'chatgpt' ? works.usage() : []),
    spent: () => spent(works), // 오늘, 이번 주, 이번 달에 쓴 양
    // 답을 내기까지 한 일의 이름만 준다
    did: ({id, sent}) => {
      const steps = [].concat(sent).flatMap(n =>
        works
          .sentItem(id, n)
          .used.filter(u => !u.after)
          .map(u => u.label)
      )
      return steps.filter((step, k) => step !== steps[k - 1])
    },
    steps: ({id, sent}) => works.steps(id, sent), // 도중에 한 말, 돌린 것과 결과, 연 파일과 주소
    // 헤르메스가 연결할 수 있다고 하는 나머지 AI와 그 모델. 목록을 열 때만 묻는다.
    others: () => works.hermes.others(works.command),
    models: ({ai}) => works.hermes.models(works.command, ai),
    setModel: ({ai, model}) => works.setModel(ai, model),
    said: () => signed, // 로그인하는 동안 헤르메스가 적은 안내
    // 어디서 막히는지 베타 사용 기록에 센다. 기다리다 다른 연결로 넘어간 것은 세지 않고, 로그인을 그만둔 것(failed)은
    // 막힌 것으로 센다
    connect: async args => {
      let result
      try {
        result = await connect(args)
      } catch (error) {
        beta?.count('connect_failed')
        throw error
      }
      if (['done', 'failed', 'late', 'busy', 'usage'].includes(result))
        beta?.count(result === 'done' ? 'connect_ok' : 'connect_failed')
      return result
    },
    // 처음 쓰는 교사가 한번 해 볼 지어낸 자료
    practice: () => {
      const file = path.join(__dirname, 'samples', '연습용 체험학습 희망 조사.xlsx')
      picked.add(file)
      return file
    },
    open: async ({id, name}) => {
      const file = works.file(id, name)
      // AI가 만든 프로그램을 누르는 것만으로 돌리지 않는다
      if (!OPENS.test(name)) {
        shell.showItemInFolder(file)
        return
      }
      if (works.get(id).protect && reaches(name, fs.readFileSync(file))) {
        const {response} = await dialog.showMessageBox(win(), {
          type: 'question',
          message:
            '이 파일에는 실제 이름이 들어 있을 수 있고, 브라우저에서 열면 파일 속 코드가 인터넷에 접속할 수 있습니다.',
          buttons: ['열기', '폴더에서 보기', '취소'],
          defaultId: 2,
          cancelId: 2,
          noLink: true
        })
        if (response === 1) shell.showItemInFolder(file)
        if (response) return
      }
      const error = await shell.openPath(file)
      if (error) throw new WorkError('이 문서를 열 프로그램을 찾지 못했습니다.')
      beta?.count('open_doc')
    },
    reopen: () => {
      if (signin) return shell.openExternal(signin)
    },
    openClaude: () => claude.login(),
    claudeSetup: () => shell.openExternal('https://code.claude.com/docs/ko/setup'),
    cancelConnect: () => {
      signing++
      signin = ''
      works.hermes.cancel()
    },
    // 바깥 서비스 연결(links.cjs). 로그인을 그만두거나 로그인 창을 다시 여는 것은 AI 연결과 같은 단추(cancelConnect,
    // reopen)를 쓴다
    links: () => works.links.list(),
    addLink: async args => {
      const row = await works.links.check(args)
      const {message, detail} = works.links.warning(row)
      return sure(message, detail, '연결하기') && signIn(open => works.links.add(row, open))
    },
    signLink: ({name}) => signIn(open => works.links.sign(name, open)),
    testLink: ({name}) => works.links.test(name),
    turnLink: ({name, on}) => works.links.turnOn(name, on),
    pickLink: ({name, use}) => works.links.pick(name, use),
    dropLink: async ({name}) =>
      sure(
        `"${name}" 연결을 지울까요?`,
        '이 PC에 저장한 키와 로그인도 지웁니다. 서비스에 있는 자료는 그대로 남습니다. 다시 쓰려면 새로 연결해야 합니다.'
      ) && (await works.links.drop(name), true),
    attach: () => works.attach(shared()),
    openShared: () => shell.openPath(shared()),
    learned: () => works.hermes.learned(),
    skills: () => works.hermes.school(),
    soul: () => works.hermes.soulText(),
    saveSoul: ({text}) => works.saveSoul(text, true),
    resetSoul: () =>
      sure(
        '처음 글로 되돌릴까요?',
        '고친 말투와 태도가 없어지고, 하던 대화도 다음 말부터 처음 글을 씁니다.',
        '되돌리기'
      ) && (works.resetSoul(), true),
    // 화면에서 되살리는 길이 없어 먼저 묻는다. 학교 양식 빼기도 같다.
    forget: item => {
      const back = item.kind === 'changed'
      const agent = item.kind === 'skill' && /^role-/.test(item.text)
      return (
        sure(
          back
            ? '이 스킬을 처음으로 되돌릴까요?'
            : `이 ${agent ? '에이전트를' : item.kind === 'skill' ? '스킬을' : '기억을'} 지울까요?`,
          `${(!back && item.about) || item.text}\n\n${agent ? '정해 둔 글과 AI가 없어지고, 더한 에이전트면 캐릭터도 없어집니다. ' : ''}${back ? '그동안 배워서 바뀐 내용이 없어집니다.' : item.off ? '지금은 꺼 둔 것입니다.' : '다음 일부터 쓰지 않습니다. 잠시 쓰지 않으려면 "끄기"를 누르면 됩니다.'}`,
          back ? '되돌리기' : '지우기'
        ) && (works.forget(item), true)
      )
    },
    turn: ask =>
      works.turnChecked(ask, found =>
        sure(
          '이 스킬을 켤까요?',
          `사람 이름이나 번호일 수 있는 말이 들어 있습니다(${found.length}개): ${found.slice(0, 30).join(', ')}${found.length > 30 ? ' 등' : ''}\n\n켜면 여러 일에서 AI가 이 글을 읽습니다. 학생이나 학교 안의 내용이면 켜지 마세요.`,
          '켜기'
        )
      ),
    // 스킬에 든 스크립트를 AI가 돌려도 되는지.
    allowScripts: async ({item, on}) => {
      const scripts = item.scripts || []
      if (
        on &&
        !sure(
          '이 스킬의 스크립트를 돌려도 될까요?',
          `${item.text}: ${scripts.slice(0, 20).join(', ')}${scripts.length > 20 ? ' 등' : ''}\n\n인터넷과 이 PC의 다른 파일이 막힌 자리에서 돕니다. AI가 작업 폴더에 적어 둔 글 파일만 읽고, 글로 된 결과만 돌려줍니다. 스킬이 바뀌면 다시 묻습니다.${item.parts?.length ? `\n\n허락하면 스킬에 필요한 부품(${item.parts.join(', ')})을 인터넷에서 받습니다. 이때만 인터넷이 열리고 학생 자료는 넣지 않습니다. 몇 분 걸릴 수 있습니다.` : ''}`,
          '허락하기'
        )
      )
        return false
      await works.allowScripts(item, on)
      return true
    },
    rewrite: change => works.rewrite(change),
    rewriteSkill: change => works.rewriteSkill(change),
    rule: answer => works.rule(answer),
    permit: answer => works.permit(answer),
    setPermission: ({id, way}) => works.setPermission({id, way}),
    reply: answer => works.reply(answer),
    change: answer => works.change(answer),
    restoreMemory: item => works.restoreMemory(item),
    giveSkill: async item => {
      const {found, pairs, name, seal} = await works.hermes.give(item)
      const left = found.filter(word => !pairs.some(p => p.real === word))
      const changed = pairs.length
        ? `\n\n이름이나 번호로 보이는 말은 가려서 내보냅니다. 내 스킬은 그대로 둡니다.\n${pairs
            .slice(0, 20)
            .map(p => `${p.real} → ${p.fake}`)
            .join('\n')}${pairs.length > 20 ? `\n그 밖에 ${pairs.length - 20}개` : ''}`
        : ''
      const {response} = await dialog.showMessageBox(win(), {
        type: 'question',
        message: '다른 사람에게 건네도 되는지 확인해 주세요.',
        detail: `학생 이야기나 학교 안의 자료, 비밀번호와 키, 이 PC의 폴더 자리(계정 이름이 들어 있습니다)가 없어야 합니다. 비밀번호와 키, 폴더 자리는 찾아 드리지 못합니다.${changed}${left.length ? `\n\n그대로 가는 말 가운데 이름이나 가명일 수 있는 것: ${left.slice(0, 20).join(', ')}` : ''}`,
        buttons: ['그만두기', '내보내기'],
        cancelId: 0,
        defaultId: 0,
        noLink: true
      })
      if (!response) return false
      const {filePath} = await dialog.showSaveDialog(win(), {
        title: '스킬 내보내기',
        defaultPath: path.join(app.getPath('documents'), `${name}.zip`),
        filters: [{name: '스킬', extensions: ['zip']}]
      })
      if (filePath) await works.hermes.give(item, filePath, seal) // 확인 창에서 본 그대로일 때만 묶는다
      return Boolean(filePath)
    },
    takeSkill: async () => {
      const {
        filePaths: [file]
      } = await dialog.showOpenDialog(win(), {
        title: '받은 스킬 고르기',
        properties: ['openFile'],
        filters: [{name: '스킬', extensions: ['zip', 'skill']}]
      })
      return file && works.hermes.take(file)
    },
    beta: () => beta && {...beta.view(), told: desk.prefs.told},
    // 사용 기록을 끄면 바로 멈추고 남은 것을 지운다.
    // 웹 로그인 남겨 두기를 끄면 남긴 것도 지운다
    setPrefs: async next => {
      const now = desk.commands.setPrefs(next)
      if (now.share === false) beta?.stop()
      if (next.weblogin === false) await web.forget(false)
      if (!now.kept) throw new Error('설정을 저장하지 못했습니다. 아테나를 다시 켜면 앞의 설정으로 돌아갑니다.')
      return now
    },
    trouble: () => ({
      place: PLACE,
      text: [
        `아테나 ${app.getVersion()}, 윈도 ${require('node:os').release()}`,
        ...works
          .list()
          .filter(w => w.state === 'failed')
          .slice(0, 5)
          .map(w => `${new Date(w.fail.at).toLocaleString('ko-KR')} 끝내지 못한 일: ${w.fail.ai} ${w.fail.kind}`),
        ...errors
      ].join('\n')
    }),
    // 의견 보내기. 누른 때 화면에 보이던 글만 복사하고, 받을 곳이 있으면 빈 폼을 연다. 글은 주소에 싣지 않는다. open이
    // 없으면 복사만 한다.
    tell: async ({text, open}) => {
      const {clean} = await works.guard.scan([String(text)])
      if (
        !clean &&
        !(
          await dialog.showMessageBox(win(), {
            type: 'question',
            message: '이름이나 연락처로 보이는 말이 있습니다.',
            detail: '학생이나 학교 안의 내용이면 지우거나 바꾼 뒤 다시 눌러 주세요.',
            buttons: ['돌아가서 고치기', '그대로 복사하기'],
            cancelId: 0,
            defaultId: 0,
            noLink: true
          })
        ).response
      )
        return false
      commands.copy({text})
      if (open && PLACE) await shell.openExternal(TELL)
      return true
    },
    campus: () => {
      const {url = '', model = '', key = ''} = works.school.campus() || {}
      return {url, model, key: Boolean(key)}
    },
    setCampus: ({url, key, model}) =>
      works.school.setCampus({url: String(url).trim(), key: String(key).trim(), model: String(model).trim()}),
    // 등록한 시험지 양식은 '이름 (시험지)'로 보인다
    forms: async () => {
      await works.school.senseShared()
      return [
        ...works.school.forms(),
        ...works.school.kits(),
        ...works.school.kits(true).map(f => ({...f, pending: true})),
        ...works.school.shared().map(f => ({
          name: f.name,
          found: f.found,
          sensitive: Boolean(f.sensitive),
          shared: true,
          unchecked: Boolean(works.school.campus()?.url) && f.local !== 'ok'
        }))
      ]
    },
    addShared: ({file, form, hide, seal}) => {
      chosen([file])
      return works.addShared({file, form, hide, seal})
    },
    checkKit: ask => works.checkKit(ask),
    addKit: ask => works.addKit(ask),
    pickForms: async () => {
      const {filePaths} = await dialog.showOpenDialog(win(), {
        title: '학교 양식 고르기',
        properties: ['openFile', 'multiSelections'],
        filters: [{name: '한글, 엑셀, 파워포인트', extensions: ['hwp', 'hwpx', 'xlsx', 'pptx']}]
      })
      filePaths.forEach(f => picked.add(f))
      return filePaths
    },
    roster: () => (works.school.rosterBroken() ? {lists: [], words: [], broken: true} : works.school.listed()),
    addRoster: async () => {
      const {
        filePaths: [file]
      } = await dialog.showOpenDialog(win(), {
        title: '학생 명단 고르기',
        properties: ['openFile'],
        filters: [{name: '엑셀, 한글', extensions: ['xlsx', 'xls', 'cell', 'csv', 'hwpx', 'hwp']}]
      })
      return file ? works.school.readRoster(file) : null
    },
    keepRoster: ({id}) => relist(() => works.school.keepRoster(id)).then(soulCheck),
    dropRoster: ({id, name}) =>
      sure(
        '이 명단을 뺄까요?',
        `${name}\n\n다음에 보낼 때부터 이 명단의 이름을 따로 챙기지 않습니다. 자동으로 찾아 가리는 것은 그대로 합니다. 이미 만든 문서는 그대로 남습니다.`,
        '빼기'
      ) && relist(() => works.school.dropRoster(id)),
    rosterWord: ({word, on}) =>
      relist(() => works.school.keepWord(word, on !== false)).then(out => (on === false ? out : soulCheck(out))),
    timetable: () => works.school.timetable(),
    teacher: ({teacher}) => works.school.setTimetable({teacher: String(teacher)}),
    alrimi: async () => {
      const {
        filePaths: [folder]
      } = await dialog.showOpenDialog(win(), {
        title: '컴시간알리미를 설치한 폴더 고르기',
        properties: ['openDirectory']
      })
      return folder ? works.school.setTimetable({folder}) : works.school.timetable()
    },
    calendar: () => works.school.calendar(),
    // 오늘 화면. PC에 받아 둔 것만 모은다. 나이스에 새로 묻지 않는다.
    today: async () => ({
      clock: await works.school.timetable(),
      duties: works.school.duties(),
      year: works.school.keptCalendar(),
      bells: works.school.bells(),
      rosters: works.school.rosterBroken() ? 0 : works.school.roster().lists.length,
      ...notes()
    }),
    // 수업 메모와 그 수업에 이어 둔 자료(lessons.cjs)
    keepLesson: ask => lessons.keep(works.school.data, ask),
    linkLesson: async ({at, work}) => {
      if (work) return lessons.link(works.school.data, at, [{work: works.get(work).id}])
      const {filePaths} = await dialog.showOpenDialog(win(), {
        title: '수업 자료 고르기',
        properties: ['openFile', 'multiSelections']
      })
      return lessons.link(
        works.school.data,
        at,
        filePaths.map(file => ({file}))
      )
    },
    unlinkLesson: ({at, link}) => lessons.unlink(works.school.data, at, link),
    openLesson: async ({at, file}) => {
      // 이어 둔 파일만 연다
      const kept = lessons.find(lessons.read(works.school.data), at)?.links.some(l => l.file === file)
      if (!kept || !fs.existsSync(file) || (await shell.openPath(file)))
        throw new WorkError('파일을 열지 못했습니다. 자리를 옮겼거나 지웠으면 빼고 다시 이어 주세요.')
    },
    keepBells: ({list, length}) => works.school.keepBells({list, length}),
    pages: () => works.school.pages(),
    keepPages: ({list}) => works.keepPages(list),
    gots: () => works.school.gots(),
    detachedPages: () => works.school.detachedPages(),
    // 떼면서 그 페이지에 적어 둔 것까지 지운다. 한 번 묻는다. 띄워 둔 그 도구는 닫고, 앞서 닫은 도구가 늦게 적는 것까지
    // 끝난 뒤에 지운다(지운 폴더를 다시 만들지 않게).
    dropPage: async ({id, name}) => {
      if (
        !sure(
          ...(works.school.got(id)
            ? [
                '받은 도구를 지울까요?',
                `${name}\n\n도구와 거기에 적어 둔 것을 이 PC에서 지웁니다. 되돌릴 수 없습니다. 받은 파일이 있으면 도구는 다시 넣을 수 있습니다.`
              ]
            : [
                '이 페이지를 떼고 기록까지 지울까요?',
                `${name}\n\n이 페이지에 적어 둔 것을 이 PC에서 지웁니다. 같은 도구를 일에서 열어 적은 것도 같은 기록이라 함께 지워집니다. 되돌릴 수 없습니다. 도구를 만든 일은 그대로 남습니다.`
              ])
        )
      )
        return null
      if (tool.showing()?.page === id) await tool.close()
      else await tool.flushed()
      const pages = works.school.keepPages(works.school.pages().filter(p => p.id !== id))
      works.school.dropPageData(id)
      return pages
    },
    pageMenu: ({first, last, kept, got}) =>
      new Promise(resolve => {
        Menu.buildFromTemplate([
          {label: '위로', enabled: !first, click: () => resolve('up')},
          {label: '아래로', enabled: !last, click: () => resolve('down')},
          {type: 'separator'},
          {label: '이름 바꾸기', click: () => resolve('rename')},
          {label: '떼기', click: () => resolve('remove')},
          ...(kept ? [{label: got ? '받은 도구 지우기' : '떼고 기록까지 지우기', click: () => resolve('erase')}] : [])
        ]).popup({window: win(), callback: () => setTimeout(() => resolve(''), 200)})
      }),
    timed: () => works.shownTimed(),
    // 예약에 붙일 파일이나 폴더. files를 주면 끌어다 놓은 것이고, 없으면 창에서 고른다. 여기서는 경로만 적어 두고 읽지
    // 않는다.
    bindTimed: async ({folder, files}) => {
      const list = files
        ? files.filter(f => typeof f === 'string' && path.isAbsolute(f) && fs.existsSync(f))
        : (
            await dialog.showOpenDialog(win(), {
              title: folder ? '붙일 폴더 고르기' : '붙일 파일 고르기',
              properties: [folder ? 'openDirectory' : 'openFile', 'multiSelections']
            })
          ).filePaths
      list.forEach(f => bound.add(f))
      return list
    },
    keepTimed: ({paths, ...ask}) => {
      const had = works.timed.list().find(s => s.id === ask.id)?.paths || [] // 저장해 둔 것은 고를 때 이미 확인했다
      if (paths && !paths.every(p => bound.has(p) || had.includes(p)))
        throw new WorkError('고른 파일과 폴더만 붙일 수 있습니다.')
      return works.keepTimed({...ask, paths})
    },
    toggleTimed: ask => works.toggleTimed(ask),
    dropTimed: ({id, text}) =>
      sure(
        '이 예약을 지울까요?',
        `${text}\n\n앞으로 이 일을 하지 않습니다. 이미 한 일과 만든 문서는 그대로 남습니다.`
      ) && (works.dropTimed(id), true),
    late: ({go, ids}) => works.late({go: Boolean(go), ids: [].concat(ids || []).map(String)}),
    // 교무수첩. 명단의 이름은 메모에서 그 학생의 것만 모아 보는 데 쓴다.
    pad: () => ({
      duties: works.school.duties(),
      ...padMemos(),
      charge: works.school.charge(),
      year: works.school.keptCalendar(),
      names: works.school.rosterBroken()
        ? []
        : [...new Set(works.school.roster().lists.flatMap(l => l.people.map(p => p.name)))]
    }),
    keepMemo: memo => writing(() => memos.keep(works.school.data, memo)),
    readCharge: async () => {
      const {
        filePaths: [file]
      } = await dialog.showOpenDialog(win(), {
        title: '업무분장표 고르기',
        properties: ['openFile'],
        filters: [{name: '한글, 엑셀', extensions: ['hwp', 'hwpx', 'xlsx', 'xls', 'cell', 'csv']}]
      })
      return file ? works.school.readCharge(file) : null
    },
    // seen은 화면이 보고 있던 업무분장. 그 사이 바뀌었으면 덮지 않는다
    keepCharge: ({text, seen}) =>
      writing(() => {
        const {school} = works
        const now = () => ({text: school.charge(), from: school.chargeFrom()})
        const was = now()
        if (seen != null && seen !== was.text)
          throw new WorkError('그 사이 업무분장이 바뀌어 다시 불러왔습니다. 확인하고 한 번 더 눌러 주세요.')
        if (text === was.text) return
        school.keepCharge(text)
        recharged = {was, left: now()}
      }),
    // 지운 뒤로 아무것도 바뀌지 않았을 때만 앞의 모습으로 되돌린다. 그 사이 다른 일이 적은 것과 섞지 않는다
    backCharge: text =>
      writing(() => {
        const {school} = works
        const {was, left} = recharged
        if (left?.text !== text || school.charge() !== text || school.chargeFrom() !== left.from)
          throw new WorkError('지운 뒤에 업무분장이 바뀌어 되돌리지 못했습니다.')
        school.backCharge(was)
      }),
    addDuties: list => writing(() => works.school.addDuties(list)),
    keepDuty: duty => writing(() => works.school.keepDuty(duty)),
    // 묻지 않고 지우고, 지운 것은 알림의 "되돌리기"를 위해 앱을 끌 때까지 들고 있는다.
    dropDuty: ({id}) =>
      writing(() => {
        dropped = {duty: works.school.duties().find(d => d.id === id)}
        works.school.dropDuty(id)
      }),
    dropMemo: ({id}) =>
      writing(() => {
        dropped = {memo: memos.read(works.school.data).find(m => m.id === id)}
        memos.drop(works.school.data, id)
      }),
    undrop: ({id}) =>
      writing(() => {
        const {duty, memo} = dropped
        if (duty?.id === id) works.school.backDuty(duty)
        else if (memo?.id === id) memos.back(works.school.data, memo)
        else throw new WorkError('되돌릴 것을 찾지 못했습니다.')
      }),
    findSchools: ({name, key}) => works.school.findSchools({name: String(name), key: key && String(key)}),
    setSchool: school => works.school.setSchool(school),
    dropForm: ({name, shared, pending}) =>
      pending
        ? sure(
            '확인을 기다리는 양식을 뺄까요?',
            `${name} 등록을 취소합니다. 이미 넣은 양식은 그대로 둡니다.`,
            '빼기'
          ) && works.school.dropForm(name, true)
        : sure(
            shared ? '이 자료를 뺄까요?' : '이 양식을 뺄까요?',
            `${name}\n\n다음 일부터 이 ${shared ? '자료를 보지' : '양식을 쓰지'} 않습니다. 이미 만든 문서는 그대로 남습니다.`,
            '빼기'
          ) && (shared ? works.school.dropShared(name) : works.school.dropForm(name)),
    papers: () => {
      const list = works.school.papers()
      const {paper} = desk.commands.prefs()
      return {list, now: list.some(p => p.id === paper) ? paper : 'plain', kinds: works.school.kinds, whys: WHYS}
    },
    viewPapers: ({list, kind}) => works.school.viewPapers(list, kind),
    takePaper: async () => {
      const {
        filePaths: [file]
      } = await dialog.showOpenDialog(win(), {
        title: '모양을 본뜰 한글 문서나 서식 파일 고르기',
        properties: ['openFile'],
        filters: [{name: '한글, 아테나 서식', extensions: ['hwp', 'hwpx', 'json']}]
      })
      return file ? works.school.takePaper(file) : null
    },
    givePaper: async ({id}) => {
      const {filePath} = await dialog.showSaveDialog(win(), {
        title: '서식 내보내기',
        defaultPath: path.join(app.getPath('documents'), `${works.school.paper(id).name} 서식.json`),
        filters: [{name: '아테나 서식', extensions: ['json']}]
      })
      if (filePath) fs.writeFileSync(filePath, works.school.givePaper(id))
      return Boolean(filePath)
    },
    market: async () => (await market.list()) ?? {closed: true}, // 마켓을 아직 열지 않았으면 목록 대신 그렇다고 알린다
    getPaper: async ({id}) => {
      const paper = ((await market.list()) || []).find(p => p.id === id)
      if (!paper) throw new WorkError('마켓에서 내려간 서식입니다.')
      return (
        works.school.papers().find(p => p.from === 'market' && p.key === String(id)) ||
        works.school.keepPaper(paper, {from: 'market', key: String(id)})
      )
    },
    sharePaper: async ({id, by}) => {
      const {name, about, look} = works.school.soundPaper({...works.school.paper(id), by})
      const told = [`이름: ${name}`, `설명: ${about || '없음'}`, `올린 사람: ${by || '적지 않음'}`].join('\n')
      const {pairs, questions} = await works
        .check({text: [name, about, by].filter(Boolean).join('\n'), at: '마켓'})
        .finally(() => works.uncheck('마켓'))
      const names = [...new Set([...pairs.map(p => p.real), ...questions.map(q => q.word)])]
      if (
        !sure(
          '이 서식을 마켓에 올릴까요?',
          `${told}\n\n이 세 가지와 색, 글꼴, 선 같은 모양 값만 보냅니다. 문서의 글은 보내지 않습니다. 확인을 거쳐 실리면 아테나를 쓰는 누구나 보고 받을 수 있습니다. 내리고 싶으면 설정의 "의견 보내기"로 알려 주세요.${names.length ? `\n\n이름으로 보이는 말이 있습니다: ${names.join(', ')}. 고치려면 "그대로 두기"를 누르세요. 올린 사람은 "올리기" 옆 칸에서 바꾸고, 이름과 설명은 대화에서 바꿔 달라고 말씀해 주세요.` : ''}`,
          '올리기'
        )
      )
        return false
      await market.add({name, about, look, ...(by && {by})})
      return true
    },
    flagPaper: ({id, why}) => market.flag(id, why).then(() => true),
    paperRules: async () => {
      const {response} = await dialog.showMessageBox(win(), {
        type: 'info',
        message: '나누기 규칙',
        detail: MANNERS.map(line => `• ${line}`).join('\n'),
        buttons: ['닫기', '문의와 신고 열기'],
        cancelId: 0,
        defaultId: 0,
        noLink: true
      })
      if (response) await shell.openExternal(TELL)
    },
    dropPaper: async ({id}) =>
      sure(
        '이 서식을 뺄까요?',
        `${works.school.paper(id).name}\n\n이미 만든 문서는 그대로 남습니다. 지금 쓰는 서식이면 다음 문서부터 다듬은 양식으로 만듭니다.`,
        '빼기'
      ) && (works.school.dropPaper(id), true),
    viewForm: ({name, shared}) => (shared ? works.school.viewShared(name) : works.school.viewForm(name)),
    hide: ({id, word}) => works.hide(id, word),
    copy: ({text}) => clipboard.writeText(String(text).replace(/\r?\n/g, process.platform === 'win32' ? '\r\n' : '\n')),
    sent: ({id, n}) => works.sentItem(id, n),
    sentPictures: ({id, n}) => works.sentPictures(id, n), // 그때 AI에 보낸 그림 그대로
    view: ({id, name, version}) => works.view(id, name, version),
    viewGiven: ({id, name}) => works.viewGiven(id, String(name)),
    viewPicked: ({file}) => {
      chosen([file])
      return peek(file)
    }, // 입력칸에 막 넣은 파일
    peekMore: ask => more(ask), // 미리보기에서 PDF의 다음 쪽
    // 화면 도구는 따로 둔 창(tool.cjs)에 띄우고, 앱 화면은 놓일 자리만 알려 준다.
    toolOpen: ask => tool.open(win(), ask),
    toolSave: async ask => {
      const at = {works, dialog, win: win(), folder: app.getPath('documents')}
      const give = ask.give ?? (await webtool.where(at, ask))
      return give === null ? null : webtool.save(at, {...ask, give})
    },
    toolSeat: ({rect}) => tool.seat(rect),
    toolClose: () => tool.close(),
    // 앱 안의 브라우저(web.cjs)도 따로 둔 창이다. 화면은 놓일 자리와 교사가 주소 줄에서 한 것만 알린다.
    termSeat: ({id, rect}) => term.seat({id, rect}), // 대화 옆 터미널이 놓일 자리
    termFocus: () => term.focus(),
    termAgain: ({id}) => term.again(id),
    webs: () => web.states(),
    webSeat: ({id, rect}) => web.show({id, rect}),
    web: ask => web.act(ask),
    forgetWeb: async () =>
      sure(
        '웹 사이트의 로그인을 모두 지울까요?',
        '앱 안에서 연 사이트의 로그인과 쿠키를 이 PC에서 지우고, 열어 둔 웹 화면도 닫습니다. 엣지와 다른 브라우저의 로그인은 그대로 남습니다.'
      ) && (await web.forget(), true),
    verify: ({id}) => works.verify(id),
    quickEdit: ask => works.quickEdit(ask),
    fillRoster: ask => works.fillRoster(ask),
    sure: row => works.sure(row),
    score: ask => works.score(ask),
    scoreAsked: ask => works.scoreAsked(ask),
    saveSure: async ({id, name, n}) => {
      const {filePath} = await dialog.showSaveDialog(win(), {
        title: '확인한 것만 내보내기',
        defaultPath: path.join(app.getPath('documents'), name.replace(/(?: 초안)?\.xlsx$/i, ' 확인.xlsx')),
        filters: [{name: '엑셀', extensions: ['xlsx']}]
      })
      if (!filePath) return
      if (works.inside(filePath))
        throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
      const count = await works.saveSure({id, name, n}, filePath)
      works.keepSaved(id, {[name]: filePath})
      return {count, folder: path.dirname(filePath)}
    },
    // 나이스에서 받은 세특(행발, 창체) 양식에 확인한 학생을 채운다. 받은 파일은 그대로 두고 새 파일로 저장한다.
    // 나이스에 올리는 것은 교사가 한다.
    fillNeis: async ask => {
      const [form] = (
        await dialog.showOpenDialog(win(), {
          title: '나이스에서 받은 양식 고르기',
          properties: ['openFile'],
          filters: [{name: '엑셀', extensions: ['xlsx']}]
        })
      ).filePaths
      if (!form) return
      const {filled, subject, replaced, missing, mark} = await works.saveSure(ask, '', form)
      const detail = [
        filled && '채우지 않는 학생의 칸은 받은 그대로 둡니다.',
        replaced.length && `양식에 이미 있던 글이 새 글로 바뀌는 학생 ${replaced.length}명: ${replaced.join(', ')}`,
        missing.length &&
          `양식에서 이름과 번호가 맞는 자리를 찾지 못해 빼는 학생 ${missing.length}명: ${missing.join(', ')}`
      ]
        .filter(Boolean)
        .join('\n\n')
      if (!filled)
        throw new WorkError(
          missing.length
            ? `${detail} 과목이나 영역, 반이 맞는 양식인지 봐 주세요.`
            : `이 양식(${subject})에 넣을 학생 가운데 확인한 학생이 없습니다. 먼저 확인해 주세요.`
        )
      const {response} = await dialog.showMessageBox(win(), {
        type: 'question',
        message: `"${subject}" 양식에 ${filled}명을 채웁니다.`,
        detail,
        buttons: ['그만두기', '채워서 저장하기'],
        cancelId: 0,
        defaultId: 1,
        noLink: true
      })
      if (!response) return
      const {filePath} = await dialog.showSaveDialog(win(), {
        title: '채운 양식 저장',
        defaultPath: form.replace(/\.xlsx$/i, ' 채움.xlsx'),
        filters: [{name: '엑셀', extensions: ['xlsx']}]
      })
      if (!filePath) return
      if (path.resolve(filePath).toLowerCase() === path.resolve(form).toLowerCase())
        throw new WorkError('나이스에서 받은 파일은 그대로 둡니다. 다른 이름으로 저장해 주세요.')
      const count = (await works.saveSure(ask, filePath, form, mark)).filled
      works.keepSaved(ask.id, {[ask.name]: filePath})
      return {count, folder: path.dirname(filePath)}
    },
    pairs: ({id}) => works.pairs(id),
    spread: ({id, name, text}) => works.spread(id, name, text),
    restore: ({id, name, version}) => works.restore(id, name, version),
    undo: ({id, name, version, index, spot}) => works.undo(id, name, version, index, spot),
    skipForms: ({id, skip}) => works.skipForms(id, skip),
    projects: () => works.projects(),
    addProject: ({name}) => works.addProject(name),
    renameProject: ({from, to}) => works.renameProject(from, to),
    dropProject: ({name}) => works.dropProject(name),
    moveProject: ({id, project}) => works.moveProject(id, project),
    directions: () => works.directions,
    saveDirection: ({project, text}) => works.setDirection(project, text),
    places: () => placesOf(works),
    bases: () => works.bases,
    // 프로젝트의 사본 폴더와, 일할 폴더를 고른다.
    pickPlace: async ({project}) => {
      const folder = await folderFor(works.placeOf(project), {
        message: `"${project}"의 문서를 함께 저장하는 폴더`,
        detail: '이 프로젝트의 문서가 적용될 때마다 이 폴더에 사본을 함께 둡니다.',
        off: '함께 저장 끄기',
        title: `"${project}"의 문서를 함께 저장할 폴더`
      })
      if (folder !== undefined) works.setPlace(project, folder)
      return placesOf(works)
    },
    pickBase: async ({project}) => {
      const folder = await folderFor(works.bases[project], {
        message: `"${project}" 프로젝트의 폴더`,
        detail: `${BASE} 폴더를 빼도 안의 파일은 그대로 있습니다.`,
        off: '폴더 빼기',
        title: `"${project}" 프로젝트의 폴더`
      })
      if (folder) {
        await works.folders.fit([folder])
        picked.add(folder)
      }
      if (folder !== undefined) works.setBase(project, folder)
      return works.bases
    },
    copyNow: ({id, name}) => works.copyNow(id, name),
    accept: ({id, name}) => works.accept(id, name),
    acceptAll: ({id}) => works.acceptAll(id),
    reject: ({id, name}) => works.reject(id, name),
    // 지우는 일은 되돌릴 수 없어 늘 한 번 묻는다. 기본 단추는 "그대로 두기"다.
    remove: async ({ids}) => {
      const list = works.list().filter(w => [].concat(ids).includes(w.id) && w.id !== 'main')
      if (!list.length) return []
      if (
        !sure(
          list.length === 1
            ? `"${list[0].title}" 일을 지울까요?`
            : `"${list[0].project || '프로젝트 없음'}"의 일 ${list.length}개를 모두 지울까요?`,
          (list.length > 1
            ? `지울 일: ${list
                .slice(0, 8)
                .map(w => w.title)
                .join(
                  ', '
                )}${list.length > 8 ? ` 외 ${list.length - 8}개` : ''}\n고정하거나 보관한 일도 함께 지웁니다.\n\n`
            : '') + GONE
        )
      )
        return []
      return removeWorks(list)
    },
    // 지난 일을 오른쪽 단추로 눌렀을 때. 고른 것을 화면에 돌려준다.
    workMenu: ({id, pinned, archived}) =>
      new Promise(resolve => {
        const work = works.get(id)
        const idle = work.state !== 'working'
        const submenu = works.projects().map(project => ({
          label: project.replaceAll('&', '&&'),
          type: 'checkbox',
          checked: work.project === project,
          enabled: work.project !== project,
          click: () => resolve({move: project})
        }))
        if (submenu.length) submenu.push({type: 'separator'})
        submenu.push({label: '새 프로젝트로 옮기기…', click: () => resolve('move:new')})
        if (work.project) submenu.push({label: '프로젝트에서 빼기', click: () => resolve({move: ''})})
        Menu.buildFromTemplate([
          {
            label: '옆 창에 띄우기',
            click: () => {
              aside.open(id, win())
              resolve('')
            }
          },
          {label: pinned ? '고정 풀기' : '맨 위에 고정', click: () => resolve('pin')},
          {label: archived ? '보관 풀기' : '보관하기', enabled: idle, click: () => resolve('archive')},
          {label: '이름 바꾸기', click: () => resolve('rename')},
          {label: '다른 프로젝트로 옮기기', enabled: idle && id !== 'main', submenu},
          {type: 'separator'},
          {
            label: '대화 저장하기',
            submenu: [
              {label: '실명 그대로…', click: () => resolve({save: 'real'})},
              {label: '이름을 [학생1]로 가려서…', click: () => resolve({save: 'masked'})}
            ]
          },
          {label: '지우기…', enabled: idle, click: () => resolve('remove')}
        ]).popup({window: win(), callback: () => setTimeout(() => resolve(''), 200)})
      }),
    projectMenu: ({name}) =>
      new Promise(resolve => {
        const inside = works.list().filter(w => w.project === name)
        const busy = inside.some(w => w.state === 'working')
        Menu.buildFromTemplate([
          {label: '이 프로젝트에서 새 일 시작', click: () => resolve('new')},
          {label: '이름 바꾸기', click: () => resolve('rename')},
          {label: '지침', click: () => resolve('direction')},
          {
            label: works.bases[name] ? '폴더 바꾸기' : '폴더 정하기',
            enabled: !busy,
            click: () => resolve('base')
          },
          {type: 'separator'},
          {label: '프로젝트만 없애기', enabled: !busy, click: () => resolve('drop')},
          {
            label: `안의 일 ${inside.length}개 모두 지우기…`,
            enabled: !busy && inside.length > 0,
            click: () => resolve('empty')
          }
        ]).popup({window: win(), callback: () => setTimeout(() => resolve(''), 200)})
      }),
    float: () => float.open(win()), // 교무수첩을 작은 창으로 띄운다
    beside: ({id}) => aside.open(id, win()), // 옆 창에 띄운다
    rename: ({id, title}) => {
      works.rename(id, title)
    },
    hurry: ({id, n, text, on}) => works.hurry(id, n, text, on),
    unqueue: ({id, n, text}) => works.unqueue(id, n, text),
    holdQueue: ({id, on}) => {
      works.holdQueue(id, on)
    },
    disconnect: async ({ai}) => {
      const claudeCode = ai === 'claude'
      const name = works.nameOf(ai)
      const stays = ' 맡긴 일과 문서는 지워지지 않지만, 연결한 AI가 하나도 없으면 다시 연결할 때까지 보이지 않습니다.'
      if (
        !sure(
          claudeCode ? 'Claude Code에서 로그아웃할까요?' : `${name} 연결을 끊을까요?`,
          (claudeCode
            ? 'Claude 로그인은 이 PC의 Claude Code가 맡고 있습니다. 로그아웃하면 Claude Code를 따로 쓰실 때도 다시 로그인해야 합니다.'
            : `이 앱에 둔 ${name} 로그인이나 키를 지웁니다. 다시 쓰려면 새로 연결해야 합니다.`) + stays,
          '연결 끊기'
        )
      )
        return false
      await works.disconnect(ai)
      return true
    },
    kept: () => works.kept(),
    emptyKept: () => {
      const n = works.kept()
      if (
        !n ||
        !sure(
          `휴지통의 ${n}개를 아주 지울까요?`,
          '지운 스킬과 학교 양식, 공통 자료는 혹시 몰라 이 PC의 "지운 것" 폴더에 남겨 둡니다. 같은 이름으로 다시 넣어 바뀐 양식과 자료의 앞 파일, 처음으로 되돌린 스킬의 고친 내용도 여기에 있습니다. 비우면 모두 지웁니다. 되돌릴 수 없습니다.',
          '비우기'
        )
      )
        return false
      works.emptyKept()
      return true
    },
    wipe: () =>
      apart(async () => {
        if (works.running.size) throw new WorkError('하는 중인 일이 끝나거나 멈춘 뒤에 지울 수 있습니다.')
        if (
          !sure(
            '아테나에 둔 것을 모두 지울까요?',
            '맡긴 일과 문서, AI에 보낸 기록, 프로젝트 지침, 기억한 것, 에이전트, 학교 양식, 학생 명단, 시간표와 학사일정, 교시 시각, 업무분장, 할 일과 마감, 메모, 수업 메모, 예약한 일, 내 페이지와 적은 기록, 캐릭터, 학교 AI 설정, AI 연결, 플러그인, 연결한 서비스와 그 키, 앱 안의 웹 로그인을 이 PC에서 지우고 앱을 처음 상태로 다시 켭니다. 다른 곳에 저장한 문서와 Claude Code의 로그인은 남습니다. 되돌릴 수 없습니다.',
            '모두 지우기'
          )
        )
          return false
        desk.forget()
        beta?.stop()
        await web.forget()
        await developer?.()?.wipe()
        const left = await works.wipe([pasted(), FILE])
        if (left.length)
          dialog.showMessageBoxSync({
            type: 'warning',
            message: '지우지 못한 것이 있습니다.',
            detail: `다른 프로그램에서 열려 있는 파일이 있으면 닫고 아래 폴더를 직접 지워 주세요.\n\n${left.join('\n')}`
          })
        // 닫아 둔 안내와 고정한 일처럼 화면이 기억하는 것
        await win().webContents.session.clearStorageData({storages: ['localstorage']})
        app.relaunch({args: anew()})
        app.exit(0)
      }),
    // 다른 PC로 옮기기. 암호는 파일을 잠그고 여는 데만 쓰고 어디에도 적어 두지 않는다.
    // marks: 화면이 기억하는, 고정하거나 보관한 일. 옮길 파일에 담는 동안만 적어 둔다. 새 PC의 화면이 한 번 읽고
    // 지운다.
    marks: () => {
      try {
        return JSON.parse(fs.readFileSync(marks(), 'utf8'))
      } catch {
        return null
      } finally {
        fs.rmSync(marks(), {force: true})
      }
    },
    moveOut: ({password, marks: kept}) =>
      apart(async () => {
        const {filePath} = await dialog.showSaveDialog(win(), {
          title: '옮길 파일 만들기',
          defaultPath: path.join(
            app.getPath('documents'),
            `아테나 옮기기 ${new Date().toLocaleDateString('sv-SE')}.athena`
          ),
          filters: [{name: '아테나 옮기기 파일', extensions: ['athena']}]
        })
        if (!filePath) return false
        if (works.inside(filePath))
          throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
        await tool.close() // 도구에 막 적은 것까지 일 폴더에 옮긴 뒤 묶는다
        let lost
        try {
          fs.writeFileSync(marks(), JSON.stringify(kept || {}))
          lost = await move.pack(works, filePath, String(password), app.getVersion())
        } finally {
          fs.rmSync(marks(), {force: true})
        }
        const unread = move.unread(works) // more: 만든 뒤에 함께 알릴 것. 다 담았으면 비어 있다
        return {
          more: `${lost.length ? ` 담지 못한 파일: ${lost.slice(0, 5).join(', ')}${lost.length > 5 ? ` 그 밖에 ${lost.length - 5}개` : ''}. 다른 프로그램에서 열려 있으면 닫고 다시 만들어 주세요. 그래도 빠지면 이 PC에서 따로 저장해 옮겨 주세요. 빠진 문서는 새 PC에서 이어 고치지 못할 수 있습니다.` : ''}${unread ? ` 읽지 못해 따로 둔 일 ${unread}개는 담기지 않았습니다. 그 안의 자료와 문서는 설정의 "폴더 열기"로 찾아 따로 옮겨 주세요.` : ''}`
        }
      }),
    moveIn: ({password}) =>
      apart(async () => {
        const {
          filePaths: [file]
        } = await dialog.showOpenDialog(win(), {
          title: '옮길 파일 고르기',
          properties: ['openFile'],
          filters: [{name: '아테나 옮기기 파일', extensions: ['athena']}]
        })
        if (!file) return false
        const got = await move.unpack(works, file, String(password), app.getVersion())
        const mine = works.list().length - 1
        const unread = move.unread(works)
        if (
          !sure(
            '이 PC의 아테나를 가져온 것으로 바꿀까요?',
            `선생님이 직접 내보낸 파일만 가져와 주세요. 남이 만든 파일은 AI에게 이 PC의 일을 시킬 수 있습니다.\n\n${new Date(got.at).toLocaleString('ko-KR')}에 만든 파일이고 일 ${got.works}개가 들어 있습니다.\n\n${mine ? `지금 이 PC에 있는 일 ${mine}개와 ` : '이 PC의 '}프로젝트 지침, 기억한 것, 에이전트, 학교 양식, 학생 명단, 학사일정, 교시 시각, 업무분장, 할 일과 마감,${got.memos ? ' 메모,' : ''} 수업 메모, 예약한 일, 내 페이지와 페이지에 적은 기록${got.looks ? ', 말투와 태도, 캐릭터는' : '은'} 없어지고 가져온 것으로 바뀝니다. 합쳐지지 않고, 보내지 않고 쓰던 글도 없어집니다. AI 연결, 연결한 서비스, 플러그인, 학교 AI, 컴시간알리미 폴더, 함께 저장할 폴더, 파일 화면에서 고른 폴더와 화면 설정은 이 PC의 것을 그대로 둡니다. 가져온 일의 작업 폴더와 프로젝트의 폴더는 비어 있으니 다시 골라 주세요. 되돌릴 수 없습니다.${unread ? `\n\n읽지 못해 따로 둔 일 ${unread}개도 그 안의 자료와 문서까지 함께 지워집니다.` : ''}${got.looks ? '' : '\n\n옛 버전에서 만든 파일이라 말투와 태도, 캐릭터, 고정하거나 보관한 표시는 들어 있지 않습니다. 함께 옮기려면 옛 PC의 아테나를 새 버전으로 올린 뒤 파일을 다시 만들어 주세요.'}`,
            '바꾸기'
          )
        ) {
          move.drop(works)
          return false
        }
        desk.forget() // 앞에 쓰던 글이 가져온 대화에 나타나지 않게 한다
        await tool.close() // 띄워 둔 도구가 늦게 옮기는 것이 가져온 기록을 덮지 않게 먼저 닫는다
        const left = await move.apply(works, got)
        if (left.length)
          dialog.showMessageBoxSync({
            type: 'warning',
            message: '다 가져오지 못했습니다.',
            detail: `다른 프로그램에서 열려 있는 파일이 있으면 닫고 같은 파일로 한 번 더 가져와 주세요.\n\n${left.join('\n')}`
          })
        app.relaunch({args: anew()})
        app.exit(0)
      }),
    // 아바타. 고른 그림은 문서 엔진이 자세별로 잘라 다시 그린 사본만 둔다. 원본과 원본이 있던 자리는 적어 두지 않는다.
    faces: () => faces().list(works.hermes.roles()),
    drawFace: async ({seat}) => {
      const {
        filePaths: [file]
      } = await dialog.showOpenDialog(win(), {
        title: '그림 고르기',
        properties: ['openFile'],
        filters: [{name: '그림', extensions: ['gif', 'png', 'jpg', 'jpeg', 'webp']}]
      })
      if (!file) return false
      await faces().draw(seat, file)
      return true
    },
    // 에이전트(담당). 정한 글은 role- 스킬에, 캐릭터는 모습 자리에 둔다. 이름은 하나만 있게, 더한 에이전트에는 따로
    // 지은 이름을 두지 않는다.
    agents: () => works.agents(),
    keepAgent: agent => works.keepAgent(agent, true),
    dropAgent: ({seat, title}) => {
      const made = works.hermes.roles().find(r => r.seat === seat)?.made
      if (
        !sure(
          made ? '이 에이전트를 지울까요?' : '이 에이전트를 처음대로 되돌릴까요?',
          `${title}\n\n${made ? '정해 둔 글과 캐릭터가 없어집니다. 맡겼던 일과 문서는 그대로 남고, 이어서 말하면 아테나가 합니다.' : '고친 맡길 일과 말투, 일하는 방법이 없어집니다. 캐릭터와 이름은 그대로 둡니다.'}`,
          made ? '지우기' : '되돌리기'
        )
      )
        return false
      works.dropAgent(seat)
      return true
    },
    nameFace: ({seat, name}) => faces().name(seat, name),
    clearFace: ({seat}) => faces().clear(seat),
    pickFace: ({seat, id}) => faces().pick(seat, id),
    faceKinds: () => faces().kinds(),
    // Gemini에 붙여 넣을 글을 복사하고 Gemini를 브라우저로 연다. 앱은 Gemini에 아무것도 보내지 않는다.
    askGemini: async () => {
      await clipboard.writeText(ASK)
      return shell.openExternal('https://gemini.google.com/app')
    },
    // 스토어에서 받은 앱만 새 버전을 알아본다. now: 교사가 눌러 확인할 때. 인터넷이 없거나 막혀 있을 수
    // 있어, 못 알아본 것은 오류로 알리지 않는다
    update: async ({now} = {}) => {
      if (!process.windowsStore) return {}
      try {
        return {store: true, fresh: await look(now === true)}
      } catch (error) {
        console.error(error)
        return {store: true, failed: true}
      }
    },
    // 스토어의 아테나 화면을 연다. 거기서 업데이트를 누르면 윈도가 아테나를 끄므로 하던 일이 있으면 먼저 알린다
    openStore: async () => {
      if (
        unfinished() &&
        !sure(
          '아직 하고 있는 일이나 보내는 중인 말이 있습니다.',
          '스토어에서 업데이트하면 아테나가 꺼지고 하던 일이 멈춥니다. 보내는 중인 말은 가지 않을 수 있습니다. 일이 끝난 뒤에 하셔도 됩니다.',
          '스토어 열기'
        )
      )
        return false
      await shell.openExternal(STORE)
      return true
    },
    broken: () => {
      try {
        faces().check()
      } catch (error) {
        console.error(error)
      }
      return {
        n: works.broken.length,
        stuck: works.stuck,
        unread: works.unread,
        lost: [...new Set(works.spoiled)],
        roster: works.school.rosterBroken()
      }
    },
    // 최신본의 사본을 교사가 고른 자리에 둔다. 그 뒤 앱에서 고친 것은 사본에 들어가지 않는다.
    saveBundle: async ({id}) => {
      const {
        filePaths: [folder]
      } = await dialog.showOpenDialog(win(), {
        title: '이 일의 문서 모두 저장',
        properties: ['openDirectory', 'createDirectory']
      })
      return folder ? works.saveBundle(id, folder) : null
    },
    saveAs: async ({id, name}) => {
      const from = await works.copyable(id, name)
      const {filePath} = await dialog.showSaveDialog(win(), {
        title: '다른 곳에 저장',
        defaultPath: path.join(app.getPath('documents'), name),
        filters: path.extname(name) ? [{name: '문서', extensions: [path.extname(name).slice(1)]}] : []
      })
      if (!filePath) return false
      if (works.inside(filePath))
        throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
      try {
        await putSlow(next => fs.promises.copyFile(from, next), filePath)
      } catch (error) {
        console.error(error)
        beta?.count('save_as_failed')
        throw unsaved(error)
      }
      beta?.count('save_as')
      works.keepSaved(id, {[name]: filePath})
      return {folder: path.dirname(filePath)}
    },
    veil: ({id, texts}) => works.veil(id, texts.map(String)),
    // 대화를 파일 하나로 저장한다. 글은 화면(talk.mjs)이 만들어 준다.
    saveTalk: async ({name, html, masked}) => {
      const {filePath} = await dialog.showSaveDialog(win(), {
        title: '대화 저장',
        defaultPath: path.join(
          app.getPath('documents'),
          `${
            String(name)
              .replace(/[\\/:*?"<>|\r\n]/g, ' ')
              .trim()
              .slice(0, 80) || '대화'
          }${masked ? ' (이름 가림)' : ''}.html`
        ),
        filters: [{name: '웹 문서', extensions: ['html']}]
      })
      if (!filePath) return false
      if (works.inside(filePath))
        throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
      try {
        await putSlow(next => fs.promises.writeFile(next, String(html)), filePath)
      } catch (error) {
        console.error(error)
        throw unsaved(error)
      }
      return true
    },
    savedAt: async ({id, name}) => shell.showItemInFolder(await works.savedAt(id, name)),
    reveal: ({id, name}) => shell.showItemInFolder(works.file(id, name)),
    refresh: () => {
      for (const work of works.list())
        if (!works.running.has(work.id)) {
          works.absorb(work, undefined, true)
          works._putPending(work) // 열려 있던 파일을 닫고 돌아왔으면 못 넣은 것을 넣는다
        }
      works._resume()
    }
  }
  return {commands, removeWorks, faces}
}

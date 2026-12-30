// 인터넷을 쓰는 화면 도구와, 도구를 브라우저에서 바로 열리는 html 하나로 꺼내기. 인터넷은 보호를 끈 일의 도구만 쓴다.
// 꺼내기는 보호를 켠 일이면 연결한 자료가 없는 도구만 한다.
// 인터넷을 쓰는지는 도구를 만들 때 코드 머리의 표식(athena-tool)에 적힌다(engine/tool.py). 보호를 켠 일이면
// work/tools.cjs의 tool()이 그 표시를 떼고 내준다.
const http = require('node:http')
const net = require('node:net')
const dns = require('node:dns')
const {randomUUID} = require('node:crypto')
const path = require('node:path')
const fs = require('node:fs')
const {WorkError, document, hashOf, SOURCES, putSlow, unsaved} = require('./document.cjs')

const MARK = /<script type="application\/json" id="athena-tool">([^]*?)<\/script>/
const metaOf = html => {
  try {
    return JSON.parse(html.match(MARK)[1])
  } catch {
    return {}
  }
}
const online = html => metaOf(html).internet === true
const sealed = html =>
  online(html)
    ? html.replace(MARK, (whole, meta) =>
        whole.replace(meta, () => JSON.stringify({...metaOf(html), internet: undefined}).replace(/</g, '\\u003c'))
      )
    : html

// 이 PC와 내부망의 주소. IPv4를 IPv6로 적은 것(::ffff:127.0.0.1)도 IPv4로 본다. 64:ff9b::은 그 길로만 나가는 망이 있어
// 막지 않는다.
const inner = new net.BlockList()
for (const [at, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['::', 96],
  ['2002::', 16],
  ['fec0::', 10],
  ['fc00::', 7],
  ['fe80::', 10]
])
  inner.addSubnet(at, bits, net.isIPv6(at) ? 'ipv6' : 'ipv4')
const near = at => inner.check(at.split('%')[0], net.isIPv6(at) ? 'ipv6' : 'ipv4')
// net이 이 답으로 바로 잇는다. 살핀 뒤 이름을 다시 풀지 않는다.
const find = (name, options, done) =>
  dns.lookup(name, options, (error, found, family) =>
    done(
      error || ([].concat(found).some(one => near(one.address ?? one)) ? new Error('이 PC나 내부망의 주소') : null),
      found,
      family
    )
  )

// 인터넷을 쓰는 도구 창의 길. 띄울 때마다 새로 내고, 닫거나 그 일의 보호를 켜면 cut으로 끊는다(tool.cjs).
// 앱은 이름 풀이를 통째로 꺼 두었으므로(tool.cjs의 host-resolver-rules) 그것은 그대로 두고, 이 PC 안의 작은 중계가
// 이름을 풀어 이어 준다.
// https와 wss가 쓰는 CONNECT만 받는다. 오가는 것은 암호화된 채라 여기서 보거나 적지 않는다. 이 PC의 다른 프로그램은
// 쓰지 못하게 띄울 때마다 새 암호를 묻는다.
async function road(system) {
  // 학교가 프록시를 쓰면 그 설정을 그대로 따른다. 그때는 프록시가 이름을 푼다.
  if (!/^DIRECT/.test(await system.resolveProxy('https://example.com/')))
    return {system: true, proxy: {mode: 'system'}, login() {}, cut() {}}
  const key = randomUUID()
  const pass = 'Basic ' + Buffer.from(`athena:${key}`).toString('base64')
  const sockets = new Set()
  const server = http.createServer((_, reply) => {
    reply.writeHead(501)
    reply.end()
  })
  server.on('connection', socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  server.on('connect', (request, socket, head) => {
    const [, host, port] = request.url.match(/^\[?(.+?)\]?:(\d+)$/) || []
    socket.on('error', () => {})
    if (request.headers['proxy-authorization'] !== pass)
      return socket.end(
        'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="athena"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'
      )
    if (!host || (net.isIP(host) && near(host))) return socket.destroy()
    const far = net.connect({host, port: Number(port), lookup: find}, () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      far.write(head)
      far.pipe(socket)
      socket.pipe(far)
    })
    far.on('error', () => socket.destroy())
    far.on('close', () => socket.destroy())
    socket.on('close', () => far.destroy())
  })
  await new Promise((resolve, reject) => {
    server.on('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  server.unref()
  const {port} = server.address()
  // 이 PC의 주소도 중계를 지나게 해 거기서 막는다
  return {
    proxy: {proxyRules: `http://127.0.0.1:${port}`, proxyBypassRules: '<-loopback>'},
    login: (event, asked, done) => {
      if (asked.isProxy && asked.port === port) {
        event.preventDefault()
        done('athena', key)
      }
    },
    cut: () => {
      server.close()
      for (const socket of sockets) socket.destroy()
    }
  }
}

// 다른 교사에게 건네는 파일: {안내, "athena": "tool/1", about, body}. 코드의 본문만 담고, 받는 앱이 틀과 가두는 정책을
// 새로 씌운다. 브라우저에서 열리는 html은 다른 주소로 옮겨 가는 것까지 막지 못해, 남이 만든 도구를 주고받는 데 쓰지
// 않는다.
const GIVEN = 'tool/1'
const usesOf = (works, tool) =>
  (tool.id
    ? works
        .get(tool.id)
        .documents.find(d => d.name === tool.name)
        .versions.find(v => v.n === tool.version).uses
    : metaOf(tool.html).uses) || []
// 건넬 것. 받는 쪽과 같은 검사를 거치고, 건넬 수 없으면 까닭을 던진다
async function handed(works, tool) {
  if (usesOf(works, tool).length)
    throw new WorkError(
      '연결한 자료가 있는 도구는 다른 선생님께 건네는 파일로 만들지 못합니다. 자료를 연결하지 않고 쓰는 도구로 따로 만들면 건넬 수 있습니다.'
    )
  if (online(tool.html))
    throw new WorkError(
      '인터넷을 쓰는 도구는 다른 선생님께 건네는 파일로 만들지 못합니다. 인터넷 없이 쓰는 도구로 따로 만들면 건넬 수 있습니다.'
    )
  const {about = ''} = metaOf(tool.html)
  const {body} = await document({do: 'tool', name: tool.name, about, html: tool.html})
  return {
    // 받은 사람이 메모장으로 열어 보면 맨 먼저 보인다
    안내: '아테나에서 여는 화면 도구입니다. 아테나 창에 이 파일을 끌어다 놓으면 바로 열리고, "더 보기"의 "내 도구"에 남습니다.',
    athena: GIVEN,
    about,
    body
  }
}
// 받은 파일이 건네는 도구면 읽고, 아니면 null(보통 자료로 넣는다)
async function take(file) {
  // 본문 400KB가 JSON에서 가장 길게 적혀도 넘지 않을 만큼
  if (!/\.json$/i.test(file) || fs.statSync(file).size > 3_000_000) return null
  let given
  try {
    given = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
  if (typeof given?.athena !== 'string' || !given.athena.startsWith('tool/')) return null
  if (given.athena !== GIVEN) throw new WorkError('새 버전의 아테나에서 만든 도구입니다. 아테나를 업데이트해 주세요.')
  const {about, body} = given
  // 이름은 파일 이름뿐이라, 보내기 전에 파일 이름을 바꾸면 도구의 이름도 바뀐다. "(1)"은 브라우저가 붙인 것이다
  const name =
    path
      .basename(file)
      .replace(/( 도구)?(\s*\(\d+\))?\.json$/i, '')
      .trim()
      .slice(0, 40) || '도구'
  if (typeof about !== 'string' || typeof body !== 'string') throw new WorkError('깨진 도구 파일입니다.')
  const {html} = await document({do: 'tool', name, about, body})
  return {name, key: hashOf(body), html}
}

// 파일로 꺼낼 도구. html(true)는 연결한 자료의 지금 값까지 넣은 것이다. 도구가 브라우저 저장소에 적는 것은 받은 사람의
// 브라우저에서도 그대로 되고, 교사가 적어 둔 것은 넣지 않는다.
async function pack(works, ask) {
  const tool = works.toolSource(
    ask.page === undefined ? {id: ask.id, name: ask.name, version: ask.version} : {page: ask.page}
  )
  const work = tool.id && works.get(tool.id)
  if (!tool.savable)
    throw new WorkError(
      work
        ? '보호를 켠 일에서는 연결한 자료가 있는 도구를 파일로 저장하지 않습니다.'
        : '연결한 자료를 만든 일과 함께 지운 도구라 파일로 저장할 수 없습니다.'
    )
  const doc = work && work.documents.find(d => d.name === tool.name)
  const uses = doc ? doc.versions.find(v => v.n === tool.version).uses || [] : []
  const rows = await Promise.all(
    uses.map((_, k) =>
      works.toolRows(tool.id, tool.name, tool.version, k).catch(error => {
        if (!(error instanceof WorkError)) throw error
        return null
      })
    )
  )
  // AI가 이름을 코드에 바로 적었을 수 있다. 등록한 명단과 이 일에 넣은 표의 이름으로 본다
  const sheets = work
    ? fs.readdirSync(works.folder(work, SOURCES)).filter(name => /\.(xlsx?|cell|csv)$/i.test(name))
    : []
  const unread = []
  // 이름이 없는 표는 읽은 것이다
  const read = await Promise.all(
    sheets.map(name =>
      document({do: 'roster', path: works.folder(work, SOURCES, name)}).catch(error => {
        if (!/^이름을 찾지 못했습니다/.test(error.message)) unread.push(name)
        return {people: []}
      })
    )
  )
  const known = [...new Set([...works.school.roster().lists, ...read].flatMap(list => list.people.map(p => p.name)))]
  const bridge = data => `<script>(() => {
  const data = ${JSON.stringify(data).replace(/</g, '\\u003c')}
  window.athena = Object.freeze({host: Promise.resolve({}), rows: async k => { if (!data[k]) throw new Error('이 파일에는 자료를 넣지 않았습니다.'); return structuredClone(data[k]) }})
})()</script>`
  return {
    name: tool.name,
    handed: () => handed(works, tool),
    uses: uses.map(use => use?.name).filter(Boolean),
    full: rows.every(Boolean),
    names: known.filter(name => tool.html.includes(name)).length,
    unread,
    typed: Object.keys(tool.store).length > 0,
    // 보호를 켠 일이면 앱이 도구의 이름에 실명을 되돌려 넣는다(work/results.cjs의 _collect). 코드에는 넣지 않는다
    named: Boolean(doc?.named) || known.some(name => tool.name.includes(name)),
    // 표식에는 연결한 파일의 이름이 있어 함께 걷는다
    html: include => tool.html.replace(MARK, () => bridge(include ? rows : []))
  }
}

// 브라우저에서 열 파일인지 아테나에서 열 파일인지. 건넬 수 없는 도구면 묻지 않는다. 답은 give이고, 그만두면 null.
async function where({works, dialog, win}, ask) {
  const tool = works.toolSource(ask)
  const able = await handed(works, tool).catch(error => {
    if (!(error instanceof WorkError)) throw error
  })
  if (!tool.savable || !able) return false
  const {response} = await dialog.showMessageBox(win, {
    type: 'question',
    title: '파일로 저장',
    noLink: true,
    message: '어디에서 열 파일로 저장할까요?',
    detail:
      '브라우저: 학생이나 누구나 크롬, 엣지에서 엽니다.\n아테나: 다른 선생님이 받은 파일을 아테나 창에 끌어다 놓으면 그 선생님의 "내 도구"에 들어갑니다.',
    buttons: ['브라우저', '아테나', '그만두기'],
    defaultId: 0,
    cancelId: 2
  })
  return response === 2 ? null : response === 1
}

// "파일로 저장"을 눌렀을 때. give면 다른 교사의 아테나에서 열 파일로 만든다. 학생 자료가 들어가면 저장하기 전에 알린다. 답은 화면에 보일 한 줄이고, 그만두면 null.
async function save({works, dialog, win, folder}, ask) {
  const {give} = ask
  const out = await pack(works, ask)
  const given = give && (await out.handed()) // 건네지 못할 것이면 자리를 묻기 전에 알린다
  const say = more => dialog.showMessageBox(win, {type: 'warning', title: '파일로 저장', noLink: true, ...more})
  if (out.names || out.named) {
    const {response} = await say({
      message: [
        out.names && `도구 안에 학생 이름 ${out.names}개가 적혀 있습니다.`,
        out.named && '파일 이름에 실명이 들어 있습니다.'
      ]
        .filter(Boolean)
        .join(' '),
      detail: [
        '저장한 파일을 받은 사람이 모두 볼 수 있습니다.',
        out.names && '도구 안의 이름을 빼려면 그만두고 "이름을 빼 줘"라고 말해 주세요.',
        out.named && '파일 이름은 저장할 때 바꿀 수 있습니다.'
      ]
        .filter(Boolean)
        .join(' '),
      buttons: ['그만두기', '그대로 저장'],
      defaultId: 0,
      cancelId: 0
    })
    if (response !== 1) return null
  }
  let include = false
  if (out.uses.length) {
    const {response} = await say({
      message: '연결한 자료도 파일에 넣을까요?',
      detail: `${out.uses.join(', ')}\n\n넣으면 파일을 받은 사람이 자료를 모두 볼 수 있습니다. 학생 정보가 있으면 학생에게 나눠 주지 마세요. 빼면 이 자료를 읽는 부분은 나오지 않습니다.`,
      buttons: ['자료를 빼고 저장', ...(out.full ? ['자료를 넣고 저장'] : []), '그만두기'],
      defaultId: 0,
      cancelId: out.full ? 2 : 1
    })
    if (response === (out.full ? 2 : 1)) return null
    include = response === 1
  }
  const {filePath} = await dialog.showSaveDialog(win, {
    title: '파일로 저장',
    defaultPath: path.join(folder, give ? out.name.replace(/\.html$/i, ' 도구.json') : out.name),
    filters: [give ? {name: '아테나 도구', extensions: ['json']} : {name: '웹 페이지', extensions: ['html']}]
  })
  if (!filePath) return null
  if (works.inside(filePath)) throw new WorkError('아테나가 쓰는 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요.')
  const text = give ? JSON.stringify(given, null, 1) : out.html(include)
  try {
    await putSlow(next => fs.promises.writeFile(next, text), filePath)
  } catch (error) {
    console.error(error)
    throw unsaved(error)
  }
  return [
    give
      ? '저장했습니다. 받은 선생님이 아테나 창에 끌어다 놓으면 "내 도구"에 들어갑니다.'
      : '저장했습니다. 크롬이나 엣지에서 엽니다.',
    include && '연결한 자료가 들어 있습니다.',
    out.names && '학생 이름이 들어 있습니다.',
    out.uses.length && !include && '연결한 자료를 읽는 부분은 나오지 않습니다.',
    out.typed && '도구에 적어 둔 기록은 넣지 않았습니다.',
    '등록한 명단과 넣은 표의 이름만 찾아보았습니다. 나눠 주기 전에 열어 확인해 주세요.',
    out.unread.length && `${out.unread.join(', ')} 파일은 읽지 못해 그 안의 이름은 찾아보지 못했습니다.`
  ]
    .filter(Boolean)
    .join(' ')
}

// 인터넷을 쓰는 도구는 처음 띄울 때와 연결한 자료가 바뀌었을 때 경고 창으로 알린다. 막지는 않는다.
async function warn({works, dialog, win, prefs, setPrefs}, tool) {
  const work = tool.id && works.get(tool.id)
  const read = work
    ? (work.documents.find(d => d.name === tool.name).versions.find(v => v.n === tool.version).uses || [])
        .map(use => use?.name)
        .filter(Boolean)
    : []
  const key = ['도구', tool.name, ...read].join('/') // 파일 이름에는 /가 없다
  if (!work || prefs.unwarned || work.warned?.includes(key)) return
  work.warned = [...(work.warned || []), key]
  works.save(work, work.updated)
  const {checkboxChecked} = await dialog.showMessageBox(win, {
    type: 'warning',
    title: '아테나',
    message: read.length ? '인터넷에 연결된 도구가 가리지 않은 자료를 읽습니다.' : '인터넷에 연결된 도구입니다.',
    buttons: ['확인'],
    checkboxLabel: '다시 보지 않기',
    detail: `${read.length ? read.join(', ') : '도구에 적는 것'}\n\n이 도구가 쓰는 바깥 사이트로 나갈 수 있습니다. 학생 정보가 있으면 보호를 켠 일에서 도구를 만드세요.`
  })
  if (checkboxChecked) setPrefs({unwarned: true})
}

module.exports = {online, sealed, road, take, pack, handed, where, save, warn}

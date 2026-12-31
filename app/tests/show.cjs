// 화면을 고칠 때 지어낸 자료와 가짜 AI로 앱을 켠다. AI 로그인도 헤르메스도 필요 없고, 이 PC에서 쓰는 아테나의 자료는
// 건드리지 않는다. 자료는 dist/show에 두고 이어 쓴다: npm run show (처음부터 다시: npm run show -- --fresh)
const {createHash} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const {app} = require('electron')

const root = path.join(__dirname, '../..')
const at = path.join(root, 'dist', 'show')
const day = n => new Date(Date.now() + n * 86_400_000)
const date = n => day(n).toLocaleDateString('sv') // 2026-12-28 꼴
const put = (name, value) => {
  const file = path.join(at, name)
  fs.mkdirSync(path.dirname(file), {recursive: true})
  fs.writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value))
}

function work(id, title, more) {
  const {source, name, ...rest} = more
  const made = day(-1).toISOString()
  const documents = []
  for (const folder of ['자료', '결과']) fs.mkdirSync(path.join(at, 'home/works', id, folder), {recursive: true})
  if (source) {
    const bytes = fs.readFileSync(path.join(__dirname, 'eval', source))
    const file = `${name}/1${path.extname(name)}`
    put(`home/works/${id}/판/${file}`, bytes)
    const hash = createHash('sha256').update(bytes).digest('hex')
    documents.push({name, versions: [{n: 1, file, hash, at: made, note: '에이전트가 만듦'}]})
  }
  put(`home/works/${id}/work.json`, {
    id,
    title,
    session: null,
    ai: 'chatgpt',
    project: '',
    link: 'acp',
    protect: true,
    desk: {files: {}, sources: {}},
    sent: 0,
    state: 'done',
    status: '',
    documents,
    created: made,
    updated: made,
    ...rest,
    messages: rest.messages.map(m => ({at: made, ...m}))
  })
}

function seed() {
  put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n')
  put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}})
  // 다른 프로그램에서 부르는 단축키는 이 PC에서 쓰는 아테나와 겹치므로 끈다
  put('home/설정.json', {share: false, told: true, agreed: ['chatgpt'], close: 'quit', summon: false, quick: false})
  put('home/맡은 일.json', [
    {id: 'show-1', text: '강사비 정산', due: date(-1), done: ''},
    {id: 'show-0', text: '오후 3시까지 교실 칠판 작성하기', due: date(0), done: ''},
    {id: 'show-2', text: '학부모 상담주간 결과 보고', due: date(1), done: ''},
    {id: 'show-3', text: '기자재 대장 정리', due: '', done: ''}
  ])
  put('home/메모.json', [
    {id: 'show-4', text: '과학실 열쇠는 행정실에서 받는다.\n쓰고 나면 사용 대장에 적기', at: day(-2).toISOString()}
  ])
  // 자리를 적어 두지 않으면 이 PC에 깔린 컴시간알리미에서 진짜 교사 이름을 읽는다
  put('home/시간표.json', {folder: at, teacher: ''})
  // 인증키가 없으면 나이스에 묻지 않고 받아 둔 것만 보인다
  put('home/학사일정.json', {
    school: {office: 'X10', code: '0000000', name: '가온중학교', place: '가온시 가온로 1'},
    at: new Date().toISOString(),
    events: [
      {day: date(1), name: '교직원 회의', off: false, grades: [1, 2, 3]},
      {day: date(3), name: '2학년 현장체험학습', off: false, grades: [2]},
      {day: date(9), name: '개교기념일', off: true, grades: [1, 2, 3]}
    ]
  })
  work('main', '메인 대화', {
    messages: [
      {who: 'teacher', text: '올해는 2학년 3반 담임이고 정보부 일을 맡았어.'},
      {who: 'agent', text: '네, 맡으신 일을 기억해 두었습니다. 급한 일부터 말씀해 주세요.'},
      {who: 'teacher', text: '과학의 날 운영 계획 초안도 따로 맡겨 줘.'},
      {who: 'agent', text: '과학의 날 운영 계획 작업을 따로 맡겼습니다.'},
      {
        who: 'work',
        work: '50000001',
        text: '운영 계획을 한글 문서로 만들었습니다. 어느 부분을 어떻게 바꿀지 말씀해 주세요.'
      }
    ]
  })
  work('50000001', '과학의 날 운영 계획', {
    project: '과학의 날',
    source: '2026 과학의 날 운영 계획.hwpx',
    name: '과학의 날 운영 계획.hwpx',
    messages: [
      {who: 'teacher', text: '작년 것을 바탕으로 과학의 날 운영 계획을 만들어 줘.'},
      {
        who: 'agent',
        text: '운영 계획을 한글 문서로 만들었습니다.\n\n- 행사는 골든벨, 물로켓, 사진전으로 두었습니다.\n- **예산**은 모두 920,000원입니다.',
        documents: [{name: '과학의 날 운영 계획.hwpx', version: 1}],
        numbers: [
          {what: '예산 합계', before: '', after: '920,000원', why: '물로켓 재료 620,000 + 골든벨 상품 300,000'}
        ],
        asks: [
          {
            ask: '물로켓은 어디서 쏠까요?',
            why: '장소에 강당과 과학실만 적혀 있습니다.',
            choices: [
              {label: '운동장에서', say: '물로켓은 운동장에서 쏠게.'},
              {label: '강당에서', say: '물로켓은 강당에서 쏠게.'}
            ]
          }
        ]
      }
    ]
  })
  work('50000002', '체험학습 예산표', {
    source: '체험학습 예산표.xlsx',
    name: '체험학습 예산표.xlsx',
    messages: [
      {who: 'teacher', text: '체험학습 예산표를 엑셀로 만들어 줘.'},
      {
        who: 'agent',
        text: '항목마다 단가와 수량을 나눠 적고 합계를 넣었습니다.',
        documents: [{name: '체험학습 예산표.xlsx', version: 1}]
      }
    ]
  })
  // 하던 중에 꺼진 일. 앱이 켜지면서 "끝내지 못한 일"로 바꾼다
  work('50000003', '학급 안내문', {
    state: 'working',
    messages: [{who: 'teacher', text: '다음 주 학급 안내문 초안을 써 줘.'}]
  })
}

if (process.argv.includes('--fresh')) fs.rmSync(at, {recursive: true, force: true, maxRetries: 5})
if (!fs.existsSync(path.join(at, 'home', '설정.json'))) seed()
// 이 PC에서 쓰는 앱과 자리를 모두 나눈다. 붙여 넣은 그림은 임시 폴더에, 개발자 모드의 명령과 Claude Code의 로그인은
// 사용자 폴더에 있다. 앱의 코드가 읽히기 전에 바꾼다
const user = path.join(at, 'user')
const temp = path.join(at, 'temp')
// 다운로드와 문서 폴더는 홈을 바꾸기 전에 있어야 Electron이 찾는다
for (const folder of [temp, ...['Downloads', 'Documents', 'Desktop'].map(name => path.join(user, name))])
  fs.mkdirSync(folder, {recursive: true})
app.setPath('home', user)
app.setPath('temp', temp)
Object.assign(process.env, {
  HOME: user,
  USERPROFILE: user,
  CLAUDE_CONFIG_DIR: path.join(user, '.claude'),
  TMPDIR: temp,
  TEMP: temp,
  TMP: temp,
  ProgramData: at,
  SCHOOL_AGENT_HOME: path.join(at, 'home'),
  SCHOOL_ENGINE_HOME: path.join(at, 'engine'),
  FAKE_COUNT: path.join(at, 'count'),
  SCHOOL_AGENT_HERMES: JSON.stringify(['node', path.join(__dirname, 'fake-acp.cjs')])
})
// hwpx-school을 받아 두지 않아도 켜지게 한다. 가짜 AI는 그 도구를 부르지 않는다
const tools = require('../tools.cjs')
tools.Tools = class extends tools.Tools {
  constructor(made) {
    super({'hwpx-school': {tools: []}, ...made})
  }
}
require('../main.cjs')

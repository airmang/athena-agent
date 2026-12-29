// 일의 코드가 함께 쓰는 이름과 판단
const {randomInt, randomUUID} = require('node:crypto')
const prompts = require('../prompts.cjs')
const {maskable} = require('../intake.cjs')
const {WorkError, hashOf} = require('../document.cjs')

const TIMED = 'timed' // 엔진의 예약이 때가 됐다고 알리는 통로의 이름. 일의 번호와 겹치지 않는다
// 매주 하는 기억 정리. 예약한 일 하나로 넣으므로 교사가 목록에서 보고 고치거나 끄거나 지운다. 합친 글은 옛 기억에 있던
// 말이라 확장의 근거 검사를 지난다.
const TIDY =
  '매주 하는 기억 정리입니다. 저장된 기억을 살펴 겹치는 것은 하나로 합치고, 지난 학년도의 담당처럼 이제 맞지 않는 것과 서로 어긋나는 것은 빼 주세요. 고칠 때는 memory 한 번에 operations로 remove(옛것)와 add(새 글 전체)를 함께 보냅니다. 기억에 없던 내용은 보태지 말고, [학교 규칙]은 건드리지 마세요. 무엇을 합치고 뺐는지 짧게 알려 주고, 정리할 것이 없으면 한 줄로 답해 주세요.'
// 일하는 방법의 안내(prompts.cjs). raw는 보낸 기록(JSON)에 적힌 꼴
const guides = Object.fromEntries(
  ['GUIDE', 'GUIDE_OPEN', 'GUIDE_MAIN', 'GUIDE_MAIN_OPEN'].map(key => [
    key,
    {text: prompts[key], mark: hashOf(prompts[key]), raw: JSON.stringify(prompts[key]).slice(1, -1)}
  ])
)
const guideOf = work =>
  guides[work.id === 'main' ? (work.protect ? 'GUIDE_MAIN' : 'GUIDE_MAIN_OPEN') : work.protect ? 'GUIDE' : 'GUIDE_OPEN']
// 일의 폴더에서 한 일을 차례대로 적어 두는 자리. 보낸 것 폴더에 두면 말할 때마다 가명을 다시 살핀다
const TROD = '일한 과정'
// 말마다 AI에 보낸 그림 그대로. 번호 폴더에 붙은 차례로 두고 "보낸 내용 보기"에서만 연다
const SEEN = '보낸 그림'
// 메인 대화. 다른 일과 같은 모양으로 적는다. 보호를 켜 두면 일을 시키기만 해서 문서가 없고, 끄면 일처럼 직접 한다.
const MAIN = 'main'
// 교사가 넣은 사진과 그림의 원본. 문서 도구(school.py)가 이름표(사진1.jpg)를 보고 넣는다. AI에게는 줄인 그림과 이름표가
// 간다. 글자만 보내기로 한 사진은 두지 않는다.
const PICTURES = '그림'
const GONE = '.지움-'
const UNREAD = '.읽지 못함-' // 지우는 중인 일과 읽지 못해 옮겨 둔 일의 폴더 이름 앞머리
const PERSON = ['학생', '교사', '보호자', '이름'] // 이름표에서 사람 이름의 종류
const dayOf = at => {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const PHOTO = /\.(png|jpe?g|webp|bmp|gif|tiff?)$/i
// 보호를 켠 일에 넣어도 가리지 못한 채 AI에게 가는 자료. 막지 않고 넣을 때 알린다. 값은 경고 창에 적는 까닭(main.cjs의
// CAUTION)이다.
const UNMASKED = [
  // 그림의 원본
  [file => PHOTO.test(file), '사진'],
  // 읽지 못하는 형식
  [file => !maskable(file), '형식']
]
const unmasked = file => UNMASKED.find(([test]) => test(file))?.[1]
const ORIGINAL = '/원본' // desk.sources에서 워드 원본의 사본. 파일 이름에는 쓸 수 없는 글자라 다른 자료와 섞이지 않는다
// 자료가 AI 폴더에 놓이는 이름. PDF와 사진은 글로, hwp는 hwpx로 바꿔 놓는다.
const placedAs = name =>
  PHOTO.test(name)
    ? name + '.md'
    : name
        .replace(/\.(pdf|doc[xm]|dot[xm])$/i, '$&.md')
        .replace(/\.(hwp|xls)$/i, '$&x')
        .replace(/\.(cell|xlsm|xlt[xm])$/i, '.xlsx')
        .replace(/\.(pptm|pps[xm]|pot[xm])$/i, '.pptx')
// 학교 양식과 공통 자료로 넣는 형식. 모든 일에 놓이므로 가릴 수 있는 문서만 받는다
const SHELF = /\.(hwpx?|xlsx|pptx|docx|pdf|txt|md|csv|json)$/i
const RAW = '(읽지 못하는 형식이라 가리지 못하고 원본 그대로 놓은 파일입니다.)'
const localRoster = version => (version?.localRoster ? {localRoster: true} : {})
// 구판은 외부에서 저장한 판에 설명만 남겼다.
const needsReview = version =>
  version.reviewed === false || (version.reviewed == null && version.note === '한글에서 고쳐 저장함')
const SCANNED =
  '> 아래 글에는 그림에서 읽은 글자가 있어 틀리거나 빠진 곳이 있을 수 있다. 여기서 쓴 이름, 날짜, 숫자는 원본과 맞춰 볼 곳으로 교사에게 알린다.\n\n'
const EMPTY_PHOTO = '(사진에서 읽어 낸 글자가 없다. 글자가 있는 사진이면 원본을 확인해야 한다.)'
// 엑셀에서 암호를 걸면 묶음 파일이 아니라 옛 형식의 머리로 저장된다. 기다려도 읽을 수 없으니 까닭을 알린다.
const sealed = data => data.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1'
// 방향을 바꾸는 글자는 '알림.exe'를 '알림exe.hwpx'처럼 보이게 한다
const safe = name =>
  name
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .trim() || '이름 없음'
// 일의 번호. 'efd22403'처럼 영문자 뒤가 다섯 자리 수로 끝나면 학번으로 보고 가려, 메인 대화가 그 번호로 일을 찾지
// 못한다. 그래서 늘 영문자로 끝낸다.
const newId = () => randomUUID().slice(0, 7) + 'abcdef'[randomInt(6)]

// 교사가 하나씩 보고 정해야 내보내는 엑셀. 판의 setuk에 세특 초안이면 true, 채점표면 'grade'를 적는다.
const draftKind = ({setuk, grade}) => (setuk ? true : grade ? 'grade' : false)
// 다시 보낸 파일명은 가리개가 원래 있던 표기로 볼 수 있어, 이전 판에서 이름에 남은 표시도 챙긴다.
const inFilename = (work, doc, version) =>
  work.protect ? (version?.unknown || []).filter(mark => doc.name.includes(mark)) : []

// 헤르메스가 받는 생각의 깊이 가운데 화면에 두는 것. default는 헤르메스에 맡긴다
const EFFORTS = ['default', 'low', 'medium', 'high', 'xhigh']
const hidable = word => {
  const name = String(word).trim()
  if (name.length < 2 || name.length > 40) throw new WorkError('두 글자 이상으로 적어 주세요.')
  return name
}

module.exports = {
  TIMED,
  MAIN,
  GONE,
  UNREAD,
  EFFORTS,
  newId,
  guideOf,
  PICTURES,
  PERSON,
  placedAs,
  PHOTO,
  unmasked,
  SHELF,
  hidable,
  TIDY,
  ORIGINAL,
  SCANNED,
  EMPTY_PHOTO,
  RAW,
  needsReview,
  TROD,
  SEEN,
  guides,
  safe,
  draftKind,
  inFilename,
  sealed,
  localRoster,
  dayOf
}

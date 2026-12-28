// 여러 파일이 함께 바꾸는 화면의 지금. 한 파일만 바꾸는 것은 그 파일에 둔다
import {stored} from './dom.mjs'

// 바뀐 곳 목록을 문서마다 몇 군데까지 폈는지. 하나를 되돌려 새 판이 되어도 편 만큼 다시 편다
export const STEP = 100
export const ui = {
  // planNew: 지금 쓰는 말의 계획 먼저. 고른 적이 없으면 그 일이 하던 대로다. letters: 글자만 보내기로 한 사진, carry: 덜
  // 가려져 멈춘 말을 다시 적을 때 함께 가는 그 말의 사진
  hides: [],
  frees: [],
  ignored: [],
  skipNew: [],
  foldersNew: [],
  withoutNew: [], // 새 일에서 뺀 프로젝트 폴더들
  planNew: undefined,
  letters: [],
  carry: [],
  // 이 글을 쓰며 @로 고른 것(pick.mjs). 지웠다 되살릴 수 있어 쓰는 동안은 버리지 않고, 글에 남은 것만 쓴다(picksIn)
  called: [],
  // 보호를 끈 새 일에서 고른 명령 허락 방식. 그 자리를 떠나거나 보내면 비워 다른 새 일로 번지지 않게 한다
  permitNew: '',
  // 지금 쓰는 글의 자리. 일의 id이고, 새 일은 null, 보호를 끄고 여는 새 일은 'bare'다. 보호를 켜고 쓰던 글이 따라가지
  // 않게 나눈다
  place: null,
  switching: false,
  checking: false,
  pages: [],
  gots: [], // 다른 선생님에게서 파일로 받은 도구
  naming2: false,
  paged: null, // 내 페이지(pages.mjs의 drawPages). paged: 가운데에 띄운 도구·견본 페이지
  works: [], // 화면에 보일 일. base.mjs의 seeWorks가 every에서 고른다
  every: [],
  current: null,
  doc: null,
  version: null,
  files: [],
  spot: null,
  redo: null,
  aside: '',
  emptied: false,
  shown: '',
  loading: 0,
  moved: false, // 대화를 고른 적이 있는지. 켜지는 동안 교사가 먼저 고른 자리를 첫 화면으로 되돌리지 않는다
  pastAll: false, // 오늘 화면의 작년 이맘때를 모두 폈는지
  // 메인 대화 위에 보이는 것: 'today' 오늘 화면, 'pad' 교무수첩, 'remote' 에이전트(개발자 모드), 없으면 ''
  board: '',
  far: '', // 연결한 원격 에이전트(서버와 이름). 일의 remote.at과 견준다
  desk: null,
  loaded: 0, // desk: 오늘 화면에 쓸 자료와 받은 때(loaded)
  // newAgent: 지금 여는 새 일을 맡을 에이전트의 자리. newProject처럼 쓰던 글과 한 묶음으로 옮긴다
  newAgent: '',
  agents: [],
  directions: {},
  newProject: '',
  side: null, // 왼쪽 자리에 연 것. null이면 기본(문서가 없을 때 목록), ''이면 접음. 'history'가 목록이다
  lastWork: stored('lastWork', null),
  drawnWork: undefined, // 대화 칸을 마지막으로 그린 일
  // follow: 새 말을 따라가는지, low: 지금 맨 아래에 붙어 있는지(base.mjs)
  follow: true,
  low: true,
  awaited: '', // 맞춰 둔 물음이나 허락. 답해서 사라지면 다음 것이나 이어지는 글로 다시 간다
  // ais: 고를 수 있는 AI, joinee: 지금 연결하는 AI, keeping: 끊긴 일만 잇고 AI는 바꾸지 않는지
  ais: [],
  joining: '',
  joins: 0,
  joinee: 'chatgpt',
  keeping: false,
  // agreed: 자료를 보내도 된다고 동의한 AI, consenting: 동의를 기다리는 것(보낼 곳과 동의하면 할 일)
  agreed: [],
  consenting: null,
  // others: 헤르메스가 연결할 수 있다고 한 나머지 AI(묻는 중이면 null), tuning: 연결해 둔 AI의 모델만 바꾸는 중인지
  others: null,
  tuning: false,
  restored: false, // restored: 지난번 글을 되살렸는지. 그 전에는 적어 둔 것을 덮지 않는다

  drawn: '', // 조금 전까지 하던 일. 아바타가 끝난 순간을 안다
  looks: null,
  crew: [],
  posed: '',
  // 대화 옆에 교사가 연 것(브라우저, 파일, 터미널). 닫을 때까지 어느 대화에서든 옆에 남고, 문서가 있는 일로 가면 문서부터
  // 보인다.
  kit: '',
  // setuk: 열려 있는 세특 초안이나 채점표(rubric이 있다)의 내용. 세특이면 학생마다 볼 곳을 보이고 확인을 받는다. 누르면
  // 그 학생의 줄로 간다.
  setuk: null,
  goal: null,
  known: null,
  learning: null, // learning: 지금 기다리는 조회. 그사이 메뉴에서 무언가를 정했으면 그 답은 쓰지 않는다
  effort: 'default',
  // 선생님을 기다리는 것: 시작을 기다리는 계획, 정할 것, 저장하거나 바꿀지 묻는 것, 끝내지 못한 일. 여러 일에 흩어진 것을
  // 한곳에 모은다.
  // 끝내지 못한 일의 옛 물음은 세지 않는다. 답하던 중에 끊긴 것일 수 있어 그 일을 열어 다시 하게 한다. 한도에 닿은
  // 일(left)은 답을 다 받았으므로 센다. draw가 한 번 세어 둔다.
  held: [],
  growing: 0,
  stale: false,
  rostered: '',
  opened_: '', // 미리보기에 펴고 있는 문서
  spread: {at: '', n: STEP},
  // versus: 앞 판과 나란히 보는지, lead: 지금 손으로 굴리는 쪽, pair: 지금 편 문서에서 견줄 것, went: 목록에서 마지막에
  // 누른 바뀐 곳
  versus: false,
  lead: null,
  pair: null,
  went: null,
  // 프로젝트마다 고른 사본 폴더와 일할 폴더
  places: {},
  bases: {},
  // 한글, 엑셀, 발표 자료가 아닌 파일은 짚어 고치지 않고 미리보기(peek.mjs)로만 보인다.
  peeked: null,
  tip: undefined,
  prompted: stored('rosterTip', false),
  wanted: '', // 마지막에 고른 화면. 늦게 온 답이 다른 화면을 열지 않게 한다
  from: null, // 기다리는 것이나 개인정보 보호를 연 단추
  picked_: 'athena', // 고른 에이전트의 자리. ''이면 새로 두는 중이다
  reading: '',
  picked: '',
  testing: false, // 베타 판일 때만 사용 기록 칸을 보인다
  linking: '',
  ready: false,
  noted: null
}

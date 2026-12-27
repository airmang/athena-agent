// 대화에 적힌 말을 다루는 함수. 일의 폴더나 엔진은 모른다
const {nameOf} = require('../skills.mjs')
const {now} = require('../document.cjs')

// 교사가 적은 가릴 말과 그대로 둘 말
const words = (list, material = false) => [
  ...new Set(
    list
      .map(word => String(word).trim())
      .filter(word => word.length && (material || (word.length >= 2 && word.length <= 40)))
  )
]
// 교사가 했지만 보내기 전에 멈춘 말. 교사는 보내지 않은 줄 알고 있으므로 지난 대화로 딸려 보내지 않는다.
const halted = m => (m.view !== undefined || m.plain) && !m.sent
// 제목은 가리기 전에 줄인다. 낱말과 [가명]은 통째로 남기고, 띄어 쓴 번호도 중간에서 끊지 않는다.
function cut(text, max = Infinity) {
  if (text.length <= max) return text
  let end = 0
  for (const gap of text.matchAll(/\s+/g)) {
    if (gap.index > max) break
    if (/[\d.()+-]/.test(text[gap.index - 1]) && /[\d.()+-]/.test(text[gap.index + gap[0].length])) continue
    end = gap.index
  }
  return text.slice(0, end) || '…'
}
// 예전 자동 분류에는 제목의 출처 표시가 없다. 직접 지정한 프로젝트에는 임시 제목이 남아 있을 수 있다.
// aimed: 메인 대화가 프로젝트를 골라 시켰고 첫 답이 아직 제목을 짓지 않았다
const confirmedTitle = work =>
  work.named || work.classifiedTitle || (!work.projectChosen && !work.aimed && work.project) ? work.title : ''
// 이름을 정하기 전의 임시 제목. @로 고른 것은 이름만 보인다.
const firstTitle = text => cut(text.replace(/(?<!\S)@/g, ''), 30)
// @로 고른 것 가운데 이번에 넣은 자료는 일에 놓인 이름(as)으로 적어 둔다.
const settled = (called, files, taken) =>
  called.length
    ? {called: called.map(({file, ...c}) => (files.includes(file) ? {...c, as: taken[files.indexOf(file)]} : c))}
    : {}
// 가리개에는 줄마다 전문을 주고, 돌려받은 글에만 길이 제한을 적용한다.
// 누가 한 말인지는 가린 뒤에 붙인다. "교사: 정리해"로 주면 가리개가 "정리해"를 교사 이름으로 읽는다.
// 일의 번호(id)는 앱이 지은 것이라 가리개에 주지 않고 뒤에 붙인다. 숫자가 이어지면 학번으로 보고 바꾸어 AI가 그 일을
// 가리킬 수 없게 된다.
function reading(label, rows) {
  const texts = Object.fromEntries(rows.map(({text}, i) => [label + i, text]))
  const join = masked =>
    rows
      .map(({id, who, max, fit}, i) =>
        fit ? fit(masked[label + i]) : (id ? `${id} | ` : '') + (who ? who + ': ' : '') + cut(masked[label + i], max)
      )
      .join('\n')
  return {texts, join}
}
// 도구 이름을 교사가 읽을 상태 글로 바꾼다. 모르는 도구는 이름을 꾸며 내지 않는다.
function status(title) {
  // 도구 이름 뒤에 무엇을 다루는지가 붙어 온다. 문서 이름이 있으면 함께 보여 준다.
  const [name, ...rest] = title.split(': ')
  const doc = rest
    .join(': ')
    .match(/([^\\/":*?<>|]+\.(?:hwpx?|xlsx|pptx|docx|pdf|csv|txt|md))(?![\p{L}\d])/iu)?.[1]
    .trim()
  const what = doing(name.trim())
  // 스킬은 무엇을 맡고 있는지를 가장 먼저 말해 준다. 이름 뒤나 괄호 안에 스킬의 id가 온다.
  const skill =
    /^skill/.test(name) &&
    title
      .match(/[a-z][a-z-]+/g)
      ?.map(nameOf)
      .find(Boolean)
  return skill ? `${skill} 스킬을 보는 중` : doc && /문서|자료|엑셀|발표|표를/.test(what) ? `${doc}: ${what}` : what
}
// 위에서부터 처음 맞는 것을 쓴다. 앞은 하는 일이 정해진 도구, 뒤는 한글 문서 도구 113개처럼 이름이 동사로 시작하는
// 도구다.
const DOING = [
  // 앱이 붙인 도구는 앞이름을 떼고 견주므로 여기 걸리는 것은 교사가 연결한 것이다
  [/^mcp__/, '연결한 서비스를 쓰는 중'],
  [/^memory|skill_manage/, '배운 것을 적어 두는 중'],
  [/^skill/, '알맞은 스킬을 찾는 중'],
  [/^tool_(search|describe|call)/, '쓸 도구를 고르는 중'],
  [/^todo/, '할 일을 정리하는 중'],
  [/^delegate/, '일을 나눠 맡기는 중'],
  [/^clarify/, '선생님의 답을 기다리는 중'],
  [/^web|^extract$/, '웹에서 찾는 중'],
  [/^(terminal|process)/, '명령을 실행하는 중'],
  [/^(read|search)$/, '파일을 살펴보는 중'],
  [/^(write|patch)/, '파일을 고치는 중'],
  [/^(vision|analyze image)/, '그림을 보는 중'],
  [/^image_generate/, '그림을 그리는 중'],
  [/^text_to_speech/, '글을 소리로 바꾸는 중'],
  [/^browser/, '브라우저로 웹을 보는 중'],
  [/^retold/, '줄어든 대화에 앞서 하신 말을 다시 전함'],
  [/^learnt$/, '기억해 둔 것을 함께 전함'],
  [/^works_list/, '맡긴 일을 살펴보는 중'],
  [/^works_past/, '지난 일을 살펴보는 중'],
  [/^work_tell/, '일을 시키는 중'],
  [/^work_stop/, '일을 멈추는 중'],
  [/^duties_read/, '적어 둔 할 일을 보는 중'],
  [/^app_read/, '앱에 있는 것을 보는 중'],
  [/^app_change/, '앱에 있는 것을 바꾸는 중'],
  [/^timetable/, '시간표를 보는 중'],
  [/^school_calendar/, '학사일정을 보는 중'],
  [/^(code|script)_run/, '코드를 돌리는 중'],
  [/^setuk_check/, '세특을 검사하는 중'],
  [/^grade_check/, '채점표를 점검하는 중'],
  [/^score_read/, '정하신 점수를 읽는 중'],
  [/^score_ask/, '말씀하신 점수를 올리는 중'],
  [/^tool_build/, '화면 도구를 만드는 중'],
  [/^text_write/, '글을 적는 중'],
  [/^work_files/, '받은 자료를 살펴보는 중'],
  [/^file_read/, '자료를 읽는 중'],
  [/^sheet_read/, '표를 읽는 중'],
  [/^sheet_(sort|split_id)/, '표를 정리하는 중'],
  [/^sheet_/, '엑셀을 만드는 중'],
  [/^slides_read/, '발표 자료를 읽는 중'],
  [/^slides_/, '발표 자료를 만드는 중'],
  [/^(exam_kit|form_(register|mark|file|check_mapping|path))/, '학교 양식을 등록하는 중'],
  [/check|verify|validate|inspect|diff|compare|scan|analyze/, '문서를 검사하는 중'],
  [
    /^(get|find|list|read|query|describe|extract|dump|parse)_|spots|hwpx_(tables|pages)|_to_|extract_json/,
    '문서를 읽는 중'
  ],
  [/(^|_)(create|build|compose|draft|copy|fill|renew|report|replay|mail)(_|$)/, '문서를 만드는 중'],
  [
    /^(add|apply|set|insert|delete|remove|replace|search_and|batch|byte|format|merge|split|place|register|repair|run_edit|table|hwpx|form)_/,
    '문서를 다듬는 중'
  ]
]
function doing(name) {
  // 앱이 붙인 도구의 앞이름
  const bare = name.replace(
    /^mcp__[a-z]+_(hwpx_school|school_office|hwpx_tools|school_main|browser)_(?:[0-9a-f]{8}__)?/,
    ''
  )
  return DOING.find(([has]) => has.test(bare))?.[1] || '일하는 중'
}
// 자르면 이름이나 번호가 잘려 다시 보낼 때 못 가린다
const brief = value => (['string', 'number'].includes(typeof value) ? String(value).trim() : '')
const numbers = list =>
  (Array.isArray(list) ? list : [])
    .filter(n => n && brief(n.무엇) && brief(n.후))
    .slice(0, 8)
    .map(n => ({what: brief(n.무엇), before: brief(n.전), after: brief(n.후), why: brief(n.까닭)}))
// 답 끝의 정리 블록을 떼어 낸다. 모양이 틀리면 버리고 글만 쓴다.
function summary(answer) {
  const text = answer.replace(/\r\n/g, '\n')
  // 여는 줄에 이어 쓰거나 닫는 줄이 없어도 받는다. 닫지 않았으면 분류 줄, 빈 줄, 글 끝 앞의 }까지다. 뒤에 이어 쓴 답은
  // 남긴다.
  const block =
    /\n?^[ \t]*```[ \t]*정리[ \t]*(?:\n|(?=\{))([^]*?)(?:\s*```[ \t]*$|(?<=\})(?=\s*\n\[[^\]\n]+\][^\n]*\||[ \t]*\n[ \t]*\n|\s*$(?![^])))/gm
  let plan = {}
  try {
    plan = JSON.parse([...text.matchAll(block)].at(-1)?.[1] || '{}') || {}
  } catch (error) {
    console.error(error)
  }
  const asks = (Array.isArray(plan['정할 것']) ? plan['정할 것'] : [])
    .filter(a => a && brief(a.물음))
    .slice(0, 3)
    .map(a => ({
      ask: brief(a.물음),
      why: brief(a.까닭),
      choices: (Array.isArray(a.고르기) ? a.고르기 : [])
        .map(brief)
        .filter(Boolean)
        .slice(0, 3)
        .map(label => ({label, say: `${brief(a.물음)} → ${label}`}))
    }))
  const next = (Array.isArray(plan.다음) ? plan.다음 : []).map(brief).filter(Boolean).slice(0, 2)
  const missed = (Array.isArray(plan['못 맞춘 문서']) ? plan['못 맞춘 문서'] : []).map(brief).filter(Boolean)
  return {
    text: text.replace(block, '').trim(),
    numbers: numbers(plan.숫자),
    asks,
    ...(next.length && {next}),
    ...(missed.length && {missed})
  }
}
// 다른 일에서 읽는 대화에 적을 말한 쪽
const whose = m =>
  m.passed || m.auto ? '앱' : m.via ? '메인 대화에서 전한 말' : {teacher: '교사', agent: '에이전트'}[m.who] || '앱'
const joins = m =>
  (m.added || []).map(
    (text, k) =>
      `(${m.addedVia?.[k] === 'ask' ? '물음에 한 답' : m.addedVia?.[k] ? '메인 대화에서 전한 말' : '일하는 중에 덧붙인 말'}) ${text}`
  )
// 일하는 중에 덧붙인 말과 물음에 한 답(via는 'ask'). 셋은 늘 같은 차례다. 교사가 말을 보탰으면 앱이 스스로 이어 간
// 횟수(round)도 다시 센다
const join = (m, text, via = false) =>
  Object.assign(m, {
    added: [...(m.added || []), text],
    addedAt: [...(m.addedAt || []), now()],
    addedVia: [...(m.addedVia || []), via],
    ...(via !== true && m.round && {round: 0})
  })
const leftover = unknown =>
  unknown.length
    ? `\n\n가린 말을 되돌리지 못한 표시가 답이나 문서에 남아 있습니다: ${unknown.join(', ')}. 문서에 있으면 그 자리에 맞는 이름이나 값을 직접 적어 주세요.`
    : ''
const NOTES =
  /\n\n(?:학생 정보(?:가 들어 있어|로 보이는 말이 있어) (?:기억에서 뺀|기억이나 스킬에서 (?:빼거나 꺼 둔|뺀)) 것이 있습니다\.|(?:가리기로 한 말이 들어 있어|이름이나 연락처로 보이는 말이 있어) 꺼 둔 것이 있습니다: [^\n]*|(?:원래 값을 찾지 못한|가린 말을 되돌리지 못한) 표시가 답이나 문서에 남아 있습니다: [^\n]*\. (?:확인해 주세요|문서에 있으면 그 자리에 맞는 이름이나 값을 직접 적어 주세요)\.)(?=\n|$)/g
const answered = m => (m.who === 'teacher' ? m.text : m.text?.replace(NOTES, ''))
const spoken = m =>
  [...(m.fail ? [m.fail.head] : []), answered(m), ...joins(m), ...(m.asks || []).map(a => `(정할 것) ${a.ask}`)].join(
    '\n'
  )
// 짚은 자리 모두. 여러 곳을 짚으면 둘째부터 more에 온다
const picks = spot => [spot, ...(Array.isArray(spot.more) ? spot.more : [])]
// 마지막 말이 계획만 세우라는 말인지. 다음 말을 보낼 때까지 바꾸는 도구가 막혀 있다
const planOnly = work => Boolean(work.messages?.findLast(m => m.who === 'teacher')?.plan)
const untaken = names =>
  names.size
    ? `\n\n쓰다 말았거나 읽을 수 없어 보여 드리지 못한 결과 파일이 있습니다: ${[...names].join(', ')}. 필요하면 다시 만들어 달라고 해 주세요.`
    : ''
const GO_ON = '이어서 해 줘.' // 도중에 끊긴 일을 앱이 잇게 하는 말
// 고쳐서 다시 보낼 수 있는 말
const redone = (m, at) => m.who === 'teacher' && !m.via && !m.spot && !m.passed && m.at === at
// 시킨 말. 끊긴 일을 앱이 이어서 시킨 말과, 맡긴 것이 끝나 앱이 스스로 이은 차례는 뺀다
const asked = m => m.who === 'teacher' && !m.passed && !m.auto && m.text !== GO_ON
// 교사 없이 하는 일(예약한 일). 앞 회차에 이어 한 말도 그렇다
const alone = work => Boolean(work.messages?.findLast(asked)?.timed)
// 바로 전하려는 말이 하는 일에 끼어들 수 있는지. 못 하면 까닭(why)을 적어 일이 끝나기를 기다린다.
const prompted = ({spot, files, hide, free, ignored, called, view, plan}, work) =>
  files?.length
    ? {why: '자료가 들어 있어'}
    : spot
      ? {why: '선택한 곳이 있어'}
      : called?.length
        ? {why: '@로 고른 것이 있어'}
        : hide?.length || free?.length || ignored?.length || view !== undefined
          ? {why: '가릴 말을 따로 고르셔서'}
          : Boolean(plan) !== planOnly(work)
            ? {why: '진행 방식이 달라'}
            : {soon: true}
// 일이 끝난 뒤에 전할 말로 되돌린다
const calm = item => {
  if (!item.soon && !item.why) return item
  const {soon, why, ...rest} = item
  return rest
}

module.exports = {
  calm,
  status,
  summary,
  leftover,
  untaken,
  confirmedTitle,
  firstTitle,
  settled,
  picks,
  planOnly,
  redone,
  prompted,
  GO_ON,
  asked,
  halted,
  cut,
  joins,
  alone,
  spoken,
  join,
  words,
  whose,
  answered,
  reading,
  numbers
}

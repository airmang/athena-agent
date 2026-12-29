// 새 버전이 나왔는지 알아본다. 공개 저장소의 릴리스는 스토어에 공개된 뒤에 내므로 가장 새 릴리스의 번호를 앱의 버전과
// 견준다. 받고 까는 것은 스토어가 한다. 스토어에 바로 묻는 함수(StoreContext)는 앱이 띄운 파워셸에서 답하지 않는다.
const LATEST = 'https://github.com/airmang/athena-agent/releases/latest'
const STORE = 'ms-windows-store://pdp/?ProductId=9NH101VXHQK1'
const EVERY = 3 * 3600_000

// 이 주소는 가장 새 릴리스(…/tag/v0.3.7)로 돌려보낸다. 돌려보내는 곳만 읽는다
async function latest() {
  const answer = await fetch(LATEST, {method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(15_000)})
  const tag = /\/tag\/v(\d+\.\d+\.\d+)$/.exec(answer.headers.get('location'))
  if (!tag) throw new Error('가장 새 버전을 읽지 못했습니다.')
  return tag[1]
}
const newer = (a, b) => a.localeCompare(b, 'en', {numeric: true}) > 0

// look(now): 새 버전이 나왔는지. 세 시간 안에 물었으면 그 답을 쓰고, now면 다시 묻는다
function updates(version, {ask = latest, clock = Date.now} = {}) {
  let kept = null // {at, fresh}
  return async now => {
    if (now || !kept || clock() - kept.at >= EVERY) kept = {at: clock(), fresh: newer(await ask(), version())}
    return kept.fresh
  }
}
module.exports = {updates, latest, STORE}

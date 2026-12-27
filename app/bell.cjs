// 할 일의 알림. 교사가 직접 정한 시각에만 띄우고 AI는 부르지 않는다. 교실 화면을 학생과 함께 볼 수 있어, 이름이 들 수
// 있는 할 일은 적지 않는다. 꺼져 있던 동안의 것은 켤 때 하나로 모은다.
const EVERY = 20_000

module.exports = {
  start({works, show}) {
    const {Notification} = require('electron')
    let since = null // 앞서 본 때. 컴퓨터를 재웠다 깨면 오래전이다
    const look = () => {
      if (works.moving) return
      const at = Date.now()
      let some = []
      try {
        some = works.school.ringing()
      } catch (error) {
        console.error(error)
      }
      const missed = some.filter(d => new Date(`${d.due}T${d.alarm}`) < at - 5 * 60_000).length
      const away = !since || at - since > 5 * 60_000
      since = at
      if (!some.length) return
      const note = new Notification({
        title: some.length > 1 ? `할 일 알림 ${some.length}개` : '할 일 알림',
        body: `${missed && away ? '아테나가 꺼져 있던 동안 지난 알림이 있습니다. ' : ''}누르면 할 일이 열립니다.`
      })
      note.on('click', show)
      note.show()
    }
    look()
    setInterval(look, EVERY).unref?.()
  }
}

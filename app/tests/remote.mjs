// 개발자 모드 시험. 진짜 헤르메스 게이트웨이와 가짜 AI가 있어야 해서 독립 실행한다:
// AIR_URL=http://127.0.0.1:9119 AIR_USER=… AIR_PASS=… AIR_PROFILE=… node app/tests/remote.mjs (SHOTS에 폴더를 주면 그림을 남긴다)
// 메인 대화는 먼저 remote-seed.py로 심는다. 가짜 AI는 말에 든 이 PC(교무수첩 읽기), 명령, 물어, 길게, 파일 줘, 생각, 할일을 알아듣고 그 일을 흉내 낸다. 모델은 fake와 fake-2 둘을 준다.
// "표를 만들어"와 "표를 고쳐"에는 같은 이름의 다른 엑셀을 MEDIA:로 주고, "자료를 이 폴더에"에는 받은 자료를 알려 준 폴더에 베끼고, "세특을 써"에는 setuk 스킬을 읽고 sheet_build로 두 학생의 초안을 만든다
// AIR_PROJECT에 대화가 든 헤르메스 프로젝트의 이름을 주면 묶어 보이는 것도 본다
import {_electron as electron} from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import {fileURLToPath} from 'node:url'

const {AIR_USER, AIR_PASS, AIR_PROFILE, AIR_PROJECT, SHOTS} = process.env
// 서버 앞에 두는 끊을 수 있는 줄. mute: 앱이 보낸 것을 서버에 전하지 않는다
const far = new URL(process.env.AIR_URL)
const lines = new Set()
let down = false
let mute = false
const wire = net.createServer(near => {
  if (down) return near.destroy()
  const to = net.connect(far.port, far.hostname)
  lines.add(near)
  near.on('data', data => mute || to.write(data)).on('error', () => {})
  to.on('data', data => near.write(data)).on('error', () => {})
  near.on('close', () => lines.delete(near) && to.destroy())
  to.on('close', () => near.destroy())
})
await new Promise(resolve => wire.listen(0, '127.0.0.1', resolve))
const AIR_URL = `http://127.0.0.1:${wire.address().port}`
const cut = () => {
  down = true
  for (const line of lines) line.destroy()
}
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-'))
const put = (name, value) => {
  fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true})
  fs.writeFileSync(path.join(home, name), typeof value === 'string' ? value : JSON.stringify(value))
}
put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n')
put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}})
put('home/설정.json', {share: false, told: true})
const door = path.join(home, '.athena', 'athena')
const app = await electron.launch({
  colorScheme: null,
  args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'app/main.cjs'],
  env: {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    SCHOOL_AGENT_HOME: path.join(home, 'home'),
    SCHOOL_ENGINE_HOME: path.join(home, 'engine'),
    SCHOOL_AGENT_HERMES: JSON.stringify([process.execPath, fileURLToPath(new URL('fake-acp.cjs', import.meta.url))])
  }
})
const failed = []
const check = async (name, fn) => {
  try {
    await fn()
    console.log(`통과: ${name}`)
  } catch (e) {
    failed.push(name)
    console.log(`떨어짐: ${name} -> ${e.message.split('\n').slice(0, 8).join(' ')}`)
    if (SHOTS) await page.screenshot({path: path.join(SHOTS, `실패-${failed.length}.png`)})
  }
}
const page = await app.firstWindow()
const shot = async name => SHOTS && page.screenshot({path: path.join(SHOTS, `${name}.png`)})
try {
  page.setDefaultTimeout(8000)
  await app.evaluate(({BrowserWindow}) => {
    const w = BrowserWindow.getAllWindows()[0]
    w.unmaximize()
    w.setContentSize(1366, 768)
  })
  await page.waitForFunction(() => !document.querySelector('#board').hidden)
  const command = (name, args) =>
    page.evaluate(
      ([n, a]) =>
        agent.do(n, a).then(
          () => '',
          e => e.message
        ),
      [name, args]
    )
  await check('꺼져 있으면 메뉴도 설정도 통로도 없다', async () => {
    assert.equal(await page.locator('#remotes').isVisible(), false)
    await page.fill('#find', '게이트웨이')
    await page.waitForTimeout(300)
    assert.doesNotMatch(await page.locator('#works').innerText(), /연결 방식/)
    await page.fill('#find', '')
    await page.click('#prefs')
    assert.equal(await page.locator('[data-pane=dev]').isVisible(), false)
    assert.equal(fs.existsSync(door), false)
    for (const name of ['air', 'airList', 'airSend', 'devLook', 'devJoin'])
      assert.match(await command(name, {url: AIR_URL}), /꺼져/)
  })
  await check('버전을 일곱 번 누르면 켜진다', async () => {
    await page.click('[data-pane~=about]')
    await page.click('#version', {clickCount: 1})
    for (let n = 0; n < 6; n++) await page.click('#version')
    await page.waitForSelector('#dev .ways')
    assert.equal(await page.locator('#dev').isVisible(), true)
    assert.equal(fs.existsSync(door), true)
    assert.equal(await page.locator('[name=devway]:disabled').count(), 2)
  })
  await check('인터넷의 http 주소는 받지 않는다', async () => {
    await page.click('[name=devway][value=remote]')
    assert.match(await command('devLook', {url: 'http://example.com'}), /https만/)
  })
  await check('서버의 로그인 화면으로 연결한다', async () => {
    await page.fill('#devurl', AIR_URL)
    await shot('1-연결-방식')
    const [sign] = await Promise.all([app.waitForEvent('window'), page.click('#dev form .row button')])
    await sign.waitForLoadState()
    if (SHOTS) await sign.screenshot({path: path.join(SHOTS, '2-로그인.png')})
    await sign.fill('input[name=username]', AIR_USER)
    await sign.fill('input[type=password]', AIR_PASS)
    await sign.press('input[type=password]', 'Enter')
    await page.waitForFunction(() => /연결되었습니다/.test(document.querySelector('#dev .now').textContent))
    // 처음에는 서버의 기본 에이전트다. 에이전트가 여럿이면 그 자리에서 바로 고른다
    if (AIR_PROFILE) {
      await page.selectOption('#devwho', AIR_PROFILE)
      await page.waitForFunction(name => agent.do('dev').then(d => d.profile === name && d.state === 'on'), AIR_PROFILE)
    }
  })
  const last = text =>
    page.waitForFunction(
      t => document.querySelector('#airtalk').textContent.includes(t) && document.querySelector('#airstop').hidden,
      text
    )
  const say = async text => {
    await page.fill('#airsay', text)
    await page.press('#airsay', 'Enter')
  }
  const bottom = () =>
    page.evaluate(() => {
      const box = document.querySelector('#airtalk')
      return box.scrollHeight - box.scrollTop - box.clientHeight < 5
    })
  await check('처음 열면 숨겨진 메인 대화가 뜨고, 정리된 앞 대화와 파일과 도구의 답이 빠지지 않는다', async () => {
    await page.click('#settings .back')
    await page.click('#remotes')
    await page.waitForFunction(() => document.querySelector('#remote h1').textContent === '메인 대화')
    assert.equal(await page.locator('#airlist > .main[aria-current=true]').innerText(), '메인 대화')
    const talk = page.locator('#airtalk')
    // 그림은 보이고, 다른 파일은 받는 단추가 있다
    await page.waitForFunction(() => document.querySelector('#airtalk .given img')?.naturalWidth === 600)
    assert.deepEqual(await talk.locator('.given button').allInnerTexts(), [
      ...['회의 그림 1.png 보기', '받기'],
      ...['학년 회의 자료(안).hwpx 보기', '받기', '문서 칸에 넣기'],
      ...['안건.md 보기', '받기']
    ])
    assert.doesNotMatch(await talk.innerText(), /MEDIA:|CONTEXT SUMMARY|PRIOR CONTEXT|속기록/)
    assert.match(await talk.innerText(), /싸여 있던 답입니다/)
    assert.ok(await bottom())
    await shot('8-메인-대화')
    // 도구가 돌려준 것, 생각, 긴 알림은 접혀 있다
    const steps = talk.locator('details', {hasText: '한 일 2가지'}).first()
    await steps.locator('summary').first().click()
    await steps.locator('li', {hasText: '명령'}).locator('summary').click()
    assert.match(await steps.locator('li', {hasText: '명령'}).innerText(), /회의록\.hwpx/)
    const thought = talk.locator('details', {hasText: /^생각/}).first()
    await thought.locator('summary').click()
    assert.match(await thought.innerText(), /폴더 이름을 먼저/)
    assert.match(await steps.innerText(), /그림 보기/) // 껍데기(tool_call) 속의 도구
    await talk.locator('.note summary').first().click()
    assert.match(await talk.locator('.note pre').first().innerText(), /79번째 줄/)
    assert.match(await talk.locator('.note').last().textContent(), /429 rate limited/)
    await shot('9-펼친-것')
    while (await talk.locator('button.link').count()) {
      const n = await talk.locator('.me').count()
      await talk.locator('button.link').click()
      await page.waitForFunction(k => document.querySelectorAll('#airtalk .me').length > k, n)
    }
    const mine = await talk.locator('.me').allInnerTexts()
    assert.equal(mine.filter(t => t.startsWith('정리된 앞 말')).length, 60)
    assert.equal(new Set(mine).size, mine.length)
    // 준 파일을 아테나의 미리보기로 본다
    await talk.getByRole('button', {name: '안건.md 보기'}).click()
    await page.frameLocator('#given iframe').getByText('체험학습 날짜 정하기').waitFor()
    await shot('11-미리보기')
    await page.click('#given header button')
    assert.equal(await talk.locator('.paste button').count(), 1)
    // 준 파일을 이 PC에 받는다
    const to = path.join(home, '받은 것.hwpx')
    await app.evaluate(({dialog}, filePath) => (dialog.showSaveDialog = async () => ({filePath})), to)
    await talk.getByRole('button', {name: '학년 회의 자료(안).hwpx 받기'}).click()
    await page.waitForFunction(() => /받았습니다/.test(document.body.textContent))
    assert.equal(fs.readFileSync(to, 'utf8'), 'hwpx\n')
  })
  await check('메인 대화를 이어서 하고, 그 말이 기록에 남는다', async () => {
    await say('파일 줘 메인에서')
    await last('여기 있습니다')
    await page.waitForFunction(() => document.querySelectorAll('#airtalk .given img:not([hidden])').length === 2)
    assert.equal(await page.locator('#airtalk .me', {hasText: '파일 줘 메인에서'}).count(), 1)
    assert.ok(await bottom())
    assert.equal(await page.locator('#remote h1').innerText(), '메인 대화')
  })
  await check('생각과 할 일 목록이 하는 동안 보이고, 빗금 명령의 답이 보인다', async () => {
    await say('생각 하고 할일 적어 줘')
    await page.waitForFunction(() => /생각/.test(document.querySelector('#airtalk > :last-child .doing')?.textContent))
    await last('도구 결과')
    await say('/status')
    await page.waitForFunction(() => document.querySelector('#airtalk .note:last-child .rich')?.textContent.length > 20)
    assert.ok(await bottom())
    await shot('10-명령의-답')
  })
  await check('새 대화를 하고 목록에 뜬다', async () => {
    await page.click('#airnew')
    await page.waitForFunction(() => /할 말을 적어/.test(document.querySelector('#airtalk').textContent))
    await page.waitForFunction(() => !document.querySelector('#airgo').disabled)
    // 이름은 게이트웨이에 적힌 것이다
    const {label, profile} = await page.evaluate(() => agent.do('dev'))
    assert.equal(label, process.env.AIR_NAME || profile)
    assert.equal(await page.locator('#remotes').innerText(), label)
    assert.match(await page.locator('#airsay').getAttribute('placeholder'), new RegExp(`^${label}에게`))
    await say('안녕하세요 시험입니다')
    await last('받은 말')
    assert.equal(await page.locator('#airtalk .me').count(), 1)
    await page.waitForFunction(() =>
      /안녕하세요/.test(document.querySelector('#airlist [aria-current=true]')?.textContent)
    )
    assert.equal(await page.locator('#airtalk .remote li').count(), 2)
    await shot('3-대화')
  })
  await check('이 대화의 모델과 생각하는 깊이를 바꾸고, 다시 열어도 그대로다', async () => {
    const now = page.locator('#airbrain')
    const pick = async name => {
      await now.click()
      await page.locator('#airbrains button', {hasText: name}).first().click()
    }
    const shows = text =>
      page
        .waitForFunction(t => document.querySelector('#airbrain').textContent === t, text)
        .catch(async () => {
          assert.equal(await now.innerText(), text)
        })
    await now.click()
    await page.waitForSelector('#airbrains .depths')
    await shot('13-모델')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('#remote form #airbrains').count(), 0) // 모델을 찾다 Enter를 눌러도 쓰던 글이 나가지 않는다
    await pick(/^fake-2$/)
    await shows('fake-2')
    await pick(/^깊게$/)
    await shows('fake-2 · 깊게')
    // 답하는 중에 고르면 다음 말부터다
    await say('길게 써 주세요 모델')
    await page.waitForFunction(() => !document.querySelector('#airstop').hidden)
    await pick(/^fake$/)
    await page.waitForFunction(() => /^(다음 말부터 )?fake( |$)/.test(document.querySelector('#airbrain').textContent))
    await shot('14-다음-말부터')
    await page.click('#airstop')
    await last('여기서 멈췄습니다')
    await say('고른 모델로 한 마디')
    await last('고른 모델로')
    await page.waitForFunction(() => /^fake( |$)/.test(document.querySelector('#airbrain').textContent))
    // 새 대화는 기본 모델이고, 첫 말 전에 고른 것으로 시작한다
    await page.click('#airnew')
    await shows('기본 모델')
    await pick(/^얕게$/)
    await pick(/^fake-2$/)
    await shows('fake-2 · 얕게')
    await say('모델을 고른 새 대화')
    await last('받은 말')
    await shows('fake-2 · 얕게')
    await page.locator('#airlist > :is(button, .line)', {hasText: '안녕하세요'}).first().click()
    // 옛 방식의 서버는 모델을 바꾸면 깊이를 처음으로 되돌린다
    await page.waitForFunction(() => /^fake( · 깊게)?$/.test(document.querySelector('#airbrain').textContent))
    await page.waitForFunction(() => !document.querySelector('#airgo').disabled)
  })
  if (AIR_PROJECT)
    await check('헤르메스의 프로젝트에 든 대화를 프로젝트로 묶어 보인다', async () => {
      const box = page.locator('#airlist details', {hasText: AIR_PROJECT})
      const inside = box.locator('button:not(.link, .dots)')
      assert.equal(await inside.first().isVisible(), false)
      await box.locator('summary').click()
      const title = await inside.first().locator('b').innerText()
      const rows = page.locator('#airlist > button:not(.link), #airlist > .line > button:first-child')
      assert.equal((await rows.locator('b').allInnerTexts()).includes(title), false)
      await shot('15-프로젝트')
      await inside.first().click()
      await page.waitForFunction(t => document.querySelector('#remote h1').textContent === t, title)
      assert.equal(await inside.first().getAttribute('aria-current'), 'true')
      // 접은 것은 목록을 다시 받아도 접혀 있고, 찾으면 펴서 보인다
      await box.locator('summary').click()
      await page.fill('#airfind', title.slice(0, 12))
      assert.equal(await inside.first().isVisible(), true)
      await page.fill('#airfind', '')
      assert.equal(await inside.first().isVisible(), false)
      await rows.filter({hasText: '안녕하세요'}).first().click()
      await page.waitForFunction(() => /고른 모델로 한 마디/.test(document.querySelector('#airtalk').textContent))
      await page.waitForFunction(() => !document.querySelector('#airgo').disabled)
    })
  // 대화를 고치는 것은 새 방식의 서버에서만 된다
  if (await page.locator('#airlist .dots').count())
    await check('답을 복사하고, 고쳐서 다시 보내고, 갈라 열고, 이름을 바꾸고 보관한다', async () => {
      const talk = page.locator('#airtalk')
      const head = page.locator('#remote h1')
      await page.click('#airnew')
      await page.waitForFunction(() => /할 말을 적어/.test(document.querySelector('#airtalk').textContent))
      await page.waitForFunction(() => !document.querySelector('#airgo').disabled)
      await say('첫째 말입니다')
      await last('첫째 말입니다')
      await talk.getByRole('button', {name: '답 복사'}).first().click()
      await talk.getByRole('button', {name: '복사했습니다'}).waitFor()
      assert.match(await app.evaluate(({clipboard}) => clipboard.readText()), /첫째 말입니다/)
      await say('둘째 말입니다')
      await page.waitForFunction(() => document.querySelectorAll('#airtalk > :first-child > .remote').length === 2)
      await last('둘째 말입니다')
      // 첫 답까지 갈라 연다
      const old = await page.evaluate(() => agent.do('air').then(now => now.view.key))
      await talk.getByRole('button', {name: '여기까지 복사해 새 대화 열기'}).first().click()
      await page.waitForFunction(k => agent.do('air').then(now => now.view.key !== k), old)
      await page.waitForFunction(() => document.querySelectorAll('#airtalk .me').length === 1)
      // 쓰던 글은 고쳐 보내기를 그만두면 돌아온다
      await page.fill('#airsay', '쓰던 글')
      await talk.getByRole('button', {name: '고쳐서 다시 보내기'}).click()
      assert.equal(await page.inputValue('#airsay'), '첫째 말입니다')
      await shot('19-고쳐서-다시')
      await page.keyboard.press('Escape')
      assert.equal(await page.inputValue('#airsay'), '쓰던 글')
      assert.equal(await page.locator('#airredo').isVisible(), false)
      // 손댄 글은 단추를 다시 눌러도, 그만두어도 남는다
      await talk.getByRole('button', {name: '고쳐서 다시 보내기'}).click()
      await page.fill('#airsay', '손댄 글')
      await talk.getByRole('button', {name: '고쳐서 다시 보내기'}).click()
      assert.equal(await page.inputValue('#airsay'), '손댄 글')
      // 다른 대화를 보고 와도 고치던 그대로다
      const here = page.locator('#airlist .line:has([aria-current=true])')
      const mine = await here.locator('b').innerText()
      await page.locator('#airlist > .main').click()
      await page.waitForFunction(() => document.querySelector('#airsay').value === '')
      assert.equal(await page.locator('#airredo').isVisible(), false)
      await page.locator('#airlist .line', {hasText: mine}).first().click()
      await page.waitForFunction(() => document.querySelector('#airsay').value === '손댄 글')
      assert.equal(await page.locator('#airredo').isVisible(), true)
      await page.waitForFunction(() => !document.querySelector('#airgo').disabled)
      await page.keyboard.press('Escape')
      assert.equal(await page.inputValue('#airsay'), '쓰던 글\n손댄 글')
      // 지운 뒤에 보내지 못하면 고친 말과 쓰던 글을 섞지 않고, 다시 보내면 새 말로 간다
      await page.fill('#airsay', '쓰던 글')
      await talk.getByRole('button', {name: '고쳐서 다시 보내기'}).click()
      await app.evaluate(
        (_, file) => {
          const {Chat} = process.mainModule.require(file)
          const real = Chat.prototype.send
          Chat.prototype.send = async () => {
            Chat.prototype.send = real
            throw Object.assign(new Error('서버가 이 말을 받지 않았습니다.'), {cut: true})
          }
        },
        path.join(import.meta.dirname, '../dev/chat.cjs')
      )
      await say('못 보낸 말')
      await page.waitForFunction(() => /이미 지웠고/.test(document.querySelector('#airredo').textContent))
      assert.equal(await page.inputValue('#airsay'), '못 보낸 말')
      await page.fill('#airsay', '첫째 말입니다')
      await page.keyboard.press('Escape')
      await page.fill('#airsay', '')
      await talk.getByRole('button', {name: '고쳐서 다시 보내기'}).click()
      await say('고친 말입니다')
      await last('고친 말입니다')
      assert.equal(await talk.locator('.me').count(), 1)
      assert.doesNotMatch(await talk.innerText(), /첫째 말입니다/)
      const named = `이름을 바꾼 대화 ${Date.now()}` // 같은 이름은 서버가 받지 않는다
      // 메뉴는 윈도의 것이라 고른 것으로 흉내 낸다
      const choose = label =>
        app.evaluate(({Menu}, label) => {
          const real = Menu.buildFromTemplate
          Menu.buildFromTemplate = items => ({
            popup: () => {
              Menu.buildFromTemplate = real
              items
                .flatMap(item => [item, ...(item.submenu || [])])
                .find(item => item.label === label)
                .click()
            }
          })
        }, label)
      const now = page.locator('#airlist .line:has([aria-current=true])')
      await now.waitFor()
      await choose('이름 바꾸기')
      await now.locator('.dots').click()
      await page.fill('#projectbox input', named)
      await page.press('#projectbox input', 'Enter')
      await page.waitForFunction(t => document.querySelector('#remote h1').textContent === t, named)
      await now.getByText(named).waitFor()
      await shot('20-이름-바꾸기')
      if (AIR_PROJECT) {
        const inside = page.locator('#airlist details', {hasText: AIR_PROJECT}).locator('.line', {hasText: named})
        await choose(AIR_PROJECT)
        await now.locator('.dots').click()
        await inside.waitFor()
        await choose('프로젝트에서 빼기')
        await inside.locator('.dots').click()
        await page.locator('#airlist > .line', {hasText: named}).waitFor()
        await page.locator('#airlist details[open] > summary').click()
      }
      // 대화와 목록에서 찾고, Esc 두 번으로 멈춘다
      await page.keyboard.press('Control+f')
      await page.fill('#seekword', '고친 말입니다')
      assert.match(await page.locator('#seek [role=status]').innerText(), /^1 \/ /)
      await shot('21-찾기')
      await page.keyboard.press('Escape')
      assert.equal(await page.locator('#seek').isVisible(), false)
      // 찾기를 연 채 메인 대화로 가면 닫힌다
      await page.keyboard.press('Control+f')
      await page.click('#main')
      assert.equal(await page.evaluate(() => document.querySelector('#seek').hidden), true)
      await page.click('#remotes')
      await page.keyboard.press('Control+k')
      assert.equal(await page.evaluate(() => document.activeElement.id), 'airfind')
      await say('길게 써 주세요 멈출 말')
      await page.waitForFunction(() => !document.querySelector('#airstop').hidden)
      await page.keyboard.press('Escape')
      assert.equal(await page.locator('#airstop').isVisible(), true)
      await page.keyboard.press('Escape')
      await last('여기서 멈췄습니다')
      await choose('보관하기')
      await now.locator('.dots').click()
      await page.waitForFunction(t => document.querySelector('#remote h1').textContent !== t, named)
      await page.waitForFunction(t => !document.querySelector('#airlist').textContent.includes(t), named)
      await page.keyboard.press('Control+n')
      await page.waitForFunction(() => /할 말을 적어/.test(document.querySelector('#airtalk').textContent))
      await page.locator('#airlist > :is(button, .line)', {hasText: '안녕하세요'}).first().click()
      await page.waitForFunction(() => /고른 모델로 한 마디/.test(document.querySelector('#airtalk').textContent))
      await page.waitForFunction(() => !document.querySelector('#airgo').disabled)
    })
  await check('대화 목록의 넓이를 끌어 바꾸고, 접었다 편다', async () => {
    const wide = () =>
      page.evaluate(() => Math.round(document.querySelector('#remote > aside').getBoundingClientRect().width))
    const grip = page.locator('#remote > .grip')
    const box = await grip.boundingBox()
    assert.equal(await wide(), 264)
    await page.mouse.move(box.x + 6, box.y + 200)
    await page.mouse.down()
    await page.mouse.move(box.x + 106, box.y + 200, {steps: 4})
    await shot('23-목록-넓이')
    await page.mouse.up()
    assert.ok(Math.abs((await wide()) - 364) < 4, String(await wide()))
    await grip.press('ArrowLeft')
    assert.ok(Math.abs((await wide()) - 348) < 4)
    await grip.press('Home')
    assert.equal(await wide(), 264)
    await page.click('#airfold')
    assert.equal(await page.locator('#airlist').isVisible(), false)
    await shot('24-목록-접음')
    await page.click('#airlists')
    assert.equal(await page.locator('#airlist').isVisible(), true)
  })
  await check('명령 허락을 거절한다', async () => {
    await say('명령 해 주세요')
    await page.waitForSelector('#airasks .ask pre')
    await shot('4-명령-허락')
    // 다른 대화를 보고 와도 물음이 남아 있다
    await page.click('#airnew')
    await page.waitForFunction(() => /할 말을 적어/.test(document.querySelector('#airtalk').textContent))
    await page.locator('#airlist > :is(button, .line)', {hasText: '안녕하세요'}).first().click()
    await page.waitForSelector('#airasks .ask pre')
    await page.click('#airasks button:text-is("거절")')
    await last('도구 결과')
    assert.equal(await page.locator('#airasks .ask').count(), 0)
  })
  await check('이 PC는 처음 한 번 묻고, 허락하면 교무수첩까지 읽는다', async () => {
    await say('이 PC에서 할 일을 봐 줘')
    await page.waitForSelector('#airasks .ask:has-text("이 PC를 쓰게 할까요")')
    await shot('11-이-PC')
    await page.click('#airasks button:text-is("허락")')
    await last('도구 결과를 받았습니다: {"output"')
    const steps = () =>
      page
        .locator('#airtalk .remote details:has-text("athena")')
        .last()
        .evaluate(d => d.textContent)
    assert.match(await steps(), /할 일이 없|\[\]|items|없다/)
    await say('이 PC에서 할 일을 또 봐 줘')
    await last('또 봐 줘')
    await page.waitForFunction(() => document.querySelector('#airstop').hidden)
    assert.equal(await page.locator('#airasks .ask').count(), 0)
    // 설정에서 끄면 이 PC에 닿지 않는다
    await page.click('#airset')
    assert.equal(await page.isChecked('#devhands'), true)
    await shot('12-이-PC-설정')
    await page.click('#devhands')
    await page.waitForFunction(() => agent.do('dev').then(dev => dev.hands === false))
    await page.click('#settings .back')
    await say('이 PC에서 할 일을 다시 봐 줘')
    await page.waitForFunction(() => /다시 봐 줘[^]*도구 결과/.test(document.querySelector('#airtalk').textContent))
    assert.equal(await page.locator('#airasks .ask').count(), 0)
  })
  await check('되물음에 답한다', async () => {
    await say('물어 봐 주세요')
    await page.waitForSelector('#airasks .ask h2')
    await shot('5-되묻기')
    await page.click('#airasks button:text-is("2학년")')
    await last('2학년')
  })
  await check('긴 답을 멈춘다', async () => {
    await say('길게 써 주세요')
    await page.waitForFunction(() =>
      document.querySelector('#airtalk > :last-child').textContent.includes('긴 답입니다')
    )
    await page.click('#airstop')
    await page.waitForFunction(() => /멈췄/.test(document.querySelector('#airtalk').textContent))
    await say('멈춘 뒤에 이어서')
    await last('받은 말: 멈춘 뒤에 이어서')
    assert.match(await page.locator('#airtalk').textContent(), /여기서 멈췄습니다[^]*멈춘 뒤에 이어서/)
  })
  await check('다른 대화로 갔다가 돌아온다', async () => {
    await page.click('#airnew')
    await page.waitForFunction(() => /할 말을 적어/.test(document.querySelector('#airtalk').textContent))
    await page.locator('#airlist > :is(button, .line)', {hasText: '안녕하세요'}).first().click()
    await page.waitForFunction(() => document.querySelectorAll('#airtalk .me').length === 10)
  })
  await check('답이 나오는 중에 다른 대화를 보고 와도 앞부분이 빠지지 않는다', async () => {
    const written = () => page.locator('#airtalk > :last-child').innerText()
    await say('다시 길게 써 주세요')
    await page.waitForFunction(() => /긴 답입니다/.test(document.querySelector('#airtalk > :last-child').textContent))
    await page.locator('#airlist > .main').click()
    await page.waitForFunction(() => /회의 자료 만들어/.test(document.querySelector('#airtalk').textContent))
    await page.locator('#airlist > :is(button, .line)', {hasText: '답하는 중'}).waitFor()
    await page.waitForTimeout(1500)
    await shot('12-답하는-중')
    await page.locator('#airlist > :is(button, .line)', {hasText: '답하는 중'}).click()
    await page.waitForFunction(() => /긴 답입니다/.test(document.querySelector('#airtalk > :last-child').textContent))
    assert.match(await written(), /다시 길게 써 주세요\s+긴 답입니다\. 긴 답입니다\./)
    assert.equal(await page.locator('#airstop').isVisible(), true)
    await last('긴 답입니다')
    assert.equal(await page.locator('#airlist > :is(button, .line)', {hasText: '답하는 중'}).count(), 0)
  })
  await check('끊기면 알리고 저절로 다시 잇는다. 간 말은 그대로, 가지 않은 말은 묻는다', async () => {
    mute = true
    await say('가지 않은 말')
    await page.waitForTimeout(300)
    cut()
    await page.waitForFunction(() => /다시 잇는 중/.test(document.querySelector('#airstate').textContent))
    await page.waitForSelector('#airasks .ask pre')
    await shot('7-끊김')
    down = mute = false
    await page.waitForFunction(
      () => /기록에서 찾지 못했습니다/.test(document.querySelector('#airasks').textContent),
      null,
      {timeout: 20000}
    )
    await page.click('#airasks button:text-is("입력칸에 도로 넣기")')
    await page.waitForFunction(() => document.querySelector('#airsay').value === '가지 않은 말')
    await page.fill('#airsay', '')
    const n = await page.locator('#airtalk .me').count()
    await say('길게 써 주세요 다시')
    await page.waitForFunction(() =>
      document.querySelector('#airtalk > :last-child').textContent.includes('긴 답입니다')
    )
    cut()
    await page.waitForFunction(() => /다시 잇는 중/.test(document.querySelector('#airstate').textContent))
    down = false
    await page.waitForFunction(() => document.querySelector('#airstate').textContent === '', null, {timeout: 20000})
    await page.waitForFunction(() => document.querySelector('#airstop').hidden, null, {timeout: 30000})
    assert.equal(await page.locator('#airtalk .me').count(), n + 1)
    assert.equal(await page.locator('#airasks .ask').count(), 0)
  })
  const paper = page.frameLocator('#page')
  await check('에이전트가 준 문서가 옆의 문서 칸에 버전으로 들어가고 이전과 견준다', async () => {
    await page.click('#airnew')
    await page.waitForFunction(() => /할 말을 적어/.test(document.querySelector('#airtalk').textContent))
    assert.equal(await page.locator('#paper').isVisible(), false)
    await say('예산 표를 만들어 줘')
    await last('만들었습니다')
    await paper.getByText('120000').or(paper.getByText('120,000')).first().waitFor()
    assert.equal(await page.locator('#remote').isVisible(), true)
    assert.equal(await page.locator('#airlist').isVisible(), false)
    await shot('13-문서-칸')
    await say('그 표를 고쳐 줘')
    await last('고쳤습니다')
    await paper.getByText('150000').or(paper.getByText('150,000')).first().waitFor()
    assert.match(await page.locator('#versions').innerText(), /버전 2/)
    await page.click('#versus')
    await page
      .frameLocator('#before')
      .getByText('120000')
      .or(page.frameLocator('#before').getByText('120,000'))
      .first()
      .waitFor()
    await shot('14-이전과-비교')
    await page.click('#talktabs [data-tab=check]')
    await page.locator('#airchecks #changes').getByText('150').first().waitFor()
    await shot('15-확인할-것')
    await page.click('#talktabs [data-tab=chat]')
    assert.equal(await page.locator('#airtalk').isVisible(), true)
    // 버전은 단추 아래에서 고른다
    await page.click('#versions')
    await shot('17-버전-목록')
    await page.locator('#versionlist li button', {hasText: '버전 1'}).first().click()
    await page.waitForFunction(() => /버전 1 보는 중/.test(document.querySelector('#versions').textContent))
    assert.equal(await page.locator('#versionlist').isVisible(), false)
    assert.equal(await page.locator('#remote').isVisible(), true)
    await page.click('#versions')
    await page.locator('#versionlist li button', {hasText: '버전 2'}).first().click()
    // 왼쪽 지난 일 목록에는 없다
    assert.doesNotMatch(await page.locator('#works').textContent(), /체험학습 예산|원격 대화/)
  })
  await check('문서 칸과의 경계를 끌어 대화의 넓이를 바꾼다', async () => {
    const wide = () => page.evaluate(() => Math.round(document.querySelector('#remote').getBoundingClientRect().width))
    const grip = page.locator('#work > .grip')
    const was = await wide()
    const box = await grip.boundingBox()
    await page.mouse.move(box.x + 6, box.y + 200)
    await page.mouse.down()
    await page.mouse.move(box.x + 86, box.y + 200, {steps: 4})
    await page.mouse.up()
    assert.ok(Math.abs((await wide()) - was - 80) < 4, `${was} → ${await wide()}`)
    await grip.dblclick()
    assert.equal(await wide(), was)
    // 대화 자리에 편 목록은 대화를 고르지 않아도 접는다
    await page.click('#airlists')
    await page.click('#airfold')
    assert.equal(await page.locator('#airsay').isVisible(), true)
  })
  await check('문서에서 짚은 곳은 이 대화의 입력칸에 붙고, 함께 보내면 말 아래에 남는다', async () => {
    const cell = () => paper.getByText('150000').or(paper.getByText('150,000')).first()
    await cell().click()
    await page.locator('#remote #spot span button').first().waitFor()
    assert.equal(await page.evaluate(() => document.activeElement.id), 'airsay')
    await shot('20-짚은-곳')
    await say('이 칸을 160000으로 고쳐 줘')
    await last('160000으로 고칠 칸을 봤습니다')
    assert.equal(await page.locator('#spot').isVisible(), false)
    assert.match(
      await page.locator('#airtalk .me').last().innerText(),
      /^이 칸을 160000으로 고쳐 줘\s+짚은 곳: 예산!B3 \| "150000"/
    )
    // 보내지 못하면 말과 자리가 함께 돌아온다. 그사이 쓴 말과 섞이면 어느 말의 자리인지 모르므로 푼다
    const gone = path.join(home, '없어질 자료.txt')
    fs.writeFileSync(gone, '자료')
    await app.evaluate(({dialog}, f) => (dialog.showOpenDialog = async () => ({filePaths: [f]})), gone)
    await page.click('#airput')
    await page.locator('#airfiles button').waitFor()
    fs.rmSync(gone)
    await cell().click()
    await page.locator('#spot span button').first().waitFor()
    const fail = more =>
      page.evaluate(more => {
        const box = document.querySelector('#airsay')
        box.value = '못 보낼 말'
        document.querySelector('#airgo').click()
        box.value = more
      }, more)
    const back = text =>
      page.waitForFunction(
        text => document.querySelector('#airsay').value === text && !document.querySelector('#airgo').dataset.busy,
        text
      )
    await fail('')
    await back('못 보낼 말')
    assert.equal(await page.locator('#spot span button').count(), 1)
    await fail('다음 말')
    await back('못 보낼 말\n다음 말')
    assert.equal(await page.locator('#spot').isVisible(), false)
    assert.match(await page.locator('#notice').textContent(), /짚은 자리를 풀었습니다/)
    await page.locator('#airfiles button').click()
    await page.fill('#airsay', '')
    // 말로 시키지 않고 바로 고치기
    await cell().dblclick()
    await page.locator('#spot .spot-edit textarea').fill('170000')
    await page.locator('#spot .spot-edit button', {hasText: '적용'}).click()
    await page.waitForFunction(() => /버전 3/.test(document.querySelector('#versions').textContent))
    assert.equal(await page.locator('#remote').isVisible(), true)
  })
  await check('넣은 자료는 이름만 보이고, 에이전트가 이 PC의 폴더에 저장한 것도 문서 칸에 들어간다', async () => {
    assert.equal(await command('devHands', {on: true}), '')
    const file = path.join(home, '학급 예산.xlsx')
    fs.copyFileSync('app/tests/eval/체험학습 예산표.xlsx', file)
    await app.evaluate(({dialog}, f) => (dialog.showOpenDialog = async () => ({filePaths: [f]})), file)
    await page.click('#airput')
    await page.locator('#airfiles button', {hasText: '학급 예산.xlsx'}).waitFor()
    await say('자료를 이 폴더에 저장해 줘')
    await last('도구 결과')
    const mine = page.locator('#airtalk .me').last()
    assert.match(await mine.innerText(), /^자료를 이 폴더에 저장해 줘\s+넣은 자료: 학급 예산\.xlsx$/)
    assert.equal(await page.locator('#airfiles button').count(), 0)
    await page.locator('#tabs button', {hasText: '받은 표'}).click()
    await page.waitForFunction(() => document.querySelector('#page').dataset.at?.includes('받은 표'))
    assert.equal(await page.locator('#remote').isVisible(), true)
    await shot('16-이-PC에-저장')
  })
  await check('에이전트가 아테나의 도구로 세특 초안을 만들고, 확인한 학생만 내보낸다', async () => {
    await page.click('#airlists')
    await page.click('#airnew')
    await page.waitForFunction(() => /할 말을 적어/.test(document.querySelector('#airtalk').textContent))
    await say('과학 세특을 써 줘')
    await last('도구 결과')
    assert.match(await page.locator('#airtalk').textContent(), /name: setuk[^]*과학 세특 초안\.xlsx을 만들었습니다/)
    await page.locator('#talktabs [data-tab=check]').click()
    const checks = page.locator('#airchecks')
    await checks.getByText('김가상').first().waitFor()
    await shot('18-세특')
    const out = path.join(home, '확인한 세특.xlsx')
    await app.evaluate(({dialog}, filePath) => (dialog.showSaveDialog = async () => ({filePath})), out)
    const save = checks.getByRole('button', {name: /확인한 학생만 엑셀로/})
    assert.equal(await save.isDisabled(), true)
    await checks.locator('.students li').first().getByRole('button', {name: /확인/}).first().click()
    await page.waitForFunction(
      () => ![...document.querySelectorAll('#airchecks button')].find(b => /확인한 학생만/.test(b.textContent)).disabled
    )
    await save.click()
    await page.waitForFunction(() => /1명/.test(document.querySelector('.notice, #notice')?.textContent || ''))
    assert.ok(fs.statSync(out).size)
    await shot('19-세특-내보내기')
  })
  await check('채점표가 화면에 뜨고, 말로 정한 점수는 눌러야 정해진다', async () => {
    await page.click('#airlists')
    await page.click('#airnew')
    await page.waitForFunction(() => /할 말을 적어/.test(document.querySelector('#airtalk').textContent))
    await say('과학 답안을 채점해 줘')
    await last('도구 결과')
    await page.locator('#talktabs [data-tab=check]').click()
    const checks = page.locator('#airchecks')
    await checks.getByText('말씀하신 점수 1개').waitFor()
    await shot('21-채점')
    await checks.getByRole('button', {name: '이대로 정하기'}).click()
    await checks.getByText('말씀하신 점수 1개').waitFor({state: 'detached'})
    await checks.locator('.students li').first().click()
    await page.locator('#setukview .grade-card').waitFor()
    await shot('22-채점-한-답안')
    assert.equal(await checks.getByRole('button', {name: '정한 점수만 엑셀로 내보내기'}).isDisabled(), false)
  })
  await check('다른 대화로 가면 문서 칸이 접히고, 만든 문서에서 누르면 그 대화로 돌아온다', async () => {
    await page.click('#airlists')
    await page.locator('#airlist > .main').click()
    await page.waitForFunction(() => document.querySelector('#remote h1').textContent === '메인 대화')
    assert.equal(await page.locator('#paper').isVisible(), false)
    await page.click('#main')
    assert.equal(await page.locator('#messages').isVisible(), true)
    assert.equal(
      await page.evaluate(() => document.querySelector('#talk').contains(document.querySelector('#summary'))),
      true
    )
    await page.evaluate(() => document.querySelector('#made').click())
    await page.locator('#docs').getByText('체험학습 예산.xlsx').first().click()
    await page.waitForFunction(() => /고쳤습니다/.test(document.querySelector('#airtalk').textContent))
    await paper.getByText('170000').or(paper.getByText('170,000')).first().waitFor()
  })
  await check('앱을 다시 켠 것처럼 다시 붙어도 로그인이 남는다', async () => {
    assert.equal(await command('devHere'), '')
    const url = (await page.evaluate(() => agent.do('dev'))).url
    assert.equal(await command('devJoin', {url}), '')
    assert.equal((await page.evaluate(() => agent.do('dev'))).state, 'on')
  })
  await check('다른 서버에 연결하지 못하면 쓰던 연결이 그대로다', async () => {
    const other = AIR_URL.replace('127.0.0.1', 'localhost')
    assert.match(await command('devJoin', {url: 'http://127.0.0.1:9'}), /닿지 못했/)
    assert.match(await command('devJoin', {url: other, token: 'wrong'}), /토큰을 받지 않았/)
    const now = await page.evaluate(() => agent.do('dev'))
    assert.deepEqual([now.state, now.url], ['on', AIR_URL])
    assert.equal(await command('airList', {}), '')
  })
  await check('에이전트를 바꾸면 이름과 대화 목록이 그 에이전트의 것이 된다', async () => {
    const {profile, profiles} = await page.evaluate(() => agent.do('dev'))
    const other = profiles.find(p => p.name !== profile)
    const mine = (await page.evaluate(() => agent.do('airList', {}))).rows
    await page.click('#airset')
    assert.equal(await page.locator('#devwho option').count(), profiles.length)
    for (const [name, label] of [
      [other.name, other.label],
      [profile, profiles.find(p => p.name === profile).label]
    ]) {
      await page.selectOption('#devwho', name)
      await page.waitForFunction(t => document.querySelector('#remotes').textContent === t, label)
      await page.waitForFunction(() => /연결되었습니다/.test(document.querySelector('#dev .now').textContent))
      await page.waitForFunction(t => document.querySelector('#airtalk').textContent.startsWith(`${t}에게`), label)
      const {rows} = await page.evaluate(() => agent.do('airList', {}))
      assert.equal(
        rows.some(row => mine.some(m => m.key === row.key)),
        name === profile
      )
    }
    await page.click('#settings .back')
  })
  await check('로그인 창을 띄운 채 이 컴퓨터를 고르거나 끄면 창이 닫히고 연결하지 않는다', async () => {
    const other = AIR_URL.replace('127.0.0.1', 'localhost')
    for (const stop of [() => command('devHere'), () => command('devTurn', {on: false})]) {
      const [sign, joined] = await Promise.all([
        app.waitForEvent('window'),
        page.evaluate(url => void (window.joined = agent.do('devJoin', {url})), other)
      ])
      assert.equal(joined, undefined)
      await sign.waitForLoadState()
      assert.equal(await stop(), '')
      assert.notEqual((await page.evaluate(() => window.joined)).way, 'remote')
      assert.equal(app.windows().includes(sign), false)
    }
    assert.equal(await command('devTurn', {on: true}), '')
    await page.click('#remotes')
  })
  await check('끄면 연결과 명령과 메뉴가 사라진다', async () => {
    await page.click('#airset')
    await shot('6-설정')
    // 넓은 창에서는 설정 옆에 찾아 둔 목록이 남는다
    await page.evaluate(() => {
      document.querySelector('#find').value = '게이트웨이'
      document.querySelector('#find').dispatchEvent(new Event('input'))
    })
    await page.waitForFunction(() => /연결 방식/.test(document.querySelector('#works').textContent))
    await page.click('#dev .off')
    await page.waitForFunction(() => document.querySelector('#remotes').hidden)
    await page.waitForFunction(() => !/연결 방식/.test(document.querySelector('#works').textContent))
    assert.equal(fs.existsSync(door), false)
    assert.deepEqual(await page.evaluate(() => agent.do('dev')), {on: false})
    const kept = fs.readFileSync(path.join(home, 'home', '개발자 모드.json'), 'utf8')
    assert.doesNotMatch(kept, /127\.0|9119/)
  })
} finally {
  await app.close().catch(() => {})
}
process.exit(failed.length ? 1 : 0)

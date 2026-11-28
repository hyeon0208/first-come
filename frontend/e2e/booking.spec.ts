import { expect, test, type Locator, type Page } from '@playwright/test'

// 닉네임 입력부터 내 예매 확인까지 한 번에 끝나고, 다시 시작하면 새 회차로 처음부터 되는지 확인한다.
// docker compose로 띄운 실제 서버, 화면, 모의 결제 서버, MySQL을 그대로 쓴다.

// waitsInQueue: 줄 번호가 입장 풀(1,000명) 밖이라 대기열 화면에서 기다렸다가 들어가는 난이도인가.
// 기다렸으면 대기열 화면의 반응 시간 줄에 보인 누른 시각과 줄 번호를 글자 그대로 돌려준다(결과 화면의 숫자와 견준다).
async function startPractice(page: Page, difficulty: string, waitsInQueue = false): Promise<{ seconds: string; lineNumber: string } | null> {
  let pressed: { seconds: string; lineNumber: string } | null = null
  await page.getByText('모래시계 밴드 겨울 단독 공연 〈첫눈〉', { exact: true }).click()
  await page.getByText(difficulty, { exact: true }).click()
  await page.getByRole('button', { name: '연습 시작' }).click()
  // 연습 시작 10초 뒤가 예매 오픈이다. 그 전에는 버튼이 남은 시간을 보여 주며 꺼져 있다.
  await expect(page.getByRole('button', { name: /예매 오픈까지 0:0\d/ })).toBeVisible()
  await page.getByRole('button', { name: '예매하기' }).click({ timeout: 20_000 })
  if (waitsInQueue) {
    // 누른 시각으로 줄 번호를 받고, 대기순서가 0이 될 때까지 기다린다.
    const pressedLine = page.getByText(/오픈 뒤 \d+\.\d\d초에 [\d,]+번째로 눌렀어요\./)
    await expect(pressedLine).toBeVisible({ timeout: 10_000 })
    const [, seconds, lineNumber] = /오픈 뒤 (\d+\.\d\d)초에 ([\d,]+)번째로/.exec((await pressedLine.textContent()) ?? '') ?? []
    pressed = { seconds, lineNumber }
    await expect(page.getByText('나의 대기순서')).toBeVisible()
  }
  await expect(seatMap(page)).toBeVisible({ timeout: 30_000 })
  return pressed
}

function seatMap(page: Page): Locator {
  return page.getByRole('group', { name: '좌석 배치도' })
}

// 배치도에서 가장 뒤쪽의 선택 가능 좌석(가상 경쟁자가 가장 늦게 고르는 곳)
function lastAvailableSeat(page: Page): Locator {
  return seatMap(page).locator('[data-status="available"]').last()
}

// 좌석을 눌러 내 좌석이 count개가 될 때까지. 누른 좌석을 가상 경쟁자가 먼저 잡았으면 그 좌석은 회색이 되고 다음 좌석을 누른다.
async function pressSeatUntilSelected(page: Page, count: number) {
  await expect(async () => {
    await lastAvailableSeat(page).click({ timeout: 2_000 })
    await expect(page.getByRole('heading', { name: `선택 좌석 ${count}` })).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
}

test('닉네임부터 내 예매까지 한 번에 끝나고, 다시 시작하면 새 회차로 처음부터 된다', async ({ page }) => {
  await test.step('닉네임을 넣는다', async () => {
    await page.goto('/')
    await expect(page.getByRole('button', { name: '시작하기' })).toHaveAttribute('aria-disabled', 'true')
    await page.getByLabel('닉네임').fill('연습생')
    await page.getByRole('button', { name: '시작하기' }).click()
    await expect(page.getByRole('heading', { name: '연습할 수 있는 공연' })).toBeVisible()
  })

  await test.step('공연을 고르고 쉬움 난이도로 연습을 시작해 예매 화면에 들어간다', async () => {
    await startPractice(page, '쉬움')
    await expect(page.getByText('좌석 선택 시간', { exact: true })).toBeVisible()
  })

  await test.step('좌석 둘을 누르고(가선점) 하나를 뺀 뒤 선택 완료(선점)한다', async () => {
    await pressSeatUntilSelected(page, 1)
    await pressSeatUntilSelected(page, 2)
    await page.getByRole('button', { name: /빼기$/ }).first().click()
    await expect(page.getByRole('heading', { name: '선택 좌석 1' })).toBeVisible()
    await page.getByRole('button', { name: '선택 완료' }).click()
    await expect(page.getByRole('heading', { name: '가격 선택' })).toBeVisible()
    await expect(page.getByText('예매 가능 시간', { exact: true })).toBeVisible()
    // 토스트는 화면에 보이는 것과 읽어 주는 영역, 두 곳에 들어간다.
    await expect(page.getByText('결제 가능 시간이 7분 남았습니다.').last()).toBeVisible()
  })

  await test.step('가격 수량은 좌석 수만큼 채워져 있고, 줄이면 넘어갈 수 없다', async () => {
    await expect(page.getByText('1/1')).toBeVisible()
    await expect(page.getByRole('button', { name: /일반 수량 증가/ })).toHaveAttribute('aria-disabled', 'true')
    await page.getByRole('button', { name: /일반 수량 감소/ }).click()
    await expect(page.getByText('0/1')).toBeVisible()
    await expect(page.getByRole('button', { name: '예매하기', exact: true })).toHaveAttribute('aria-disabled', 'true')
    await page.getByRole('button', { name: /일반 수량 증가/ }).click()
    await expect(page.getByText('1/1')).toBeVisible()
    await page.getByRole('button', { name: '1매 예매하기' }).click()
    await expect(page.getByRole('heading', { name: '예매 정보 입력' })).toBeVisible()
  })

  await test.step('예매 정보 입력에서 가격 선택으로 돌아와도 수량이 채워져 있다', async () => {
    await page.getByRole('button', { name: '가격 선택으로 돌아가기' }).click()
    await page.getByRole('button', { name: '이동하기' }).click()
    await expect(page.getByRole('heading', { name: '가격 선택' })).toBeVisible()
    await expect(page.getByText('1/1')).toBeVisible()
    await page.getByRole('button', { name: '1매 예매하기' }).click()
    await expect(page.getByRole('heading', { name: '예매 정보 입력' })).toBeVisible()
  })

  await test.step('약관에 동의하고 결제한다', async () => {
    await expect(page.getByRole('button', { name: '예매 진행하기' })).toHaveAttribute('aria-disabled', 'true')
    await page.getByRole('checkbox', { name: '전체 동의' }).check()
    await page.getByRole('button', { name: '예매 진행하기' }).click()
    await expect(page.getByRole('heading', { name: '티켓 결제' })).toBeVisible()
    await page.getByRole('button', { name: /^총 [\d,]+원 결제하기$/ }).click()
    await expect(page.getByText('결제수단을 선택해주세요.')).toBeVisible()
    await page.getByRole('radio', { name: '카드' }).check()
    await page.getByRole('button', { name: /^총 [\d,]+원 결제하기$/ }).click()
    // 모의 결제 서버가 1~3초 뒤 승인한다.
    // 같은 글이 화면 읽기용 알림 영역에도 잠깐 들어가 둘로 잡힐 수 있다. 보이는 글자(앞의 것)를 본다.
    await expect(page.getByText('결제를 진행하고 있어요.').first()).toBeVisible()
  })

  await test.step('예매 완료 화면에서 걸린 시간과 예매 정보를 본다', async () => {
    await expect(page.getByRole('heading', { name: '예매 완료' })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(/오픈 뒤 (\d+분 )?\d+초/)).toBeVisible()
    await expect(page.getByText(/^T\d{10}$/)).toBeVisible()
    await expect(page.getByText('총 1매')).toBeVisible()
    await expect(page.getByText('결제 완료')).toBeVisible()
  })

  // 쉬움은 바로 입장해 대기열 화면의 반응 시간 줄을 보지 못한다. 누른 시각과 줄 번호는 결과에 남는다.
  let pressedSeconds = ''
  let lineNumber = ''
  await test.step('예매 완료에 누른 시각과 줄 번호가 보인다', async () => {
    pressedSeconds = (await page.getByText(/^오픈 뒤 \d+\.\d\d초$/).textContent()) ?? ''
    lineNumber = (await page.getByText(/^[\d,]+번$/).textContent()) ?? ''
    expect(pressedSeconds).toMatch(/^오픈 뒤 \d+\.\d\d초$/)
    expect(lineNumber).toMatch(/^[\d,]+번$/)
  })

  await test.step('내 예매에 성공 한 줄이 남고, 누른 시각과 줄 번호가 예매 완료와 같은 숫자다', async () => {
    await page.getByRole('button', { name: '예매내역 확인' }).click()
    await expect(page.getByRole('heading', { name: '내 예매' })).toBeVisible()
    const row = page.getByRole('row').filter({ hasText: '성공' })
    await expect(row).toHaveCount(1)
    await expect(row).toContainText('쉬움')
    await expect(row.getByText(pressedSeconds.replace('오픈 뒤 ', ''), { exact: true })).toBeVisible()
    await expect(row.getByText(lineNumber, { exact: true })).toBeVisible()
  })

  await test.step('다시 시작하면 새 회차가 만들어지고 좌석 화면이 처음 상태로 열린다', async () => {
    await page.getByRole('button', { name: '새 연습 시작' }).click()
    await startPractice(page, '쉬움')
    await expect(page.getByRole('heading', { name: '선택 좌석 0' })).toBeVisible()
    await expect(page.getByText('선택한 좌석이 없습니다.')).toBeVisible()
  })

  await test.step('예매 화면에서 나가려 하면 종료할지 묻고, 종료하면 중단으로 기록된다', async () => {
    await page.getByRole('button', { name: '내 예매' }).click()
    await expect(page.getByText('예매를 종료할까요?')).toBeVisible()
    await page.getByRole('button', { name: '예매 종료하기' }).click()
    await expect(page.getByRole('heading', { name: '내 예매' })).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: '중단' })).toHaveCount(1)
    await expect(page.getByRole('row').filter({ hasText: '성공' })).toHaveCount(1)
  })
})

// 어려움의 매진은 결제 전에 그만둔 가상 경쟁자(5~60초 머묾)의 좌석이 다시 팔린 뒤라 오픈 뒤 3~4분쯤 걸린다(측정 220초).
const SOLD_OUT_TIMEOUT_MS = 420_000

test('가상 경쟁자가 먼저 잡은 좌석은 서버가 거절하고, 어려움 난이도는 모든 좌석이 팔리면 매진된다', async ({ page }) => {
  test.setTimeout(SOLD_OUT_TIMEOUT_MS + 180_000)
  await page.goto('/')
  await page.getByLabel('닉네임').fill('경쟁확인')
  await page.getByRole('button', { name: '시작하기' }).click()
  const pressed = await startPractice(page, '어려움', true)
  expect(pressed).not.toBeNull()

  // 좌석 화면에서 브라우저를 새로고침해도 줄을 다시 서지 않는다(좌석 화면이 그대로 열리고, 아래에서 누른 시각과 줄 번호가 그대로인지 본다).
  await page.reload()
  await expect(seatMap(page)).toBeVisible({ timeout: 30_000 })

  // 좌석 상태는 약 3.7초마다 다시 받으므로, 그 사이 가상 경쟁자가 가져간 좌석이 선택 가능으로 보인다. 그런 좌석을 누른다.
  // 서버가 거절하는 길은 둘이다: 이미 잡힌 좌석이라는 대화상자, 또는 모든 좌석이 팔렸다면 매진 안내.
  const takenDialog = page.getByRole('heading', { name: '선택하신 좌석이 이미 선점되었습니다. 다른 좌석을 선택해주세요.' })
  const soldOutDialog = page.getByText('티켓 판매 완료')
  let rejected = false
  for (let attempt = 0; attempt < 20 && !rejected; attempt++) {
    await seatMap(page).locator('[data-status="available"]').first().click({ timeout: 2_000 }).catch(() => undefined)
    await page.waitForTimeout(400)
    rejected = (await takenDialog.isVisible().catch(() => false)) || (await soldOutDialog.isVisible().catch(() => false))
    // 내가 4석을 채우면 더 누를 수 없다. 비우고 계속한다.
    if (!rejected && (await page.getByRole('heading', { name: '선택 좌석 4' }).isVisible())) {
      await page.getByRole('button', { name: '전체삭제' }).click()
      await expect(page.getByRole('heading', { name: '선택 좌석 0' })).toBeVisible()
    }
  }

  expect(rejected, '가상 경쟁자가 먼저 잡은 좌석을 눌러 거절당해야 한다').toBe(true)
  if (await takenDialog.isVisible()) {
    await page.getByRole('button', { name: '확인' }).click()
    await expect(takenDialog).toBeHidden()
  }

  // 내가 잡은 좌석을 놓으면 기다리던 가상 경쟁자가 가져간다.
  await page.getByRole('button', { name: '전체삭제' }).click({ timeout: 2_000 }).catch(() => undefined)

  // 어려움은 약 10초에 좌석이 모두 잡힌다. 그때는 안내 없이 배치도만 모두 선택 불가가 되고, 매진은 아니다
  // (결제 전에 그만둔 가상 경쟁자의 좌석이 다시 나올 수 있다).
  await expect(seatMap(page).locator('[data-status="available"]')).toHaveCount(0, { timeout: 60_000 })
  await expect(page.getByText('티켓 판매 완료')).toBeHidden()

  // 그만둔 가상 경쟁자의 좌석까지 다시 팔려 모든 좌석이 확정되면 서버가 회차를 매진으로 끝내고, 자동 갱신이 매진 안내를 띄운다.
  await expect(page.getByText('티켓 판매 완료')).toBeVisible({ timeout: SOLD_OUT_TIMEOUT_MS })
  await expect(page.getByText('아쉽게도 선택하신 회차에 준비된 티켓이 모두 판매 완료되었어요.')).toBeVisible()

  // 매진 안내의 기록 줄, 내 예매의 두 칸이 대기열 화면의 반응 시간 줄과 같은 숫자다.
  await expect(page.getByText(`누른 시각 오픈 뒤 ${pressed?.seconds}초 · 줄 번호 ${pressed?.lineNumber}번`)).toBeVisible()

  await page.getByRole('button', { name: '결과 보기' }).click()
  const soldOutRow = page.getByRole('row').filter({ hasText: '매진' })
  await expect(soldOutRow).toHaveCount(1)
  await expect(soldOutRow.getByText(`${pressed?.seconds}초`, { exact: true })).toBeVisible()
  await expect(soldOutRow.getByText(`${pressed?.lineNumber}번`, { exact: true })).toBeVisible()
})

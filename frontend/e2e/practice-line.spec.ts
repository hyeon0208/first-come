import { expect, test, type Browser, type Page } from '@playwright/test'

// 연습 시작 줄: 동시 연습 자리가 차면 줄에 서고, 자리가 나면 차례를 받아 연습을 시작한다.
// 백엔드를 상한 1로 띄워야 한다: BOOKING_MAX_ACTIVE_PERFORMANCES=1 docker compose up -d --build

const SHOW = '모래시계 밴드 겨울 단독 공연 〈첫눈〉'

async function newUser(browser: Browser, nickname: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  await page.goto('/')
  await page.getByRole('textbox').fill(nickname)
  await page.keyboard.press('Enter')
  await expect(page.getByText(SHOW, { exact: true })).toBeVisible()
  return page
}

test('자리가 차면 줄에 서고, 자리가 나면 차례를 받아 연습을 시작한다. 줄에 선 채 떠나면 확인을 받는다', async ({ browser }) => {
  const occupant = await newUser(browser, '점유자')
  await occupant.getByText(SHOW, { exact: true }).click()
  await occupant.getByRole('button', { name: '연습 시작' }).click()
  await expect(occupant.getByRole('button', { name: /예매 오픈까지/ })).toBeVisible()

  const waiter = await newUser(browser, '대기자')
  await waiter.getByText(SHOW, { exact: true }).click()
  await waiter.getByText('어려움', { exact: true }).click()
  await waiter.getByRole('button', { name: '연습 시작' }).click()
  await expect(waiter.getByText('연습 자리가 모두 차서 줄을 섰어요')).toBeVisible()
  await expect(waiter.getByText('다음 차례예요. 자리가 나면 바로 알려 드릴게요.')).toBeVisible()

  // 줄에 선 채 다른 화면으로 가려 하면 확인을 받는다. "아니요"면 그대로 남는다.
  await waiter.getByRole('button', { name: '내 예매' }).click()
  await expect(waiter.getByText('줄에서 나갈까요?')).toBeVisible()
  await waiter.getByRole('button', { name: '아니요' }).click()
  await expect(waiter.getByText('다음 차례예요. 자리가 나면 바로 알려 드릴게요.')).toBeVisible()

  // 점유자가 연습을 그만두면 입장시키기(5초)가 차례를 준다.
  const abandoned = await occupant.request.post('/api/v1/performances/current/abandon')
  expect(abandoned.status()).toBe(204)
  await expect(waiter.getByText('차례가 되었어요')).toBeVisible({ timeout: 15_000 })
  await expect(waiter).toHaveTitle(/^\(차례\) /)

  await waiter.getByRole('button', { name: '연습 시작' }).click()
  await expect(waiter.getByRole('button', { name: /예매 오픈까지/ })).toBeVisible()
  await expect(waiter).not.toHaveTitle(/^\(차례\) /)
})

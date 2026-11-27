import { describe, expect, it } from 'vitest'
import { seatDialog } from './seatDialog'

describe('좌석 화면의 대화상자는 한 번에 하나만 뜬다', () => {
  it('예매 화면 틀의 안내(매진 등)가 떠 있으면 좌석 화면의 대화상자는 모두 숨긴다', () => {
    expect(seatDialog({ hasShellNotice: true, hasAlert: true, isWarningDue: true })).toBeNull()
  })

  it('이미 잡힌 좌석 안내와 가선점 해제 경고가 겹치면 이미 잡힌 좌석 안내를 먼저 띄운다', () => {
    expect(seatDialog({ hasShellNotice: false, hasAlert: true, isWarningDue: true })).toBe('alert')
  })

  it('앞의 안내를 닫으면 가려져 있던 가선점 해제 경고가 뜬다', () => {
    expect(seatDialog({ hasShellNotice: false, hasAlert: false, isWarningDue: true })).toBe('preselectWarning')
  })

  it('띄울 것이 없으면 아무것도 띄우지 않는다', () => {
    expect(seatDialog({ hasShellNotice: false, hasAlert: false, isWarningDue: false })).toBeNull()
  })
})

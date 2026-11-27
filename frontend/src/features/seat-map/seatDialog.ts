// 좌석 화면에서 지금 띄울 대화상자. 한 번에 하나만 띄운다.
// 예매 화면 틀의 안내(매진, 시간 종료 등) > 이미 잡힌 좌석·일부를 못 잡음 > 가선점 해제 경고 순이다.
// 가려진 대화상자는 앞의 것이 닫히면 뜬다(호출할 때마다 상태에서 다시 고른다).
export type SeatDialog = 'alert' | 'preselectWarning' | null

export function seatDialog({
  hasShellNotice,
  hasAlert,
  isWarningDue,
}: {
  hasShellNotice: boolean
  hasAlert: boolean
  isWarningDue: boolean
}): SeatDialog {
  if (hasShellNotice) return null
  if (hasAlert) return 'alert'
  if (isWarningDue) return 'preselectWarning'
  return null
}

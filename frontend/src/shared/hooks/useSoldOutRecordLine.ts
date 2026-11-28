import { useEffect, useState } from 'react'
import { api } from '../api/endpoints'
import { MESSAGES } from '../messages'

// 매진 안내에 붙는 기록 줄("누른 시각 오픈 뒤 2.10초 · 줄 번호 56,825번").
// 매진 안내가 뜰 때 결과를 한 번 불러온다. 받기 전이거나, 못 받았거나, 줄에 선 적이 없는 회차면 null이다(안내는 줄 없이 뜬다).
export function useSoldOutRecordLine(performanceId: number, isSoldOut: boolean): string | null {
  const [loaded, setLoaded] = useState<{ performanceId: number; line: string } | null>(null)

  useEffect(() => {
    if (!isSoldOut) return
    let cancelled = false
    api.getRecord(performanceId).then(
      (record) => {
        if (!cancelled && record.pressedSeconds !== null && record.lineNumber !== null) {
          setLoaded({ performanceId, line: MESSAGES.soldOut.record(record.pressedSeconds, record.lineNumber) })
        }
      },
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [performanceId, isSoldOut])

  return isSoldOut && loaded?.performanceId === performanceId ? loaded.line : null
}

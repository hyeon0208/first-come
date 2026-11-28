import { Badge } from '@astryxdesign/core/Badge'
import { pixel, Table } from '@astryxdesign/core/Table'
import { Text } from '@astryxdesign/core/Text'
import type { PerformanceResult, PracticeRecord } from '../../shared/api/types'
import { DIFFICULTY_NAMES, MESSAGES, RESULT_NAMES } from '../../shared/messages'
import { formatDateTime, formatElapsed, formatLineNumber, formatPressedSeconds } from '../../shared/time/format'

// 결과는 색과 글자로 함께 보여 준다: 성공(성공 색), 매진·시간 초과(오류 색), 중단(회색).
const RESULT_VARIANT: Record<PerformanceResult, 'success' | 'error' | 'neutral'> = {
  SUCCESS: 'success',
  SOLD_OUT: 'error',
  TIMEOUT: 'error',
  ABANDONED: 'neutral',
}

// 숫자 칸. 값이 없으면(줄에 선 적이 없는 회차) "—"를 보이고 화면 읽기 프로그램에는 "기록 없음"으로 읽힌다.
function NumberCell({ text }: { text: string | null }) {
  if (text === null) {
    return (
      <Text color="secondary">
        <span role="img" aria-label={MESSAGES.records.noQueueRecord}>
          —
        </span>
      </Text>
    )
  }
  return <span style={{ fontVariantNumeric: 'tabular-nums' }}>{text}</span>
}

export function RecordTable({ records }: { records: PracticeRecord[] }) {
  return (
    <Table
      density="spacious"
      data={records}
      idKey="id"
      columns={[
        { key: 'endedAt', header: '끝난 시각', renderCell: (record) => formatDateTime(record.endedAt) },
        { key: 'showTitle', header: '공연', renderCell: (record) => record.showTitle },
        { key: 'difficulty', header: '난이도', renderCell: (record) => DIFFICULTY_NAMES[record.difficulty] },
        { key: 'result', header: '결과', renderCell: (record) => <Badge label={RESULT_NAMES[record.result]} variant={RESULT_VARIANT[record.result]} /> },
        {
          key: 'pressedSeconds',
          header: '오픈 뒤 누른 시각',
          width: pixel(140),
          align: 'end',
          renderCell: (record) => <NumberCell text={record.pressedSeconds === null ? null : formatPressedSeconds(record.pressedSeconds)} />,
        },
        {
          key: 'lineNumber',
          header: '줄 번호',
          width: pixel(140),
          align: 'end',
          renderCell: (record) => <NumberCell text={record.lineNumber === null ? null : `${formatLineNumber(record.lineNumber)}번`} />,
        },
        { key: 'elapsedSeconds', header: '걸린 시간', renderCell: (record) => formatElapsed(record.elapsedSeconds) },
      ]}
    />
  )
}

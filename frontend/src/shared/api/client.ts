// 서버 호출의 한 곳. 오류 응답({code, message})은 ApiError로 바꿔 던진다.

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

// 응답을 받지 못했다(네트워크 오류 등). 서버가 처리했는지 알 수 없다.
export class NetworkError extends Error {}

// 예매 화면의 모든 요청에 붙는 회차 번호 헤더
const PRACTICE_RUN_HEADER = 'X-Practice-Run'

interface RequestOptions {
  method?: 'GET' | 'POST' | 'DELETE'
  body?: unknown
  runId?: number
  headers?: Record<string, string>
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { ...options.headers }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (options.runId !== undefined) headers[PRACTICE_RUN_HEADER] = String(options.runId)

  let response: Response
  try {
    response = await fetch(`/api/v1${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'same-origin',
      // 브라우저 캐시를 읽지도 쓰지도 않는다. 회차 번호가 머리글이라 주소가 회차마다 같고, Chrome은 410을 오래 저장해
      // 지난 회차의 "세션 만료"를 새 회차에 돌려줬다. 서버도 no-store를 보내지만, 이미 저장된 응답은 이것으로만 건너뛴다.
      cache: 'no-store',
    })
  } catch {
    throw new NetworkError('서버에 닿지 못했습니다.')
  }

  if (response.status === 204) return undefined as T
  const text = await response.text()
  const data = text ? safeParse(text) : undefined
  if (!response.ok) {
    const error = data as { code?: string; message?: string } | undefined
    throw new ApiError(response.status, error?.code ?? 'UNKNOWN', error?.message ?? '')
  }
  return data as T
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export function isApiError(error: unknown, ...codes: string[]): error is ApiError {
  return error instanceof ApiError && (codes.length === 0 || codes.includes(error.code))
}

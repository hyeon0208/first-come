import { Center } from '@astryxdesign/core/Center'
import { useEffect, useState, type ReactNode } from 'react'
import { isApiError } from '../../shared/api/client'
import { api } from '../../shared/api/endpoints'
import { MESSAGES } from '../../shared/messages'
import { LoadFailed } from '../../shared/ui/LoadFailed'
import { SessionContext, type Session } from './sessionContext'

// 닉네임을 넣은 사용자인지 처음에 한 번 확인한다(세션 쿠키).
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ status: 'loading' })
  const [hasFailed, setHasFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    api.getMe().then(
      (user) => setSession({ status: 'ready', user }),
      (error) => {
        if (isApiError(error, 'UNAUTHENTICATED')) setSession({ status: 'ready', user: null })
        else setHasFailed(true)
      },
    )
  }, [attempt])

  if (hasFailed) {
    return (
      <Center minHeight="100dvh" padding={4}>
        <LoadFailed
          message={MESSAGES.session.failed}
          onRetry={() => {
            setHasFailed(false)
            setAttempt((value) => value + 1)
          }}
        />
      </Center>
    )
  }

  return (
    <SessionContext.Provider value={{ session, setUser: (user) => setSession({ status: 'ready', user }) }}>{children}</SessionContext.Provider>
  )
}

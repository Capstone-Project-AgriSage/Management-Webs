import { useRef } from 'react'

export function useWriteOperation() {
  const attempt = useRef<{ payload: string; key: string } | null>(null)
  return {
    keyed<T extends object>(body: T): T & { operationKey: string } {
      const payload = JSON.stringify(body)
      if (attempt.current?.payload !== payload)
        attempt.current = { payload, key: crypto.randomUUID() }
      return { ...body, operationKey: attempt.current.key }
    },
    clear() { attempt.current = null },
  }
}

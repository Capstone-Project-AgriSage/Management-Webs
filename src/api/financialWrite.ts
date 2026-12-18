import { api } from './client'

const pending = new Map<string, Promise<unknown>>()

/** Retain an intent key across ambiguous errors/reloads in this tab. Other tabs may record legitimate identical receipts. */
export async function financialWrite<T>(path: string, body: object): Promise<T> {
  const token = localStorage.getItem('agrisage_token') ?? ''
  let subject = token
  try { subject = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub ?? token } catch { /* API handles invalid sessions. */ }
  const data = body as Record<string, unknown>
  const digest = async (value: unknown) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))))].map(v => v.toString(16).padStart(2, '0')).join('')
  // Editing a form after an ambiguous response must reuse the intent key and receive a conflict,
  // rather than silently creating another financial document with a new key.
  const [scope, payload] = await Promise.all([
    digest([subject, path, data.paymentContext ?? null, data.orderId ?? null, data.farmerProfileId ?? null]),
    digest(body),
  ])
  const storageKey = `agrisage.financial-operation.${scope}`
  const inFlightKey = `${storageKey}:${payload}`
  const existing = pending.get(inFlightKey)
  if (existing) return existing as Promise<T>
  const key = sessionStorage.getItem(storageKey) ?? crypto.randomUUID()
  sessionStorage.setItem(storageKey, key)
  const task = api<T>(path, { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(body) })
    .then(result => { sessionStorage.removeItem(storageKey); return result })
    .finally(() => pending.delete(inFlightKey))
  pending.set(inFlightKey, task)
  return task
}

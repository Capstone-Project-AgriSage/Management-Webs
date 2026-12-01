import { LIST_PAGE_SIZE } from '@/utils/pagination'
import { api, toQuery } from './client'
import type { PagedResult } from './types'

/**
 * "Tin nhắn hệ thống" (AUTH_NOTIFICATIONS_OPERATIONS.md, 2026-11-30): the SMS the simulated provider "sent" instead of real
 * ones (phone verification and password reset codes, debt reminders). Admin only (SYSTEM_MESSAGES.READ).
 */
export interface SystemMessageResponse {
  id: string
  sentAt: string
  destination: string
  /** PhoneVerification | PasswordReset | DebtReminder */
  purpose: string
  /** The 6-digit code; null for a debt reminder. */
  code: string | null
  text: string
}

export interface SystemMessageListParams {
  page?: number
  pageSize?: number
  /** Part of the phone number. */
  phone?: string
}

export const systemMessagesApi = {
  /** Newest first. Never cached: the page refreshes it to show a code as soon as it is sent. */
  list: (params: SystemMessageListParams = {}, signal?: AbortSignal) =>
    api<PagedResult<SystemMessageResponse>>(
      '/api/admin/system-messages' + toQuery({ page: 1, pageSize: LIST_PAGE_SIZE, ...params }),
      { signal, cache: 'no-store' },
    ),
}

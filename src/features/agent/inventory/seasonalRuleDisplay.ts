import type { SeasonalRule } from '@/api/replenishmentApi'
import { todayIsoVn } from '@/utils/date'

const day = (value: string) => Date.parse(`${value}T00:00:00Z`) / 86_400_000

export function seasonalRuleTiming(rule: SeasonalRule, today = todayIsoVn()) {
  const start = day(rule.startsOn)
  const end = day(rule.endsOn)
  const preparation = start - rule.prepareDays
  const now = day(today)
  return {
    preparationDate: new Date(preparation * 86_400_000).toISOString().slice(0, 10),
    phase: now < preparation ? 'Sắp tới' : now < start ? 'Đang chuẩn bị' : now <= end ? 'Đang mùa vụ' : 'Đã kết thúc',
    daysUntilStart: Math.max(0, start - now),
    daysUntilEnd: Math.max(0, end - now), today,
    todayPosition: Math.max(0, Math.min(100, (now - preparation) / Math.max(1, end - preparation) * 100)),
    preparationPercent: Math.max(0, Math.min(100, rule.prepareDays / Math.max(1, end - preparation) * 100)),
    todayInRange: now >= preparation && now <= end,
  }
}

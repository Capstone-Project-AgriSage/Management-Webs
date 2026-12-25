import type { Paged } from '@/api/types'

export async function allOptions<T>(fetchPage: (page: number) => Promise<Paged<T>>) {
  const first = await fetchPage(1)
  const options = [...first.items]
  for (let page = 2; page <= first.totalPages; page++) {
    options.push(...(await fetchPage(page)).items)
  }
  return options
}

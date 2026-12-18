import { describeError } from '@/api/client'
import { priceListsApi } from '@/api/priceListsApi'
import { productsApi, type ProductResponse } from '@/api/productsApi'

export interface ProductPrices {
  values: Record<string, number>
  listName: string | null
  error?: string
}

type DefaultList = { id: string; name: string } | null
type ListResult = { list: DefaultList; error?: string }

async function findDefaultList(signal?: AbortSignal): Promise<ListResult> {
  try {
    const now = Date.now()
    for (let page = 1; ; page++) {
      const lists = await priceListsApi.getPriceLists({ status: 'ACTIVE', isWalkInDefault: true, page, pageSize: 100 }, signal)
      const selected = lists.items.find(list => list.status === 'ACTIVE' && list.isWalkInDefault
        && Date.parse(list.effectiveFrom) <= now && (!list.effectiveTo || Date.parse(list.effectiveTo) > now))
      if (selected) return { list: selected }
      if (page >= lists.totalPages) return { list: null }
    }
  } catch (err) {
    if (signal?.aborted) throw err
    return { list: null, error: describeError(err, 'Không tải được giá bán.') }
  }
}

async function readPrices(product: ProductResponse, result: ListResult, signal?: AbortSignal): Promise<ProductPrices> {
  const values: Record<string, number> = {}
  if (result.error) return { values, listName: null, error: result.error }
  if (!result.list || !product.store) return { values, listName: null }
  try {
    for (let page = 1; ; page++) {
      const items = await priceListsApi.getItems(result.list.id, { search: product.sku, page, pageSize: 100 }, signal)
      for (const item of items.items) {
        if (item.storeProductId === product.store.storeProductId) values[item.productPackagingId] = item.sellingPrice
      }
      if (page >= items.totalPages) break
    }
    return { values, listName: result.list.name }
  } catch (err) {
    if (signal?.aborted) throw err
    return { values: {}, listName: null, error: describeError(err, 'Không tải được giá bán.') }
  }
}

/** Start both independent reads on click. Do not cache operational prices across openings. */
export async function loadProductForEdit(id: string, canReadPrices: boolean, knownStoreProductId?: string, signal?: AbortSignal) {
  const [product, prefetchedList] = await Promise.all([
    productsApi.get(id, signal),
    canReadPrices && knownStoreProductId ? findDefaultList(signal) : Promise.resolve(null),
  ])
  const prices = canReadPrices && product.store
    ? await readPrices(product, prefetchedList ?? await findDefaultList(signal), signal)
    : { values: {}, listName: null }
  return { product, prices }
}

export async function reloadProductPrices(product: ProductResponse): Promise<ProductPrices> {
  return readPrices(product, await findDefaultList())
}

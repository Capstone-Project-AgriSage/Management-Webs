import { usePageHeader } from '@/context/PageHeaderContext'
import StoreInformationPanel from '@/features/store/StoreInformationPanel'

/** Admin: the store's details in a page of their own (the Admin has no "Cài đặt" page). */
export default function StorePage() {
  usePageHeader({ title: 'Thông tin cửa hàng', subtitle: 'Tên, địa chỉ và thông tin liên hệ của cửa hàng' })
  return <div className="max-w-[1600px] mx-auto flex flex-col gap-space-lg"><StoreInformationPanel /></div>
}

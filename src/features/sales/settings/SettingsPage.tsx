import { usePageHeader } from '@/context/PageHeaderContext'
import { usePermission } from '@/context/PermissionContext'
import AccountSettings from '@/features/auth/AccountSettings'
import StoreInformationPanel from '@/features/store/StoreInformationPanel'

export default function SettingsPage() {
  const { has } = usePermission()
  usePageHeader({ title: 'Cài đặt cá nhân', subtitle: 'Thông tin cửa hàng, mật khẩu và các phiên đăng nhập của bạn' })
  return <div className="max-w-[1600px] mx-auto flex flex-col gap-space-lg">
    {has('STORE.READ') && <StoreInformationPanel />}
    <AccountSettings />
  </div>
}

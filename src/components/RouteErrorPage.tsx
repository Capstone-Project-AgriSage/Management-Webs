import { useEffect, useState, type ReactNode } from 'react'
import { isRouteErrorResponse, useRouteError } from 'react-router-dom'
import Button from '@/components/ui/Button'
import { isChunkLoadError, reloadOnce } from '@/utils/chunkReload'

/**
 * Shown instead of React Router's developer page when a route throws.
 * A missing chunk after a deploy reloads the page once by itself; anything else gets a plain message and a way out.
 */
export default function RouteErrorPage() {
  const error = useRouteError()
  const chunk = isChunkLoadError(error)
  // Decided once on mount: reloading again after a failed reload would loop.
  const [reloading] = useState(() => chunk && reloadOnce())

  useEffect(() => {
    if (!chunk) console.error(error)
  }, [chunk, error])

  if (reloading) {
    return (
      <Frame icon="progress_activity" spin title="Đang tải phiên bản mới…">
        Hệ thống vừa được cập nhật. Trang sẽ tự tải lại trong giây lát.
      </Frame>
    )
  }

  const notFound = isRouteErrorResponse(error) && error.status === 404
  return (
    <Frame
      icon={chunk ? 'update' : 'error'}
      title={chunk ? 'Hệ thống vừa được cập nhật' : notFound ? 'Không tìm thấy trang' : 'Trang gặp lỗi'}
      actions={
        <>
          <Button icon="refresh" onClick={() => window.location.reload()}>
            Tải lại trang
          </Button>
          <Button variant="outlined" icon="home" onClick={() => window.location.assign('/')}>
            Về trang chủ
          </Button>
        </>
      }
    >
      {chunk
        ? 'Trang đang mở là bản cũ nên không tải được phần vừa chọn. Bấm "Tải lại trang" để dùng bản mới.'
        : notFound
          ? 'Địa chỉ này không có trong hệ thống hoặc trang đã được gỡ bỏ.'
          : 'Đã có lỗi khi hiển thị trang này. Bấm "Tải lại trang"; nếu vẫn lỗi, vui lòng báo cho quản trị viên.'}
    </Frame>
  )
}

function Frame({
  icon,
  spin = false,
  title,
  children,
  actions,
}: {
  icon: string
  spin?: boolean
  title: string
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
      <div role="alert" className="max-w-md w-full rounded-xl bg-white border border-slate-200 shadow-sm py-12 px-6 flex flex-col items-center text-center gap-3">
        <span className={`material-symbols-outlined text-[44px] text-green-700 ${spin ? 'animate-spin' : ''}`} aria-hidden="true">
          {icon}
        </span>
        <h1 className="text-lg font-semibold text-slate-800">{title}</h1>
        <p className="text-sm text-slate-600 leading-relaxed">{children}</p>
        {actions && <div className="mt-3 flex flex-wrap justify-center gap-3">{actions}</div>}
      </div>
    </div>
  )
}

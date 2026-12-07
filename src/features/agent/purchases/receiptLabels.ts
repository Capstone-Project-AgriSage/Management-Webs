import type { ReceiptStatus, ReturnProgress } from '@/api/goodsReceiptsApi'

export const RETURN_PROGRESS_LABEL: Record<ReturnProgress, string> = {
  WAITING: 'Chờ giao bù', PARTIAL: 'Giao bù một phần', COMPLETED: 'Hoàn thành', RETURNED: 'Đã trả, không giao bù',
}

export const RECEIPT_STATUS_LABEL: Record<ReceiptStatus, string> = {
  DRAFT: 'Nháp',
  PENDING_APPROVAL: 'Đang chờ duyệt',
  REJECTED: 'Đã từ chối',
  CONFIRMED: 'Đã nhập kho',
  CANCELLED: 'Đã hủy',
  REVERSED: 'Đã đảo phiếu',
}

export const RECEIPT_STATUS_BADGE_CLASS: Record<ReceiptStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700',
  PENDING_APPROVAL: 'bg-amber-100 text-amber-800',
  REJECTED: 'bg-rose-100 text-rose-800',
  CONFIRMED: 'bg-emerald-100 text-emerald-800',
  CANCELLED: 'bg-slate-200 text-slate-600',
  REVERSED: 'bg-slate-200 text-slate-600',
}

export const RECEIPT_SOURCE_LABEL: Record<string, string> = {
  MANUAL: 'Nhập tay',
  EXCEL_TEMPLATE: 'Nhập từ Excel',
}

export const RECEIPTS_BASE = '/agent/purchases/receipts'

/** Value of an <input type="datetime-local"> for "now" (local time, minute precision). */
export function nowLocalInput(): string {
  const d = new Date()
  d.setSeconds(0, 0)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** datetime-local value (local) -> ISO string the API expects; undefined when empty. */
export function localInputToIso(value: string): string | undefined {
  if (!value) return undefined
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString()
}

/** ISO date-time -> datetime-local value in local time. */
export function isoToLocalInput(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const IMPORT_COLUMN_LABEL: Record<string, string> = {
  Row: 'Dòng',
  SKU: 'Mã sản phẩm',
  Packaging: 'Quy cách nhập',
  Quantity: 'Số lượng nhận',
  UnitCost: 'Giá nhập / quy cách (đ)',
  LotNumber: 'Số lô nhà sản xuất',
  ExpiryDate: 'Hạn dùng',
  ManufactureDate: 'Ngày sản xuất',
  RejectedQuantity: 'Số lượng lỗi / hỏng',
  QualityNote: 'Ghi chú chất lượng',
}

/** Known server messages of the Excel check (and of manual receiving) in Vietnamese; unknown ones stay as the server wrote them. */
const IMPORT_MESSAGES: [RegExp, string][] = [
  [/^Required\.$/i, 'Bắt buộc nhập.'],
  [/Must be a number.*at most 2 decimals/i, 'Nhập giá mua 1 quy cách, không âm, tối đa 2 số lẻ. Ví dụ 80000, không gõ 80.000đ hay dấu phân cách hàng nghìn.'],
  [/Use a date cell or the text/i, 'Nhập đủ ngày tháng năm. Gõ 2028-06-30 hoặc 30/06/2028 cho ngày 30 tháng 6 năm 2028.'],
  [/No product of this store has this SKU/i, 'Không có sản phẩm nào của cửa hàng mang mã này. Đối chiếu trang Sản phẩm trong file mẫu.'],
  [/No packaging of this product matches/i, 'Quy cách không thuộc sản phẩm này. Chọn đúng cặp mã hàng và quy cách tại trang Sản phẩm.'],
  [/Several packagings of this product match/i, 'Có nhiều quy cách trùng tên. Dùng mã vạch của đúng quy cách nhập.'],
  [/Several store products use this store SKU/i, 'Có nhiều sản phẩm trùng mã cửa hàng. Sửa mã sản phẩm trước khi nhập.'],
  [/misses the column/i, 'File thiếu cột bắt buộc. Tải lại mẫu, giữ nguyên tiêu đề và chỉ điền các dòng hàng.'],
  [/At most 100 characters/i, 'Tối đa 100 ký tự.'],
  [/manufactur.*future/i, 'Ngày sản xuất không được sau ngày hiện tại.'],
  [/manufactur.*after.*received date/i, 'Ngày sản xuất không được sau ngày nhận hàng.'],
  [/manufactur.*after.*expir/i, 'Ngày sản xuất không được sau hạn sử dụng.'],
  [/not a valid .xlsx/i, 'File không phải bảng tính .xlsx hợp lệ. Tải mẫu mới, điền và lưu lại.'],
  [/larger than 2 MB/i, 'File vượt quá 2 MB. Chia thành nhiều phiếu nhập.'],
  [/too large once unpacked/i, 'File Excel quá lớn sau giải nén. Tải mẫu mới và chia nhỏ dữ liệu.'],
  [/no data rows/i, 'File chưa có hàng nhập. Điền tại trang Nhập hàng từ dòng 6 rồi lưu lại.'],
  [/more than 500 rows/i, 'File vượt quá 500 dòng hàng. Chia thành nhiều phiếu nhập.'],
  [/Only .xlsx files/i, 'Chỉ nhận file Excel .xlsx theo mẫu AgriSage.'],
  [/Upload the filled template/i, 'Chọn file mẫu .xlsx đã điền dữ liệu.'],
  [/Must be a whole number of packages, at least 1/i, 'Số lượng phải là số nguyên từ 1 trở lên.'],
  [/lot number is required/i, 'Sản phẩm này bắt buộc có số lô.'],
  [/expiry date is required/i, 'Sản phẩm này bắt buộc có hạn dùng.'],
  [/already expired/i, 'Hàng đã hết hạn nên không nhập kho được.'],
  [/DISCONTINUED/i, 'Sản phẩm đã ngừng kinh doanh nên không nhập được.'],
  [/not a purchase unit/i, 'Quy cách này không phải quy cách dùng để nhập hàng.'],
  [/packaging is not ACTIVE/i, 'Quy cách này đang bị ngừng sử dụng.'],
  [/store product is inactive/i, 'Sản phẩm đang ngừng kinh doanh tại cửa hàng.'],
  [/quantity exceeds the allowed limit/i, 'Số lượng vượt giới hạn của quy cách này.'],
  [/line total exceeds the allowed limit/i, 'Thành tiền của dòng vượt giới hạn.'],
  [/receipt total exceeds the allowed limit/i, 'Tổng tiền phiếu nhập vượt giới hạn.'],
]

export function importColumnLabel(column: string): string {
  return IMPORT_COLUMN_LABEL[column] ?? column
}

export function translateImportMessage(message: string): string {
  const prefixed = message.match(/^(SKU|Packaging|Quantity|UnitCost|LotNumber|ExpiryDate|ManufactureDate|Row):\s*(.*)$/i)
  if (prefixed) return `${importColumnLabel(prefixed[1])}: ${translateImportMessage(prefixed[2])}`
  const duplicateRow = message.match(/^Duplicate of Excel row (\d+)\.$/)
  if (duplicateRow) return `Trùng dữ liệu với dòng Excel ${duplicateRow[1]}.`
  const duplicateInvoice = message.match(/^Supplier (?:invoice|invoice or delivery reference|invoice and delivery reference) (?:is|are) already used by receipt ([\w-]+)\.$/)
  if (duplicateInvoice) return `Hóa đơn hoặc chứng từ giao hàng đã được sử dụng trên phiếu ${duplicateInvoice[1]}.`
  return IMPORT_MESSAGES.find(([re]) => re.test(message))?.[1] ?? message
}

const approvalReasons: Record<string, string> = {
  UNPLANNED_RECEIPT: 'Phiếu nhập đột xuất',
  UNPLANNED_PRODUCT: 'Có sản phẩm ngoài kế hoạch',
  QUANTITY_OVER_PLAN: 'Vượt số lượng còn lại',
  COST_OVER_PLAN: 'Vượt đơn giá đã duyệt',
  DIRECT_CONFIRM_NOT_PERMITTED: 'Người thao tác cần chủ cửa hàng xác nhận',
  MISSING_APPROVED_COST: 'Kế hoạch chưa có đơn giá cho sản phẩm nhận',
}

export const receiptApprovalReasonLabel = (code: string) => approvalReasons[code] ?? code

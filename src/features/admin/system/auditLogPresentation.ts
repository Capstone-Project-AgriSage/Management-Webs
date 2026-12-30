import type { AuditLogResponse } from '@/api/auditLogsApi'

export const roleLabels: Record<string, string> = {
  ADMIN: 'Admin', STORE_OWNER: 'Owner', SALES_STAFF: 'Sale', FARMER: 'Farmer', DELIVERY_STAFF: 'Giao hàng',
}

export const entityLabels: Record<string, string> = {
  USER: 'Tài khoản', AUTH_SESSION: 'Phiên đăng nhập', ORDER: 'Đơn hàng', ORDER_ITEM: 'Dòng đơn hàng',
  PAYMENT: 'Thanh toán', PAYMENT_ALLOCATION: 'Phân bổ thanh toán', DEBT_ENTRY: 'Khoản nợ',
  DEBT_TRANSACTION: 'Giao dịch công nợ', CREDIT_PROFILE: 'Hồ sơ tín dụng', CREDIT_TIER: 'Hạn mức tín dụng',
  CUSTOMER_GROUP: 'Nhóm khách hàng', FARMER_PROFILE: 'Khách hàng', PRODUCT: 'Sản phẩm',
  PRODUCT_PACKAGING: 'Quy cách sản phẩm', STORE_PRODUCT: 'Sản phẩm đại lý', INVENTORY_LOT: 'Lô hàng',
  STOCK_MOVEMENT: 'Biến động kho', STOCKTAKE: 'Phiếu kiểm kê', GOODS_RECEIPT: 'Phiếu nhập kho',
  DELIVERY: 'Phiếu giao hàng', DELIVERY_NOTE: 'Phiếu giao hàng', SALES_RETURN: 'Phiếu trả hàng',
  REFUND: 'Hoàn tiền', PRICE_LIST: 'Bảng giá', DIAGNOSIS_CASE: 'Ca chẩn đoán',
  CROP_SEASON: 'Mùa vụ', STORE_DEBT_POLICY: 'Chính sách công nợ', STORE: 'Cửa hàng',
  CUSTOMER: 'Khách hàng', EXCHANGE: 'Phiếu đổi hàng', INVOICE: 'Hóa đơn', PURCHASE_PLAN: 'Kế hoạch nhập hàng',
  SEASONAL_RULE: 'Quy tắc nhập hàng theo mùa', ADVISORY_SESSION: 'Phiên tư vấn vật tư', DISEASE: 'Bệnh, vấn đề cây trồng',
  DISEASE_PRODUCT: 'Liên kết bệnh – sản phẩm', AI_MODEL: 'Mô hình AI', AI_POLICY: 'Chính sách AI',
  AI_PROVIDER_SETTING: 'Cấu hình mô hình AI', ROLE: 'Vai trò', STAFF: 'Nhân viên',
  // Plural types come from one-off data maintenance on the shared dev database.
  CATEGORIES: 'Danh mục sản phẩm', PRODUCTS: 'Sản phẩm', STORE_PRODUCTS: 'Sản phẩm đại lý', SUPPLIERS: 'Nhà cung cấp',
  PRICE_LISTS: 'Bảng giá', PRICE_LIST_ITEMS: 'Dòng bảng giá', INVENTORY_LOTS: 'Lô hàng', PURCHASE_PLAN_LINES: 'Dòng kế hoạch nhập hàng',
  INVENTORY_REBUILD: 'Tính lại tồn kho', DEMO_MAINTENANCE: 'Bảo trì dữ liệu demo',
}

export const actionLabels: Record<string, string> = {
  AUTH_LOGIN: 'Đăng nhập', AUTH_REGISTERED: 'Đăng ký tài khoản', AUTH_LOGIN_FAILED: 'Đăng nhập thất bại',
  AUTH_SESSION_REVOKED: 'Đăng xuất phiên', AUTH_LOGOUT_ALL: 'Đăng xuất tất cả thiết bị',
  AUTH_REFRESH_REUSE: 'Phát hiện sử dụng lại mã làm mới', AUTH_MESSAGE_DELIVERY_FAILED: 'Gửi mã xác thực thất bại',
  PASSWORD_CHANGED: 'Đổi mật khẩu', PASSWORD_RESET: 'Đặt lại mật khẩu', EMAIL_VERIFIED: 'Xác minh email',
  PHONE_VERIFIED: 'Xác minh số điện thoại', STAFF_CREATED: 'Thêm nhân viên', STAFF_UPDATED: 'Cập nhật nhân viên',
  STAFF_LOCKED: 'Khóa nhân viên', STAFF_UNLOCKED: 'Mở khóa nhân viên', STAFF_REMOVED: 'Xóa nhân viên',
  ROLE_PERMISSIONS_CHANGED: 'Thay đổi quyền vai trò', STAFF_PERMISSIONS_CHANGED: 'Thay đổi quyền nhân viên',
  STAFF_PASSWORD_RESET: 'Đặt lại mật khẩu nhân viên', USER_CREATED: 'Tạo tài khoản', USER_UPDATED: 'Cập nhật tài khoản',
  USER_SUSPENDED: 'Tạm ngừng tài khoản', CUSTOMER_CREATED: 'Thêm khách hàng', CUSTOMER_UPDATED: 'Cập nhật khách hàng',
  ORDER_PLACED: 'Đặt đơn hàng', ORDER_CREATED: 'Tạo đơn hàng', ORDER_UPDATED: 'Cập nhật đơn hàng',
  ORDER_CONFIRMED: 'Xác nhận đơn hàng', ORDER_CANCELLED: 'Hủy đơn hàng', ORDER_COMPLETED: 'Hoàn tất đơn hàng',
  ORDER_PREPARING_STARTED: 'Bắt đầu chuẩn bị đơn hàng', ORDER_MARKED_READY: 'Đánh dấu đơn hàng sẵn sàng',
  ORDER_PICKUP_COMPLETED: 'Bàn giao đơn hàng tại quầy', COUNTER_SALE_COMPLETED: 'Hoàn tất bán tại quầy',
  PRICE_OVERRIDE: 'Điều chỉnh giá bán', PRICE_OVERRIDE_REMOVED: 'Bỏ điều chỉnh giá',
  PAYMENT_CREATED: 'Tạo thanh toán', CASH_PAYMENT_CONFIRMED: 'Xác nhận thu tiền mặt', PAYMENT_RECEIVED: 'Nhận thanh toán',
  PAYMENT_CANCELLED: 'Hủy thanh toán', PAYMENT_FAILED: 'Thanh toán thất bại', PAYMENT_NEEDS_REVIEW: 'Thanh toán cần kiểm tra', PAYMENT_REVERSED: 'Hủy ghi nhận khoản thu nợ',
  PAYMENT_LINK_REQUESTED: 'Tạo liên kết thanh toán', DEBT_ADJUSTED: 'Điều chỉnh công nợ', DEBT_CANCELLED: 'Hủy công nợ',
  DEBT_PAYMENT_COLLECTED: 'Thu tiền công nợ', CREDIT_LIMIT_CHANGED: 'Thay đổi hạn mức tín dụng',
  CREDIT_PROFILE_SUSPENDED: 'Tạm ngừng tín dụng', CREDIT_PROFILE_UPDATED: 'Cập nhật hồ sơ tín dụng',
  CREDIT_PROFILE_CREATED: 'Tạo hồ sơ tín dụng', CREDIT_TIER_CREATED: 'Thêm hạn mức tín dụng',
  CREDIT_PREFERENCE_CHANGED: 'Đổi ưu đãi mua chịu của khách',
  CREDIT_TIER_UPDATED: 'Cập nhật hạn mức tín dụng', CUSTOMER_GROUP_CHANGED: 'Đổi nhóm khách hàng',
  CUSTOMER_CREDIT_CREATED: 'Tạo hồ sơ tín dụng khách hàng', CUSTOMER_CREDIT_LIMIT_CHANGED: 'Đổi hạn mức tín dụng khách hàng',
  CUSTOMER_CREDIT_STATUS_CHANGED: 'Đổi trạng thái tín dụng khách hàng', CUSTOMER_GROUP_ASSIGNED: 'Gán nhóm khách hàng',
  CUSTOMER_GROUP_CREATED: 'Tạo nhóm khách hàng', CUSTOMER_GROUP_DEFAULT_CHANGED: 'Đổi nhóm khách hàng mặc định',
  CUSTOMER_GROUP_DELETED: 'Xóa nhóm khách hàng', CUSTOMER_STATUS_CHANGED: 'Đổi trạng thái khách hàng',
  DEBT_CREATED: 'Ghi nhận công nợ', DEBT_MANUAL_ENTRY: 'Điều chỉnh công nợ thủ công',
  DEBT_PAYMENT_RECORDED: 'Ghi nhận thanh toán công nợ', DEBT_RETURN_APPLIED: 'Giảm công nợ do trả hàng',
  GOODS_RECEIPT_CONFIRMED: 'Xác nhận nhập kho', INVENTORY_ADJUSTED: 'Điều chỉnh tồn kho',
  INVENTORY_LOT_STATUS_CHANGED: 'Thay đổi trạng thái lô hàng', STOCKTAKE_COMPLETED: 'Phê duyệt kiểm kê',
  STOCKTAKE_SUBMITTED: 'Gửi duyệt kiểm kê', STOCKTAKE_RECOUNT_REQUIRED: 'Yêu cầu kiểm đếm lại',
  INVENTORY_SETTINGS_UPDATED: 'Cập nhật cấu hình tồn kho', PRODUCT_CREATED: 'Thêm sản phẩm',
  INVENTORY_LOTS_EXPIRED: 'Đánh dấu lô hàng hết hạn', STOCKTAKE_CANCELLED: 'Hủy phiếu kiểm kê',
  STOCKTAKE_DELETED: 'Xóa phiếu kiểm kê',
  PRODUCT_UPDATED: 'Cập nhật sản phẩm', PRODUCT_STATUS_CHANGED: 'Đổi trạng thái sản phẩm',
  PRODUCT_DISCONTINUED: 'Ngừng kinh doanh sản phẩm', PRODUCT_PACKAGING_CREATED: 'Thêm quy cách sản phẩm',
  PRODUCT_PACKAGING_UPDATED: 'Cập nhật quy cách sản phẩm', PRODUCT_PACKAGING_REMOVED: 'Xóa quy cách sản phẩm',
  PRODUCT_INGREDIENTS_UPDATED: 'Cập nhật hoạt chất sản phẩm', STORE_PRODUCT_CREATED: 'Thêm sản phẩm vào đại lý',
  STORE_PRODUCT_UPDATED: 'Cập nhật sản phẩm đại lý', STORE_PRODUCT_ACTIVATED: 'Kích hoạt sản phẩm đại lý',
  STORE_PRODUCT_DEACTIVATED: 'Ngừng sản phẩm đại lý', PRICE_LIST_CREATED: 'Tạo bảng giá',
  PRICE_LIST_UPDATED: 'Cập nhật bảng giá', PRICE_LIST_ACTIVATED: 'Kích hoạt bảng giá',
  PRICE_LIST_DEACTIVATED: 'Ngừng bảng giá', DELIVERY_COMPLETED: 'Hoàn tất giao hàng',
  PRICE_LIST_DELETED: 'Xóa bảng giá', PRICE_LIST_ITEMS_CHANGED: 'Đổi giá trong bảng giá',
  DELIVERY_ASSIGNED: 'Phân công giao hàng', DELIVERY_ATTEMPT_CANCELLED: 'Hủy lần giao hàng',
  DELIVERY_ATTEMPT_COMPLETED: 'Kết thúc lần giao hàng', DELIVERY_ATTEMPT_STARTED: 'Bắt đầu lần giao hàng',
  DELIVERY_CANCELLED: 'Hủy giao hàng', DELIVERY_CREATED: 'Tạo phiếu giao hàng', DELIVERY_DISPATCHED: 'Xuất hàng giao',
  DELIVERY_INCIDENT_REPORTED: 'Ghi nhận sự cố giao hàng', DELIVERY_LOTS_CHANGED: 'Đổi lô giao hàng',
  DELIVERY_INCIDENT_RESOLVED: 'Xử lý sự cố giao hàng', DELIVERY_FOLLOW_UP_REQUIRED: 'Đơn cần xử lý sau khi hủy phiếu giao', RETURN_REQUESTED: 'Yêu cầu trả hàng',
  RETURN_APPROVED: 'Duyệt trả hàng', RETURN_REJECTED: 'Từ chối trả hàng', RETURN_CANCELLED: 'Hủy yêu cầu trả hàng',
  RETURN_INSPECTION_COMPLETED: 'Hoàn tất kiểm tra hàng trả', REFUND_COMPLETED: 'Hoàn tất hoàn tiền',
  REFUND_PENDING: 'Chờ hoàn tiền', AI_REVIEW_CONFIRMED: 'Duyệt kết quả AI', AI_REVIEW_CORRECTED: 'Sửa kết quả AI',
  REFUND_FAILED: 'Hoàn tiền thất bại', REFUND_CANCELLED: 'Hủy hoàn tiền',
  // Debt, credit and crop-season actions; DEBT_<ACTION> comes from the debt entry actions (adjust, waive interest…).
  DEBT_ADJUST: 'Giảm công nợ', DEBT_CANCEL: 'Hủy khoản nợ', DEBT_DISPUTE: 'Khách khiếu nại khoản nợ',
  DEBT_KEEP: 'Giữ nguyên khoản nợ bị khiếu nại', DEBT_CHANGE_DUE_DATE: 'Đổi hạn trả nợ',
  DEBT_WAIVE_INTEREST: 'Miễn, giảm tiền lãi', DEBT_RESCHEDULE: 'Giãn lịch trả góp', DEBT_ROLLOVER: 'Gia hạn khoản nợ',
  DEBT_EXTENSION_REQUESTED: 'Khách xin gia hạn nợ', DEBT_EXTENSION_REJECTED: 'Từ chối gia hạn nợ',
  DEBT_POLICY_CHANGED: 'Thay đổi chính sách công nợ', DEBT_REMINDERS_STARTED: 'Bắt đầu nhắc nợ tự động',
  DEBT_PAYMENT_CONFIRMED: 'Xác nhận chuyển khoản trả nợ', DEBT_PAYMENT_REJECTED: 'Từ chối chuyển khoản trả nợ',
  CROP_SEASON_CREATED: 'Tạo mùa vụ', CROP_SEASON_UPDATED: 'Cập nhật mùa vụ', CROP_SEASON_CLOSED: 'Chốt mùa vụ',
  CROP_SEASON_DEBT_ROLLOVER: 'Chuyển nợ sang mùa vụ sau', COD_COLLECTED: 'Thu tiền khi giao hàng (COD)',
  COD_REMITTED: 'Nộp tiền COD về cửa hàng', CUSTOMER_GROUP_CREDIT_TIER_CHANGED: 'Đổi hạng tín dụng của nhóm khách hàng',
  CUSTOMER_GROUP_PRICE_LIST_CHANGED: 'Đổi bảng giá của nhóm khách hàng', CUSTOMER_GROUP_STATUS_CHANGED: 'Đổi trạng thái nhóm khách hàng',
  CUSTOMER_GROUP_UPDATED: 'Cập nhật nhóm khách hàng',
  // Orders, deliveries, invoices
  ORDER_PICKED_UP: 'Khách nhận hàng tại quầy', ORDER_ITEM_QUANTITY_CHANGED: 'Đổi số lượng trong đơn',
  ORDER_ITEM_REMOVED: 'Bỏ sản phẩm khỏi đơn', ORDER_ITEM_REMAINING_CANCELLED: 'Hủy phần hàng chưa giao',
  ORDER_PREPAYMENT_RELEASED: 'Trả lại khoản đã trả trước của đơn', ORDER_CONFIRMATION_RETRY_REQUIRED: 'Cần xác nhận lại đơn hàng',
  DELIVERY_SCHEDULE_UPDATED: 'Đổi lịch giao hàng', DELIVERY_STOCK_RETURNED: 'Đưa hàng giao không thành về kho',
  INVOICE_ISSUED: 'Xuất hóa đơn', INVOICE_EMAIL_SENT: 'Gửi hóa đơn qua email',
  // Returns and exchanges
  RETURN_COLLECTION_METHOD_CHANGED: 'Đổi cách nhận hàng trả', RETURN_INSPECTION_REJECTED: 'Hàng trả không đạt khi kiểm tra',
  RETURN_PICKUP_SCHEDULED: 'Hẹn lấy hàng trả', RETURN_PICKUP_ASSIGNED: 'Phân công lấy hàng trả',
  RETURN_PICKUP_COMPLETED: 'Đã lấy hàng trả', RETURN_PICKUP_FAILED: 'Lấy hàng trả không thành',
  RETURN_PICKUP_CANCELLED: 'Hủy lấy hàng trả',
  EXCHANGE_REQUESTED: 'Yêu cầu đổi hàng', EXCHANGE_APPROVE: 'Duyệt đổi hàng', EXCHANGE_REJECT: 'Từ chối đổi hàng',
  EXCHANGE_CANCEL: 'Hủy đổi hàng', EXCHANGE_CHOOSE_REPLACEMENTS: 'Chọn hàng đổi', EXCHANGE_CHANGE_METHOD: 'Đổi cách nhận hàng đổi',
  EXCHANGE_ASSIGN_PICKUP: 'Phân công lấy hàng đổi', EXCHANGE_CANCEL_PICKUP: 'Hủy lấy hàng đổi',
  EXCHANGE_RECEIVE: 'Nhận hàng khách trả để đổi', EXCHANGE_INSPECT: 'Kiểm tra hàng đổi',
  EXCHANGE_COMPLETE_INSPECTION: 'Hoàn tất kiểm tra hàng đổi', EXCHANGE_PAYMENT_REQUIRED: 'Khách cần trả thêm tiền chênh lệch',
  EXCHANGE_COMPLETE_REFUND: 'Hoàn tiền chênh lệch đổi hàng', EXCHANGE_COMPLETE: 'Hoàn tất đổi hàng',
  EXCHANGE_COMPLETE_AT_DOOR: 'Hoàn tất đổi hàng tại nhà', EXCHANGE_REFUSED_AT_DOOR: 'Khách từ chối đổi tại nhà',
  EXCHANGE_EXPIRED: 'Yêu cầu đổi hàng hết hạn',
  // Goods receipts, purchase plans, inventory
  GOODS_RECEIPT_SUBMITTED: 'Gửi duyệt phiếu nhập kho', GOODS_RECEIPT_EXCEL_DELIVERY: 'Tạo phiếu nhập kho từ file Excel',
  RECEIPT_REVERSAL: 'Đảo phiếu nhập kho', REJECTED_GOODS_RETURN: 'Trả hàng bị loại cho nhà cung cấp',
  SUPPLIER_RETURN: 'Trả hàng cho nhà cung cấp', REPLACEMENT_RECEIPT_CREATED: 'Tạo phiếu nhập hàng bù',
  REPLACEMENT_RECEIPT_LINKED: 'Gắn phiếu nhập hàng bù', PURCHASE_PLAN_CREATED: 'Tạo kế hoạch nhập hàng',
  PURCHASE_PLAN_UPDATED: 'Cập nhật kế hoạch nhập hàng', PURCHASE_PLAN_SUBMITTED: 'Gửi duyệt kế hoạch nhập hàng',
  PURCHASE_PLAN_APPROVED: 'Duyệt kế hoạch nhập hàng', PURCHASE_PLAN_REJECTED: 'Từ chối kế hoạch nhập hàng',
  PURCHASE_PLAN_CANCELLED: 'Hủy kế hoạch nhập hàng', PURCHASE_PLAN_RECEIVED: 'Nhập đủ hàng theo kế hoạch',
  PURCHASE_PLAN_CLOSED_SHORT: 'Đóng kế hoạch khi nhập thiếu', SEASONAL_RULE_CREATED: 'Tạo quy tắc nhập hàng theo mùa',
  SEASONAL_RULE_UPDATED: 'Cập nhật quy tắc nhập hàng theo mùa', SEASONAL_RULE_DEACTIVATED: 'Tắt quy tắc nhập hàng theo mùa',
  SEASONAL_SUGGESTION_CREATED: 'Tạo gợi ý nhập hàng theo mùa', INVENTORY_LOT_CREATED: 'Tạo lô hàng',
  LOT_PACKAGING_CONFIRM: 'Xác nhận quy cách lô hàng', LOT_PACKAGING_OPEN: 'Mở bao, chia lẻ lô hàng',
  STOCK_ADJUSTMENT_SUBMITTED: 'Gửi duyệt điều chỉnh tồn kho', STOCK_ADJUSTMENT_APPROVED: 'Duyệt điều chỉnh tồn kho',
  STOCK_DISPOSAL_SUBMITTED: 'Gửi duyệt hủy hàng', STOCK_DISPOSAL_CONFIRMED: 'Xác nhận hủy hàng',
  STOCK_DISPOSAL_CANCELLED: 'Hủy phiếu hủy hàng', STOCKTAKE_CREATED: 'Tạo phiếu kiểm kê', STOCKTAKE_STARTED: 'Bắt đầu kiểm kê',
  STOCKTAKE_COUNTS_RECORDED: 'Ghi số đếm kiểm kê', STOCKTAKE_LOT_ADDED: 'Thêm lô vào phiếu kiểm kê',
  STOCKTAKE_LOT_DISCOVERED: 'Phát hiện lô mới khi kiểm kê', STOCKTAKE_LOTS_REFRESHED: 'Cập nhật danh sách lô kiểm kê',
  STOCKTAKE_SNAPSHOTS_REFRESHED: 'Cập nhật số tồn trên sổ của phiếu kiểm kê', PRICE_LIST_ITEM_REMOVED: 'Bỏ sản phẩm khỏi bảng giá',
  // Diagnosis, advisory and AI
  DIAGNOSIS_CASE_CREATED: 'Gửi ảnh chẩn đoán', DIAGNOSIS_CASE_CANCELLED: 'Hủy ca chẩn đoán',
  DIAGNOSIS_AI_RESULT: 'AI trả kết quả chẩn đoán', DIAGNOSIS_AI_RETRIED: 'Chạy lại chẩn đoán AI',
  DIAGNOSIS_REVIEWED: 'Duyệt ca chẩn đoán', DIAGNOSIS_RECOMMENDATION_ADDED: 'Thêm sản phẩm gợi ý cho ca chẩn đoán',
  ADVISORY_RECOMMENDED: 'Gợi ý vật tư cho nông dân', DISEASE_CREATED: 'Thêm bệnh, vấn đề cây trồng',
  DISEASE_PRODUCT_CREATED: 'Thêm liên kết bệnh – sản phẩm', DISEASE_PRODUCT_UPDATED: 'Cập nhật liên kết bệnh – sản phẩm',
  DISEASE_PRODUCT_APPROVED: 'Duyệt liên kết bệnh – sản phẩm', DISEASE_PRODUCT_DEACTIVATED: 'Tắt liên kết bệnh – sản phẩm',
  AI_MODEL_ACTIVATED: 'Bật mô hình AI', AI_MODEL_RETIRED: 'Ngừng mô hình AI', AI_POLICY_ACTIVATED: 'Bật chính sách AI',
  AI_PROVIDER_UPDATED: 'Đổi cấu hình mô hình AI',
  // Store, staff and data maintenance
  STORE_UPDATED: 'Cập nhật thông tin cửa hàng', STAFF_DISCOUNT_LIMIT_UPDATED: 'Đổi mức giảm giá tối đa của nhân viên',
  STAFF_AI_REVIEW_CHANGED: 'Đổi quyền duyệt kết quả AI của nhân viên', STAFF_MEMBERSHIP_REPAIRED: 'Sửa liên kết nhân viên với cửa hàng',
  DATA_CLEANUP: 'Dọn dữ liệu', DEMO_TEST_DATA_PURGED: 'Xóa dữ liệu thử nghiệm',
  DEMO_LOT_ALLOCATION_CORRECTED: 'Sửa phân bổ lô của dữ liệu demo', PRODUCT_PACKAGING_DEMO_CORRECTED: 'Sửa quy cách sản phẩm của dữ liệu demo',
}

const fieldLabels: Record<string, string> = {
  defaultGraceDays: 'Ân hạn sau thu hoạch', reminderOffsets: 'Mốc nhắc nợ', n2: 'Trước hạn', n4: 'Quá hạn lần 1', n5: 'Quá hạn lần 2',
  staffRolloverLimit: 'Số lần nhân viên được gia hạn', ownerReviewAfterRollovers: 'Số lần gia hạn cần chủ xem lại',
  onTimeSeasonsForLimitRaise: 'Số vụ trả đúng hạn để đề xuất tăng hạn mức', maxCreditTermDays: 'Kỳ hạn mua chịu tối đa',
  maxTotalExtensionDays: 'Tổng thời gian gia hạn tối đa', maxExtensionDaysPerRollover: 'Số ngày gia hạn tối đa mỗi lần',
  creditSuspensionWarningDays: 'Cảnh báo tạm ngừng mua chịu sau',
  fullName: 'Họ tên', email: 'Email', phoneNumber: 'Số điện thoại', role: 'Vai trò', status: 'Trạng thái',
  creditLimit: 'Hạn mức tín dụng', personalLimit: 'Hạn mức cá nhân', outstandingAmount: 'Dư nợ',
  amount: 'Số tiền', totalAmount: 'Tổng tiền', quantity: 'Số lượng', baseQuantity: 'Số lượng đơn vị cơ sở',
  unitPrice: 'Đơn giá', price: 'Giá', oldLimit: 'Hạn mức cũ', newLimit: 'Hạn mức mới',
  name: 'Tên', sku: 'Mã sản phẩm', isActive: 'Đang hoạt động', isSellable: 'Được bán',
  customerGroupId: 'Nhóm khách hàng', creditTierId: 'Hạn mức tín dụng', reason: 'Lý do',
  orderNumber: 'Mã đơn hàng', paymentNumber: 'Mã thanh toán', stocktakeNumber: 'Mã kiểm kê',
  receiptNumber: 'Mã nhập kho', requiresLotTracking: 'Theo dõi lô', requiresExpiryDate: 'Theo dõi hạn sử dụng',
  reorderPoint: 'Ngưỡng nhập hàng', lowStockThreshold: 'Ngưỡng tồn kho thấp',
  quantityOnHand: 'Số lượng tồn kho', quantityReserved: 'Số lượng giữ chỗ', totalCostValue: 'Giá trị tồn kho',
  minStockLevelBase: 'Mức tồn kho tối thiểu', storeSku: 'Mã sản phẩm đại lý', lots: 'Các lô hàng',
  quantities: 'Số lượng các lô', packagings: 'Quy cách đóng gói', ingredients: 'Hoạt chất',
  months: 'Số tháng lùi', chargeInterest: 'Tính lãi cho tháng lùi thêm', reasonCode: 'Mã lý do',
  firstDueDate: 'Hạn kỳ đầu mới', payments: 'Các kỳ trả', entryNumber: 'Mã khoản nợ', dueDate: 'Hạn trả',
  scheduleRules: 'Lịch mua chịu', cutoffDay: 'Ngày chốt', minimumPrincipal: 'Gốc tối thiểu mỗi kỳ',
  allowedMonths: 'Kỳ hạn trả góp', limits: 'Giới hạn giãn lịch', maxMoves: 'Số lần giãn tối đa',
  maxAddedMonths: 'Tổng tháng giãn tối đa', maxTotalMonths: 'Tổng thời hạn trả góp (tháng)',
  exceedsTotalExtension: 'Vượt tổng thời gian gia hạn', monthlyInterestRate: 'Lãi trong hạn (%/tháng)',
  overdueMonthlyRate: 'Lãi trễ hạn (%/tháng)', overdueCreditBlockDays: 'Chặn mua chịu khi quá hạn trên (ngày)',
  preferredMonthlyRate: 'Lãi ưu đãi (%/tháng)', preferredMonths: 'Kỳ hạn trả góp riêng', preferenceUntil: 'Ngày hết ưu đãi',
  defaultFreeMonths: 'Số tháng miễn lãi mặc định', allowedInstallments: 'Kỳ hạn trả góp theo hạng',
  staffExtensionLimit: 'Số lần nhân viên được gia hạn theo hạng', useStoreFreeMonths: 'Dùng số tháng miễn lãi của cửa hàng',
  interestFreeMonths: 'Số tháng miễn lãi', defaultCreditLimit: 'Hạn mức mặc định',
  defaultPaymentTermDays: 'Kỳ hạn trả mặc định (ngày)', startDate: 'Ngày bắt đầu',
}

export function actorLabel(log: AuditLogResponse): string {
  return log.actorName || log.actorEmail || (log.actorUserId ? 'Tài khoản chưa có thông tin'
    : log.action.startsWith('AUTH_') ? 'Không xác định' : 'Hệ thống')
}

export function actionLabel(log: AuditLogResponse): string {
  return actionLabels[log.action] ?? log.action
}

export function eventStatus(log: AuditLogResponse): 'SUCCESS' | 'FAILURE' {
  return log.status ?? (log.action.endsWith('_FAILED') || log.action === 'AUTH_REFRESH_REUSE' ? 'FAILURE' : 'SUCCESS')
}

export function resourceLabel(log: AuditLogResponse): string {
  const keys = ['orderNumber', 'paymentNumber', 'stocktakeNumber', 'receiptNumber', 'movementNumber',
    'deliveryNumber', 'returnNumber', 'refundNumber', 'sku', 'name', 'fullName']
  for (const values of [log.newValues, log.oldValues]) {
    if (values && typeof values === 'object' && !Array.isArray(values)) {
      for (const key of keys) {
        const value = (values as Record<string, unknown>)[key]
        if (typeof value === 'string' && value.trim()) return value
      }
    }
  }
  return log.entityId ?? 'Không có mã đối tượng'
}

export function browserLabel(agent: string | null): string {
  if (!agent) return 'Không ghi nhận'
  const browsers: [RegExp, string][] = [[/Edg(?:e|A|iOS)?\/([\d.]+)/, 'Edge'], [/OPR\/([\d.]+)/, 'Opera'],
    [/Firefox\/([\d.]+)/, 'Firefox'], [/CriOS\/([\d.]+)/, 'Chrome'], [/Chrome\/([\d.]+)/, 'Chrome'],
    [/Version\/([\d.]+).*Safari\//, 'Safari']]
  const browser = browsers.find(([pattern]) => pattern.test(agent))
  const name = browser ? `${browser[1]} ${agent.match(browser[0])?.[1]}` : 'Trình duyệt/ứng dụng khác'
  const os = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iOS' : /Windows/.test(agent)
    ? 'Windows' : /Mac OS/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : ''
  return os ? `${name} · ${os}` : name
}

function flatten(value: unknown, path = '', result: Record<string, unknown> = Object.create(null)): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length) {
    for (const [key, entry] of Object.entries(value)) flatten(entry, path ? `${path}.${key}` : key, result)
  } else if (path || value != null) result[path || 'value'] = value
  return result
}

export function changeRows(log: AuditLogResponse) {
  const before = flatten(log.oldValues)
  const after = flatten(log.newValues)
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].map(path => ({
    path, label: path.split('.').map(key => Object.hasOwn(fieldLabels, key) ? fieldLabels[key] : key).join(' › '),
    before: before[path], after: after[path], changed: JSON.stringify(before[path]) !== JSON.stringify(after[path]),
  }))
}

export function valueLabel(value: unknown): string {
  if (value === undefined) return 'Chưa có'
  if (value === null) return 'Trống'
  if (value === '[REDACTED]') return 'Đã ẩn thông tin nhạy cảm'
  if (typeof value === 'boolean') return value ? 'Có' : 'Không'
  if (typeof value === 'object') return JSON.stringify(value, null, 2)
  return String(value)
}

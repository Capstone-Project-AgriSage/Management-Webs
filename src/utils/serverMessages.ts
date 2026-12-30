/**
 * Vietnamese text for the business-rule messages the backend sends in English (HTTP 400/403/409/422 `detail`).
 * Only known messages are translated; anything else is returned unchanged, so a new server message still shows
 * (in English) instead of being hidden. The backend message is the source of truth - keep these in step with it.
 */

import { formatVnd } from './money'

const EXACT: Record<string, string> = {
  'The operation key was already used with a different request.': 'Yêu cầu này đã được gửi với nội dung khác. Hãy đối chiếu chứng từ trước khi tạo thao tác mới.',
  'This bank transaction code was already recorded.': 'Mã giao dịch ngân hàng này đã được ghi nhận. Hãy kiểm tra phiếu chuyển khoản đã có.',
  'Header and body operation keys differ.': 'Mã thao tác trong yêu cầu không khớp. Vui lòng tải lại và kiểm tra chứng từ.',
  'Verify and supply the bank transaction code before confirming this receipt.': 'Hãy đối soát và nhập mã giao dịch ngân hàng trước khi duyệt phiếu này.',
  'The receipt already has a different bank transaction code.': 'Phiếu đã có mã giao dịch ngân hàng khác. Không thể thay mã khi duyệt.',
  'A posted receipt cannot acquire or change its bank transaction code.': 'Không thay mã ngân hàng của phiếu đã hạch toán. Cần đối soát lịch sử riêng.',
  // Debt input limits
  'The due date must be within three years of today.': 'Hạn trả phải trong vòng 3 năm so với hôm nay.',
  'A harvest lasts at most 365 days.': 'Thời gian thu hoạch không quá 365 ngày.',
  'The harvest must end within the next three years.': 'Ngày kết thúc thu hoạch không quá 3 năm kể từ hôm nay.',
  // Credit
  'Order amount must be non-negative money with at most two decimal places.': 'Giá trị đơn phải là số tiền không âm, tối đa hai chữ số thập phân.',
  'Invalid credit status.': 'Trạng thái tín dụng không hợp lệ.',
  'Credit tier code already exists.': 'Mã hạng tín dụng đã tồn tại.',
  'Unlink this tier from customer groups before deactivating it.': 'Hãy gỡ hạng này khỏi các nhóm khách hàng trước khi ngừng sử dụng.',
  'Credit tier or customer credit profile already exists.': 'Hạng tín dụng hoặc hồ sơ tín dụng của khách đã tồn tại.',
  'This customer already has a credit profile.': 'Khách hàng này đã có hồ sơ tín dụng.',
  'Choose a credit tier for this customer.': 'Hãy chọn hạng tín dụng cho khách hàng này.',
  'Credit tier must be active and belong to the active store.': 'Hạng tín dụng phải đang hoạt động và thuộc cửa hàng hiện tại.',
  'A reason is required for a credit change.': 'Cần nhập lý do khi thay đổi tín dụng.',
  'Walk-in customers cannot buy on credit.': 'Khách vãng lai không thể mua chịu.',
  'A walk-in customer cannot buy on credit.': 'Khách vãng lai không thể mua chịu.',
  'The order already has a credit reservation.': 'Đơn này đã được giữ hạn mức tín dụng.',
  'Payment does not cover the order total.': 'Số tiền thanh toán chưa đủ cho tổng giá trị đơn.',
  'Not enough sellable stock for the credit order.': 'Không đủ tồn kho có thể bán cho đơn chịu.',

  'The harvest must fit inside the crop season calendar.': 'Thời gian thu hoạch phải nằm trong thời gian mùa vụ.',
  'A closed crop season cannot change its seasonal rule.': 'Vụ mùa đã đóng, không thể thay đổi quy tắc nhập hàng.',
  'This crop season already has a seasonal rule.': 'Vụ mùa này đã có quy tắc nhập hàng. Hãy mở quy tắc hiện có để chỉnh sửa.',
  'This seasonal rule already belongs to another crop season.': 'Quy tắc nhập hàng này đã liên kết với một vụ mùa khác.',
  // Crop seasons
  'The crop season changed. Reload it before closing.': 'Vụ mùa vừa được thay đổi. Hãy tải lại rồi đóng vụ.',
  'The crop season changed. Reload it before saving.': 'Vụ mùa vừa được thay đổi. Hãy tải lại rồi lưu.',
  'Limit suggestions are only given for a closed season.': 'Chỉ có gợi ý hạn mức cho vụ đã đóng.',
  'The first season needs the date its order window opens (orderWindowStart).': 'Vụ đầu tiên cần ngày bắt đầu nhận đơn.',
  'A new season is added after the last one: its harvest must start after its order window opens.': 'Vụ mới được thêm sau vụ cuối: ngày bắt đầu thu hoạch phải sau ngày bắt đầu nhận đơn.',
  'Recorded debt can only be given a later due date, never an earlier one.': 'Khoản nợ đã ghi chỉ được dời sang hạn muộn hơn, không được sớm hơn.',
  'The linked seasonal rule does not belong to this store.': 'Quy tắc theo mùa đã chọn không thuộc cửa hàng này.',
  'The seasonal rule changed. Reload it before saving.': 'Quy tắc theo mùa vừa được thay đổi. Hãy tải lại rồi lưu.',
  'Every seasonal product must belong to the current store.': 'Mọi sản phẩm theo mùa phải thuộc cửa hàng hiện tại.',
  'The season does not exist in this store.': 'Vụ mùa không tồn tại trong cửa hàng này.',

  // Debt policy
  'The debt policy changed. Reload it before saving.': 'Chính sách công nợ vừa được thay đổi. Hãy tải lại rồi lưu.',
  'The rollover exceeds the per-rollover extension limit; only the store owner can confirm an override.': 'Vượt số ngày gia hạn tối đa mỗi lần. Chỉ chủ cửa hàng được xác nhận vượt giới hạn.',

  // Rollover
  'A rollover needs a hardship reason code: MAT_MUA, THIEN_TAI, KHO_KHAN or KHAC.': 'Gia hạn cần mã lý do: Mất mùa, Thiên tai, Kinh tế khó khăn hoặc Khác.',
  'Unknown reason code. Use MAT_MUA, THIEN_TAI, KHO_KHAN, TRI_AN, SAI_SOT, KHONG_THU_HOI or KHAC.': 'Mã lý do không hợp lệ.',
  'A rollover needs a note.': 'Gia hạn cần có ghi chú.',
  'The target season does not exist in this store.': 'Vụ đích không tồn tại trong cửa hàng này.',
  'Debt can only move to a later season.': 'Khoản nợ chỉ có thể chuyển sang một vụ sau.',
  'No open season has a later due date; add the next season first.': 'Chưa có vụ nào còn mở với hạn trả muộn hơn. Hãy thêm vụ kế tiếp trước.',

  // Debt entries, repayments, returns
  'Amount must be positive money with at most two decimal places.': 'Số tiền phải lớn hơn 0, tối đa hai chữ số thập phân.',
  'Debt actions require a reason.': 'Cần nhập lý do cho thao tác này.',
  'The new due date cannot be in the past.': 'Hạn trả mới không được ở trong quá khứ.',
  'Unknown debt action.': 'Thao tác công nợ không hợp lệ.',
  'Manual debt requires a reason.': 'Ghi nợ thủ công cần có lý do.',
  'A due date is required without a season.': 'Cần nhập hạn trả khi không chọn vụ mùa.',
  'A paid debt repayment must name its customer.': 'Khoản trả nợ phải chỉ rõ khách hàng.',
  'The customer has no debt account in this store.': 'Khách hàng chưa có sổ nợ tại cửa hàng này.',
  'Allocations must uniquely target open debts and cover the entire payment.': 'Số tiền này không trừ hết được vào các khoản nợ đang mở: có thể khách đã trả xong hoặc phiếu bị ghi trùng. Hãy kiểm tra sổ nợ; nếu ghi trùng thì từ chối phiếu. Khi tự chọn khoản, tổng phân bổ phải bằng số tiền trả.',
  "Debt allocation exceeds the customer's current outstanding debt.": 'Số tiền phân bổ vượt quá dư nợ hiện tại của khách.',
  'Debt adjustment requires a received return and cannot exceed its value.': 'Chỉ điều chỉnh nợ cho phiếu trả hàng đã nhận và không vượt quá giá trị phiếu.',
  'A DEBT_REPAYMENT needs a farmerProfileId.': 'Thanh toán nợ cần chỉ rõ khách hàng.',
  'Payment date cannot be in the future.': 'Ngày thanh toán không được ở tương lai.',
  'Payment must be positive and within current outstanding debt.': 'Số tiền trả phải lớn hơn 0 và không vượt quá dư nợ hiện tại.',
  'Rejection requires a reason.': 'Từ chối cần có lý do.',
  'Only bank debt receipts use manual confirmation or rejection.': 'Chỉ biên nhận trả nợ bằng chuyển khoản mới cần xác nhận hoặc từ chối thủ công.',
  'Only a debt repayment can be reversed.': 'Chỉ hủy ghi nhận được khoản trả công nợ.',
  'A payOS repayment was really received; it cannot be reversed.': 'Tiền payOS đã thật sự vào tài khoản nên không hủy ghi nhận được.',
  'Only a confirmed repayment without a refund can be reversed.': 'Chỉ hủy ghi nhận được khoản đã thu và chưa hoàn tiền.',
  'A debt of this repayment was written off afterwards; the repayment cannot be reversed.': 'Khoản nợ mà phiếu này trả đã được xóa sau đó nên không hủy ghi nhận được.',
  'Goods of this debt were returned or exchanged after the repayment; it cannot be reversed.': 'Đơn của khoản nợ này đã trả hoặc đổi hàng sau khi thu tiền nên không hủy ghi nhận được.',
  "The customer's debt changed at the same time; try again.": 'Công nợ của khách vừa thay đổi. Vui lòng thử lại.',
  'The statement cannot start in the future.': 'Ngày bắt đầu không được sau hôm nay.',
  'Only pending payments can be reviewed.': 'Chỉ duyệt được các khoản thanh toán đang chờ.',
  // Exchanges in one trip (EXCHANGES.md, 2026-12-07)
  'A one-trip exchange is collected by the driver who delivers the new goods.': 'Đổi tại nhà một chuyến: tài xế giao hàng mới nhận luôn hàng cũ, không phân công lấy hàng riêng.',
  'A one-trip exchange is received at the door, with the delivery.': 'Đổi tại nhà một chuyến: hàng cũ được nhận tại nhà khách cùng lúc giao hàng mới.',
  'An exchange hands over all the new goods at once, or records EXCHANGE_REFUSED.': 'Đổi hàng phải giao đủ hàng mới một lần, hoặc ghi nhận không đổi hàng.',
  'Choose the store owner or sales staff member who checked the old goods on the video call.': 'Chọn chủ cửa hàng hoặc nhân viên bán hàng đã kiểm tra hàng cũ qua video.',
  'The exchange was refused at the door: write why and attach a photo of the old goods.': 'Không đổi hàng: ghi lý do và đính kèm ảnh hàng cũ.',
  "Hand the cash refund to the customer and take the recipient's signature.": 'Đưa tiền hoàn cho khách và lấy chữ ký người nhận.',
  'EXCHANGE_REFUSED is only for the delivery of an exchange at home.': 'Lý do "không đổi hàng" chỉ dùng cho phiếu giao đổi hàng tại nhà.',
  'The store refunds this difference by bank transfer: choose BANK_TRANSFER and give the bank details.': 'Cửa hàng hoàn phần chênh lệch này bằng chuyển khoản: chọn Chuyển khoản và nhập thông tin ngân hàng.',
  'Cancel the delivery note of the replacement order first.': 'Hãy hủy phiếu giao của đơn thay thế trước.',
  'Only a completed exchange has a refund to transfer.': 'Chỉ yêu cầu đổi đã hoàn thành mới có tiền hoàn cần chuyển khoản.',
  'This exchange has no bank transfer waiting.': 'Yêu cầu đổi này không còn khoản chuyển khoản nào đang chờ.',
  'Attach the screenshot of the transfer.': 'Hãy đính kèm ảnh chuyển khoản.',
  'Switch to an exchange at home before approving it.': 'Hãy chuyển sang đổi tại nhà trước khi duyệt.',
  // Damaged goods on a delivery (FLOW_2 §8)
  "Receive and inspect the driver's goods before writing them off from store stock.": 'Hãy kiểm nhận hàng tài xế mang về kho trước khi xuất hủy.',
  "Receive the driver's goods at the store first, then write off the damaged goods or resolve the incident.": 'Hãy kiểm nhận hàng tài xế mang về kho trước, sau đó xuất hủy hàng hỏng hoặc xử lý sự cố.',
  "Damaged goods of this delivery go back to the store: receive the driver's goods, then deliver sound goods on a new delivery note.": 'Hàng hỏng của phiếu này phải mang về kho: kiểm nhận hàng trả về, rồi giao hàng lành bằng phiếu giao mới.',
  'Returned goods inspection requires an incident with its lot allocation and affected quantity.': 'Sự cố chưa ghi lô và số lượng hỏng: hãy lập phiếu điều chỉnh kho để xuất hủy.',
  'The replacement lot is not sellable for this product.': 'Lô thay thế không bán được cho sản phẩm này.',
  'The incident is already resolved.': 'Sự cố này đã được xử lý.',
  'Finish the active attempt before receiving returned goods.': 'Tài xế phải kết thúc lần giao trước khi cửa hàng nhận hàng về.',
  'The replacement order is already created; cancel the exchange instead.': 'Đơn thay thế đã được tạo; hãy hủy yêu cầu đổi thay vì đổi cách đổi.',
}

const CLOSING_REASONS: Record<string, string> = {
  ALREADY_CLOSED: 'vụ đã đóng',
  HARVEST_NOT_ENDED: 'vụ chưa hết thu hoạch',
  OPEN_ENTRIES: 'còn khoản nợ đang thu',
  OPEN_CREDIT_ORDERS: 'còn đơn chịu chưa xong',
}

/** Messages that carry a value (season code, number, date); the pattern captures it into the Vietnamese sentence. */
const PATTERNS: [RegExp, (...m: string[]) => string][] = [
  [/^The difference (\d+(?:\.\d+)?) added to debt exceeds the available credit (-?\d+(?:\.\d+)?); the exchange is refused\.$/, (_, d, a) =>
    `Không thể đổi: phần chênh lệch ${formatVnd(Number(d))} cộng vào nợ vượt hạn mức còn lại ${formatVnd(Math.max(0, Number(a)))} của khách.`],
  [/^The customer owes (\d+(?:\.\d+)?); the payment is (\d+(?:\.\d+)?)\.$/, (_, owed, paid) => Number(owed) <= 0
    ? 'Khách hiện không còn nợ, không thể thu thêm.'
    : `Số tiền thu ${formatVnd(Number(paid))} lớn hơn dư nợ hiện tại ${formatVnd(Number(owed))}.`],
  [/^Season '(.+)' is closed; debt cannot move into it\.$/, (_, c) => `Vụ '${c}' đã đóng, không thể chuyển nợ vào.`],
  [/^Season '(.+)' is closed; debt cannot be recorded in it\.$/, (_, c) => `Vụ '${c}' đã đóng, không thể ghi nợ vào.`],
  [/^Season '(.+)' is closed and can no longer change\.$/, (_, c) => `Vụ '${c}' đã đóng, không thể chỉnh sửa nữa.`],
  [/^A unit named '(.+)' already exists\.$/, (_, n) => `Đơn vị '${n}' đã có trong danh sách.`],
  [/^A unit with the same code already exists; try again\.$/, () => 'Đơn vị vừa được thêm bởi người khác, hãy thử lại.'],
  [/^Season code '(.+)' already exists in this store\.$/, (_, c) => `Mã vụ '${c}' đã tồn tại trong cửa hàng này.`],
  [/^The due date of season '(.+)' has passed; give a dueDate\.$/, (_, c) => `Hạn trả của vụ '${c}' đã qua, hãy nhập hạn trả cụ thể.`],
  [/^The harvest must start before the next season '(.+)' starts its harvest\.$/, (_, c) => `Ngày bắt đầu thu hoạch phải trước ngày bắt đầu thu hoạch của vụ kế tiếp '${c}'.`],
  [/^Season '(.+)' cannot be closed yet: (.+)\.$/, (_, c, r) => `Chưa thể đóng vụ '${c}': ${r.split(', ').map((x) => CLOSING_REASONS[x] ?? x).join('; ')}.`],
  [/^A new season opens its order window on (\d{4}-\d{2}-\d{2}), the harvest start of the last season \(no gap, no overlap\)\.$/, (_, d) => `Vụ mới bắt đầu nhận đơn vào ${d} (ngày bắt đầu thu hoạch của vụ cuối), không để hở hoặc chồng nhau.`],
  [/^Debt entry '(.+)' was already extended (\d+) time\(s\); the store owner decides further extensions\.$/, (_, n, k) => `Khoản nợ ${n} đã được gia hạn ${k} lần. Việc gia hạn tiếp theo do Chủ cửa hàng quyết định.`],
  [/^The new due date is more than (\d+) days after the original due date; confirm the override to go past the limit\.$/, (_, d) => `Hạn mới muộn hơn hạn gốc quá ${d} ngày. Hãy xác nhận cho phép vượt giới hạn để tiếp tục.`],
  [/^The new due date is more than (\d+) days after the original due date; only the store owner can extend further\.$/, (_, d) => `Hạn mới muộn hơn hạn gốc quá ${d} ngày. Chỉ Chủ cửa hàng mới được gia hạn thêm.`],
  [/^The season has (\d+) open entries; roll over at most (\d+) per call by listing entryIds\.$/, (_, n, m) => `Vụ có ${n} khoản nợ đang mở; mỗi lần chỉ gia hạn tối đa ${m} khoản. Hãy chọn bớt khoản.`],
]

export function translateServerMessage(message: string): string
export function translateServerMessage(message: string | undefined): string | undefined
export function translateServerMessage(message: string | undefined): string | undefined {
  if (!message) return message
  const text = message.trim()
  const exact = EXACT[text]
  if (exact) return exact
  for (const [pattern, build] of PATTERNS) {
    const m = pattern.exec(text)
    if (m) return build(...m)
  }
  return message
}

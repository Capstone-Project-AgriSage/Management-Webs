import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

// UI interaction checks against a built app and isolated API fixtures. Real API invariants have separate PostgreSQL tests.
const { chromium } = await import(pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href)
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const root = resolve('dist'), out = resolve('artifacts/sales-fulfillment-cod')
await mkdir(out, { recursive: true })
const base = 'http://127.0.0.1:5175'
const permissions = ['COUNTER_SALES.SELL','COUNTER_SALES.PREVIEW','ORDERS.CREATE','ORDERS.READ','ORDERS.CONFIRM','ORDERS.PICKUP','ORDERS.CANCEL','PAYMENTS.READ','PAYMENTS.RECEIVE_CASH','DELIVERIES.CREATE','DELIVERIES.READ','DELIVERIES.READ_LIST_FOR_ORDER','DELIVERIES.ASSIGN','DELIVERIES.UPDATE','DELIVERIES.DISPATCH','DELIVERIES.CANCEL','INVENTORY.READ','INVOICES.READ','INVOICES.CREATE']
const time = new Date().toISOString()
const product = { id:'sp1', storeProductId:'sp1', sku:'ACR', name:'Acrobat MZ 90/600WP', categoryId:'cat1', categoryName:'Thuốc bảo vệ thực vật', fromPrice:43500, imageUrl:null }
const packaging = { id:'pack1', unitName:'Gói', symbol:'gói', packagingName:'Gói 100 g', conversionToBase:1, isBaseUnit:true, price:43500 }
const paged = items => ({ items, page:1, pageSize:100, totalCount:items.length, totalPages:1 })
async function session(width=1440) {
  const context = await browser.newContext({ viewport:{ width, height:1000 } })
  await context.addInitScript(() => { localStorage.setItem('agrisage_token','test-sales'); window.invoicePrintCalls=0; window.print=()=>window.invoicePrintCalls++ })
  const state = { orders:[], deliveries:[], invoices:[], calls:[], remitted:false, bankVerified:false, holdCheckout:false, releaseCheckout:null, checkoutStarted:null, failDispatchOnce:false }
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname
    // Use the installed font for offline screenshots; never fetch third-party resources in this fixture.
    if (url.hostname==='fonts.googleapis.com' && url.search.includes('Material')) {
      const css=await readFile(resolve('node_modules/@material-symbols/font-400/outlined.css'),'utf8')
      return route.fulfill({contentType:'text/css',body:css.replace('./material-symbols-outlined.woff2',`${base}/test-icons.woff2`)})
    }
    if (url.origin !== base) return route.abort()
    if (path==='/test-icons.woff2') return route.fulfill({contentType:'font/woff2',body:await readFile(resolve('node_modules/@material-symbols/font-400/material-symbols-outlined.woff2'))})
    const json = data => route.fulfill({ contentType:'application/json', body:JSON.stringify(data) })
    if (!path.startsWith('/api/')) {
      const pathFile = resolve(root, extname(path) ? '.'+path : 'index.html')
      if (!pathFile.startsWith(root+sep)) return route.abort()
      try { return route.fulfill({ body:await readFile(pathFile), contentType:({'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'})[extname(pathFile)] || 'application/octet-stream' }) }
      catch { return route.fulfill({ status:404, body:'' }) }
    }
    if (path.includes('/realtime/')) return route.abort()
    const body=request.postData() ? JSON.parse(request.postData()) : null
    state.calls.push({ path, method:request.method(), body })
    if (path==='/api/auth/me') return json({ id:'staff1', fullName:'Nhân viên bán hàng', role:'SALES_STAFF', status:'ACTIVE' })
    if (path==='/api/me/permissions') return json({ permissions })
    if (path.endsWith('/unread-count')) return json({ count:0 })
    if (path==='/api/me/notifications') return json(paged([]))
    if (path==='/api/catalog/categories') return json([])
    if (path==='/api/catalog/products') return json(paged([product]))
    if (path==='/api/counter-sales/products/sp1') return json({ product: { ...product, packagings:[packaging], ingredients:[] }, stock: [{ productPackagingId: packaging.id, availableQuantity: 100, hasUnconfirmedLots: false }] })
    if (path==='/api/customers') return json(paged([{ id:'farmer1', fullName:'Huỳnh Thị Mai', phoneNumber:'0987774455', status:'ACTIVE', allowCreditPurchase:true }]))
    if (path==='/api/customers/farmer1/credit') return json({ farmerProfileId:'farmer1', status:'ACTIVE', availableCredit:10_000_000, creditLimit:10_000_000, overdueAmount:0, hasOverdueDebt:false })
    if (path==='/api/customers/farmer1/addresses') return json([])
    if (path==='/api/customers/farmer1/credit-plans/quote') return json({ amount:43500, receivedOn:time.slice(0,10), interestFreeMonths:1, monthlyInterestRate:1, overdueMonthlyRate:2, minInstallmentPrincipal:100000, termsKey:'cod-test-terms', eligible:true, reasonCode:'ELIGIBLE', availableCredit:10000000, overdueAmount:0, overdueCreditBlockDays:7, plans:[{plan:'END_OF_MONTH',installments:1,available:true,unavailableReason:null,totalInterest:0,totalAmount:43500,payments:[{number:1,dueDate:'2027-01-31',principal:43500,interest:0,total:43500}]}] })
    if (path==='/api/customers/farmer1/credit-eligibility') return json({ eligible:true, expectedDueDate:'2027-04-30', expectedCropSeason:{ id:'season1', name:'Đông Xuân' } })
    if (path==='/api/reports/counter-sales-today') return json({ date:time.slice(0,10), asOf:time, paidSalesRevenue:0, completedOrderCount:0, receivedAmount:0, creditSalesAmount:0 })
    const line = { storeProductId:'sp1', productPackagingId:'pack1', sku:product.sku, productName:product.name, packagingName:packaging.packagingName,
      quantity:1, conversionToBase:1, baseQuantity:1, suggestedUnitPrice:43500, unitPrice:43500, lineTotalAmount:43500, shortageBaseQuantity:0,
      lots:[{ inventoryLotId:'lot1', lotNumber:'ACR-2026', expiryDate:'2028-08-31', availableBaseQuantity:100, suggestedBaseQuantity:1 }] }
    if (path==='/api/counter-sales/preview') return json({ totalAmount:43500, priceListId:'price1', items:[line] })
    if (path==='/api/counter-sales/checkout') {
      if (state.holdCheckout) await new Promise(resolve=>{state.releaseCheckout=resolve;state.checkoutStarted?.()})
      const order = { ...body.order, id:`order${state.orders.length+1}`, orderNumber:'OD-20261209-0010', source:'COUNTER', status:body.defer?'PENDING_CONFIRMATION':body.order.fulfillmentType==='PICKUP'?'COMPLETED':'PREPARING',
        totalAmount:43500, subtotalAmount:43500, customerName:body.order.customerName || 'Khách lẻ', customerPhone:body.order.customerPhone, createdAt:time, createdBy:'staff1', version:1,
        items:[{ ...line, id:'item1', remainingBaseQuantity:body.handOver?0:1, fulfilledBaseQuantity:body.handOver?1:0, cancelledBaseQuantity:0, status:body.handOver?'FULFILLED':'PENDING' }] }
      state.orders.push(order); return json(order)
    }
    if (path==='/api/orders') return json(paged(state.orders))
    const order=state.orders[0]
    const money = order ? { orderId:order.id, orderTotal:43500, paidAmount:order.settlementType==='FULL_PAYMENT'&&order.status!=='PENDING_CONFIRMATION'?43500:0, remainingToPay:order.settlementType==='FULL_PAYMENT'&&order.status!=='PENDING_CONFIRMATION'?0:43500, availablePrepayment:0, payments:[], refunds:[] } : null
    if (path==='/api/payments/payos') return json({ paymentId:'payment1', paymentNumber:'PAY1', amount:43500, checkoutUrl:'https://pay.payos.vn/test', status:'PENDING' })
    if (path==='/api/payments/payment1/sync') return json({ id:'payment1', status:state.bankVerified?'PAID':'PENDING', amount:43500 })
    if (/\/api\/counter-sales\/[^/]+\/finish$/.test(path)) {
      assert.ok(state.bankVerified, 'The UI must wait for backend verification')
      order.status=order.fulfillmentType==='DELIVERY'?'PREPARING':'COMPLETED';return json(order)
    }
    if (/\/api\/orders\/[^/]+\/payments$/.test(path)) return json(money)
    if (/\/api\/orders\/[^/]+\/cancel$/.test(path)) { order.status='CANCELLED';return json({}) }
    if (/\/api\/orders\/[^/]+\/invoice$/.test(path)) {
      if (!state.invoices.length) state.invoices.push({ id:'invoice1', invoiceNumber:'INV1', orderId:order.id, totalAmount:43500, issuedAt:time,
        snapshot:{ version:1, store:{ name:'AgriSage',address:'Vĩnh Long' },cashierName:'Nhân viên',order:structuredClone(order),payments:money } })
      return json(state.invoices[0])
    }
    if (path==='/api/invoices') return json(paged(state.invoices))
    if (path==='/api/invoices/invoice1') return json(state.invoices[0])
    if (/\/api\/orders\/[^/]+\/fefo-suggestions$/.test(path)) return json({ orderId:order.id, items:[{ ...line, orderItemId:'item1', requiredBaseQuantity:1 }] })
    if (/\/api\/orders\/[^/]+\/deliveries$/.test(path)) return json(state.deliveries)
    if (/\/api\/orders\/[^/]+$/.test(path)) return json(order)
    if (path==='/api/deliveries/drivers') return json([{ userId:'driver1', fullName:'Lê Minh Tuấn', phoneNumber:'0900000103' }])
    if (path==='/api/deliveries' && request.method()==='POST') {
      const d={ id:'delivery1', deliveryNumber:'DL-20261209-0003', orderId:order.id, orderNumber:order.orderNumber, status:'ASSIGNED', assignedTo:{ userId:body.assignedToUserId, fullName:'Lê Minh Tuấn' },
        deliveryAddress:order.deliveryAddress, scheduledAt:body.scheduledAt, note:body.note, createdAt:time, items:[{ ...order.items[0], id:'di1', orderItemId:'item1', plannedQuantity:1, plannedBaseQuantity:1, deliveredBaseQuantity:0, remainingBaseQuantity:1, allocations:[{id:'allocation1',inventoryLotId:'lot1',lotNumber:'ACR-2026',expiryDate:'2028-08-31',allocatedBaseQuantity:1,deliveredBaseQuantity:0,releasedBaseQuantity:0,status:'ALLOCATED'}] }], attempts:[],
        payment:{ settlementType:'COD', orderTotal:43500, paidAmount:0, deliveryValue:43500, amountToCollect:43500, cashCollected:0, cashRemitted:0 } }
      state.deliveries.push(d);return json(d)
    }
    if (path==='/api/deliveries/delivery1') return json(state.deliveries[0])
    if (path==='/api/deliveries/delivery1/assign') { state.deliveries[0].status='ASSIGNED';state.deliveries[0].assignedTo={userId:body.assignedToUserId,fullName:'Lê Minh Tuấn'};return json(state.deliveries[0]) }
    if (path==='/api/deliveries/delivery1/schedule') { state.deliveries[0].scheduledAt=body.scheduledAt;state.deliveries[0].note=body.note;return json(state.deliveries[0]) }
    if (path==='/api/deliveries/delivery1/dispatch') { if(state.failDispatchOnce){state.failDispatchOnce=false;return route.fulfill({status:422,contentType:'application/json',body:JSON.stringify({title:'Không thể bàn giao',detail:'Kiểm tra lại hàng thực tế rồi thử bàn giao lại.'})})}; state.deliveries[0].status='OUT_FOR_DELIVERY';state.deliveries[0].issueStockMovementId='movement1';return json(state.deliveries[0]) }
    if (path==='/api/deliveries') return json(paged(state.deliveries))
    if (path.endsWith('/incidents')) return json([])
    if (path==='/api/payments/cod') return json([{ id:'col1', deliveryId:'delivery1', deliveryNumber:'DL-20261209-0003', driverUserId:'driver1', driverName:'Lê Minh Tuấn', amount:43500, remittedAmount:state.remitted?43500:0, collectedAt:time }])
    if (path==='/api/payments/cod/summary') return json([{ driverUserId:'driver1', driverName:'Lê Minh Tuấn', amountToCollect:43500, collected:43500, directToStore:0, cashHeld:state.remitted?0:43500, remitted:state.remitted?43500:0 }])
    if (path==='/api/payments/cod/history') return json(state.remitted ? [{ id:'remit1', collectionId:'col1', amount:43500, receiverName:'Nhân viên kiểm thử', receivedAt:time, note:null }] : [])
    if (path==='/api/payments/cod/remit') { state.remitted=true;return json(null) }
    if (path.startsWith('/api/reports/')) return json({ rows:[], current:{}, totals:{} })
    return json(paged([]))
  })
  const page=await context.newPage()
  page.setDefaultTimeout(15000)
  const errors=[]; page.on('pageerror',error=>errors.push(error.message))
  await page.goto(`${base}/sales/counter-sales`)
  await page.evaluate(()=>document.fonts.ready)
  await page.locator('.agrisage-counter-product').click()
  return { context, page, state, errors }
}
try {
  for (const width of [1440,390]) {
    const { context,page,state,errors }=await session(width)
    await page.getByRole('button',{name:'Thanh toán & bán hàng',exact:true}).click()
    const paymentPanel=page.getByRole('region',{name:'Thanh toán đơn hàng',exact:true})
    await paymentPanel.waitFor()
    assert.equal(await page.getByRole('dialog').count(),0,'Checkout is embedded in the POS panel')
    assert.ok(await paymentPanel.evaluate(node=>node.closest('.agrisage-counter-sales')!==null))
    assert.equal(state.orders.length,0)
    await paymentPanel.getByRole('button',{name:'Quay lại',exact:true}).click()
    await page.getByRole('heading',{name:/Đơn đang soạn/}).waitFor()
    assert.equal(await page.getByLabel(`Số lượng ${product.name}`,{exact:true}).inputValue(),'1')
    await page.getByRole('button',{name:'Thanh toán & bán hàng',exact:true}).click()
    await paymentPanel.waitFor()
    await page.getByRole('checkbox').check()
    await page.getByLabel('Tiền khách đưa',{exact:true}).fill('40000')
    assert.ok(await page.getByRole('button',{name:'Thu tiền & hoàn tất bán hàng',exact:true}).isDisabled())
    await page.getByLabel('Tiền khách đưa',{exact:true}).fill('50000')
    assert.match(await page.getByTestId('cash-change').innerText(), /6\.500/)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1))
    await page.screenshot({path:resolve(out,`payment-panel-${width}.png`),fullPage:false})
    state.holdCheckout=true
    const checkoutWaiting=new Promise(resolve=>{state.checkoutStarted=resolve})
    await page.getByRole('button',{name:'Thu tiền & hoàn tất bán hàng',exact:true}).click()
    await checkoutWaiting
    assert.ok(await paymentPanel.getByRole('button',{name:'Quay lại',exact:true}).isDisabled())
    assert.ok(await page.getByRole('radio',{name:'Chuyển khoản payOS',exact:true}).isDisabled())
    await page.keyboard.press('Escape')
    assert.equal(await paymentPanel.count(),1,'Payment stays visible while receiving money')
    state.holdCheckout=false;state.releaseCheckout()
    await page.getByRole('heading',{name:'Đã hoàn tất bán hàng'}).waitFor()
    const call=state.calls.find(c=>c.path==='/api/counter-sales/checkout')
    assert.equal(call.body.collectCash,true); assert.equal(call.body.handOver,true); assert.ok(call.body.operationKey)
    await page.screenshot({path:resolve(out,'pickup-completed.png'),fullPage:true})
    await page.getByRole('button',{name:'Xem / In hóa đơn',exact:true}).click()
    await page.getByRole('heading',{name:'HÓA ĐƠN BÁN HÀNG',exact:true}).waitFor()
    await page.getByRole('button',{name:'In hóa đơn',exact:true}).click()
    assert.equal(await page.evaluate(()=>window.invoicePrintCalls),1)
    assert.equal(state.calls.filter(c=>c.path==='/api/counter-sales/checkout').length,1)
    await page.screenshot({path:resolve(out,'invoice-print-preview.png'),fullPage:true})
    assert.deepEqual(errors,[]);await context.close()
  }
  // Both credit paths use the registered customer's current credit eligibility, without receiving cash.
  for (const deliver of [false,true]) {
    const { context,page,state,errors }=await session()
    await page.getByRole('tab',{name:'Khách quen',exact:true}).click()
    await page.getByRole('textbox',{name:'Tìm khách quen'}).fill('Mai')
    await page.getByRole('option',{name:/Huỳnh Thị Mai/}).click()
    await page.getByRole('radio',{name:/Mua chịu/}).check()
    await page.getByRole('radiogroup',{name:'Cách trả',exact:true}).getByRole('radio').first().check()
    await page.getByRole('checkbox',{name:/Đã đọc lịch trả/}).check()
    if (deliver) {
      await page.getByRole('radio',{name:/Giao tận nơi/}).check()
      await page.getByRole('textbox',{name:'Số nhà, ấp, đường',exact:true}).fill('Ấp Vĩnh Thuận')
      await page.getByRole('textbox',{name:'Tỉnh/thành phố',exact:true}).fill('Vĩnh Long')
    }
    await page.getByRole('button',{name:deliver?'Xác nhận đơn mua chịu':'Xác nhận bán chịu',exact:true}).click()
    if (deliver) await page.getByRole('heading',{name:'Chuẩn bị & giao hàng'}).waitFor()
    else {
      await page.getByRole('checkbox').check()
      await page.getByRole('button',{name:'Xác nhận bán chịu & bàn giao',exact:true}).click()
      await page.getByRole('heading',{name:'Đã hoàn tất bán hàng'}).waitFor()
    }
    const checkout=state.calls.find(c=>c.path==='/api/counter-sales/checkout')
    assert.equal(checkout.body.order.settlementType,'CREDIT');assert.equal(!!checkout.body.collectCash,false)
    assert.equal(checkout.body.order.creditPlan.plan,'END_OF_MONTH');assert.equal(checkout.body.order.creditPlan.termsAccepted,true);assert.equal(checkout.body.order.creditPlan.termsKey,'cod-test-terms')
    await page.screenshot({path:resolve(out,deliver?'credit-delivery-preparing.png':'credit-pickup-completed.png'),fullPage:true})
    assert.deepEqual(errors,[]);await context.close()
  }
  {
    const { context,page,state,errors }=await session()
    const deliveryOption = page.getByRole('radio',{name:/Giao tận nơi/})
    assert.equal(await deliveryOption.isDisabled(), true, 'walk-in customers cannot request delivery')
    await page.getByRole('tab',{name:'Khách quen',exact:true}).click()
    await page.getByRole('textbox',{name:'Tìm khách quen'}).fill('Mai')
    await page.getByRole('option',{name:/Huỳnh Thị Mai/}).click()
    await deliveryOption.check()
    await page.getByRole('textbox',{name:'Người nhận',exact:true}).fill('Huỳnh Thị Mai')
    await page.getByRole('textbox',{name:'SĐT người nhận',exact:true}).fill('0987774455')
    await page.getByRole('textbox',{name:'Số nhà, ấp, đường',exact:true}).fill('Ấp Vĩnh Thuận')
    await page.getByRole('textbox',{name:'Tỉnh/thành phố',exact:true}).fill('Vĩnh Long')
    await page.getByRole('button',{name:'Thanh toán & tạo đơn',exact:true}).click()
    await page.getByRole('radio',{name:'Chuyển khoản payOS',exact:true}).check()
    await page.getByRole('button',{name:'Tạo thanh toán payOS',exact:true}).click()
    await page.getByText('Đang chờ hệ thống xác minh giao dịch…',{exact:true}).waitFor()
    assert.equal(state.calls.some(c=>c.path.endsWith('/finish')),false)
    assert.equal(state.orders[0].status,'PENDING_CONFIRMATION')
    await page.screenshot({path:resolve(out,'prepaid-awaiting-verification.png'),fullPage:true})
    state.bankVerified=true
    await page.getByRole('heading',{name:'Chuẩn bị & giao hàng'}).waitFor()
    assert.equal(state.calls.filter(c=>c.path.endsWith('/finish')).length,1)
    assert.equal(state.calls.some(c=>c.path==='/api/payments/cash'),false)
    await page.getByRole('button',{name:'Thao tác chuẩn bị & giao hàng',exact:true}).click()
    await page.getByRole('menuitem',{name:'Hủy đơn hàng',exact:true}).click()
    await page.getByRole('textbox',{name:'Lý do hủy đơn'}).fill('Khách hủy trước khi xuất kho')
    await page.getByRole('button',{name:'Xác nhận hủy',exact:true}).click()
    await page.waitForURL(/orders\?open=/)
    assert.equal(state.orders[0].status,'CANCELLED')
    assert.deepEqual(errors,[]);await context.close()
  }
  for (const width of [1440,390]) {
    const { context,page,state,errors }=await session(width)
    const deliveryOption = page.getByRole('radio',{name:/Giao tận nơi/})
    assert.equal(await deliveryOption.isDisabled(), true, 'walk-in customers cannot request delivery')
    await page.getByRole('tab',{name:'Khách quen',exact:true}).click()
    await page.getByRole('textbox',{name:'Tìm khách quen'}).fill('Mai')
    await page.getByRole('option',{name:/Huỳnh Thị Mai/}).click()
    await deliveryOption.check()
    await page.getByRole('textbox',{name:'Người nhận',exact:true}).fill('Huỳnh Thị Mai')
    await page.getByRole('textbox',{name:'SĐT người nhận',exact:true}).fill('0987774455')
    await page.getByRole('textbox',{name:'Số nhà, ấp, đường',exact:true}).fill('Ấp Vĩnh Thuận')
    await page.getByRole('textbox',{name:'Tỉnh/thành phố',exact:true}).fill('Vĩnh Long')
    await page.getByRole('radio',{name:/Thanh toán khi nhận hàng/}).check()
    await page.getByRole('button',{name:'Tạo đơn & xác nhận',exact:true}).click()
    let workspace=page.getByRole('dialog',{name:'Chuẩn bị & giao hàng',exact:true})
    await workspace.waitFor()
    assert.equal(state.orders[0].settlementType,'COD')
    assert.equal(state.calls.some(c=>c.path==='/api/payments/cash'),false)
    assert.equal(await page.getByRole('dialog').count(),1)
    await page.getByRole('combobox',{name:'Tài xế phụ trách',exact:true}).selectOption('driver1')
    const originalPopup=await workspace.elementHandle()
    assert.equal(await workspace.getByRole('listitem').count(),4)
    assert.ok(await page.getByRole('button',{name:'Phân công & bàn giao ngay',exact:true}).isDisabled())
    await page.locator('.pointer-events-auto[role="status"]').last().waitFor({state:'hidden'})
    await page.screenshot({path:resolve(out,`unified-preparing-${width}.png`),fullPage:false})
    if(width===1440){
      await page.getByRole('button',{name:'Ngày mai',exact:true}).click()
      await page.getByRole('combobox',{name:'Ngày giờ giao dự kiến (giờ)',exact:true}).selectOption('07')
      await page.getByRole('textbox',{name:'Ghi chú cho tài xế',exact:true}).fill('Gọi khách trước 15 phút')
      await page.getByRole('button',{name:'Lưu phân công',exact:true}).click()
      await page.getByText('Đã lưu phân công. Hàng vẫn đang giữ trong kho, chưa xuất kho.',{exact:true}).waitFor()
      assert.equal(state.calls.filter(c=>c.path.endsWith('/dispatch')).length,0)
      assert.equal(state.deliveries[0].status,'ASSIGNED')
      assert.ok(await originalPopup.evaluate(el=>el.isConnected),'Saving must retain the same popup')
      assert.equal(await page.getByRole('dialog').count(),1)
      await page.screenshot({path:resolve(out,'unified-waiting-1440.png'),fullPage:false})
      await page.keyboard.press('Escape')
      await page.getByRole('button',{name:'Chuẩn bị & giao hàng',exact:true}).click()
      await workspace.waitFor()
      await page.getByRole('button',{name:'Xuất kho & bàn giao',exact:true}).waitFor()
      assert.equal(state.calls.filter(c=>c.path==='/api/deliveries'&&c.method==='POST').length,1)
      await page.keyboard.press('Escape')
      await page.goto(`${base}/sales/deliveries?open=delivery1`)
      await page.getByRole('heading',{name:'Chuẩn bị & giao hàng',exact:true}).waitFor()
      workspace=page.getByRole('dialog',{name:'Chuẩn bị & giao hàng',exact:true})
      state.failDispatchOnce=true
      await page.getByRole('checkbox',{name:'Đã chuẩn bị và bàn giao hàng thực tế',exact:true}).check()
      await page.getByRole('button',{name:'Xuất kho & bàn giao',exact:true}).click()
      await page.getByRole('alert').filter({hasText:'Đã giữ phiếu'}).waitFor()
      assert.equal(state.deliveries[0].status,'ASSIGNED')
      assert.equal(state.calls.filter(c=>c.path==='/api/deliveries'&&c.method==='POST').length,1)
      await page.getByRole('button',{name:'Xuất kho & bàn giao',exact:true}).click()
    }else{
      await page.getByRole('checkbox',{name:'Đã chuẩn bị và bàn giao hàng thực tế',exact:true}).check()
      await page.getByRole('button',{name:'Phân công & bàn giao ngay',exact:true}).click()
      assert.ok(await originalPopup.evaluate(el=>el.isConnected),'Immediate handover must retain the same popup')
    }
    await page.getByText('Đã xuất kho & bàn giao. Tài xế đang giao hàng.',{exact:true}).waitFor()
    assert.equal(state.deliveries[0].status,'OUT_FOR_DELIVERY')
    assert.equal(state.calls.filter(c=>c.path==='/api/deliveries'&&c.method==='POST').length,1)
    assert.equal(state.calls.filter(c=>c.path.endsWith('/dispatch')).length,width===1440?2:1)
    assert.equal(await page.getByRole('dialog').count(),1)
    assert.equal(await page.getByRole('button',{name:'Xuất kho & bàn giao',exact:true}).count(),0)
    assert.ok(await page.getByRole('combobox',{name:'Tài xế phụ trách',exact:true}).isDisabled())
    await page.screenshot({path:resolve(out,`unified-dispatched-${width}.png`),fullPage:false})
    assert.ok(await workspace.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    await page.goto(`${base}/sales/orders?open=${state.orders[0].id}`)
    const steps=page.getByTestId('order-steps').getByRole('listitem')
    await steps.first().waitFor();assert.equal(await steps.count(),4)
    if(width===1440){
      await page.goto(`${base}/sales/payments`)
      await page.getByRole('tab',{name:'Đối soát COD',exact:true}).click()
      await page.getByRole('button',{name:'Chọn toàn bộ tiền chưa bàn giao'}).click()
      await page.getByRole('button',{name:/Xác nhận đã nhận/}).click()
      assert.ok(await page.getByRole('button',{name:/Xác nhận đã nhận/}).isDisabled())
      assert.equal(state.calls.filter(c=>c.path==='/api/payments/cod/remit').length,1)
    }
    assert.deepEqual(errors,[]);await context.close()
  }
  console.log('PASS: five POS flows, one persistent delivery popup, save for later without issue, immediate handover, reopen saved note, retry failed dispatch without duplicate delivery, cash change/busy lock and COD remittance at 1440px/390px.')
} finally { await browser.close() }

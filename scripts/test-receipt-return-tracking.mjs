import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const {chromium}=await import(pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href)
const browser=await chromium.launch({headless:true,channel:'msedge'})
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:55185'
const out='../outputs/nhap-hang-mau-20261207'
const pageData=items=>({items,page:1,pageSize:10,totalCount:items.length,totalPages:1})
const demand={receiptItemId:'original-item',storeProductId:'product',productName:'Phân hữu cơ vi sinh cải tạo đất',lotNumber:'LO-A',unitCode:'BAG',conversionToBase:20,returnedBaseQuantity:100,requestedBaseQuantity:100,deliveredBaseQuantity:0,remainingBaseQuantity:100}
const cases=[['waiting','WAITING',100,0],['partial','PARTIAL',200,120],['complete','COMPLETED',40,40]].map(([id,status,requested,delivered],index)=>({id,returnNumber:'RTN-000'+(index+1),receiptId:'receipt-'+index,receiptNumber:'GR-000'+(index+1),supplierId:'supplier',supplierName:'Công ty TNHH Vật tư Nông nghiệp An Phú',source:index?'STOCK':'REJECTED_GOODS',resolution:'REPLACEMENT',status,returnedAt:'2026-12-07T08:00:00+07:00',expectedOn:'2026-12-10',reason:'Hàng rách bao, cần thay thế',lines:[{...demand,requestedBaseQuantity:requested,returnedBaseQuantity:requested,deliveredBaseQuantity:delivered,remainingBaseQuantity:requested-delivered}],deliveries:[]}))
const stockRows=cases.map((row,index)=>({id:row.receiptId,receiptNumber:row.receiptNumber,supplierId:row.supplierId,supplierName:row.supplierName,status:'CONFIRMED',receivedAt:row.returnedAt,itemCount:2,totalAmount:9793093,pendingRejected:index?[]:[{unitCode:'BAG',quantity:5}],replacementStatus:row.status,replacementRemaining:[{unitCode:'BAG',quantity:row.lines[0].remainingBaseQuantity/20}]}))
const sources=[2,3].map((qty,index)=>({id:'source-'+index,receiptNumber:'GR-BU-000'+(index+1),supplierId:'supplier',supplierName:cases[0].supplierName,status:'CONFIRMED',receivedAt:'2026-12-07T14:00:00+07:00',sourceType:'MANUAL',items:[{id:'new-item-'+index,storeProductId:'product',productPackagingId:'bag',supplierLotNumber:'BU-'+(index+1),baseQuantity:qty*20,replacementAllocatedBaseQuantity:0,receivedQuantity:qty+(index?1:0),rejectedQuantity:index?1:0,conversionToBaseSnapshot:20,unitCode:'BAG',unitName:'Bao'}]}))
const products=['Maxsuran 80WG - trị sọc lá bắp','Asusu 20WP - trị đốm đen vi khuẩn xoài','Phân hữu cơ vi sinh cải tạo đất']
const dense={id:'dense',receiptNumber:'GR-DENSE',supplierId:'supplier',supplierName:cases[0].supplierName,status:'CONFIRMED',sourceType:'EXCEL_TEMPLATE',receivedAt:cases[0].returnedAt,totalAmount:6000000,items:products.flatMap((name,p)=>[1,2].map((lot)=>({id:`dense-${p}-${lot}`,storeProductId:'p'+p,productPackagingId:'pack'+p,productName:name,sku:'SKU-'+p,packagingName:p===2?'Bao 20 kg':'Hộp 50 gói',unitName:p===2?'Bao':'Hộp',unitCode:p===2?'BAG':'BOX',receivedQuantity:lot===1?60:40,rejectedQuantity:0,conversionToBaseSnapshot:20,baseQuantity:(lot===1?60:40)*20,purchaseUnitCost:10000,lineTotalAmount:(lot===1?60:40)*10000,supplierLotNumber:`LO-${p}-${lot}`,expiryDate:'2028-12-01',manufacturingDate:'2026-12-01'})))}
const posts=[];let fail=true;let missingReturnsApi=false
try {
 const context=await browser.newContext({viewport:{width:1366,height:1100}})
 await context.addInitScript(()=>localStorage.setItem('agrisage_token','test'))
 await context.route('**/api/**',async route=>{
  const url=new URL(route.request().url()),path=url.pathname
  if(!path.startsWith('/api/'))return route.continue()
  const send=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)})
  if(path.includes('/realtime/'))return route.abort()
  if(path==='/api/auth/me')return send({id:'owner',fullName:'Chủ cửa hàng',role:'STORE_OWNER',status:'ACTIVE'})
  if(path==='/api/me/permissions')return send({permissions:['GOODS_RECEIPTS.READ','GOODS_RECEIPTS.IMPORT','GOODS_RECEIPTS.CREATE','GOODS_RECEIPTS.CONFIRM','INVENTORY.READ']})
  if(path==='/api/goods-receipts/returns/waiting/order-excel')return route.fulfill({status:200,contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',headers:{'Content-Disposition':'attachment; filename=Giao-bu-test.xlsx'},body:Buffer.from('excel-download-fixture')})
  if(path==='/api/goods-receipts/returns') {
   if(missingReturnsApi)return send({title:'Not Found'},404)
   const term=url.searchParams.get('search')||''
   const scoped=cases.filter(row=>(row.returnNumber+row.receiptNumber+row.supplierName).includes(term))
   const items=scoped.filter(row=>!url.searchParams.get('status')||row.status===url.searchParams.get('status'))
   return send({data:pageData(items),summary:{waiting:scoped.filter(row=>row.status==='WAITING').length,partial:scoped.filter(row=>row.status==='PARTIAL').length,completed:scoped.filter(row=>row.status==='COMPLETED').length}})
  }
  if(path==='/api/goods-receipts/returns/waiting/receipts') {
   const body=route.request().postDataJSON();posts.push(body)
   if(fail){fail=false;return send({detail:'Thử lại giao dịch.'},409)}
   return send({...sources[0],status:'DRAFT',items:[],totalAmount:0,originalReceiptId:'receipt-0',originalReceiptNumber:'GR-0001',replacementReturnId:'waiting'})
  }
  if(path==='/api/goods-receipts')return send(pageData(url.searchParams.has('supplierId')?sources:stockRows))
  if(path==='/api/goods-receipts/dense')return send(dense)
  const source=sources.find(row=>path==='/api/goods-receipts/'+row.id);if(source)return send({...source,status:'DRAFT',items:[],totalAmount:0,originalReceiptId:'receipt-0',originalReceiptNumber:'GR-0001',replacementReturnId:'waiting'})
  return send(path.endsWith('/unread-count')?{count:0}:pageData([]))
 })
 const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message))
 await page.goto(base + '/agent/purchases/receipts')
 await page.getByText('Chờ xử lý 5 bao',{exact:true}).waitFor();await page.getByText('Phải giao bù 5 bao',{exact:true}).waitFor()
 await page.screenshot({path:out+'/receipt-status-followups.png'})
 missingReturnsApi=true
 await page.getByRole('tab',{name:'Trả hàng & Giao bù',exact:true}).click()
 const table=page.getByRole('table',{name:'Trả hàng và giao bù',exact:true})
 await page.getByRole('alert').filter({hasText:'chưa có trên máy chủ hiện tại'}).waitFor()
 await table.getByText('Chưa tải được dữ liệu trả hàng và giao bù.',{exact:true}).waitFor()
 assert.equal(await page.getByText('Chưa có phiếu trả hàng phù hợp.',{exact:true}).count(),0)
 missingReturnsApi=false
 await page.getByRole('button',{name:'Thử lại',exact:true}).click()
 await table.getByText('RTN-0001',{exact:true}).waitFor()
 assert.equal(await table.getByRole('row').count(),4)
 await page.screenshot({path:out+'/return-tracking-desktop.png'})
 await page.getByRole('tab',{name:'Chờ giao bù',exact:true}).click()
 await table.getByText('RTN-0001',{exact:true}).waitFor();assert.equal(await table.getByRole('row').count(),2)
 await page.getByRole('tab',{name:'Tất cả',exact:true}).click()
 await table.getByText('RTN-0002',{exact:true}).waitFor()
 await table.getByRole('button',{name:'RTN-0001',exact:true}).click()
 const dialog=page.getByRole('dialog',{name:'Trả hàng & Giao bù',exact:true})
 assert.equal(await dialog.getByRole('combobox').count(),0)
 assert.equal(await dialog.getByPlaceholder('Nhập mã để tìm trong toàn bộ phiếu nhập').count(),0)
 const downloadEvent=page.waitForEvent('download'); await dialog.getByRole('button',{name:'Tải Excel gửi nhà cung cấp',exact:true}).click(); const downloaded=await downloadEvent; assert.equal(downloaded.suggestedFilename(),'Giao-bu-test.xlsx'); await downloaded.cancel(); assert.equal(await dialog.getByRole('button',{name:'Nhập Excel giao bù',exact:true}).count(),1)
 const create=dialog.getByRole('button',{name:'Tạo phiếu nhập giao bù',exact:true})
 await page.screenshot({path:out+'/auto-replacement-create-desktop.png'})
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await create.click();await dialog.getByRole('alert').waitFor();await create.click()
 await page.waitForURL('**/receipts/source-0')
 assert.deepEqual(posts[0],posts[1]);assert.equal(Object.keys(posts[1]).join(','),'operationKey')
 await page.getByText('Hàng đạt sẽ tự cập nhật vào yêu cầu giao bù khi xác nhận.',{exact:false}).waitFor()
 await page.goto(base + '/agent/purchases/receipts/dense')
 const quality=page.getByLabel('Kiểm nhận chất lượng theo lô',{exact:true})
 await quality.getByRole('heading',{name:'Các dòng hàng (3 sản phẩm)',exact:true}).waitFor()
 assert.equal(await quality.getByRole('table').count(),3)
 assert.equal(await quality.getByRole('columnheader',{name:'Nhận',exact:true}).count(),3)
 assert.equal(await quality.getByRole('columnheader',{name:'Thao tác',exact:true}).count(),0)
 await page.setViewportSize({width:1366,height:1100})
 await quality.getByRole('table').first().scrollIntoViewIfNeeded()
 await page.screenshot({path:out+'/quality-compact-three-products.png'})
 const height=await quality.locator('article').evaluateAll(els=>els.reduce((sum,el)=>sum+el.getBoundingClientRect().height,0))
 assert.ok(height<800,`Product tables should be compact: ${height}px`)
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 assert.deepEqual(errors,[])
 console.log('PASS receipt states; return tab filters/counts; new receipt from request, automatic origin, duplicate retry; three compact product tables; mobile')
} finally {await browser.close()}

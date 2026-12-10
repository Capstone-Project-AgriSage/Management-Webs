import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {mkdir} from 'node:fs/promises'
const {chromium}=await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser=await chromium.launch({headless:true,channel:'msedge'})
const out='../outputs/nhap-hang-mau-20261207'
await mkdir(out,{recursive:true})
const header={supplierId:'supplier',receivedAt:'2026-12-07T00:00:00+07:00',supplierInvoiceNumber:'QC-100',supplierInvoiceDate:'2026-12-07',supplierDeliveryReference:'GH-QC-100'}
const rows=[{rowNumber:6,quantity:60,rejectedQuantity:2,acceptedQuantity:58,lotNumber:'LO-A',expiryDate:'2028-12-01',lineTotalAmount:5978941.02,qualityNote:'2 bao rách, chờ xử lý'},
 {rowNumber:7,quantity:40,rejectedQuantity:3,acceptedQuantity:37,lotNumber:'LO-B',expiryDate:'2029-03-01',lineTotalAmount:3814152.03,qualityNote:'3 bao ẩm mốc, chờ xử lý'}]
 .map(row=>({...row,sku:'PB-HUUCO-20',storeProductId:'product',productPackagingId:'pack',productName:'Phân hữu cơ vi sinh cải tạo đất',packaging:'Bao 20 kg',unitCost:103085.19,manufactureDate:'2026-12-01',errors:[],approvalReasons:[]}))
let confirmed=false
let legacy=false
let qualityFieldsPresent=true
const handled={}
const handlingRequests=[]
const receipt=()=>({id:'quality-receipt',receiptNumber:'GR-QC-100',...header,supplierName:'Công ty TNHH Vật tư Nông nghiệp An Phú',status:confirmed?'CONFIRMED':'DRAFT',sourceType:'EXCEL_TEMPLATE',totalAmount:9793093.05,subtotalAmount:9793093.05,createdBy:'owner',items:rows.map((row,index)=>({id:'item-'+index,storeProductId:'product',productPackagingId:'pack',productName:row.productName,sku:row.sku,packagingName:row.packaging,unitName:'Bao',unitCode:'BAG',receivedQuantity:row.quantity,rejectedQuantity:row.rejectedQuantity,acceptedQuantity:row.acceptedQuantity,qualityNote:row.qualityNote,supplierLotNumber:row.lotNumber,expiryDate:row.expiryDate,manufacturingDate:row.manufactureDate,conversionToBaseSnapshot:20,baseQuantity:row.acceptedQuantity*20,purchaseUnitCost:row.unitCost,lineTotalAmount:row.lineTotalAmount}))})
try {
 const context=await browser.newContext({viewport:{width:1366,height:1100}})
 await context.addInitScript(()=>localStorage.setItem('agrisage_token','quality-test'))
 await context.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname
  if(!path.startsWith('/api/'))return route.continue()
  const json=value=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(value)})
  if(path.includes('/realtime/'))return route.abort()
  if(path==='/api/auth/me')return json({id:'owner',fullName:'Chủ cửa hàng',role:'STORE_OWNER',status:'ACTIVE'})
  if(path==='/api/me/permissions')return json({permissions:['REPLENISHMENT.READ','INVENTORY.READ','GOODS_RECEIPTS.READ','GOODS_RECEIPTS.IMPORT','GOODS_RECEIPTS.PREVIEW_IMPORT','GOODS_RECEIPTS.UPDATE','GOODS_RECEIPTS.DELETE','GOODS_RECEIPTS.ADD_ITEM','GOODS_RECEIPTS.CONFIRM']})
  if(path==='/api/goods-receipts/quality-receipt/rejected-returns') {
   const body=route.request().postDataJSON();handlingRequests.push(body)
   for(const line of body.lines) {
    const previous=handled[line.receiptItemId]||{returned:0,replacement:0}
    handled[line.receiptItemId]={returned:previous.returned+line.quantity,replacement:previous.replacement+(body.resolution==='REPLACEMENT'?line.quantity:0)}
   }
   const value=receipt()
   value.items=value.items.map(item=>({...item,returnedRejectedQuantity:handled[item.id]?.returned||0,replacementRequestedQuantity:handled[item.id]?.replacement||0}))
   return json(value)
  }
  if(path==='/api/goods-receipts/import/preview')return json({header,supplierName:'Công ty TNHH Vật tư Nông nghiệp An Phú',fileName:'100-bao-2-lo.xlsx',rowCount:2,validRowCount:2,subtotalAmount:9793093.05,rows})
  if(path==='/api/goods-receipts/import'||path==='/api/goods-receipts/quality-receipt') {
   const value=receipt()
   value.items=value.items.map(item=>({...item,returnedRejectedQuantity:handled[item.id]?.returned||0,replacementRequestedQuantity:handled[item.id]?.replacement||0}))
   if(legacy) {
    value.items=value.items.map((item,index)=>{
     const quantity=index===0?10:14
     const updated={...item,receivedQuantity:quantity,rejectedQuantity:0,acceptedQuantity:quantity,qualityNote:null,baseQuantity:quantity*20,lineTotalAmount:quantity*103085.19,returnedRejectedQuantity:0,replacementRequestedQuantity:0}
     if(!qualityFieldsPresent) {delete updated.rejectedQuantity;delete updated.acceptedQuantity;delete updated.qualityNote}
     return updated
    })
    value.receiptNumber='GR-20261207-0003';value.totalAmount=2474044.56;value.subtotalAmount=2474044.56
   }
   return json(value)
  }
  return json(path.endsWith('/unread-count')?{count:0}:{items:[],page:1,pageSize:10,totalCount:0})
 })
 const page=await context.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message))
 await page.goto((process.env.UI_TEST_URL||'http://127.0.0.1:55185')+'/agent/purchases/receipts/import')
 await page.locator('#im-file').waitFor({state:'attached'}).catch(async error=>{console.log(page.url(),await page.locator('body').innerText(),errors);throw error})
 await page.locator('#im-file').setInputFiles({name:'100-bao-2-lo.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from('server-parsed')})
 const quality=page.getByLabel('Kiểm nhận chất lượng theo lô',{exact:true})
 await quality.getByRole('heading',{name:'Tổng quan nhận hàng',exact:true}).waitFor()
 await quality.getByRole('heading',{name:'Các dòng hàng (1 sản phẩm)',exact:true}).waitFor()
 assert.ok(await quality.getByText('95 Bao 20 kg',{exact:true}).count()>=2)
 await quality.getByRole('img',{name:'95% đạt, 5% lỗi',exact:true}).waitFor()
 await quality.getByText('LO-A',{exact:true}).waitFor();await quality.getByText('LO-B',{exact:true}).waitFor()
 await page.screenshot({path:out+'/quality-preview-desktop.png'})
 await page.locator('.receipt-import-content').evaluate(el=>el.scrollTop=el.scrollHeight)
 await page.screenshot({path:out+'/quality-preview-lots.png'})
 await page.getByRole('button',{name:'Tạo phiếu nhập hàng',exact:true}).click()
 await page.waitForURL('**/receipts/quality-receipt')
 await page.getByRole('button',{name:'Sửa lô LO-A',exact:true}).waitFor()
 await page.getByRole('button',{name:'Sửa lô LO-B',exact:true}).waitFor()
 confirmed=true;await page.reload()
 await quality.getByText('Số lượng được nhập kho',{exact:true}).waitFor()
 assert.equal(await page.getByRole('button',{name:'Sửa lô LO-A',exact:true}).count(),0)
 await page.screenshot({path:out+'/quality-detail-desktop.png'})
 await page.getByRole('button',{name:'Xử lý hàng lỗi lô LO-A',exact:true}).click()
 const handling=page.getByRole('dialog',{name:'Xử lý hàng lỗi',exact:true})
 const quantity=handling.getByLabel('Số lượng xử lý lô LO-A (bao)',{exact:true})
 assert.equal(await quantity.inputValue(),'2')
 await quantity.fill('3')
 assert.ok(await handling.getByRole('button',{name:'Xác nhận xử lý',exact:true}).isDisabled())
 await quantity.fill('2')
 await handling.getByRole('radio',{name:/^Trả hàng và yêu cầu giao bù/}).check()
 assert.equal(await handling.getByLabel('Số lượng xử lý lô LO-B (bao)',{exact:true}).inputValue(),'3')
 await handling.getByLabel('Số lượng xử lý lô LO-B (bao)',{exact:true}).fill('0')
 assert.equal(await handling.getByText('Tồn khả dụng trước khi trả',{exact:true}).count(),0)
 assert.equal(await handling.getByText('Giá trị xuất kho dự kiến',{exact:true}).count(),0)
 await page.screenshot({path:out+'/rejected-handling-2-bags.png'})
 await page.setViewportSize({width:390,height:844})
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await page.screenshot({path:out+'/rejected-handling-mobile.png'})
 await handling.getByRole('button',{name:'Xác nhận xử lý',exact:true}).click()
 await handling.waitFor({state:'detached'})
 assert.equal(handlingRequests[0].resolution,'REPLACEMENT');assert.equal(handlingRequests[0].lines[0].quantity,2)
 assert.equal(handlingRequests[0].lines[0].baseQuantity,undefined)
 assert.equal(await page.getByRole('button',{name:'Xử lý hàng lỗi lô LO-A',exact:true}).count(),0)
 await page.getByRole('button',{name:'Xử lý hàng lỗi lô LO-B',exact:true}).click()
 await handling.getByLabel('Số lượng xử lý lô LO-B (bao)',{exact:true}).fill('1')
 await handling.getByRole('radio',{name:/^Trả hàng, không giao bù/}).check()
 await handling.getByRole('button',{name:'Xác nhận xử lý',exact:true}).click()
 await handling.waitFor({state:'detached'})
 assert.equal(handlingRequests[1].resolution,'RETURN');assert.equal(handlingRequests[1].lines[0].quantity,1)
 assert.ok(await quality.getByText('95 Bao 20 kg',{exact:true}).count()>=2)
 for(const key of Object.keys(handled))delete handled[key]
 await page.setViewportSize({width:1366,height:1100});await page.reload()
 await page.getByRole('button',{name:'Xử lý hàng lỗi',exact:true}).click()
 assert.equal(await quantity.inputValue(),'2')
 assert.equal(await handling.getByLabel('Số lượng xử lý lô LO-B (bao)',{exact:true}).inputValue(),'3')
 assert.equal(await handling.getByRole('columnheader').count(),3)
 assert.equal(await handling.getByText('5 bao',{exact:true}).count(),2)
 await page.screenshot({path:out+'/rejected-handling-list-desktop.png'})
 await handling.getByRole('radio',{name:/^Trả hàng, không giao bù/}).check()
 assert.equal(await handling.getByLabel('Ngày dự kiến giao bù',{exact:true}).count(),0)
 await handling.getByText('Không yêu cầu',{exact:true}).waitFor()
 await handling.getByRole('radio',{name:/^Trả hàng và yêu cầu giao bù/}).check()
 const replacementDate = new Date(Date.now() + 86400000)
 const replacementInput = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' }).format(replacementDate)
 const replacementIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(replacementDate)
 await handling.getByLabel('Ngày dự kiến giao bù',{exact:true}).fill(replacementInput)
 await page.setViewportSize({width:390,height:844})
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await page.screenshot({path:out+'/rejected-handling-list-mobile.png'})
 await handling.getByRole('button',{name:'Xác nhận xử lý',exact:true}).click()
 await handling.waitFor({state:'detached'})
 assert.equal(handlingRequests[2].lines.length,2)
 assert.equal(handlingRequests[2].lines.reduce((sum,line)=>sum+line.quantity,0),5)
 assert.equal(handlingRequests[2].expectedOn,replacementIso)
 await page.setViewportSize({width:390,height:844})
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await page.screenshot({path:out+'/quality-detail-mobile.png'})
 legacy=true
 for(const present of [true,false]) {
  qualityFieldsPresent=present
  await page.setViewportSize({width:1366,height:1100});await page.reload()
  await quality.getByRole('heading',{name:'Tổng quan nhận hàng',exact:true}).waitFor()
  await quality.getByRole('img',{name:'100% đạt, 0% lỗi',exact:true}).waitFor()
  await quality.getByText('LO-A',{exact:true}).waitFor()
  await quality.getByText('LO-B',{exact:true}).waitFor()
  await quality.getByRole('row').filter({hasText:'LO-A'}).getByRole('cell',{name:'10',exact:true}).first().waitFor()
  await quality.getByRole('row').filter({hasText:'LO-B'}).getByRole('cell',{name:'14',exact:true}).first().waitFor()
  assert.ok(await quality.getByText('24 Bao 20 kg',{exact:true}).count()>=2)
  assert.ok(await quality.getByText('0',{exact:true}).count()>=2)
  assert.equal(await page.getByRole('columnheader',{name:'Quy ra kho',exact:true}).count(),0)
 }
 await page.screenshot({path:out+'/quality-legacy-24-bags.png'})
 assert.deepEqual(errors,[])
 console.log('PASS quality preview and detail: 100 received, 95 accepted, 5 pending, two lots, accepted value, editable/confirmed actions, mobile containment')
} finally {await browser.close()}

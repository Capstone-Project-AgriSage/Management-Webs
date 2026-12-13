import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const { chromium }=await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser=await chromium.launch({headless:true,channel:process.env.UI_BROWSER_CHANNEL||'msedge'})
const base=process.env.UI_TEST_URL||'http://127.0.0.1:5294'
const product={id:'sp1',sku:'ACROBAT',name:'Acrobat MZ 90/600WP - trị thối thân xì mủ',fromPrice:45000,imageUrl:null}
const packagings=[{id:'loose',unitName:'Gói',packagingName:'Gói 100 g',conversionToBase:1,isBaseUnit:true,price:45000},{id:'box',unitName:'Hộp',packagingName:'Hộp 20 gói',conversionToBase:20,isBaseUnit:false,price:900000}]
try{
for(const width of [1440,390]){
 const context=await browser.newContext({viewport:{width,height:1050}})
 await context.addInitScript(()=>localStorage.setItem('agrisage_token','packaging-test'))
 let fail=true, reads=0, inventoryReads=0, publicDetailReads=0
 await context.route('**/api/**',async route=>{
  const url=new URL(route.request().url()),path=url.pathname
  if(!path.startsWith('/api/'))return route.continue()
  const json=data=>route.fulfill({json:data})
  if(path.includes('realtime'))return route.abort()
  if(path==='/api/auth/me')return json({id:'staff',role:'SALES_STAFF',fullName:'POS Test',status:'ACTIVE'})
  if(path==='/api/me/permissions')return json({role:'SALES_STAFF',permissions:['COUNTER_SALES.SELL','COUNTER_SALES.PREVIEW','ORDERS.CREATE']})
  if(path.endsWith('unread-count'))return json({count:0})
  if(path.includes('counter-sales-today'))return json({date:'2026-12-14',paidSalesRevenue:0,completedOrderCount:0,receivedAmount:0,creditSalesAmount:0})
  if(path==='/api/catalog/categories')return json([])
  if(path==='/api/catalog/products')return json({items:[product],page:1,pageSize:8,totalCount:1,totalPages:1})
  if(path.startsWith('/api/catalog/products/')){publicDetailReads++;return route.fulfill({status:403,json:{detail:'Unexpected public detail'}})}
  if(path.startsWith('/api/inventory/')){inventoryReads++;return route.fulfill({status:403,json:{detail:'No inventory permission'}})}
  if(path==='/api/counter-sales/products/sp1'){
   reads++
   if(fail)return route.fulfill({status:503,json:{detail:'Unavailable'}})
   return json({product:{...product,packagings,ingredients:[]},stock:[{productPackagingId:'loose',availableQuantity:10,hasUnconfirmedLots:false},{productPackagingId:'box',availableQuantity:3,hasUnconfirmedLots:false}]})
  }
  return json({items:[],totalCount:0,totalPages:0,page:1,pageSize:10})
 })
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message))
 await page.goto(`${base}/sales/counter-sales`)
 await page.locator('.agrisage-counter-product').click()
 await page.getByText('Không tải được quy cách và tồn kho của sản phẩm. Vui lòng thử lại.',{exact:true}).waitFor()
 assert.equal(await page.getByRole('dialog').count(),0)
 fail=false;await page.locator('.agrisage-counter-product').click()
 const dialog=page.getByRole('dialog')
 await dialog.getByText('Có thể bán: 10 gói 100 g',{exact:true}).waitFor()
 await dialog.getByText('Có thể bán: 3 hộp 20 gói',{exact:true}).waitFor()
 assert.equal(reads,2);assert.equal(inventoryReads,0);assert.equal(publicDetailReads,0)
 assert.equal(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth),false)
 await dialog.getByRole('button',{name:/Hộp 20 gói/}).click()
 await page.getByText('Đã thêm Acrobat MZ',{exact:false}).waitFor()
 assert.deepEqual(errors,[])
 console.log(`PASS ${width}px: one POS detail request per click, server counts without inventory permission, no inventory/public-detail request, failed read/retry and packaging selection`)
 await context.close()
}
}finally{await browser.close()}

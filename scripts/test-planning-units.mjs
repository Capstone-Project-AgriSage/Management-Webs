import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { planningQuantityToBase, planningQuantityInput } from '../src/features/agent/inventory/planningQuantity.ts'

assert.equal(planningQuantityToBase('2', 50), 100)
assert.equal(planningQuantityToBase('0.58', 50), 29)
assert.equal(planningQuantityToBase('2.5', 50), 125)
assert.equal(planningQuantityToBase('0.001', 1000), 1)
assert.equal(planningQuantityToBase('2.5', 1), null)
assert.equal(planningQuantityToBase('0.01', 50), null)
assert.equal(planningQuantityToBase('-1', 50), null)
assert.equal(planningQuantityToBase('9007199254740992', 1), null)
assert.equal(planningQuantityInput(100, 50), '2')

const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({headless:true,channel:process.env.UI_BROWSER_CHANNEL || 'msedge'})
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const paged = items => ({items,page:1,pageSize:10,totalPages:1,totalCount:items.length})
try {
 for (const [unit, conversion, label] of [['BAG',50,'bao'],['BOTTLE',1,'chai'],['PACK',1,'gói'],['CAN',1,'can'],['CARTON',1,'thùng'],['KG',1,'kg'],['LITER',1,'lít']]) {
  const context = await browser.newContext()
  await context.addInitScript(()=>localStorage.setItem('agrisage_token','unit-test'))
  let saved
  const product={id:'sp-unit',name:'Kiểm tra đơn vị',sku:'UNIT',storeSku:null,baseUnit:conversion===50?'KG':unit,
   displayPackaging:conversion===50?{unitCode:unit,conversionToBase:conversion}:null,minStockLevelBase:2*conversion,
   replenishment:{enabled:true,method:'MIN_MAX',targetStockLevelBase:10*conversion,maxStockLevelBase:20*conversion,
    leadTimeDays:7,safetyStockBase:conversion,targetCoverageDays:14,fallbackMinStockLevelBase:2*conversion,preferredSupplierId:null}}
  const stock={storeProductId:product.id,productName:product.name,sku:product.sku,baseUnit:product.baseUnit,displayPackaging:product.displayPackaging,
   onHandBaseQuantity:conversion,reservedBaseQuantity:0,availableBaseQuantity:conversion,sellableAvailableBaseQuantity:conversion,
   minStockLevelBase:2*conversion,isLowStock:true,stockValue:500000,lotCount:1,nearestExpiryDate:null}
  await context.route('**/api/**',async route=>{
   const req=route.request(), path=new URL(req.url()).pathname
   if(!path.startsWith('/api/'))return route.continue()
   const json=data=>route.fulfill({json:data})
   if(path.includes('/realtime/'))return route.abort()
   if(path==='/api/auth/me')return json({id:'owner',fullName:'Owner',role:'STORE_OWNER',status:'ACTIVE'})
   if(path==='/api/me/permissions')return json({role:'STORE_OWNER',permissions:['INVENTORY.READ','STORE_PRODUCTS.UPDATE','REPLENISHMENT.READ']})
   if(path.endsWith('/unread-count'))return json({count:0})
   if(path==='/api/catalog/categories')return json([])
   if(path==='/api/inventory/stock-summary')return json(paged([stock]))
   if(path==='/api/store-products/sp-unit'){
    if(req.method()==='PUT')saved=req.postDataJSON()
    return json(product)
   }
   return json(paged([]))
  })
  const page=await context.newPage()
  page.on('pageerror',error=>console.error('Page error:',error.message))
  await page.goto(base+'/agent/inventory')
  await page.getByText('Kiểm tra đơn vị',{exact:true}).first().waitFor({timeout:10000}).catch(async error=>{
   console.error('Page state:',page.url(),(await page.locator('body').innerText()).slice(0,1800));throw error
  })
  await page.getByRole('button',{name:'Thao tác tồn kho Kiểm tra đơn vị'}).click()
  await page.getByText('Cấu hình nhập hàng',{exact:true}).click()
  const dialog=page.getByRole('dialog')
  await dialog.getByRole('spinbutton',{name:'Tồn tối thiểu',exact:true}).waitFor()
  assert.equal(await dialog.getByRole('spinbutton',{name:'Tồn tối thiểu',exact:true}).inputValue(),'2')
  assert.equal(await dialog.getByRole('spinbutton',{name:'Tồn kho mục tiêu',exact:true}).inputValue(),'10')
  assert.equal(await dialog.getByRole('spinbutton',{name:'Ngưỡng cảnh báo tồn tối đa',exact:true}).inputValue(),'20')
  assert.equal(await dialog.getByText(label,{exact:true}).count(),3)
  if(unit==='BAG' && process.env.UI_SCREENSHOT_DIR){
   await mkdir(process.env.UI_SCREENSHOT_DIR,{recursive:true})
   await dialog.screenshot({path:join(process.env.UI_SCREENSHOT_DIR,'config-bag.png')})
  }
  await dialog.getByRole('spinbutton',{name:'Tồn tối thiểu',exact:true}).fill(conversion===50?'2.5':'3')
  await dialog.getByRole('spinbutton',{name:'Ngưỡng cảnh báo tồn tối đa',exact:true}).fill('21')
  const response=page.waitForResponse(r=>r.request().method()==='PUT' && new URL(r.url()).pathname==='/api/store-products/sp-unit')
  await dialog.getByRole('button',{name:'Lưu cấu hình'}).click();await response
  assert.equal(saved.minStockLevelBase,conversion===50?125:3)
  assert.equal(saved.replenishment.targetStockLevelBase,10*conversion)
  assert.equal(saved.replenishment.maxStockLevelBase,21*conversion)
  assert.equal(saved.replenishment.leadTimeDays,7)
  console.log('PASS configuration displays '+label+' and saves exact base quantities')
  await page.getByRole('button',{name:'Thao tác tồn kho Kiểm tra đơn vị'}).click()
  await page.getByText('Cấu hình nhập hàng',{exact:true}).click()
  await dialog.getByRole('radio',{name:'Theo tốc độ bán hàng (khuyến nghị)',exact:true}).check()
  assert.equal(await dialog.getByRole('spinbutton',{name:/Tồn an toàn/}).count(),0)
  const advanced=dialog.locator('details').filter({hasText:'Cấu hình nâng cao'})
  if(!await advanced.evaluate(el=>el.open))await advanced.locator('summary').click()
  await dialog.getByRole('spinbutton',{name:'Tồn dự phòng khi thiếu lịch sử bán',exact:true}).fill('3')
  await dialog.getByRole('spinbutton',{name:'Số ngày dự trữ thêm'}).fill('21')
  const demandResponse=page.waitForResponse(r=>r.request().method()==='PUT' && new URL(r.url()).pathname==='/api/store-products/sp-unit')
  await dialog.getByRole('button',{name:'Lưu cấu hình'}).click();await demandResponse
  assert.equal(saved.minStockLevelBase,2*conversion)
  assert.equal(saved.replenishment.safetyStockBase,conversion)
  assert.equal(saved.replenishment.autoSafetyStock,true)
  assert.equal(saved.replenishment.fallbackMinStockLevelBase,3*conversion)
  assert.equal(saved.replenishment.targetCoverageDays,21)
  assert.equal(saved.replenishment.maxStockLevelBase,undefined)
  console.log('PASS demand-based safety/fallback use '+label+' while days and hidden thresholds are preserved')
  await context.close()
 }
}finally{await browser.close()}

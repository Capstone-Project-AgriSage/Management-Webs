import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
import { mkdir } from 'node:fs/promises'
const browser = await chromium.launch({headless:true, channel:process.env.UI_BROWSER_CHANNEL})
const dir = process.env.SEASONAL_SCREENSHOT_DIR
if (dir) await mkdir(dir,{recursive:true})
const shot = (page, name) => dir ? page.screenshot({path:dir+'/'+name+'.png'}) : Promise.resolve()
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const helperSource = await readFile(new URL('../src/features/agent/inventory/seasonalRuleDisplay.ts', import.meta.url), 'utf8')
const helperJs = ts.transpileModule(helperSource, {compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText.replace('@/utils/date', new URL('../src/utils/date.ts', import.meta.url).href)
const {seasonalRuleTiming} = await import('data:text/javascript;base64,'+Buffer.from(helperJs).toString('base64'))
const errors=[]
const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date())
const offset = n => {const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const rule={id:'r1',name:'RV04 Vụ Đông Xuân',cropType:'RICE',region:'Đồng bằng sông Cửu Long',startsOn:offset(7),endsOn:offset(60),prepareDays:14,isActive:true,version:1,items:[{storeProductId:'sp1',sku:'RV04-LOW',productName:'RV04 Tồn thấp',baseUnit:'KG',priority:'HIGH',targetStockLevelBase:800}]}
const row={storeProductId:'sp1',sellableBaseQuantity:50,targetBaseQuantity:800,incomingInTimeBaseQuantity:100,suggestedBaseQuantity:650,purchaseUnit:'BAG 50 kg',purchaseConversionToBase:50,baseUnit:'KG'}
async function session({planning=true,fail=false,enough=false}={}) {
 const context=await browser.newContext({viewport:{width:1366,height:1000}})
 await context.addInitScript(()=>localStorage.setItem('agrisage_token','seasonal-test'))
 const state={reads:0,fail}
 const paged=items=>({items,totalCount:items.length,totalPages:1,page:1,pageSize:10})
 await context.route('**/api/**',async route=>{
  const u=new URL(route.request().url()),p=u.pathname; if(!p.startsWith('/api/'))return route.continue()
  const json=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)})
  if(p==='/api/auth/me') return json({id:'owner',fullName:'Chủ cửa hàng',role:'STORE_OWNER',status:'ACTIVE'})
  if(p==='/api/me/permissions') return json({permissions:['SEASONAL_RULES.READ','SEASONAL_RULES.MANAGE',...(planning?['REPLENISHMENT.READ']:[])]})
  if(p==='/api/inventory/seasonal-rules')return json({...paged([rule]),summary:{total:1,active:1,upcoming:1,ended:0}})
  if(p==='/api/inventory/seasonal-rules/r1')return json(rule)
  if(p.includes('/replenishment/')){state.reads++;if(state.fail)return json({message:'Unavailable'},500);assert.equal(p,'/api/inventory/replenishment/forecast');return json(paged([{...row,...(enough?{sellableBaseQuantity:900,suggestedBaseQuantity:0}:{})}]))}
  if(p.includes('realtime'))return route.abort()
  if(p.endsWith('/unread-count'))return json({count:0})
  return json(paged([]))
 })
 const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message))
 await page.goto(base+'/agent/inventory/planning?section=seasonal-rules')
 await page.getByRole('button',{name:rule.name,exact:true}).click()
 const dialog=page.getByRole('dialog')
 await dialog.getByRole('heading',{name:rule.name,exact:true}).waitFor()
 return {page,dialog,context,state}
}
try {
 const fixed={...rule, startsOn:'2026-12-11',endsOn:'2027-02-02'}
 assert.equal(seasonalRuleTiming(fixed,'2026-11-26').phase,'Sắp tới')
 assert.equal(seasonalRuleTiming(fixed,'2026-11-27').phase,'Đang chuẩn bị')
 assert.equal(seasonalRuleTiming(fixed,'2026-12-04').daysUntilStart,7)
 assert.equal(seasonalRuleTiming(fixed,'2026-12-11').phase,'Đang mùa vụ')
 assert.equal(seasonalRuleTiming(fixed,'2027-02-02').phase,'Đang mùa vụ')
 assert.equal(seasonalRuleTiming(fixed,'2027-02-03').phase,'Đã kết thúc')
 assert.equal(seasonalRuleTiming({...fixed,prepareDays:0},'2026-12-10').phase,'Sắp tới')
 assert.equal(seasonalRuleTiming({...fixed,endsOn:fixed.startsOn,prepareDays:0},fixed.startsOn).todayPosition,0)
 console.log('PASS preparation, season boundaries, year rollover and zero preparation')
 const s=await session();await s.dialog.getByText('13 bao',{exact:true}).waitFor()
 assert.match(await s.dialog.innerText(),/6,25%/)
 assert.match(await s.dialog.innerText(),/16 bao/)
 assert.match(await s.dialog.innerText(),/650 kg/)
 assert.match(await s.dialog.innerText(),/7 ngày/)
 await shot(s.page, 'desktop')
 await s.page.setViewportSize({width:390,height:844})
 const overflow=await s.dialog.evaluate(el=>el.scrollWidth>el.clientWidth)
 assert.equal(overflow,false)
 await shot(s.page, 'mobile')
 await s.dialog.getByRole('button',{name:'Sửa quy tắc',exact:true}).click()
 await s.page.getByRole('heading',{name:'Sửa quy tắc mùa vụ'}).waitFor()
 console.log('PASS quantities, percentage, countdown, mobile width and editing')
 await s.context.close()
 const enough=await session({enough:true});await enough.dialog.getByText('112,5%',{exact:true}).waitFor();await enough.dialog.getByText('Đã đủ tồn mục tiêu',{exact:true}).waitFor();assert.equal(await enough.dialog.getByRole('progressbar').getAttribute('aria-valuenow'),'100');await enough.context.close()
 console.log('PASS sufficient stock is loaded from forecast and progress is capped')
 const f=await session({fail:true});await f.dialog.getByRole('button',{name:'Thử lại',exact:true}).waitFor();assert.equal(await f.dialog.getByText('—',{exact:true}).count(),2);f.state.fail=false;await f.dialog.getByRole('button',{name:'Thử lại',exact:true}).click();await f.dialog.getByText('13 bao',{exact:true}).waitFor();await f.context.close()
 console.log('PASS failed reads do not show zero and retry recovers')
 const r=await session({planning:false});await r.dialog.getByText(/Bạn chưa có quyền/).waitFor();assert.equal(r.state.reads,0);assert.equal(await r.dialog.getByRole('link',{name:/Xem đề xuất/}).count(),0);await r.context.close()
 console.log('PASS permission guards planning reads and links')
 assert.deepEqual(errors,[])
} finally {await browser.close()}

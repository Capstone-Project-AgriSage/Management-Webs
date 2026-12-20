import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
// Disposable local copies after a COD sale (OD-0002, one 50kg bag at 600000).
// plus on 50960 has a replacement priced 640000, less on 50961 uses 540000.
// Run from Management-Webs with LOCAL_COD_ORDER and DebtDemo__Password set.
// node scripts/test-local-counter-exchange.mjs plus|less [exchangeId [after]]
const scenario = process.argv[2];
assert.ok(['plus', 'less'].includes(scenario));
const plus = scenario === 'plus';
const origin = plus ? 'http://127.0.0.1:50960' : 'http://127.0.0.1:50961', output = '../.runlogs/accept19';
fs.mkdirSync(output, { recursive: true });
assert.ok(process.env.DebtDemo__Password);
const orderId = process.env.LOCAL_COD_ORDER;
assert.match(orderId, /^[0-9a-f-]{36}$/);
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({ channel: process.env.UI_BROWSER_CHANNEL, headless: true });
async function openClient(farmer) {
    const root = path.resolve(farmer ? '../Farmer-Web/dist' : 'dist');
    const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 960 } });
    page.setDefaultTimeout(30000);
    await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === 'http://127.0.0.1:55997' && route.request().method() === 'GET')
            return route.continue();
        if (url.origin !== origin)
            return route.abort();
        if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/hubs/'))
            return route.continue();
        const file = path.resolve(root, '.' + url.pathname);
        const found = file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile();
        return route.fulfill({ path: found ? file : path.join(root, 'index.html') });
    });
    await page.goto(origin + '/login');
    await page.locator('input[type=text]').first().fill(farmer ? '0900000001' : 'demo.owner@agrisage.demo');
    await page.locator('input[type=password]').fill(process.env.DebtDemo__Password);
    await page.locator('button[type=submit]').first().click();
    await page.waitForURL(url => !url.pathname.includes('login'));
    return page;
}
const page = await openClient(false);
page.setDefaultTimeout(30000);
page.on('response', r => { if (r.request().method() !== 'GET' || r.status() >= 400)
    console.log(r.status(), new URL(r.url()).pathname); });
const button = name => page.getByRole('button', { name, exact: true }).last().click();
const label = name => page.getByLabel(name, { exact: true });
const url = origin + '/agent/exchanges/';
try {
    let id = process.argv[3];
    if (id)
        assert.match(id, /^[0-9a-f-]{36}$/);
    if (!id) {
        await page.goto(url + 'new?orderId=' + orderId);
        await page.locator('input[aria-label^="Số lượng đổi"]').first().fill('50');
        await page.locator('textarea').first().fill('Kiểm thử đổi hàng Local');
        await button('Gửi yêu cầu đổi hàng');
        const confirm = async (name) => { await button(name); await button('Xác nhận'); };
        await page.waitForURL(u => !u.pathname.endsWith('/new'));
        await confirm('Duyệt yêu cầu');
        await confirm('Xác nhận đã thu hồi');
        await label('Tình trạng hàng thu hồi dòng 1').selectOption('RESELLABLE');
        await button('Lưu kiểm tra');
        await confirm('Lưu kiểm tra và chọn hàng mới');
        await label('Tìm hàng mới').fill('QA Local');
        await button('Tìm kiếm');
        await label('Sản phẩm đổi mới').selectOption({ index: 1 });
        await button('Thêm');
        await page.locator('input[aria-label^="Số lượng xuất"]').first().fill('50');
        await page.screenshot({ path: output + '/ex-lot-' + scenario + '.png' });
        const completed = page.waitForResponse(r => r.url().endsWith('/complete'));
        await button('Hoàn tất đổi hàng');
        const resp = await completed;
        assert.equal(resp.status(), 200);
        id = (await resp.json()).id;
        console.log('id', id);
    }
    const farmer = await openClient(true);
    async function check(amount, phase) {
        const list = page.waitForResponse(r => r.url().includes('/api/exchanges?'));
        await page.goto(url);
        const rows = (await (await list).json()).items;
        assert.equal(rows.find(x => x.id === id).counterOutstanding, amount);
        const staff = amount === 0 ? 'Đã thanh toán đủ' : plus ? 'Chờ thu' : 'Chờ hoàn';
        await page.getByText(staff, { exact: false }).first().waitFor();
        await page.screenshot({ path: output + '/' + scenario + phase + 'list.png' });
        await page.goto(url + id);
        await page.getByText(staff, { exact: false }).first().waitFor();
        await page.screenshot({ path: output + '/' + scenario + phase + 'detail.png' });
        await farmer.goto(origin + '/orders/' + orderId);
        const detail = farmer.waitForResponse(r => r.url().endsWith('/api/me/exchanges/' + id));
        await farmer.locator('button').filter({ hasText: /RT-\d{8}-0001/ }).first().click();
        assert.equal((await (await detail).json()).counterOutstanding, amount);
        const status = farmer.getByRole('status').filter({ hasText: amount === 0 ? 'Đã thanh toán đủ' : plus ? 'Còn phải trả tại cửa hàng' : 'Chờ cửa hàng hoàn' });
        await status.scrollIntoViewIfNeeded();
        await farmer.screenshot({ path: output + '/' + scenario + phase + 'farmer.png' });
        console.log('VERIFIED', phase, amount);
    }
    if (process.argv[4] !== 'after') {
        await check(plus ? 40000 : 60000, 'before');
        if (!plus) {
            await page.goto(origin + '/agent/refunds');
            await label('Nguồn hoàn tiền').selectOption('returns');
            await page.getByText(/RT-20261219-0001/).first().click();
            await button('Tạo khoản hoàn tiền');
            await button('Tạo khoản hoàn');
            await page.getByRole('button', { name: /Thao tác khoản hoàn/ }).click();
            await page.getByRole('menuitem', { name: 'Đã hoàn tiền' }).click();
            await button('Đã hoàn tiền');
            await page.getByText(/Đã hoàn 60.000 đ/).first().waitFor();
        }
        else {
            await page.goto(origin + '/agent/payments');
            await page.getByText(/OD-20261219-0003/).first().click();
            await button('Thu tiền mặt');
            assert.equal(await page.getByPlaceholder('Nhập số tiền...').inputValue().then(x => x.replace(/\D/g, '')), '40000');
            const paid = page.waitForResponse(r => r.url().endsWith('/payments/cash'));
            await button('XÁC NHẬN THU TIỀN');
            assert.ok((await paid).ok());
        }
    }
    await check(0, 'after');
}
finally {
    await browser.close();
}

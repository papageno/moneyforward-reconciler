// Isolated browser test. See CONTRIBUTING.md for setup. No authenticated profile or live traffic.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require = createRequire(resolve(process.env.MFR_TEST_DEPS ?? '.', 'package.json'));
const { chromium } = require('playwright-core');
const jquery = require.resolve('jquery/dist/jquery.js');
const script = new URL('./moneyforward-reconciler.user.js', import.meta.url).pathname;
const tableJs = process.env.MFR_TABLE_JS;
const editorJs = process.env.MFR_EDITOR_JS;
assert(tableJs && editorJs, 'Set MFR_TABLE_JS and MFR_EDITOR_JS to the local public asset files.');
const root = 'http://mfr.test';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--disable-background-networking'] });
const context = await browser.newContext({ serviceWorkers: 'block' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const writes = [];
const scenarios = [];
const blocked = [];

function row(id, date, amount, account, memo, type = 'ordinary') {
    const label = account.split('から')[0];
    const classes = type === 'transfer' ? 'calc' : type === 'manual' ? 'sub_account_id_hash form-switch-td calc' : 'note calc';
    const content = type === 'transfer' ? '<div class="transfer_account_box">表示順は不明</div>' :
        type === 'manual' ? `<div class="noform"><span>${account}</span></div><div class="form hide"><select class="v_sub_account_id_hash"><option value="fixture-account-${id}">${account}（テスト）</option></select></div>` :
            label.slice(0, 2);
    return `<tr id="js-transaction-${id}" class="transaction_list js-cf-edit-container ${type === 'transfer' ? 'mf-grayout' : 'target-active'}"><td><form action="/cf/update" method="post">
      <input name="user_asset_act[id]" type="hidden" value="${id}">
      <input name="user_asset_act[table_name]" type="hidden" value="fixture">
      <input name="user_asset_act[memo]" class="js-form-field-memo" value="${memo}">
      <input name="user_asset_act[is_target]" id="user_asset_act_is_target" value="1">
      <input name="user_asset_act[large_category_id]" id="user_asset_act_large_category_id" value="12"></form></td>
      <td class="date" data-table-sortable-value="2026/02/${date}-${id}"><div><span>${date}</span></div></td><td class="content"><div><span>明細${id}</span></div></td>
      <td class="amount"><div><span>${amount}</span></div></td><td class="${classes}" data-original-title="${account}">${content}</td>
      <td class="lctg">${id % 2 ? '食費' : '現金'}</td><td class="mctg">分類</td>
      <td class="memo form-switch-td"><div class="noform"><span>${memo}</span><i class="icon-pencil"></i></div>
      <div class="form hide"><input type="text" class="v_memo" name="user_asset_act[memo]" value="${memo}"></div></td>
      <td class="calc">${type === 'transfer' ? '<i class="js-switch-transfer onchange"></i>' : ''}</td><td class="delete"></td></tr>`;
}
const initial = [row(1, '06', 40, '東京銀行 支店A', ' *'), row(2, '02', 90, 'あおい銀行', '*'),
    row(3, '03', 30, '東京銀行 支店Aからあおい銀行への振替', '', 'transfer'),
    row(4, '10', 40, 'あおい銀行', ''), row(5, '01', 5, '方向なし', '', 'transfer'),
    row(6, '07', 19, '同名', '', 'manual'), row(7, '08', 18, '同名', '', 'manual')].join('');
const table = body => `<table class="table table-hover table-autosort:1 table-autosort table-autofilter" id="cf-detail-table"><thead><tr>
   <th>対象</th><th class="date table-sortable:string">日付</th><th class="note table-sortable:string">内容</th>
   <th class="amnt table-sortable:numeric">金額</th><th class="serv table-sortable:string">保有金融機関</th>
   <th class="lctg table-filterable">大項目</th><th>中項目</th><th>メモ</th><th>振替</th><th>削除</th></tr></thead>
   <tbody class="list_body">${body}</tbody></table>`;
const html = `<!doctype html><meta charset="utf-8"><style>
    .hide,.js-saving,.js-saved{display:none}td{min-width:55px}#cf-detail-table th{text-align:center!important}
    [data-icon]::before{content:attr(data-icon)} #cf-detail-table td.memo{padding:4px!important}
    .icon-pencil{float:right;width:10px;height:10px}
    .table-hover tbody tr:hover>td{background-color:#f5f5f5}
    .table td.date{vertical-align:middle}.table td.note.calc{vertical-align:top;padding-top:9px}
    .table td.content,.table td.amount{padding-right:7px}
    .mf-grayout,.mf-grayout *,.mf-grayout i{background:#f8f9f9;color:#b9b9b9}
    </style>
    <main id="main-container"><div class="js-saving">保存中</div><div class="js-saved">保存済み</div>
    <div id="daily-info-contents"><div class="ttl_genyokinbreak_table">${table(initial)}</div></div></main>`;
await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === root && ['/cf', '/accounts/show/fixture'].includes(url.pathname) && request.method() === 'GET') {
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    }
    if (url.origin === root && url.pathname === '/cf/update' && request.method() === 'PUT') {
        const scenario = scenarios.shift();
        const payload = new URLSearchParams(request.postData());
        writes.push(Object.fromEntries(payload));
        if (!scenario) return route.fulfill({ status: 400 });
        const [status, body, delay = 0] = scenario;
        await new Promise(done => setTimeout(done, delay));
        return route.fulfill({ status, contentType: 'text/javascript; charset=utf-8', body });
    }
    blocked.push(url.href);
    return route.abort();
});

async function load(path) {
    await page.goto(root + path);
    await page.addScriptTag({ path: jquery });
    // Minimal Migrate/host shims. The native cf_edit and Table.js files below are unmodified.
    await page.evaluate(() => {
        const $ = window.jQuery;
        const ready = $.fn.ready;
        const callbacks = [];
        $.fn.ready = function (fn) { callbacks.push(fn); return this; };
        window.flushFixtureReady = () => {
            $.fn.ready = ready;
            for (const fn of callbacks) fn.call(document, $);
        };
        const find = $.fn.find;
        $.fn.find = function (selector) {
            const result = find.apply(this, arguments);
            if (typeof selector === 'string') result.selector = selector;
            return result;
        };
        $.fn.live = function (type, fn) { $(document).on(type, this.selector, fn); return this; };
        $.fn.die = function (type) { $(document).off(type, this.selector); return this; };
        window.masterLargeArray = ['食費', '現金'];
        window.masterMiddleArray = ['分類'];
        window.stringLengthCheck = (field, max) => field.value.length <= max;
        window.amountCheck = (_event, field) => /^-?[0-9]+$/.test(field.val());
        $.fn.datepicker = function () { return this; };
    });
    await page.addScriptTag({ content: readFileSync(editorJs, 'utf8') });
    await page.addScriptTag({ content: readFileSync(tableJs, 'utf8') });
    await page.evaluate(() => window.flushFixtureReady());
    await page.waitForFunction(() => window.jQuery.fn.putWithAjax && window.Table?.tabledata['cf-detail-table']);
    await page.addScriptTag({ path: script });
    await page.waitForSelector('.mfr-memo');
}
const ids = () => page.locator('tbody.list_body > tr.transaction_list').evaluateAll(rows => rows.map(r => Number(r.id.split('-').at(-1))));
const memo = id => page.locator(`#js-transaction-${id} td.memo .mfr-memo`);
const field = id => page.locator(`#js-transaction-${id} .v_memo`);
const summary = id => page.locator(`#js-transaction-${id} td.memo .noform > span`);
const highlighted = id => page.locator(`#js-transaction-${id}`).evaluate(row => row.hasAttribute('data-mfr-unreconciled'));
const groupToggle = page.locator('.mfr-group-toggle');
const amount = page.locator('#cf-detail-table th.amnt');
const date = page.locator('#cf-detail-table th.date');
const status = `$('.js-saving').hide(); $('.js-saved').show();`;

try {
    await load('/cf');
    assert.equal(writes.length, 0);
    assert.equal(await groupToggle.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await ids(), [5, 2, 3, 1, 6, 7, 4]);
    assert.equal(await page.locator('tbody.list_body > tr').count(), 7);
    for (const button of [groupToggle, memo(1), memo(2)]) {
        assert.equal(await button.textContent(), '');
        assert(await button.locator('svg').isVisible());
        assert(await button.getAttribute('aria-label'));
    }
    for (const button of [groupToggle, memo(1)]) {
        assert.equal(await button.evaluate(b => getComputedStyle(b, '::before').content), 'none');
    }
    assert.equal(await page.locator('#js-transaction-1 td.memo .icon-pencil').count(), 1);
    assert(!(await page.locator('#js-transaction-1 td.memo .icon-pencil').isVisible()));
    assert.notEqual(await memo(1).locator('svg').innerHTML(), await memo(2).locator('svg').innerHTML());
    const transferRow = page.locator('#js-transaction-3');
    const transferDisplay = transferRow.locator('td.date span, td.content span, td.amount span, .transfer_account_box, .js-switch-transfer, .mfr-memo svg');
    assert(await transferDisplay.evaluateAll(nodes => nodes.every(node => getComputedStyle(node).backgroundColor === 'rgba(0, 0, 0, 0)')));
    assert.equal(await transferRow.locator('td.content span').evaluate(node => getComputedStyle(node).color), 'rgb(185, 185, 185)');
    assert.equal(await transferRow.locator('td.content').evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(253, 239, 226)');
    assert(await highlighted(1));
    assert(!(await highlighted(2)));
    assert.equal(await page.locator('#js-transaction-1 td.date').evaluate(td => getComputedStyle(td).backgroundColor), 'rgb(253, 239, 226)');
    await amount.click();
    assert.deepEqual(await ids(), [5, 2, 3, 1, 6, 7, 4]); // Outer date order doesn't change.
    await groupToggle.click();
    assert.equal(await groupToggle.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(await ids(), [2, 1, 4, 3, 6, 7, 5]); // Equal amount retains prior date order.
    await amount.click();
    assert.deepEqual(await ids(), [5, 7, 6, 3, 1, 4, 2]);
    assert.match(await amount.getAttribute('class'), /table-sorted-asc/);
    await groupToggle.click();
    const filter = page.locator('#cf-detail-table th.lctg select');
    await filter.selectOption('/食費/');
    assert.equal(await page.locator('tr.transaction_list:visible').count(), 4);
    await filter.selectOption('');
    assert.equal(await page.locator('tr.transaction_list:visible').count(), 7);

    // Ignore synthetic activation; use real mouse/keyboard events for all candidate memo writes.
    await memo(1).dispatchEvent('click');
    assert.equal(writes.length, 0);
    scenarios.push([200, status, 600]);
    await memo(1).click();
    assert(await memo(1).isDisabled());
    assert(await highlighted(1));
    assert.equal(await summary(1).textContent(), ' *');
    const box = await memo(1).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForFunction(() => !document.querySelector('#js-transaction-1 .mfr-memo').disabled);
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0], {
        'user_asset_act[id]': '1', 'user_asset_act[table_name]': 'fixture', 'user_asset_act[memo]': '*',
        'user_asset_act[is_target]': '', 'user_asset_act[large_category_id]': '',
    });
    assert(!(await highlighted(1)));
    assert.equal(await summary(1).textContent(), '*');
    assert.equal(await summary(2).textContent(), '*');

    scenarios.push([422, '']);
    await memo(1).click();
    await page.waitForFunction(() => document.querySelector('#js-transaction-1 .mfr-memo').title.includes('保存できません'));
    assert(!(await highlighted(1)));
    assert.equal(await field(1).inputValue(), '*');
    assert(!(await page.locator('.js-saving').isVisible()));
    scenarios.push([200, status]);
    await memo(1).focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('#js-transaction-1').hasAttribute('data-mfr-unreconciled'));
    assert.equal(await field(1).inputValue(), '');

    // Compatible memo cells are toggle-only, whether blank or showing '*'.
    await page.locator('#js-transaction-1 td.memo').click({ position: { x: 3, y: 3 } });
    await summary(2).click();
    assert(!(await field(1).isVisible()));
    assert(!(await field(2).isVisible()));
    assert.equal(writes.length, 3);

    // Open the fixture editor directly to exercise the safety guard and native change on blur.
    scenarios.push([200, status]);
    await field(1).evaluate(input => input.parentElement.classList.remove('hide'));
    await field(1).fill('*');
    const previousWrites = writes.length;
    await groupToggle.click();
    assert.equal(await groupToggle.getAttribute('aria-pressed'), 'true');
    assert(await field(1).evaluate(input => input === document.activeElement));
    assert.equal(writes.length, previousWrites);
    await amount.click();
    await page.waitForFunction(() => !document.querySelector('#js-transaction-1').hasAttribute('data-mfr-unreconciled'));
    assert.equal(writes.at(-1)['user_asset_act[memo]'], '*');

    // Simulate a native response that scans all tbody rows, renders the saved
    // memo and then throws before switching off its spinner.
    const replacement = JSON.stringify(row(1, '06', 40, '東京銀行 支店A', ''));
    scenarios.push([200, `
        if (document.querySelector('[data-mfr-joined-before],[data-mfr-joined-after]')) throw new Error('non-native cell styles');
        Table.sort(document.querySelector('#cf-detail-table'), {col:3, sorttype:Sort.numeric});
        if (document.querySelector('.mfr-group')) throw new Error('projection resumed during the response');
        $('#js-transaction-1').replaceWith(${replacement});
        // Match the live DOM: a body tooltip whose table-only title is still
        // present on non-hovered anchors but whose original owner is gone.
        $('#js-transaction-2 td.delete, #js-transaction-3 td.delete').attr('data-original-title', '削除の説明');
        $('<div id="tip-orphan" class="tooltip fade top in"><div class="tooltip-arrow"></div><div class="tooltip-inner">削除の説明</div></div>').appendTo('body');
        $('.js-saving').attr('data-original-title', '表外の説明');
        $('<div id="tip-unrelated" class="tooltip fade top in"><div class="tooltip-arrow"></div><div class="tooltip-inner">表外の説明</div></div>').appendTo('body');
        const memo = $('#js-transaction-1 td.memo');
        memo.attr('data-original-title', 'クリックして編集し、Enterキーを押せば変更出来ます。');
        memo.on('mouseenter.simpleTooltip', () => {
            const tip = $('<div id="tip-memo-editor" class="tooltip fade top in"><div class="tooltip-arrow"></div><div class="tooltip-inner"></div></div>');
            tip.find('.tooltip-inner').text(memo.attr('data-original-title'));
            tip.appendTo('body');
        });
        throw new Error('simulated error after render');
    `, 500]);
    await memo(1).click();
    await page.evaluate(() => {
        // Model MoneyForward's body-mounted simpleTooltip. jQuery.replaceWith
        // drops the owner's handlers and data, but does not remove the tip.
        function setup(anchor, id) {
            const source = $(anchor);
            const state = { $tip: null };
            source.data('simpleTooltip', state);
            source.on('mouseenter.simpleTooltip focus.simpleTooltip', event => {
                state.$tip = $('<div class="tooltip fade top"><div class="tooltip-arrow"></div><div class="tooltip-inner">Fixture</div></div>').attr('id', id).appendTo(document.body);
                if (event.type === 'mouseenter') state.$tip.addClass('in');
            });
            source.on('mouseleave.simpleTooltip blur.simpleTooltip', () => {
                const tip = state.$tip;
                state.$tip = null;
                if (tip) setTimeout(() => tip.detach(), 150);
            });
            source.triggerHandler('focus.simpleTooltip');
        }
        setup(document.querySelector('#js-transaction-1 td.note'), 'tip-replaced-row');
        setup(document.querySelector('#js-transaction-2 td.note'), 'tip-retained-row');
        setup(document.querySelector('.js-saving'), 'tip-outside-table');
    });
    assert.equal(await page.locator('body > .tooltip').count(), 3);
    await page.waitForFunction(() => document.querySelector('#js-transaction-1').hasAttribute('data-mfr-unreconciled'));
    assert.equal(await page.locator('#tip-replaced-row,#tip-retained-row').count(), 0);
    assert.equal(await page.locator('#tip-outside-table').count(), 1);
    await page.waitForSelector('#tip-orphan', { state: 'detached' });
    assert.equal(await page.locator('#tip-unrelated').count(), 1);
    const memoCell = page.locator('#js-transaction-1 td.memo');
    assert.match(await memoCell.getAttribute('data-original-title'), /クリックして編集/);
    await memo(1).hover();
    await page.waitForSelector('#tip-memo-editor');
    assert.equal(await memo(1).getAttribute('title'), '照合済みにする');
    await page.locator('#js-transaction-1 td.content').hover();
    await page.waitForSelector('#tip-memo-editor', { state: 'detached' });
    const tipAnchor = page.locator('#js-transaction-2 td.note');
    await tipAnchor.hover();
    await page.waitForSelector('#tip-retained-row');
    await page.locator('#js-transaction-2 td.content').hover();
    await page.waitForSelector('#tip-retained-row', { state: 'detached' });
    assert.equal(await memo(1).count(), 1);
    assert(!(await memo(1).isDisabled()));
    assert(!(await page.locator('.js-saving').isVisible()));
    scenarios.push([200, 'void 0;']);
    await memo(4).click();
    await page.waitForFunction(() => document.querySelector('#js-transaction-4 .mfr-memo').title.includes('保存結果を確認できません'));
    assert(await memo(4).isDisabled());
    assert(await highlighted(4));
    assert(!(await page.locator('.js-saving').isVisible()));

    // Native month/partial refresh and complete table replacement preserve the amount sort.
    const newRows = [row(11, '01', 12, 'あおい銀行', ''), row(12, '02', 24, 'あおい銀行', '*')].join('');
    await page.evaluate(rows => {
        document.querySelector('#cf-detail-table tbody').innerHTML = rows;
        Table.sort(document.querySelector('#cf-detail-table th.date'), {});
    }, newRows);
    await page.waitForFunction(() => document.querySelector('th.amnt').classList.contains('table-sorted-desc') && document.querySelectorAll('.mfr-memo').length === 2);
    assert.deepEqual(await ids(), [11, 12]);
    await page.evaluate(html => {
        document.querySelector('#cf-detail-table').outerHTML = html;
        const table = document.querySelector('#cf-detail-table');
        Table.autofilter(table);
        Table.autosort(table, { col: 1 });
    }, table(newRows));
    await page.waitForFunction(() => document.querySelectorAll('.mfr-memo').length === 2 && document.querySelectorAll('.mfr-group-toggle').length === 1);
    assert.deepEqual(await ids(), [11, 12]);
    await page.locator('#cf-detail-table tbody').evaluate(body => { body.replaceChildren(); });
    await page.waitForFunction(() => !document.querySelector('tbody.list_body .transaction_list'));
    await page.addScriptTag({ path: script });
    assert.equal(await groupToggle.count(), 1);

    await load('/cf');
    assert.equal(await groupToggle.getAttribute('aria-pressed'), 'true');
    assert.match(await date.getAttribute('class'), /table-sorted-asc/);

    // Identical calendar dates can have distinct native sort-key suffixes.
    const dateCell = id => page.locator(`#js-transaction-${id} td.date`);
    await page.evaluate(() => {
        for (const id of [1, 2, 3, 6]) {
            const cell = document.querySelector(`#js-transaction-${id} td.date`);
            cell.dataset.tableSortableValue = `2026/02/02-${id}`;
            cell.querySelector('span').textContent = '02';
            if (id === 6) cell.classList.add('form-switch-td');
        }
        document.querySelector('th.date').click();
    });
    await page.waitForFunction(() => !!document.querySelector('td.date[data-mfr-joined-before]'));
    assert(await dateCell(6).isVisible()); // Editable, never hidden by a span.
    const hoverFilter = page.locator('#cf-detail-table th.lctg select');
    await hoverFilter.selectOption('/食費/');
    await page.waitForFunction(() => document.querySelector('#js-transaction-1 td.date').hasAttribute('data-mfr-joined-after'));
    const repeated = (cell) => cell.evaluate(td => getComputedStyle(td).color === 'rgba(0, 0, 0, 0)');
    assert(await repeated(dateCell(3)));
    const columnsAligned = () => page.evaluate(() => {
        const left = id => document.querySelector(`#js-transaction-${id} td.content`).getBoundingClientRect().left;
        return left(1) === left(3);
    });
    assert(await columnsAligned());
    const nativeLabelPosition = ([id, index, newHeight]) => {
        const cell = document.querySelector(`#js-transaction-${id}`).cells[index];
        if (newHeight) cell.parentElement.cells[2].style.height = newHeight;
        const range = document.createRange();
        range.selectNodeContents(cell);
        const offset = () => range.getBoundingClientRect().top - cell.getBoundingClientRect().top;
        const grouped = offset();
        const attrs = ['data-mfr-joined-before', 'data-mfr-joined-after'].filter(a => cell.hasAttribute(a));
        for (const a of attrs) cell.removeAttribute(a);
        const native = offset();
        for (const a of attrs) cell.setAttribute(a, '');
        return cell.rowSpan === 1 && Math.abs(native - grouped) < 0.1;
    };
    assert(await page.evaluate(nativeLabelPosition, [1, 1, '90px']));
    const bg = cell => cell.evaluate(td => getComputedStyle(td).backgroundColor);
    assert.equal(await bg(dateCell(1)), 'rgb(253, 239, 226)');
    assert.equal(await bg(dateCell(3)), 'rgb(253, 239, 226)');
    await page.evaluate(() => {
        for (const id of [1, 3]) document.querySelector(`#js-transaction-${id} .v_memo`).defaultValue = '*';
    });
    await page.waitForFunction(() => !document.querySelector('#js-transaction-1').hasAttribute('data-mfr-unreconciled'));
    await page.locator('#js-transaction-1 td.content').hover();
    assert.equal(await bg(dateCell(1)), 'rgb(245, 245, 245)');
    assert.notEqual(await bg(dateCell(3)), 'rgb(245, 245, 245)');
    await dateCell(3).hover();
    assert.notEqual(await bg(dateCell(1)), 'rgb(245, 245, 245)');
    assert.equal(await bg(dateCell(3)), 'rgb(245, 245, 245)');
    assert.equal(await bg(page.locator('#js-transaction-3 td.content')), 'rgb(245, 245, 245)');
    await page.mouse.move(0, 0);
    assert.equal(await transferRow.locator('td.content span').evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(248, 249, 249)');
    await hoverFilter.selectOption('');
    await groupToggle.click();
    const customElements = page.locator('.mfr-memo,.mfr-copy,[data-mfr-unreconciled],[data-mfr-joined-before],[data-mfr-joined-after]');
    assert.equal(await customElements.count(), 0);
    assert.equal(await dateCell(1).locator('span').textContent(), '02');
    assert.equal(await dateCell(3).locator('span').textContent(), '02');
    await amount.click();
    assert.deepEqual(await ids(), [2, 1, 4, 3, 6, 7, 5]);
    await hoverFilter.selectOption('/食費/');
    assert.equal(await customElements.count(), 0);
    assert(await columnsAligned());
    await hoverFilter.selectOption('');
    assert.equal(await customElements.count(), 0);

    await load('/cf');
    const groupedFixture = [row(11, '02', 70, '西銀行', '*'), row(12, '02', 20, 'あお銀行', '*'),
        row(13, '02', 50, '西銀行', '*'), row(14, '02', 30, '西銀行からあお銀行への振替', '', 'transfer'),
        row(15, '03', 10, '西銀行', '*'), row(16, '02', 60, '同名', '', 'manual'),
        row(17, '02', 80, '同名', '', 'manual')].join('');
    await page.locator('#cf-detail-table tbody').evaluate((body, rows) => { body.innerHTML = rows; }, groupedFixture);
    const account = id => page.locator(`#js-transaction-${id} td`).nth(4);
    await page.waitForFunction(() => document.querySelector('#js-transaction-11')?.cells[4].hasAttribute('data-mfr-joined-after'));
    assert.deepEqual(await ids(), [12, 11, 13, 14, 16, 17, 15]);
    assert(await repeated(dateCell(17)));
    assert(await repeated(account(13)));
    for (const id of [11, 14, 15, 16, 17]) assert(!(await repeated(account(id))));
    assert(await account(14).locator('.transfer_account_box').isVisible());
    assert(await page.evaluate(nativeLabelPosition, [12, 1]));
    assert(await page.evaluate(nativeLabelPosition, [11, 4, '90px']));
    await amount.click();
    assert.deepEqual(await ids(), [12, 11, 13, 14, 16, 17, 15]);
    await amount.click();
    assert.deepEqual(await ids(), [12, 14, 13, 11, 16, 17, 15]);
    assert(await repeated(account(11)));
    assert(await page.evaluate(nativeLabelPosition, [13, 4]));
    await date.click();
    assert.equal((await ids())[0], 15); // Date header still reverses the outer groups.
    await groupToggle.click();
    assert.equal(await customElements.count(), 0);
    for (const id of [11, 13, 14, 15, 16, 17]) assert(await account(id).isVisible());
    assert(await page.locator('#js-transaction-14 td.memo .icon-pencil').isVisible());
    await page.locator('#js-transaction-14 td.memo').click();
    assert(await field(14).isVisible());
    scenarios.push([200, status]);
    await field(14).fill('*');
    await field(14).press('Enter');
    await page.waitForFunction(() => document.querySelector('#js-transaction-14 .v_memo').defaultValue === '*');
    assert.equal(await customElements.count(), 0);
    await groupToggle.click();
    assert.equal(await summary(14).textContent(), '*');
    assert.equal(await memo(14).getAttribute('aria-pressed'), 'true');
    assert.equal(await dateCell(14).locator('span').textContent(), '2026-02-02');
    assert((await customElements.count()) > 0);

    await load('/accounts/show/fixture');
    assert.equal(await groupToggle.count(), 1);
    assert.equal(await groupToggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.mfr-group').count(), 0);
    assert.match(await date.getAttribute('class'), /table-sorted-asc/);
    assert.deepEqual(await ids(), [5, 2, 3, 1, 6, 7, 4]);
    await date.click();
    assert.deepEqual(await ids(), [4, 7, 6, 1, 3, 2, 5]);
    await dateCell(1).evaluate(cell => {
        cell.dataset.tableSortableValue = '2026/02/03-1';
        cell.querySelector('span').textContent = '03';
    });
    await page.waitForFunction(() => !!document.querySelector('td.date[data-mfr-joined-before]'));
    assert.equal(await page.locator('td:not(.date)[data-mfr-joined-before]').count(), 0);
    await groupToggle.click();
    assert.equal(await groupToggle.getAttribute('aria-pressed'), 'false');
    assert.equal(await customElements.count(), 0);
    assert.equal(await dateCell(1).locator('span').textContent(), '03');
    assert(await page.locator('#js-transaction-2 td.memo .icon-pencil').isVisible());
    await groupToggle.click();
    assert.equal(await groupToggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await dateCell(1).locator('span').textContent(), '2026-02-03');
    assert.equal(await page.locator('td.date[data-mfr-joined-before]').count(), 1);
    assert.equal(await page.locator('td:not(.date)[data-mfr-joined-before]').count(), 0);
    scenarios.push([200, status]);
    await memo(2).click();
    await page.waitForFunction(() => document.querySelector('#js-transaction-2').hasAttribute('data-mfr-unreconciled'));
    assert.equal(writes.at(-1)['user_asset_act[id]'], '2');
    assert.equal(writes.at(-1)['user_asset_act[memo]'], '');
    assert.deepEqual(errors, []);
    assert(scenarios.length === 0);
    assert.deepEqual(blocked, []);
    assert.equal(writes.length, 8);

    for (const path of ['/cf', '/accounts/show/fixture']) {
        await load(path);
        // Model the independently inspected native markup for manually editable rows.
        await page.evaluate(() => {
            const row = document.querySelector('#js-transaction-6');
            for (const [column, name, value] of [[2, 'content', '入力前'], [3, 'amount', '-620']]) {
                const cell = row.cells[column];
                cell.classList.add('form-switch-td');
                cell.innerHTML = `<div class="noform"><span>${value}</span><i class="icon-pencil"></i></div><div class="form hide"><input type="text" class="v_${name}" name="user_asset_act[${name}]" value="${value}"></div>`;
                row.querySelector('form').insertAdjacentHTML('beforeend', `<input class="js-form-field-${name}" name="user_asset_act[${name}]" value="${value}">`);
            }
        });
        for (const [name, value, useEnter] of [['content', '入力後', path === '/cf'], ['amount', '-650', path !== '/cf']]) {
            const cell = page.locator(`#js-transaction-6 td.${name}`);
            const input = cell.locator('input');
            const finishEdit = () => useEnter ? input.press('Enter') : page.locator('main').click({ position: { x: 0, y: 0 } });
            const before = writes.length;
            await cell.click();
            assert(await input.evaluate(el => document.activeElement === el), `${path}: ${name} should receive native focus`);
            await finishEdit();
            await input.waitFor({ state: 'hidden', timeout: 3000 });
            assert.equal(writes.length, before);

            await cell.click();
            await input.fill(value);
            scenarios.push([200, status]);
            await finishEdit();
            await page.waitForFunction(() => document.querySelector('.js-saved').style.display !== 'none');
            assert.equal(writes.length, before + 1);
            assert.equal(writes.at(-1)['user_asset_act[id]'], '6');
            assert.equal(writes.at(-1)[`user_asset_act[${name}]`], value);
            assert.equal(await cell.locator('.noform span').textContent(), value);
        }

        await page.evaluate(() => {
            window.copied = [];
            Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
                writeText: async value => { window.copied.push(value); },
            } });
            const transfer = document.querySelector('#js-transaction-3 td.amount');
            transfer.querySelector('span').outerHTML = '<span class="offset">−1,234</span><div>振替 123</div>';
            document.querySelector('#js-transaction-2 td.amount span').textContent = '+90';
        });
        const beforeCopy = writes.length;
        const editable = page.locator('#js-transaction-6 td.content');
        const copy = editable.locator('.mfr-copy');
        await page.mouse.move(0, 0);
        assert.equal(await copy.evaluate(button => getComputedStyle(button).opacity), '0');
        await editable.hover();
        assert.equal(await copy.evaluate(button => getComputedStyle(button).opacity), '1');
        assert.equal(await editable.evaluate(cell => getComputedStyle(cell).paddingRight), '7px');
        const cellBounds = await editable.boundingBox();
        const buttonBounds = await copy.boundingBox();
        assert(buttonBounds.x >= cellBounds.x && buttonBounds.y >= cellBounds.y);
        assert(buttonBounds.x + buttonBounds.width <= cellBounds.x + cellBounds.width);
        assert(buttonBounds.y + buttonBounds.height <= cellBounds.y + cellBounds.height);
        assert(buttonBounds.y - cellBounds.y <= 3);
        await copy.click();
        assert(!(await editable.locator('input').isVisible()));
        await page.locator('#js-transaction-3 td.amount').hover();
        await page.locator('#js-transaction-3 td.amount .mfr-copy').click();
        const positive = page.locator('#js-transaction-2 td.amount .mfr-copy');
        await positive.press('Enter');
        const dateCell = page.locator('#js-transaction-2 td.date');
        assert.equal(await dateCell.locator('span').textContent(), '2026-02-02');
        assert.equal(await dateCell.getAttribute('data-table-sortable-value'), '2026/02/02-2');
        await dateCell.hover();
        await dateCell.locator('.mfr-copy').click();
        assert.deepEqual(await page.evaluate(() => window.copied), ['入力後', '1,234', '90', '2026-02-02']);
        assert.equal(writes.length, beforeCopy);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(blocked, []);
    console.log('PASS: isolated browser tests (native sorter, filter, edited and toggled memos, confirmation/errors, lifecycle)');
} catch (error) {
    if (errors.length) console.error('Browser errors:', errors);
    throw error;
} finally {
    await browser.close();
}

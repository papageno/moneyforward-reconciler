// ==UserScript==
// @name         MoneyForward Reconciler
// @namespace    moneyforward-reconciler
// @version      1.0.2
// @description  Beancount reconciliation, oldest-first sorting, and account groups for MoneyForward ME.
// @match        https://moneyforward.com/cf
// @match        https://moneyforward.com/cf?*
// @match        https://moneyforward.com/accounts/show/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=moneyforward.com
// @homepageURL  https://github.com/papageno/moneyforward-reconciler
// @supportURL   https://github.com/papageno/moneyforward-reconciler/issues
// @updateURL    https://raw.githubusercontent.com/papageno/moneyforward-reconciler/main/moneyforward-reconciler.user.js
// @downloadURL  https://raw.githubusercontent.com/papageno/moneyforward-reconciler/main/moneyforward-reconciler.user.js
// @run-at       document-idle
// @grant        none
// @sandbox      raw
// ==/UserScript==

(() => {
    'use strict';

    const cashFlow = location.pathname === '/cf';
    if (!cashFlow && !location.pathname.startsWith('/accounts/show/')) return;
    const $ = window.jQuery;
    const native = window.Table;
    const sort = window.Sort;
    const key = Symbol.for('moneyforward-reconciler');
    if (window[key] || !$?.fn?.putWithAjax || !native?.tabledata || !sort?.default ||
        !['sort', 'scrape', 'autofilter'].every(name => typeof native[name] === 'function')) return;
    window[key] = true;

    const TABLE = '#cf-detail-table';
    const ROW = 'tr.transaction_list.js-cf-edit-container';
    const MEMO = 'td.memo > .form > input.v_memo';
    const UPDATE = '/cf/update';
    const icons = {
        open: '<circle cx="8" cy="8" r="5.75"/>',
        checked: '<circle cx="8" cy="8" r="5.75"/><path d="m5.25 8 1.75 1.75 3.75-3.75"/>',
        warning: '<path d="M8 3v6m0 3v1"/>',
        group: '<rect x="2" y="2" width="12" height="5" rx="1"/><rect x="2" y="9" width="12" height="5" rx="1"/><path d="M5 4.5h5M5 11.5h5"/>',
        chevron: '<path d="M4 6l4 4 4-4"/>',
    };
    const text = {
        save: '照合済みにする', clear: '未照合に戻す', saving: 'メモを保存中',
        failed: 'メモを保存できませんでした', unknown: 'メモの保存結果を確認できません。再読み込みして確認してください。',
        group: '金融機関別にグループ化', flat: 'グループ化を解除', finishEdit: '編集中の項目を閉じてから操作してください',
    };
    const style = document.createElement('style');
    style.textContent = `
        #cf-detail-table > tbody > tr[data-mfr-unreconciled] > td { background-color: #fdefe2; }
        /* Native grayed-out rows give nested text blocks a separate gray background.
           Clear those display backgrounds without changing controls or text colors. */
        #cf-detail-table tr.mf-grayout[data-mfr-unreconciled] > td.date:not([data-mfr-date-span]) > div,
        #cf-detail-table tr.mf-grayout[data-mfr-unreconciled] > td.date:not([data-mfr-date-span]) > div > span,
        #cf-detail-table tr.mf-grayout[data-mfr-unreconciled] > :is(td.content, td.amount) > div,
        #cf-detail-table tr.mf-grayout[data-mfr-unreconciled] > :is(td.content, td.amount) > div :is(div, span),
        #cf-detail-table tr.mf-grayout[data-mfr-unreconciled] > td.calc > :is(.transfer_account_box, .transfer_account_box_02, .js-switch-transfer),
        #cf-detail-table tr.mf-grayout[data-mfr-unreconciled] > td.memo > .noform,
        #cf-detail-table tr.mf-grayout[data-mfr-unreconciled] > td.memo > .noform > span,
        #cf-detail-table .mfr-memo svg, #cf-detail-table .mfr-memo svg * { background-color: transparent; }
        #cf-detail-table > tbody > tr[data-mfr-collapsed],
        #cf-detail-table td.date[data-mfr-date-covered] { display: none !important; }
        #cf-detail-table > tbody.list_body > tr > td.date[data-mfr-date-span] {
          position: relative; isolation: isolate; vertical-align: top !important; background-color: transparent !important; }
        #cf-detail-table .mfr-date-bands { position: absolute; z-index: -1; inset: 0; overflow: hidden;
          pointer-events: none; background: transparent !important; }
        #cf-detail-table .mfr-date-band { display: block; background: var(--mfr-date-bg, #fff) !important; }
        #cf-detail-table .mfr-date-band[data-mfr-date-hover] { background: var(--mfr-date-hover-color, #f5f5f5) !important; }
        #cf-detail-table .mfr-date-band[data-mfr-date-orange] { background: #fdefe2 !important; }
        #cf-detail-table.table-hover > tbody.list_body > tr[data-mfr-hover-suppress]:not([data-mfr-unreconciled]) > td:not([data-mfr-date-span]) {
          background-color: var(--mfr-row-rest-color, transparent); }
        #cf-detail-table.table-hover > tbody.list_body > tr[data-mfr-hover-forward]:not([data-mfr-unreconciled]) > td:not([data-mfr-date-span]) {
          background-color: var(--mfr-row-hover-color, #f5f5f5); }
        #cf-detail-table td.date[data-mfr-date-span] > div[data-mfr-date-aligned] {
          position: relative; transform: translateY(calc(var(--mfr-date-midpoint) - 50%));
        }
        #cf-detail-table td.date[data-mfr-date-span] > div[data-mfr-date-aligned],
        #cf-detail-table td.date[data-mfr-date-span] > div[data-mfr-date-aligned] > span { background: transparent !important; }
        #cf-detail-table > tbody.list_body > tr > td.memo[data-mfr-memo] {
          position: relative; padding-right: 30px !important; cursor: default; }
        #cf-detail-table td.memo[data-mfr-memo] > .noform > .icon-pencil { display: none !important; }
        #cf-detail-table .mfr-memo { position: absolute; inset-inline-end: 3px; top: 50%; transform: translateY(-50%); }
        #cf-detail-table td[data-mfr-memo]:has(> .form:not(.hide)) > .mfr-memo { visibility: hidden; }
        .mfr-button { font: inherit; color: #5a5a5a; border: 1px solid transparent; border-radius: 3px;
          background: transparent; padding: 2px; display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
        .mfr-button:hover:not(:disabled) { background: rgba(0,0,0,.06); }
        .mfr-button:focus-visible { outline: 2px solid currentColor; outline-offset: 1px; }
        .mfr-button:disabled { cursor: default; opacity: .55; }
        .mfr-button svg { display: block; width: 16px; height: 16px; flex: none; }
        #cf-detail-table td[data-mfr-memo] > .mfr-memo, .mfr-tools > .mfr-group-toggle {
          box-sizing: border-box; width: 22px; height: 22px; padding: 0;
          display: inline-grid; place-items: center; }
        .mfr-tools > .mfr-group-toggle[aria-pressed=true] { color: #333; background: #eee; border-color: #ccc; }
        .mfr-tools { display: flex; justify-content: end; margin: 0 0 3px; }
        #cf-detail-table > tbody.list_body > tr.mfr-group > th {
          background: #f5f5f5; text-align: left !important; padding: 2px 8px; }
        #cf-detail-table tr.mfr-group > th > .mfr-disclosure {
          display: flex; width: fit-content; max-width: 100%; margin: 0 auto 0 0;
          justify-content: flex-start; text-align: left; font-weight: 600; }
        .mfr-disclosure[aria-expanded=false] svg { transform: rotate(-90deg); }
        .mfr-announcer { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    `;
    document.head.append(style);

    const announcer = document.createElement('div');
    announcer.className = 'mfr-announcer';
    announcer.setAttribute('role', 'status');
    document.body.append(announcer);
    function announce(message) { announcer.textContent = message; }
    const iconNames = new WeakMap();
    function icon(button, name) {
        if (iconNames.get(button) === name) return;
        // MoneyForward renders the value of [data-icon] as ::before content.
        iconNames.set(button, name);
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 16 16');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '1.4');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');
        svg.innerHTML = icons[name]; // Only constant SVG paths, never page data.
        const previous = button.querySelector(':scope > svg');
        if (previous) previous.replaceWith(svg);
        else button.prepend(svg);
    }
    function label(button, name) {
        button.title = name;
        button.setAttribute('aria-label', name);
    }
    function control(className, image, title) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `mfr-button ${className}`;
        icon(button, image);
        label(button, title);
        // Do not blur a native editor (which can itself trigger a MoneyForward save).
        button.addEventListener('mousedown', event => event.preventDefault());
        return button;
    }

    // Native memo adapter. The script never constructs or sends a request. The live
    // change handler validates, populates the row form and calls its existing PUT.
    const memoStates = new WeakMap();
    const pending = new Map();
    const uncertain = new Map();
    const updates = new Set();
    const eventContexts = new Map();
    function editor(input) {
        if (!input?.matches?.(MEMO) || input.name !== 'user_asset_act[memo]') return null;
        const row = input.closest(ROW);
        if (!row || row.closest('table') !== document.querySelector(TABLE)) return null;
        const cell = input.closest('td');
        const forms = row.querySelectorAll('form');
        const form = forms[0];
        const field = form?.querySelector('.js-form-field-memo[name="user_asset_act[memo]"]');
        const id = form?.querySelector('input[name="user_asset_act[id]"]')?.value;
        const display = cell.querySelector(':scope > .noform > span');
        if (forms.length !== 1 || !field || !id || row.id !== `js-transaction-${id}` || !display ||
            form.getAttribute('action') !== UPDATE || form.action !== location.origin + UPDATE ||
            form.method !== 'post') return null;
        return { input, row, cell, form, field, id, display };
    }
    function stateFor(ed) {
        let state = memoStates.get(ed.input);
        if (!state) {
            state = { saved: ed.input.defaultValue, error: '', button: null };
            memoStates.set(ed.input, state);
        }
        return state;
    }
    function paint(ed, state = stateFor(ed)) {
        const transaction = pending.get(ed.id);
        const reconciled = (transaction?.previous ?? uncertain.get(ed.id) ?? state.saved) === '*';
        ed.row.toggleAttribute('data-mfr-unreconciled', !reconciled);
        dateBandsByRow.get(ed.row)?.band.toggleAttribute('data-mfr-date-orange', !reconciled);
        const button = state.button;
        if (!button) return;
        const unknown = uncertain.has(ed.id);
        const busy = !!transaction && !unknown;
        button.disabled = !!transaction || unknown;
        button.setAttribute('aria-busy', String(busy));
        button.setAttribute('aria-pressed', String(reconciled));
        const action = reconciled ? text.clear : text.save;
        const error = unknown ? text.unknown : state.error;
        icon(button, error ? 'warning' : reconciled ? 'checked' : 'open');
        label(button, error ? `${action} — ${error}` : busy ? text.saving : action);
    }
    function installMemo(row) {
        const input = row.querySelector(MEMO);
        if (!input) return;
        const ed = editor(input);
        if (!ed) {
            // Unsupported save contract: highlighting only, no write control.
            row.toggleAttribute('data-mfr-unreconciled', input.defaultValue !== '*');
            return;
        }
        const state = stateFor(ed);
        if (!pending.has(ed.id) && !uncertain.has(ed.id) && state.saved !== input.defaultValue) {
            state.saved = input.defaultValue;
        }
        if (state.button?.parentElement !== ed.cell) {
            ed.cell.querySelector(':scope > .mfr-memo')?.remove();
            ed.cell.setAttribute('data-mfr-memo', '');
            const button = control('mfr-memo', 'open', text.save);
            button.addEventListener('click', event => {
                event.stopPropagation();
                if (!event.isTrusted || !button.isConnected) return;
                const current = editor(input);
                if (!current || pending.has(current.id) || uncertain.has(current.id) ||
                    busyUpdating(current.id) || current.row.querySelector('.form:not(.hide)') ||
                    current.input.value !== state.saved || current.field.value !== state.saved ||
                    document.getElementById(current.row.id) !== current.row) return;
                state.error = '';
                input.value = state.saved === '*' ? '' : '*';
                input.dispatchEvent(new Event('change', { bubbles: true }));
            });
            state.button = button;
            ed.cell.append(button);
        }
        paint(ed, state);
    }
    document.addEventListener('click', event => {
        const cell = event.target.closest?.('td.memo[data-mfr-memo]');
        if (!cell || event.target.closest('.mfr-memo') || !editor(cell.querySelector(MEMO))) return;
        // Block the native delegated click-to-edit only on compatible memo cells.
        event.stopPropagation();
    }, true);
    function busyUpdating(id) { return [...updates].some(update => update.id === id); }
    function currentEditor(id) {
        const row = document.getElementById(`js-transaction-${id}`);
        return editor(row?.querySelector(MEMO));
    }
    function setMemo(ed, value, commit) {
        ed.input.value = value;
        ed.field.value = value;
        ed.display.textContent = value;
        if (commit) {
            ed.input.defaultValue = value;
            ed.field.defaultValue = value;
        }
    }
    document.addEventListener('change', event => {
        const ed = editor(event.target);
        if (!ed) return;
        const state = stateFor(ed);
        if (pending.has(ed.id) || uncertain.has(ed.id) || busyUpdating(ed.id)) {
            event.stopImmediatePropagation();
            ed.input.value = pending.get(ed.id)?.next ?? state.saved;
            announce(uncertain.has(ed.id) ? text.unknown : text.saving);
            return;
        }
        const context = { ed, state, next: ed.input.value, previous: state.saved, sent: false };
        eventContexts.set(ed.id, context);
        // A trusted event can run microtasks between capture and bubble listeners.
        setTimeout(() => {
            if (eventContexts.get(ed.id) === context) eventContexts.delete(ed.id);
            if (context.sent || editor(ed.input)?.field !== ed.field) return;
            // Native validation or missing handler: do not leave an unsent value in the row form.
            if (context.next !== context.previous) {
                setMemo(ed, context.previous, false);
                state.error = text.failed;
                paint(ed, state);
                announce(text.failed);
            }
        });
    }, true);

    function visible(element) { return !!element && getComputedStyle(element).display !== 'none'; }
    const staleSaving = new Set();
    function clearSaving() {
        // Never dismiss a shared native spinner while another tracked update is running.
        if ([...updates].some(update => !update.expired)) return;
        for (const node of staleSaving) {
            if (node.isConnected && visible(node)) $(node).hide();
        }
        staleSaving.clear();
    }
    function releaseSaving(context) {
        for (const node of context.savingNodes) staleSaving.add(node);
        clearSaving();
    }
    function settle(context, ok) {
        const { ed, next, previous, update } = context;
        clearTimeout(context.timer);
        if (pending.get(ed.id) !== context) return;
        pending.delete(ed.id);
        const current = currentEditor(ed.id);
        // jQuery's script converter has already executed the native response.
        // A rendered memo or the site's own save confirmation is required; a
        // bare HTTP 2xx or the optimistic editor text is not sufficient.
        const rendered = current && (current.input.defaultValue === next &&
            (current.input !== ed.input || current.input.defaultValue !== previous) ||
            current.field !== ed.field && current.field.defaultValue === next && current.display.textContent === next);
        const acknowledged = !update.overlap && context.savingNodes.length > 0 && !context.savedShown &&
            ![...document.querySelectorAll('.js-saving')].some(visible) &&
            [...document.querySelectorAll('.js-saved')].some(visible);
        // A response can render the saved row and then fail later in its UI code.
        const confirmed = (ok || update.responseRan && update.httpSuccess) && (rendered || ok && acknowledged);
        const ambiguous = !confirmed && (ok || update.ambiguous || (current && current.input !== ed.input));
        if (ambiguous) uncertain.set(ed.id, previous);
        else uncertain.delete(ed.id);
        if (current) {
            const currentState = stateFor(current);
            if (confirmed) {
                currentState.saved = next;
                setMemo(current, next, true);
            } else if (ambiguous) {
                // Do not overwrite the native backing form with a guess that a
                // later, unrelated native edit could submit.
                currentState.saved = previous;
                current.display.textContent = previous;
            } else {
                setMemo(current, previous, false);
            }
            currentState.error = confirmed ? '' : text.failed;
            installMemo(current.row);
        }
        releaseSaving(context);
        if (!confirmed) announce(ambiguous ? text.unknown : text.failed);
    }
    $(document).on('ajaxSend.moneyforwardReconciler', (_event, xhr, options) => {
        const url = new URL(options.url, location.href);
        if (url.origin !== location.origin || url.pathname !== UPDATE || options.type !== 'PUT') return;
        const payload = new URLSearchParams(typeof options.data === 'string' ? options.data : '');
        const id = payload.get('user_asset_act[id]');
        const update = { id, overlap: updates.size !== 0 };
        for (const item of updates) item.overlap = true;
        updates.add(update);
        const convert = options.converters?.['text script'];
        if (options.dataType === 'script' && typeof convert === 'function') {
            // MoneyForward's response may rebuild or scan the entire table, not
            // just call Table.sort/filter. Keep the DOM native during evaluation.
            options.converters = { ...options.converters, 'text script': function (...args) {
                update.responseRan = true;
                return withNativeTable(() => convert.apply(this, args));
            } };
        }
        const context = eventContexts.get(id);
        const matches = context && !context.sent && options.dataType === 'script' &&
            payload.getAll('user_asset_act[id]').length === 1 &&
            payload.getAll('user_asset_act[memo]').length === 1 &&
            payload.get('user_asset_act[memo]') === context.next;
        if (matches) {
            context.sent = true;
            context.update = update;
            context.savedShown = [...document.querySelectorAll('.js-saved')].some(visible);
            context.savingNodes = [...document.querySelectorAll('.js-saving')].filter(visible);
            pending.set(id, context);
            paint(context.ed, context.state);
            // Native display changes optimistically. Keep the last confirmed memo visible until the response.
            queueMicrotask(() => {
                if (pending.get(id) === context && context.ed.input.isConnected &&
                    context.ed.input.defaultValue === context.previous) {
                    context.ed.display.textContent = context.previous;
                }
            });
            context.timer = setTimeout(() => {
                update.expired = true;
                uncertain.set(id, context.previous);
                releaseSaving(context);
                announce(text.unknown);
                const current = currentEditor(id);
                if (current) installMemo(current.row);
            }, 20000);
        }
        const complete = ok => {
            updates.delete(update);
            update.httpSuccess = xhr.status >= 200 && xhr.status < 300;
            // Transport / script errors may occur after the server processed a request.
            update.ambiguous = xhr.status === 0 || xhr.status >= 500 || update.httpSuccess;
            queueMicrotask(() => {
                if (matches) settle(context, ok);
                else clearSaving();
            });
        };
        xhr.done(() => complete(true)).fail(() => complete(false));
    });

    // Grouping is a projection of the latest native flat sort. Keep the original
    // tbody and transaction nodes; remove the projection during native table work.
    const collator = new Intl.Collator('ja');
    const collapsed = new Set();
    let grouped = cashFlow;
    let view = null;
    let selection = { column: 'date', ascending: true };
    let scheduled = false;
    const columns = ['date', 'note', 'amnt', 'serv'];
    const rowsOf = body => [...body.rows].filter(row => row.matches(ROW));
    function focusedEditor(table) {
        const active = document.activeElement;
        return !!active?.matches('input,select,textarea') && table.contains(active) &&
            !!active.closest('td > .form:not(.hide)');
    }
    function canChangeGrouping(v) {
        if (!focusedEditor(v.table)) return true;
        announce(text.finishEdit);
        return false;
    }
    const headers = table => [...(table.tHead?.querySelectorAll('th.table-sortable') ?? [])];
    const column = header => columns.find(name => header?.classList.contains(name));
    function readSort(table) {
        const header = headers(table).find(th => th.matches('.table-sorted-asc,.table-sorted-desc'));
        const key = column(header);
        return key && { column: key, ascending: header.classList.contains('table-sorted-asc') };
    }
    function sameSort(a, b) { return a?.column === b.column && a.ascending === b.ascending; }
    function applySort(table) {
        const header = headers(table).find(th => column(th) === selection.column);
        if (!header || !native.tabledata[table.id]) return;
        const type = [...header.classList].find(c => c.startsWith('table-sortable:'))?.split(':')[1];
        if (!['string', 'numeric'].includes(type)) return;
        // Table.js toggles lastcol automatically and calls its ascending flag "desc".
        delete native.tabledata[table.id].lastcol;
        native.sort(header, { col: header.cellIndex, desc: selection.ascending, sorttype: sort[type] || sort.default });
    }
    const fallback = { key: 'unknown', name: '金融機関不明' };
    const transferFallback = { key: 'unknown-transfer', name: '振替元不明' };
    const labelAccount = name => ({ key: `label:${name}`, name });
    function accountCell(row) { return row.cells[4]; }
    function transfer(cell) {
        return !!cell?.querySelector('.transfer_account_box') ||
            !!cell?.parentElement.querySelector('.js-switch-transfer.onchange');
    }
    function titleOf(cell) { return (cell?.getAttribute('data-original-title') || cell?.title || '').trim(); }
    function ordinaryAccount(cell) {
        if (cell?.matches('td.sub_account_id_hash')) {
            const select = cell.querySelector('select.v_sub_account_id_hash');
            const name = cell.querySelector('.noform > span')?.textContent.trim();
            if (name && select?.value && select.value !== '0' && select.selectedOptions[0]) {
                return { name, key: `id:${select.value}` };
            }
            return fallback;
        }
        const name = cell?.matches('td.note.calc') && titleOf(cell);
        return name ? labelAccount(name) : fallback;
    }
    function bucketsFor(rows) {
        const ordinary = new Map();
        const names = new Map();
        for (const row of rows) {
            const cell = accountCell(row);
            if (transfer(cell)) continue;
            const account = ordinaryAccount(cell);
            ordinary.set(row, account);
            if (account === fallback) continue;
            if (!names.has(account.name)) names.set(account.name, new Set());
            names.get(account.name).add(account.key);
        }
        const buckets = new Map();
        for (const row of rows) {
            let account = ordinary.get(row);
            if (!account) {
                // MoneyForward emits an explicitly directional tooltip, not two ordered labels.
                const parts = titleOf(accountCell(row)).match(/^(.+)への振替$/s)?.[1].split('から');
                const [source, destination] = parts?.map(s => s.trim()) ?? [];
                const keys = names.get(source);
                account = parts?.length === 2 && source && destination && !(keys?.size > 1)
                    ? { name: source, key: keys?.values().next().value ?? labelAccount(source).key }
                    : transferFallback;
            }
            if (!buckets.has(account.key)) buckets.set(account.key, { ...account, rows: [] });
            buckets.get(account.key).rows.push(row);
        }
        return [...buckets.values()].sort((a, b) => collator.compare(a.name, b.name) ||
            (a.key < b.key ? -1 : Number(a.key > b.key)));
    }
    function arrange(body, nodes) {
        let before = null;
        for (let i = nodes.length - 1; i >= 0; i--) {
            const node = nodes[i];
            if (node.parentNode !== body || node.nextSibling !== before) body.insertBefore(node, before);
            before = node;
        }
    }
    function syncRows(v) {
        const now = rowsOf(v.body);
        const set = new Set(now);
        const old = new Set(v.order);
        const changed = now.length !== v.order.length || now.some(row => !old.has(row));
        v.order = v.projected ? [...v.order.filter(row => set.has(row)), ...now.filter(row => !old.has(row))] : now;
        return changed;
    }
    function flatten(v) {
        syncRows(v);
        if (!v.projected) return;
        for (const row of v.groups.values()) row.remove();
        for (const row of v.order) row.removeAttribute('data-mfr-collapsed');
        arrange(v.body, v.order);
        v.projected = false;
    }
    // Center the original date display inside the height of the first transaction,
    // not the full span. Row observation also handles wrapping and viewport changes.
    const alignedDates = new Map();
    const dateResize = new ResizeObserver(entries => {
        for (const { target } of entries) {
            const content = alignedDates.get(target);
            if (content) sizeDate(target, content);
        }
    });
    function sizeDate(row, content) {
        const cell = getComputedStyle(content.parentElement);
        const margin = parseFloat(getComputedStyle(content).marginTop) || 0;
        const inset = (parseFloat(cell.paddingTop) || 0) + (parseFloat(cell.borderTopWidth) || 0) / 2 + margin;
        const midpoint = `${row.getBoundingClientRect().height / 2 - inset}px`;
        if (content.style.getPropertyValue('--mfr-date-midpoint') !== midpoint) {
            content.style.setProperty('--mfr-date-midpoint', midpoint);
        }
    }
    function alignDates(v) {
        const next = new Map();
        for (const [cell, count] of v.dateSpans) {
            if (count < 2) continue;
            const content = [...cell.children].find(child => child.matches('div:not(.mfr-date-bands)'));
            if (content) next.set(cell.parentElement, content);
        }
        for (const [row, content] of alignedDates) {
            if (next.get(row) === content) continue;
            dateResize.unobserve(row);
            alignedDates.delete(row);
            content.removeAttribute('data-mfr-date-aligned');
            content.style.removeProperty('--mfr-date-midpoint');
        }
        for (const [row, content] of next) {
            if (alignedDates.get(row) === content) continue;
            alignedDates.set(row, content);
            content.setAttribute('data-mfr-date-aligned', '');
            sizeDate(row, content);
            dateResize.observe(row, { box: 'border-box' });
        }
    }
    // A real rowspan can only inherit :hover from its first row. Give it a
    // non-interactive background band for each visible row instead.
    const dateBandsByRow = new Map();
    const dateLayers = new Map();
    let hoverBand = null;
    let redirectedHover = null;
    let pointer = null;
    function updateRedirectedHover(anchor, row, band) {
        const previous = redirectedHover;
        if (previous?.anchor === anchor && previous?.row === row) return;
        if (previous) {
            previous.anchor.removeAttribute('data-mfr-hover-suppress');
            previous.anchor.style.removeProperty('--mfr-row-rest-color');
            previous.row.removeAttribute('data-mfr-hover-forward');
            previous.row.style.removeProperty('--mfr-row-hover-color');
            redirectedHover = null;
        }
        if (!anchor || !row || anchor === row) return;
        const color = band?.style.getPropertyValue('--mfr-date-hover-color');
        anchor.style.setProperty('--mfr-row-rest-color', getComputedStyle(anchor).backgroundColor);
        if (color) row.style.setProperty('--mfr-row-hover-color', color);
        anchor.setAttribute('data-mfr-hover-suppress', '');
        row.setAttribute('data-mfr-hover-forward', '');
        redirectedHover = { anchor, row };
    }
    function setDateHover(band) {
        if (band === hoverBand) return;
        hoverBand?.removeAttribute('data-mfr-date-hover');
        hoverBand = band;
        hoverBand?.setAttribute('data-mfr-date-hover', '');
    }
    function updateDateHover(target, y) {
        const cell = target?.closest?.('td[data-mfr-date-span]');
        const rows = dateLayers.get(cell)?.rows;
        const nativeRow = target?.closest?.(ROW);
        const row = rows ? rows.find(row => row.getBoundingClientRect().bottom > y) : nativeRow;
        const band = dateBandsByRow.get(row)?.band ?? null;
        if (band && !band.hasAttribute('data-mfr-date-orange') && row === nativeRow && row.cells[2]) {
            const color = getComputedStyle(row.cells[2]).backgroundColor;
            if (color !== 'rgba(0, 0, 0, 0)' && color !== getComputedStyle(row).backgroundColor) {
                band.style.setProperty('--mfr-date-hover-color', color);
            }
        }
        updateRedirectedHover(rows?.[0], rows ? row : null, band);
        setDateHover(band);
    }
    document.addEventListener('pointermove', event => {
        if (event.pointerType === 'touch') return;
        pointer = { x: event.clientX, y: event.clientY };
        updateDateHover(event.target, pointer.y);
    }, { capture: true, passive: true });
    document.addEventListener('pointerout', event => {
        if (event.relatedTarget) return;
        pointer = null;
        updateRedirectedHover(null, null);
        setDateHover(null);
    }, { capture: true, passive: true });
    function syncDateHover() {
        if (pointer) updateDateHover(document.elementFromPoint(pointer.x, pointer.y), pointer.y);
    }
    document.addEventListener('scroll', syncDateHover, { capture: true, passive: true });
    function sizeDateBand(row, band) {
        band.style.height = `${row.getBoundingClientRect().height}px`;
    }
    const dateBandResize = new ResizeObserver(entries => {
        for (const { target } of entries) {
            const info = dateBandsByRow.get(target);
            if (info) sizeDateBand(target, info.band);
        }
        syncDateHover();
    });
    function syncDateBands(runs) {
        for (const [cell, layer] of dateLayers) {
            const next = runs.get(cell);
            if (next?.length === layer.rows.length && next.every((row, i) => row === layer.rows[i])) continue;
            for (const row of layer.rows) {
                dateBandResize.unobserve(row);
                if (hoverBand === dateBandsByRow.get(row)?.band) setDateHover(null);
                dateBandsByRow.delete(row);
            }
            layer.node.remove();
            dateLayers.delete(cell);
        }
        for (const [cell, rows] of runs) {
            let layer = dateLayers.get(cell);
            if (!layer) {
                const node = document.createElement('div');
                node.className = 'mfr-date-bands';
                node.setAttribute('aria-hidden', 'true');
                for (const row of rows) {
                    const band = document.createElement('div');
                    band.className = 'mfr-date-band';
                    dateBandsByRow.set(row, { band });
                    node.append(band);
                    dateBandResize.observe(row, { box: 'border-box' });
                }
                cell.prepend(node);
                layer = { node, rows };
                dateLayers.set(cell, layer);
            }
            for (const row of rows) {
                const { band } = dateBandsByRow.get(row);
                const base = getComputedStyle(row).backgroundColor;
                const color = base === 'rgba(0, 0, 0, 0)' ? '' : base;
                band.style.setProperty('--mfr-date-bg', color);
                band.toggleAttribute('data-mfr-date-orange', row.hasAttribute('data-mfr-unreconciled'));
                sizeDateBand(row, band);
            }
        }
        syncDateHover();
    }
    // Preserve every original date cell. Only non-editable cells with the same
    // calendar date are eligible; the native sort key also contains a row suffix.
    function updateDateSpans(v, enabled = true) {
        const next = new Map();
        const runs = new Map();
        let run = [];
        let date;
        function finish() {
            if (run.length > 1) {
                next.set(run[0], run.length);
                runs.set(run[0], run.map(cell => cell.parentElement));
                for (const cell of run.slice(1)) next.set(cell, 0);
            }
            run = [];
            date = undefined;
        }
        if (enabled) {
            for (const row of v.body.rows) {
                if (!row.matches(ROW)) { finish(); continue; }
                if (row.hidden || row.hasAttribute('data-mfr-collapsed') || getComputedStyle(row).display === 'none') continue;
                const cell = row.cells[1];
                const key = cell?.matches('td.date:not(.form-switch-td)') &&
                    !cell.querySelector('input, button, a, select, textarea, [contenteditable]') &&
                    (!cell.hasAttribute('rowspan') || v.dateSpans.get(cell) > 1) && cell.colSpan === 1 &&
                    cell.dataset.tableSortableValue?.match(/^(\d{4}\/\d{2}\/\d{2})(?:-|$)/)?.[1];
                if (!key || key !== date) finish();
                if (key) { date = key; run.push(cell); }
            }
            finish();
        }
        for (const [cell, count] of v.dateSpans) {
            if (next.get(cell) === count) continue;
            if (count) {
                cell.removeAttribute('rowspan');
                cell.removeAttribute('data-mfr-date-span');
            } else cell.removeAttribute('data-mfr-date-covered');
        }
        for (const [cell, count] of next) {
            if (v.dateSpans.get(cell) === count) continue;
            if (count) {
                cell.rowSpan = count;
                cell.setAttribute('data-mfr-date-span', '');
            } else cell.setAttribute('data-mfr-date-covered', '');
        }
        v.dateSpans = next;
        syncDateBands(runs);
        alignDates(v);
    }
    function groupHeader(v, group, span) {
        let header = v.groups.get(group.key);
        if (!header) {
            header = document.createElement('tr');
            header.className = 'mfr-group';
            const cell = document.createElement('th');
            const button = control('mfr-disclosure', 'chevron', group.name);
            const name = document.createElement('span');
            name.textContent = group.name;
            button.append(name);
            button.addEventListener('click', event => {
                event.stopPropagation();
                if (!canChangeGrouping(v)) return;
                if (collapsed.has(group.key)) collapsed.delete(group.key);
                else collapsed.add(group.key);
                project(v);
            });
            cell.append(button);
            header.append(cell);
            v.groups.set(group.key, header);
        }
        header.firstElementChild.colSpan = span;
        const open = !collapsed.has(group.key);
        const button = header.querySelector('button');
        button.setAttribute('aria-expanded', String(open));
        label(button, `${group.name}：${open ? '折りたたむ' : '展開する'}`);
        return header;
    }
    function project(v) {
        if (v !== view || !v.body.isConnected || focusedEditor(v.table)) return;
        const accountHeader = headers(v.table).find(th => column(th) === 'serv');
        const validBody = [...v.body.rows].every(row => row.matches(ROW) || row.classList.contains('mfr-group'));
        if (!grouped || !validBody || !v.order.length || accountHeader?.cellIndex !== 4 ||
            v.table.tBodies.length !== 1 || native.tabledata[v.table.id]?.pagesize) {
            flatten(v);
            updateDateSpans(v);
            return;
        }
        const nodes = [];
        const keys = new Set();
        for (const group of bucketsFor(v.order)) {
            keys.add(group.key);
            const header = groupHeader(v, group, v.table.tHead.rows[0].cells.length);
            header.hidden = group.rows.every(row => row.style.display === 'none' || row.hidden);
            nodes.push(header, ...group.rows);
            for (const row of group.rows) row.toggleAttribute('data-mfr-collapsed', collapsed.has(group.key));
        }
        for (const [key, header] of v.groups) {
            if (!keys.has(key)) { header.remove(); v.groups.delete(key); }
        }
        arrange(v.body, nodes);
        v.projected = true;
        updateDateSpans(v);
    }
    function toolbar(v) {
        if (!cashFlow || v.tools?.nextElementSibling === v.table) return;
        v.tools?.remove();
        const tools = document.createElement('div');
        tools.className = 'mfr-tools';
        const button = control('mfr-group-toggle', 'group', text.group);
        const paint = () => {
            button.setAttribute('aria-pressed', String(grouped));
            label(button, grouped ? text.flat : text.group);
        };
        button.addEventListener('click', event => {
            event.stopPropagation();
            if (!canChangeGrouping(v)) return;
            grouped = !grouped;
            paint();
            refresh();
        });
        paint();
        tools.append(button);
        v.table.before(tools);
        v.tools = tools;
    }

    let clickedHeader;
    document.addEventListener('click', event => {
        const header = event.target.closest?.('th.table-sortable');
        if (!event.isTrusted || !header || header.closest('table') !== view?.table) return;
        clickedHeader = header;
        setTimeout(() => { if (clickedHeader === header) clickedHeader = null; });
    }, true);
    document.addEventListener('change', event => {
        if (event.target.matches?.('select.v_sub_account_id_hash') &&
            event.target.closest('table') === view?.table) schedule();
    }, true);

    const nativeEditorStarts = new WeakMap();
    const nativeTextEditor = 'td.form-switch-td > .form:not(.hide) > input:is(.v_amount, .v_content)';
    document.addEventListener('focusin', event => {
        const input = event.target;
        if (input.matches?.(nativeTextEditor) && input.closest('table') === view?.table) {
            nativeEditorStarts.set(input, input.value);
        }
    });
    document.addEventListener('focusout', event => {
        const input = event.target;
        if (!input.closest?.(TABLE) || !input.closest('td > .form')) return;
        schedule();
        // The native editor closes in its change handler, so leaving the
        // original value untouched never closes it. Close that no-op case only.
        if (!input.matches(nativeTextEditor) || !nativeEditorStarts.has(input)) return;
        const start = nativeEditorStarts.get(input);
        nativeEditorStarts.delete(input);
        if (input.value !== start) return;
        setTimeout(() => {
            if (!input.isConnected || input.value !== start || !input.matches(nativeTextEditor)) return;
            input.parentElement.classList.add('hide');
            input.closest('td').querySelector(':scope > .noform')?.classList.remove('hide');
        });
    });

    function dismissTooltip(anchor) {
        const source = $(anchor);
        const tip = source.data('simpleTooltip')?.$tip;
        if (!tip?.length) return;
        source.triggerHandler('mouseleave.simpleTooltip');
        tip.detach(); // No fade at the obsolete position while the table moves.
    }
    function dismissTransactionTooltips(table) {
        if (!table) return;
        // MoneyForward's simpleTooltip mounts the tip under <body>. Moving or
        // replacing its source row can bypass the normal mouseleave handler.
        for (const anchor of table.querySelectorAll(`${ROW} [data-original-title]`)) dismissTooltip(anchor);
    }
    function isNativeTip(node) {
        return node.nodeType === 1 && node.matches('div.tooltip') &&
            !!node.querySelector(':scope > .tooltip-arrow + .tooltip-inner');
    }
    let tooltipSweepScheduled = false;
    function scheduleTooltipSweep() {
        if (tooltipSweepScheduled || !document.body.querySelector(':scope > div.tooltip.in')) return;
        tooltipSweepScheduled = true;
        requestAnimationFrame(() => {
            tooltipSweepScheduled = false;
            const table = document.querySelector(TABLE);
            if (!table) return;
            const tips = [...document.body.querySelectorAll(':scope > div.tooltip.in')].filter(isNativeTip);
            if (!tips.length) return;
            const titles = new Map(tips.map(tip => [tip.querySelector('.tooltip-inner').textContent, []]));
            const owners = new Map();
            for (const anchor of document.querySelectorAll('[data-original-title]')) {
                titles.get(anchor.getAttribute('data-original-title'))?.push(anchor);
                const tip = $(anchor).data('simpleTooltip')?.$tip?.[0];
                if (tip) owners.set(tip, anchor);
            }
            for (const tip of tips) {
                const owner = owners.get(tip);
                if (owner) {
                    if (table.contains(owner) && !owner.matches(':hover, :focus')) dismissTooltip(owner);
                    continue;
                }
                // A replaced row loses its jQuery data. Only remove ownerless
                // tips if their title belongs exclusively to inactive table cells.
                const matches = titles.get(tip.querySelector('.tooltip-inner').textContent);
                if (matches.length && matches.every(anchor => table.contains(anchor) && !anchor.matches(':hover, :focus'))) {
                    tip.remove();
                }
            }
        });
    }
    const nativeTips = new MutationObserver(records => {
        if (records.some(record => [...record.addedNodes].some(isNativeTip))) scheduleTooltipSweep();
    });
    nativeTips.observe(document.body, { childList: true });
    document.addEventListener('pointerover', scheduleTooltipSweep, { passive: true });

    let nativeResponseDepth = 0;
    function withNativeTable(run) {
        nativeResponseDepth++;
        try {
            if (nativeResponseDepth === 1 && view) {
                dismissTransactionTooltips(view.table);
                updateDateSpans(view, false);
                flatten(view);
            }
            return run();
        } finally {
            if (--nativeResponseDepth === 0) {
                dismissTransactionTooltips(document.querySelector(TABLE));
                schedule();
                scheduleTooltipSweep();
            }
        }
    }
    function targetTable(arg) { return arg?.closest?.('table'); }
    for (const name of ['sort', 'scrape', 'autofilter']) {
        const method = native[name];
        native[name] = function (arg, ...args) {
            const v = view;
            if (nativeResponseDepth || !v || v.table !== targetTable(arg) || v.body !== v.table.tBodies[0] || v.inNative) {
                return method.call(this, arg, ...args);
            }
            v.inNative = true;
            updateDateSpans(v, false);
            flatten(v);
            try {
                const result = method.call(this, arg, ...args);
                if (name === 'sort' && arg === clickedHeader && !v.settingSort) {
                    selection = readSort(v.table) || selection;
                }
                return result;
            } finally {
                v.inNative = false;
                v.order = rowsOf(v.body);
                project(v);
                schedule();
            }
        };
    }
    function refresh() {
        bindObserver();
        const table = document.querySelector(TABLE);
        const body = table?.querySelector(':scope > tbody.list_body');
        if (!table || !body) {
            if (view) updateDateSpans(view, false);
            view?.tools?.remove();
            view = null;
            return;
        }
        const replaced = table !== view?.table || body !== view.body || table.tHead !== view.head;
        if (replaced) {
            if (view) updateDateSpans(view, false);
            if (view?.body.isConnected) flatten(view);
            view?.tools?.remove();
            view = { table, body, head: table.tHead, order: [], groups: new Map(), dateSpans: new Map(), projected: false };
        }
        const v = view;
        const changed = syncRows(v);
        const selectedHeader = headers(table).find(th => column(th) === selection.column);
        if (v.order.length && selectedHeader && !focusedEditor(v.table) &&
            (v.needsSort || changed || replaced || !sameSort(readSort(table), selection))) {
            v.settingSort = true;
            try { applySort(table); } finally { v.settingSort = false; }
            v.needsSort = false;
        } else if (v.order.length && (changed || replaced)) {
            v.needsSort = true;
        }
        for (const row of v.order) installMemo(row);
        toolbar(v);
        project(v);
        scheduleTooltipSweep();
    }
    function schedule() {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => {
            scheduled = false;
            refresh();
        });
    }
    const owns = node => node.nodeType === 1 && (node.matches('.mfr-tools,.mfr-group,.mfr-button') ||
        !!node.closest('.mfr-tools,.mfr-group,.mfr-button'));
    let root;
    const observer = new MutationObserver(records => {
        if (!root?.isConnected || records.some(record => {
            const node = record.target;
            if (owns(node)) return false;
            if (record.type === 'attributes') return node.matches?.(`${ROW},${MEMO},td.date,td.note.calc,td.calc,th.table-sortable`);
            return [...record.addedNodes, ...record.removedNodes].some(n => !owns(n) && n.nodeType === 1 &&
                (n.matches(`${TABLE},thead,tbody,${ROW},${MEMO},td.memo`) || n.querySelector(TABLE) ||
                    (node.closest?.(TABLE) && n.querySelector(`${ROW},${MEMO}`))));
        })) schedule();
    });
    function bindObserver() {
        const scope = document.querySelector('#main-container') || document.body;
        if (scope === root) return;
        root = scope;
        observer.disconnect();
        observer.observe(root, { subtree: true, childList: true, attributes: true,
            attributeFilter: ['value', 'data-original-title', 'data-table-sortable-value', 'style', 'hidden', 'class'] });
        for (let p = root.parentElement; p; p = p.parentElement) observer.observe(p, { childList: true });
    }
    refresh();
})();

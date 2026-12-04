# MoneyForward Reconciler

A Tampermonkey userscript for reconciling [MoneyForward ME](https://moneyforward.com/) transactions against a Beancount ledger. It does not read or modify the ledger itself.

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/).
2. Open [**Install MoneyForward Reconciler**](https://raw.githubusercontent.com/papageno/moneyforward-reconciler/main/moneyforward-reconciler.user.js) and confirm the installation. Disable any older copy or memo-highlighting script to avoid conflicts.
3. Reload MoneyForward ME. Tampermonkey checks GitHub's `main` branch for newer versions according to its update settings.

No build or runtime dependencies are required.

## Features

- **Cash flow and individual account histories:** Highlights unreconciled transactions in light orange, adds a memo flag toggle, and starts with oldest-first date sorting. Native column sorting and filtering still work. Adjacent visible rows with the same date show the date once where it is not individually editable.
- **Quick copy:** Hover over a date, description, or amount cell to reveal its copy button. Dates display and copy as `YYYY-MM-DD`. Copied amounts keep thousands separators but omit the sign.
- **Cash flow only:** Group by date first, then by financial account within each date. The date and account columns hide repeated labels and the borders between matching cells instead of inserting separate group headers. The first label keeps MoneyForward’s native alignment, and editable cells stay separate. Transfers are placed under their source account and keep their original account display. In this view, the date header changes the order of dates, and other sortable headers order transactions within each date-and-account group.

## Switch views

The custom view is on by default on both cash flow and individual account pages. Use the button above the transaction table to restore the MoneyForward view: no grouping or hidden repeats, native date labels and memo editing, and no reconciliation buttons, orange highlights, or copy buttons. Switching views does not change saved memos.

## Using the memo flag

The script treats the MoneyForward **メモ** column as a Beancount flag: only an exact `*` counts as reconciled. The toggle writes `*` over any existing memo, or clears the memo when it already contains `*`. Direct editing is disabled in memo cells that have a toggle. **Do not use the toggle on a row whose memo you want to keep.**

Each activation saves only that transaction through MoneyForward's native memo handler. There are no background writes, bulk changes, automatic retries, or ledger uploads. If a save cannot be confirmed, reload the page and check the memo before trying again.

## Compatibility

The script targets `moneyforward.com/cf` and `moneyforward.com/accounts/show/*` and depends on MoneyForward's current table and editor markup. It only sorts and groups rows already loaded by the site. Missing account information goes into a fallback group; imported accounts with identical full account labels may be indistinguishable if the site does not expose separate IDs.

See [developer notes](CONTRIBUTING.md) for isolated testing. When filing an issue, omit transaction descriptions, account details, cookies, and other personal data from screenshots or logs.

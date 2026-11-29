# Contributing

Use read-only inspection on MoneyForward ME. Do not test writes against a live ledger, even if you plan to undo them. Use synthetic transactions and mocked responses instead. Never commit real transaction fixtures, authenticated HTML, response captures, cookies, or tokens.

## Run the browser tests

From the repository root, use Node.js and an installed Chromium-based browser. Set `CHROME_PATH` to your browser's executable. The test harness launches a fresh browser profile and blocks live requests; all transaction writes use mocked responses.

```sh
DEPS_DIR=$(mktemp -d)
npm install --prefix "$DEPS_DIR" playwright-core jquery@1.12.4

# Public MoneyForward assets. These are used only to reproduce the native
# editor and sorter in the fixture, not as userscript dependencies.
ASSETS=https://assets.moneyforward.com/assets
curl -fsS "$ASSETS/libraries/table-1fd8ac29eeb93c9714de6bebe7369226bf59b5d7e81391b78ef70969a36bfc64.js" -o "$DEPS_DIR/table.js"
curl -fsS "$ASSETS/form/cf_edit-4f965e6a48ef4e12def72011bade843e2cea579643e37a21278a04f9e04ab304.js" -o "$DEPS_DIR/editor.js"

MFR_TEST_DEPS="$DEPS_DIR" \
MFR_TABLE_JS="$DEPS_DIR/table.js" \
MFR_EDITOR_JS="$DEPS_DIR/editor.js" \
CHROME_PATH="${CHROME_PATH:?Set CHROME_PATH to your browser executable}" \
node test.mjs
```

The tests exercise sorting, filtering, grouping, date spans, table refreshes, and the memo save lifecycle, including failures and unknown outcomes. They do not verify live MoneyForward writes.

## Publishing updates

Tampermonkey checks the userscript metadata on `main` and downloads the same file when its `@version` increases. Bump `@version` only when publishing a change users should receive. Review `@match`, `@grant`, and the update/download URLs along with any code changes.

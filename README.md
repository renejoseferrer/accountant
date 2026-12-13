# Ferrer Accounting & Finance

Every cent accounted for.

A two-person Canadian household finance dashboard with a responsive website and installable PWA. The local Node server stores household data in JSON; the Vercel deployment uses serverless API functions and Neon for persistent household state.

## Run locally

1. Install Node.js 20 or newer.
2. From this folder, run `npm start`.
3. Open `http://localhost:3000`.
4. Choose Partner A or Partner B and use the local default passcode `1234`.
5. Run `npm test` for cent-accuracy, household-view, debt, and sorting checks; run `npm run build` for syntax checks.

The local server stores changes in `.local-data/household.json` and starts new workspaces from the empty `data/household.json` seed. Local data and the default passcode are for local development only.

## Deploy on Vercel

Vercel Functions are stateless, so the deployed app stores household state in Neon rather than relying on local files or in-memory sessions.

1. Create a Neon project with PostgreSQL. Better Auth is not needed; the app already provides its own passcode-based household login. In the Neon SQL Editor, run [`neon/schema.sql`](./neon/schema.sql).
2. Create a **private** GitHub repository and push this project. The Vercel project uses [`vercel.json`](./vercel.json) to serve only the `public/` website files and route `/api/*` to a shared Node.js Function.
3. In Vercel, choose **Add New → Project**, import the repository, and deploy. No framework or build command is needed.
4. In Vercel **Settings → Environment Variables**, add:
   - `DATABASE_URL` — the Neon pooled connection string from the project’s **Connect** dialog. Keep it server-only; never put it in browser code.
   - `DEMO_PASSCODE` — a long, unique passphrase to share privately with your wife.
   - `SESSION_SECRET` — a separate random secret; generate one locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.
5. Apply the environment variables to **Production**, then redeploy. The production API requires an existing household row and does not create or reset one automatically.
6. Share the HTTPS deployment URL and `DEMO_PASSCODE` privately. Both of you can select Partner A or Partner B in the shared household workspace.

The database connection string is used only by the Vercel Function, and writes use a version check to reduce concurrent updates. Use separate Neon branches or projects for preview deployments if you do not want them sharing household data.

Plaid bank linking is intentionally disabled in the Vercel adapter until its access tokens can be stored securely in a persistent server-side connection table. Secure and configure your deployment before entering financial or identity information.

## Install on phones

The PWA manifest, Apple/Android icons, and service worker live in `public/`. The service worker caches only the static app shell; it never caches household API responses, so login and financial data require an internet connection.

- **Android:** Open the HTTPS deployment in Chrome and choose **Install app** (or **Add to Home screen**) from the browser menu.
- **iPhone/iPad:** Open the HTTPS deployment in Safari, tap **Share**, then **Add to Home Screen**.

It also continues to work as a normal website on desktop and mobile browsers.

## Data connections

- Bank-file import controls are not shown in the interface; existing imported transactions remain in the book.
- The app has no built-in chat. Muse is used outside the app; the dashboard keeps its written financial explanations.
- The local Node server has optional Plaid Link endpoints; the Vercel adapter does not enable bank linking.

## Phase 1 accuracy notes

- The app reports bank sync as not connected unless the server has Plaid credentials configured. The account manager is separate from the Plaid connection dialog.
- Household date defaults use the `America/Edmonton` time zone.
- Money records carry integer-cent values for calculations and CAD amounts display two decimal places. Interest rates and percentages are stored as fixed two-decimal strings.
- Cash flow totals and category breakdowns use the same cent-based calculation, with joint amounts split by the selected household view.
- Monthly budget targets and the category plan use income received this month. Targets show month-to-date usage and a projected month-end amount; savings and investment usage reflects recorded transfers.

Expected paydays and bills remain separate from actual balances. The app includes the 55/5/10/15/15 budget split, transaction routing, reconciliation, debt and investment views, and tax receipt export.

## Budgeting, debts, and investments

- The six main tabs are Overview, Balance Sheet, Smart Ledger, Budgeting, Debts, and Investments. Budgeting contains Budget, Expenses, and Receipts pages; Debts contains Debt Snowball and Credit Score.
- Each main tab and subtab has a shareable page address. Refresh and browser back/forward keep the selected page, and sign-in continues to the requested address.
- While signed in, the app checks for workspace updates every 12 seconds. It pauses refreshing while a dialog is open, a field is focused, or an edit is unsaved, and preserves scroll position when it updates.
- Settings downloads a full ZIP backup containing the book, CSV, and receipt files; passcode credentials are excluded. Restore previews the copy and current counts, requires the current workspace passcode, and replaces the book only if it has not changed since the preview. It keeps current passcodes and adds a restore entry to the changes list. Older CSV-and-receipts-only downloads cannot be restored. Keep backup files private: they contain financial records and receipt images.
- Restore uploads a temporary copy in parts; production keeps temporary upload parts in a separate database table and removes completed uploads. Expired uploads are removed when another restore starts. The database role must be able to create that table on first use, or an administrator can create it using the updated `neon/schema.sql`. A full backup's restore payload is limited to 128 MB.
- Add received pay in Budgeting or Smart Ledger. Choose the usual configured split, all to general savings, or five custom amounts that must add up to the income. Allocations are stored as integer cents and existing income allocations are retained. Pay-period pace uses the configured budget shares; the category plan derives its initial allocations from those shares and can then be customized separately.
- Personal wants allowances are calculated from recorded wants allocations and want-marked purchases, net of recorded returns, without changing accounts. Both partners share each pay's wants allocation equally. Each want may be attributed to either partner or Shared; Shared is divided equally, with an odd cent going to Partner A. Untagged items continue to use the paying account's owner. Tags can be changed in Items / proof or the ledger without changing account balances. Overview and Budgeting show usage bars; an overspent bar drains from the right as overspending grows. Budgeting also shows current-period activity and each partner's latest 10 attributed wants, net of returns. Income without a recorded wants allocation adds nothing.
- Repeating bills can name an open cash or debt account, including a credit card, as the paying account. Smart Ledger's Purchases & bills card sums the expense rows currently shown before returns; filters change that total.
- Edit category allocations from Budgeting as percentages of monthly income; together they must total 100%. Existing share-based allocations and adjustments are merged for display until new category allocations are saved. Covering an overage previews the source and resulting planned amounts and records the confirmed change without increasing the total plan.
- When a receipt item is marked against a high-confidence needs/wants suggestion, confirm the exception before saving; the selected mark and the reason are recorded in Changes by your accountant.
- Tax, deposits, recycling and environmental fees, bag fees, and negative savings lines remain part of the receipt as recorded.
- Credit Score is a history and planning view, not a bureau connection. Its estimate is explicitly labeled unofficial; recorded scores can be entered manually.
- Add investment contributions from Investments. Each is a neutral account-to-account transfer shown in Smart Ledger and Budgeting, not a household expense.
- Record an opening investment contribution when the money was contributed before the books began. It appears in contribution history and contributed totals without changing investment or cash balances or creating a ledger transfer.
- Record a dated card credit such as cashback from Smart Ledger. It reduces the selected debt and appears as a neutral ledger row, not income or spending.
- Smart Ledger can record, edit, and remove neutral manual transfers between distinct open cash or investment accounts. Debt payments use the separate debt-payment entry.
- Manually entered debt payments can be edited or removed from the ledger. Changes reverse the original cash and debt effects before applying an edit; removal restores both balances.
- Itemized expenses support negative Savings / discount lines. Ordinary item prices remain non-negative, and all lines must sum to the receipt total.
- Saved receipt proof is marked manually as matched or not matched to a bank file; receipt suggestions and bank-amount mismatch reviews are not generated.
- Receipt OCR corrections to a detected store or item category are remembered for later scans; receipt categories can also be applied to every line at once. The item total must still agree with the receipt total before saving.
- Changes by your accountant are shown newest first, with older entries available through Show more. Status messages remain dismissible and stay visible for up to 10 seconds.
- Close an account to exclude its balance from current totals while preserving linked history. Removing an account removes its balance but keeps linked records as history; those records can no longer adjust the removed account.
- In Settings, a partner can set the Accountant's separate passcode before the first Accountant sign-in; it must differ from the workspace passcode. Afterwards, a partner or the signed-in Accountant can replace it.
- Settings also lets either partner or the Accountant edit partner and household display names and change the workspace passcode. Existing records keep their original ownership identifiers, and historic actor names reflect the current display labels.
- When the Accountant creates income, an itemized expense, a debt payment, a transfer, or a contribution, choose the record owner and matching source account. For transfers, the destination may have a different owner. Account, debt, schedule, and tax-receipt forms also offer an owner choice. The change history records Accountant as the actor.
- Overview → Accountant Messages contains dated accountant-written messages, approval-only proposals, and return reminders. Partners can approve or decline proposals. Copy summary provides a plain-text household snapshot. A returned task creates a linked refund; a kept task requires a reason.
- Investments shows four non-account setup placeholders until each type is set up. Enter and save room figures on that page; the initial zero is not a verified CRA value.
- Settings → Start fresh asks for confirmation and then the workspace passcode before permanently removing household data, including receipt proof. It retains the household name and both passcodes.
- Automatic release resets and test-account cleanup are disabled. Existing household data is not changed by deploying or reading the workspace.

## Debt plan, manual entries, and grocery receipts

- The Debt Snowball screen sorts accounts and personal loans from smallest to largest by default, shows minimum payments and balance progress, and lets you record a monthly extra amount or choose another sort.
- Missing card minimums use issuer-specific estimates for Rogers and PC Financial, or a general estimate for other cards. Optional statement balance, interest and fees improve estimates; otherwise the current balance, APR-based interest and no known fees are used. Check the statement for the actual minimum. Fairstone requires its contractual minimum or a no-minimum choice.
- Debt details include an optional no-minimum choice; selecting it counts zero without deleting an existing entered payment, which is restored when the choice is cleared.
- Pay-period pace uses manually scheduled paydays when available, otherwise it estimates the next payday from repeated recorded pay dates; it identifies estimates and does not create records.
- The emergency fund suggestion annualizes net recorded expenses over the days since the first recorded expense and estimates six months. Short histories are labelled as early estimates; existing goal targets remain unchanged.
- Baby Steps progress uses a $1,000 starter cushion, non-mortgage debt balances, and a three-month essential-spending estimate. The household’s savings and investment buckets are shown as an educational guide.
- Add or edit accounts and private loans from the Balance Sheet or Debt Snowball screen. Add/edit paydays and bills from Cash Flow, and enter or edit actual income, spending, and debt payments in the Smart Ledger. Clearing built-in sample data removes only sample records and keeps manual entries and saved grocery receipts.
- Receipt OCR is performed in the browser using Tesseract.js; receipt images are not uploaded. The OCR library/engine requires internet access. Check the detected store, date, tax, line items, amounts, and budget buckets before saving. Only the reviewed receipt details are stored with household data.

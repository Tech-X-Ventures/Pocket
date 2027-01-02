# Fintech Dashboard
**Live link** - https://tech-x-ventures.github.io/Pocket/

Live — v1.0.12. A responsive, browser-based personal finance dashboard built with plain HTML, CSS, and JavaScript. It has no build step and no package dependencies. Sign in with Google or with a 6-digit code emailed to you to sync your data across devices, or continue as a guest on this device. A phone number is required for your account; guest use needs no phone number. GitHub sign-in is coming soon.

## New here? Start here

New to Pocket? Work through the <a href="https://tech-x-ventures.github.io/Pocket/onboarding.html" target="_blank" rel="noopener noreferrer">onboarding checklist</a>: add your first expense, set a budget, check the charts, try the currency converter, and export your data as CSV.

## Features

- Dashboard with balances, budgets, spending charts, transactions, and a profile photo.
- Editable dashboard details, budget, and manually added accounts.
- Add-money and transfer actions that update the balance and transaction list (simulated, no real money moves).
- Transaction search and sorting, plus CSV export.
- Currency selector and converter with currency and country/region labels.
- Live exchange rates from <a href="https://open.er-api.com/" target="_blank" rel="noopener noreferrer">open.er-api.com</a>. The converter says when a rate is unavailable.
- Keyboard-friendly dialogs, labelled controls, and reduced-motion support.
- Sign-in with Google or an email code: your data follows your account and comes back when you sign in again. A phone number is required for your account. Guest use needs no phone number and keeps every feature on this device. One Tech-X-Ventures account works in PrepPilot, Pocket, Family Health, CodeVault and DevDeck.

## Run locally

1. Download or clone this repository.
2. Open `index.html` in a recent version of Chrome, Edge, Firefox, or Safari.

For live exchange rates the browser needs an internet connection. If the rate service is unavailable, the three tracked currencies use their last saved rates and other conversions show "Rate unavailable".

## Data and limitations

- As a guest, dashboard details, budgets, accounts, and the profile photo stay on the current device. Profile photos are downscaled to a small JPEG before saving.
- When you sign in with Google or an email code, your Pocket data syncs to your account so you can restore it on any device. A phone number is required for your account: the email form asks for it before sending your code, and after Google sign-in you add it before the app opens if your account has none saved. A new account starts fresh, and no other user can see your data.
- Bank connections and real money transfers are not supported. Do not enter bank credentials.
- Exchange rates may be delayed or unavailable and must not be used as financial advice or for real transactions.

## Exchange-rate data

Rates come from the free Open Access endpoint of <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer">ExchangeRate-API</a>. It updates once per day, is rate limited, and requires attribution, which is why the page footer links back to them. See their <a href="https://www.exchangerate-api.com/terms" target="_blank" rel="noopener noreferrer">terms</a>.

## Manual smoke test

Automated tests live in `tests/` (`node --test tests/*.test.mjs`). Before merging a change, also run through this list:

| Run | Expect | Check |
| --- | --- | --- |
| Open `index.html` with DevTools open | Dashboard renders; converter status changes from "Loading exchange rates…" to "Updated … · open.er-api.com" | No red errors in the Console |
| DevTools → Network → Offline, then reload | Page still renders; converter shows a saved rate or "Rate unavailable" | No uncaught errors |
| Switch the dashboard currency to EUR, then click **Sort by** twice | Amounts show € and reorder by size | No `NaN` or leftover `$` signs |
| Click **Transfer**, enter `412.80`, then open **Edit details** and save | Saves without a validation error | Balance is `807.36`, not `807.3600000000001` |
| In the Console run `localStorage.setItem("fintech-dashboard-details", "{bad")`, then reload | Dashboard loads with defaults and shows a storage notice | No `TypeError` |

## Project files

- `index.html`: dashboard structure.
- `styles.css`: layout and styling.
- `script.js`: interactions, data saving, and currency conversion.
- `auth-v4.js`, `auth-ui-v4.js`, `auth-init-v4.js`, `auth-v4.css`: Google and email-code sign-in.
- `onboarding.html`: getting-started checklist.

## Roadmap

- Derive budget, charts, and trends from the transaction list instead of separate numbers.
- Automated tests and a CI workflow.
- Split `script.js` into ES modules.


## **MIT License**

Copyright (c) 2026-2027 Tech-X-Ventures

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


The Tech-X-Ventures name, logo, branding and product content are not covered by the MIT License. All rights reserved.


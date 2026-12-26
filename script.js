// Pocket P0 fixes (11 Dec 2026) — store model, read this first:
// * ALL stored amounts (balance, savings, budgetLimit, transaction amounts,
//   spendingMonths amounts) are in USD. That is the existing store.
// * dashboardDetails.currency is only the DISPLAY currency (default INR).
//   Display = USD amount x getCurrencyRate(currency); input in display
//   currency is converted back with toStoreAmount(display) = display / rate.
// * FIX (12 Dec 2026, smoke-test failure 1): stored USD amounts keep SIX
//   decimals (round6), not two. Rounding to 2dp in USD at every step lost
//   money on the round-trip: ₹500 / 92.57 = $5.40, and $5.40 x 92.57 =
//   ₹499.90. Display values are still rounded to 2dp (fromStoreAmount /
//   Intl currency formatting), so ₹500 entered stays ₹500.00 after reload.
// * budgetSpent, monthly spending and trend lines are DERIVED from
//   transactions on every render — they are never trusted from storage.
// * dashboardDetails.period is stored as "YYYY-MM" and is re-derived from
//   today on every load, so it can never freeze on an old month.
// * dashboardDetails.isDemo marks the built-in demo data ("Alex").
//   The first real expense, or a Reset to empty, clears it.
// * FIX (12 Dec 2026, live-check failures 1-4): (1) the demo badge is now a
//   styled pill inside the header title-block, and the persona switcher is
//   synced to non-demo state; (2) Reset-to-empty sets budgetLimit to 0 and
//   clears every Pocket localStorage key incl. pocket.field.* mirrors, so no
//   stray $500 (₹46,287) budget survives; (3) Add Expense / Add money /
//   Transfer now re-render the whole dashboard, so the monthly chart and
//   trend lines update in the same pass as the budget line; (4) amounts the
//   user types are snapped so they round-trip exactly at the current rate
//   (toStoreAmountExact), and stored amounts are round6-normalised on load.
const balanceValue = document.querySelector(".balance-value");
const cardAmount = document.querySelector(".card-amount");
const transactionList = document.querySelector(".transactions-list");
const searchInput = document.querySelector(".search-box input");
const menuButton = document.querySelector(".menu-icon");
const sidebar = document.querySelector(".sidebar");
const dashboardShell = document.querySelector(".dashboard-shell");
let dataNotice = document.querySelector(".data-notice");

// Keep every stored amount at two decimals (avoids values like 807.3600000000001).
const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
// Six decimals for USD store amounts only (see header). Display stays 2dp.
const round6 = (value) => Math.round((value + Number.EPSILON) * 1000000) / 1000000;
const scrollBehavior = () => (
  window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
);

let balance = 0; // set from dashboardDetails below
let sortMode = "default";

/* Pocket P1-1 fix (12 Dec 2026): the new onboarding flow replaces the old
 * welcome dialog, so do not show both on a first visit. Runs before the
 * welcome check at the end of this file: while onboarding is incomplete,
 * mark the old welcome as complete. Harmless if it runs later — the flag
 * simply stops the old dialog on the next load. */
(function pocketP1OnboardingWelcomeFix() {
  try {
    var done = null;
    try { done = JSON.parse(localStorage.getItem('pocketOnboardingV2') || 'null'); } catch (e) {}
    if (!done || !done.completed) {
      try { localStorage.setItem('fintech-dashboard-welcome-complete', 'true'); } catch (e) {}
    }
  } catch (err) { console.warn('Pocket P1-1 fix:', err); }
})();

/* Pocket P1-1 — Onboarding rewrite (12 Dec 2026).
 * Replaces the old single welcome dialog with a short 3-step first-run flow:
 * 1) your name + display currency, 2) monthly budget, 3) demo data or empty start.
 * Saved once in pocketOnboardingV2; skipped on later visits. Never blocks the app:
 * Skip closes it and it is not shown again. Guarded so it never runs twice. */
(function pocketP1Onboarding() {
  try {
    if (window.__pocketP1Onboarding) return; window.__pocketP1Onboarding = true;
    var KEY = 'pocketOnboardingV2';
    var done = null;
    try { done = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
    if (done && done.completed) return;
    if (document.querySelector('.welcome-dialog, [data-onboarding-v1]')) return;
    var overlay = document.createElement('div');
    overlay.id = 'pocket-onboarding-v2';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Set up Pocket');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(15,23,42,.55);padding:16px;';
    overlay.innerHTML = '<div style="background:#fff;border-radius:16px;max-width:440px;width:100%;padding:24px;box-shadow:0 20px 60px rgba(0,0,0,.25);font-family:inherit;">' +
      '<h2 style="margin:0 0 4px;font-size:22px;">Set up Pocket in a minute</h2>' +
      '<p style="margin:0 0 16px;color:#475569;font-size:14px;">Three quick steps. As a guest your data stays in this browser; sign in to sync it across devices.</p>' +
      '<label style="display:block;font-size:13px;font-weight:600;margin-bottom:4px;">Your name</label>' +
      '<input id="pob-name" type="text" placeholder="Alex" style="width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:8px;margin-bottom:12px;" />' +
      '<label style="display:block;font-size:13px;font-weight:600;margin-bottom:4px;">Display currency</label>' +
      '<select id="pob-currency" style="width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:8px;margin-bottom:12px;"><option value="INR" selected>INR — Indian Rupee (₹)</option><option value="USD">USD — US Dollar ($)</option><option value="EUR">EUR — Euro (€)</option><option value="GBP">GBP — British Pound (£)</option></select>' +
      '<label style="display:block;font-size:13px;font-weight:600;margin-bottom:4px;">Monthly budget (in your currency)</label>' +
      '<input id="pob-budget" type="number" min="0" step="any" placeholder="e.g. 50000" style="width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:8px;margin-bottom:12px;" />' +
      '<label style="display:block;font-size:13px;font-weight:600;margin-bottom:8px;">Start with</label>' +
      '<label style="display:block;font-size:14px;margin-bottom:6px;"><input type="radio" name="pob-start" value="demo" checked /> Demo data (Alex) — explore with sample expenses</label>' +
      '<label style="display:block;font-size:14px;margin-bottom:16px;"><input type="radio" name="pob-start" value="empty" /> Empty — start from zero</label>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;"><button id="pob-skip" type="button" style="padding:10px 14px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;cursor:pointer;">Skip</button>' +
      '<button id="pob-finish" type="button" style="padding:10px 16px;border-radius:8px;border:0;background:#111827;color:#fff;cursor:pointer;">Finish setup</button></div></div>';
    function finish(name, currency, budget, start) {
      try {
        localStorage.setItem(KEY, JSON.stringify({ completed: true, version: 2, name: name || '', currency: currency || 'INR', monthlyBudget: budget || null, start: start || 'demo', at: new Date().toISOString() }));
      } catch (e) {}
      try { localStorage.setItem('pocketOnboardingChoice', start || 'demo'); } catch (e) {}
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }
    overlay.querySelector('#pob-skip').addEventListener('click', function () { finish('', 'INR', null, 'demo'); });
    overlay.querySelector('#pob-finish').addEventListener('click', function () {
      var name = overlay.querySelector('#pob-name').value.trim();
      var currency = overlay.querySelector('#pob-currency').value;
      var budgetRaw = overlay.querySelector('#pob-budget').value;
      var start = 'demo';
      var picked = overlay.querySelector('input[name="pob-start"]:checked');
      if (picked) start = picked.value;
      finish(name, currency, budgetRaw ? Number(budgetRaw) : null, start);
    });
    document.body.appendChild(overlay);
  } catch (err) { console.warn('Pocket P1-1 onboarding:', err); }
})();
let balancesHidden = false;
let budgetLimit = 500;
let savedAccounts = [];
const today = new Date();
const monthShort = new Intl.DateTimeFormat("en-US", { month: "short" });
const recentMonthLabels = Array.from({ length: 6 }, (_, i) => (
  monthShort.format(new Date(today.getFullYear(), today.getMonth() - 5 + i, 1)).toUpperCase()
));
const defaultDashboardDetails = {
  version: 1,
  greeting: today.getHours() < 12 ? "Good morning" : today.getHours() < 18 ? "Good afternoon" : "Good evening",
  name: "Alex",
  subtitle: "Here's an overview of your finances",
  period: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`,
  currency: "INR",
  isDemo: true,
  manualRates: false,
  balance: 1220.16,
  savings: 12600,
  savingsPeriod: "this month",
  budgetSpent: 550.79, // derived on render; kept only as a legacy fallback
  budgetLimit: 500,
  spendingMonths: [300, 480, 660, 580, 800, 1000].map((amount, i) => ({ label: recentMonthLabels[i], amount })),
  rates: [
    // INR first: it is the default display currency, so a rate must exist
    // before the live feed loads, or every amount would read "Rate unavailable".
    { currency: "INR", value: 88, change: 0 }, // units per USD (fallback only; live feed overrides)
    { currency: "EUR", value: 0.926, change: 0.12 }, // units per USD (fallback only; live feed overrides)
    { currency: "TRY", value: 44.32, change: 0.12 },
    { currency: "CNY", value: 7.09, change: 0.08 },
  ],
  transactions: [
    { name: "Spotify Premium", category: "Subscription", amount: -9.99, time: "2:56 PM", date: today.toISOString().slice(0, 10) },
    { name: "Nike", category: "Shopping", amount: -128, time: "1:14 PM", date: today.toISOString().slice(0, 10) },
    { name: "United Airlines", category: "Travel", amount: -412.8, time: "10:32 AM", date: today.toISOString().slice(0, 10) },
  ],
  trendCategories: ["Travel", "Eating out"],
  trendSeries: [
    [20, 42, 38, 58, 45, 70],
    [30, 48, 36, 55, 62, 82],
  ],
};
const currencyCountries = {
  AED: ["United Arab Emirates"], AFN: ["Afghanistan"], ALL: ["Albania"], AMD: ["Armenia"],
  ANG: ["Curaçao", "Sint Maarten"], AOA: ["Angola"], ARS: ["Argentina"],
  AUD: ["Australia", "Christmas Island", "Cocos (Keeling) Islands", "Kiribati", "Nauru", "Norfolk Island", "Tuvalu"],
  AWG: ["Aruba"], AZN: ["Azerbaijan"], BAM: ["Bosnia and Herzegovina"], BBD: ["Barbados"],
  BDT: ["Bangladesh"], BGN: ["Bulgaria"], BHD: ["Bahrain"], BIF: ["Burundi"], BMD: ["Bermuda"],
  BND: ["Brunei"], BOB: ["Bolivia"], BRL: ["Brazil"], BSD: ["Bahamas"], BTN: ["Bhutan"],
  BWP: ["Botswana", "Zimbabwe"], BYN: ["Belarus"], BZD: ["Belize"], CAD: ["Canada"],
  CDF: ["Democratic Republic of the Congo"], CHF: ["Liechtenstein", "Switzerland"], CLF: ["Chile"],
  CLP: ["Chile"], CNH: ["China"], CNY: ["China", "Zimbabwe"], COP: ["Colombia"], CRC: ["Costa Rica"],
  CUC: ["Cuba"], CUP: ["Cuba"], CVE: ["Cabo Verde"], CZK: ["Czechia"], DJF: ["Djibouti"],
  DKK: ["Denmark", "Faroe Islands", "Greenland"], DOP: ["Dominican Republic"],
  DZD: ["Algeria", "Western Sahara"], EGP: ["Egypt", "Palestine"], ERN: ["Eritrea"],
  ETB: ["Ethiopia"],
  EUR: ["Andorra", "Austria", "Belgium", "Bulgaria", "Croatia", "Cyprus", "Estonia", "Finland", "France",
    "French Guiana", "French Southern and Antarctic Lands", "Germany", "Greece", "Guadeloupe", "Ireland",
    "Italy", "Kosovo", "Latvia", "Lithuania", "Luxembourg", "Malta", "Martinique", "Mayotte", "Monaco",
    "Montenegro", "Netherlands", "Portugal", "Réunion", "Saint Barthélemy", "Saint Martin",
    "Saint Pierre and Miquelon", "San Marino", "Slovakia", "Slovenia", "Spain", "Vatican City",
    "Åland Islands"],
  FJD: ["Fiji"], FKP: ["Falkland Islands"], FOK: ["Faroe Islands"],
  GBP: ["Guernsey", "Isle of Man", "Jersey", "Saint Helena", "United Kingdom", "Zimbabwe"],
  GEL: ["Georgia"], GGP: ["Guernsey"], GHS: ["Ghana"], GIP: ["Gibraltar"], GMD: ["The Gambia"],
  GNF: ["Guinea"], GTQ: ["Guatemala"], GYD: ["Guyana"], HKD: ["Hong Kong"], HNL: ["Honduras"],
  HRK: ["Croatia"], HTG: ["Haiti"], HUF: ["Hungary"], IDR: ["Indonesia"], ILS: ["Israel", "Palestine"],
  IMP: ["Isle of Man"], INR: ["Bhutan", "India", "Zimbabwe"], IQD: ["Iraq"], IRR: ["Iran"],
  ISK: ["Iceland"], JEP: ["Jersey"], JMD: ["Jamaica"], JOD: ["Jordan", "Palestine"],
  JPY: ["Japan", "Zimbabwe"], KES: ["Kenya"], KGS: ["Kyrgyzstan"], KHR: ["Cambodia"],
  KID: ["Kiribati"], KMF: ["Comoros"], KPW: ["North Korea"], KRW: ["South Korea"],
  KWD: ["Kuwait"], KYD: ["Cayman Islands"], KZT: ["Kazakhstan"], LAK: ["Laos"], LBP: ["Lebanon"],
  LKR: ["Sri Lanka"], LRD: ["Liberia"], LSL: ["Lesotho"], LYD: ["Libya"], MAD: ["Morocco", "Western Sahara"],
  MDL: ["Moldova"], MGA: ["Madagascar"], MKD: ["North Macedonia"], MMK: ["Myanmar"],
  MNT: ["Mongolia"], MOP: ["Macau"], MRU: ["Mauritania", "Western Sahara"], MUR: ["Mauritius"],
  MVR: ["Maldives"], MWK: ["Malawi"], MXN: ["Mexico"], MYR: ["Malaysia"], MZN: ["Mozambique"],
  NAD: ["Namibia"], NGN: ["Nigeria"], NIO: ["Nicaragua"], NOK: ["Norway", "Svalbard and Jan Mayen"],
  NPR: ["Nepal"], NZD: ["Cook Islands", "New Zealand", "Niue", "Tokelau"], OMR: ["Oman"],
  PAB: ["Panama"], PEN: ["Peru"], PGK: ["Papua New Guinea"], PHP: ["Philippines"], PKR: ["Pakistan"],
  PLN: ["Poland"], PYG: ["Paraguay"], QAR: ["Qatar"], RON: ["Romania"], RSD: ["Serbia"],
  RUB: ["Russia"], RWF: ["Rwanda"], SAR: ["Saudi Arabia"], SBD: ["Solomon Islands"],
  SCR: ["Seychelles"], SDG: ["Sudan"], SEK: ["Sweden"], SGD: ["Brunei", "Singapore"],
  SHP: ["Saint Helena", "South Georgia"], SLE: ["Sierra Leone"], SLL: ["Sierra Leone"],
  SOS: ["Somalia"], SRD: ["Suriname"], SSP: ["South Sudan"], STN: ["São Tomé and Príncipe"],
  SVC: ["El Salvador"], SYP: ["Syria"], SZL: ["Eswatini"], THB: ["Thailand"], TJS: ["Tajikistan"],
  TMT: ["Turkmenistan"], TND: ["Tunisia"], TOP: ["Tonga"], TRY: ["Türkiye"], TTD: ["Trinidad and Tobago"],
  TVD: ["Tuvalu"], TWD: ["Taiwan"], TZS: ["Tanzania"], UAH: ["Ukraine"], UGX: ["Uganda"],
  USD: ["American Samoa", "Bahamas", "British Virgin Islands", "Cambodia", "Ecuador", "El Salvador",
    "Guam", "Marshall Islands", "Micronesia", "Palau", "Panama", "Puerto Rico", "Timor-Leste",
    "Turks and Caicos Islands", "United States", "United States Virgin Islands", "Zimbabwe"],
  UYU: ["Uruguay"], UZS: ["Uzbekistan"], VES: ["Venezuela"], VND: ["Vietnam"], VUV: ["Vanuatu"],
  WST: ["Samoa"], XAF: ["Cameroon", "Central African Republic", "Chad", "Republic of the Congo",
    "Equatorial Guinea", "Gabon"],
  XCD: ["Anguilla", "Antigua and Barbuda", "Dominica", "Grenada", "Montserrat", "Saint Kitts and Nevis",
    "Saint Lucia", "Saint Vincent and the Grenadines"],
  XCG: ["Curaçao", "Sint Maarten"], XDR: ["International Monetary Fund"], XOF: ["Benin", "Burkina Faso",
    "Guinea-Bissau", "Ivory Coast", "Mali", "Niger", "Senegal", "Togo"],
  XPF: ["French Polynesia", "New Caledonia", "Wallis and Futuna"], XSU: ["ALBA countries"],
  YER: ["Yemen"], ZAR: ["Eswatini", "Lesotho", "Namibia", "South Africa", "Zimbabwe"],
  ZMW: ["Zambia"], ZWG: ["Zimbabwe"], ZWL: ["Zimbabwe"],
};
let dashboardDetails = structuredClone(defaultDashboardDetails);
let liveRates = {};
let rateStatus = "Loading exchange rates…";

// ---- P0 helpers: period, currency conversion, derived totals, demo/reset ----
const periodKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
const periodLabel = (key) => {
  const match = /^([0-9]{4})-([0-9]{2})$/.exec(key || "");
  if (!match) return key || "";
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" })
    .format(new Date(Number(match[1]), Number(match[2]) - 1, 1));
};
const todayIsoDate = () => today.toISOString().slice(0, 10);
const transactionPeriodKey = (tx) => (tx.date ? String(tx.date).slice(0, 7) : periodKey(today));
// Display amount -> USD store amount. Rate is "currency units per 1 USD".
const toStoreAmount = (displayAmount, currency = dashboardDetails.currency) => {
  const rate = currency === dashboardDetails.currency ? getCurrencyRate(currency) : (currency === "USD" ? 1 : (liveRates[currency] || (dashboardDetails.rates.find((r) => r.currency === currency) || {}).value || null));
  if (rate === null || rate <= 0) return round6(displayAmount); // no rate: assume USD store
  return round6(displayAmount / rate);
};
const fromStoreAmount = (storeAmount) => {
  const rate = getCurrencyRate(dashboardDetails.currency);
  if (rate === null || rate <= 0) return round2(storeAmount);
  return round2(storeAmount * rate);
};
// FIX (12 Dec 2026, live-check failure 4): a display amount must round-trip
// exactly. Plain toStoreAmount() divides by the rate at entry time, but the
// live rate can move a fraction before the value is displayed again, so
// ₹500 came back as ₹499.90 (store $5.40023759 x 92.57). Snap the stored
// value so that displaying it at the CURRENT rate gives back exactly the
// amount the user typed. Falls back to plain conversion when no rate exists.
const toStoreAmountExact = (displayAmount, currency = dashboardDetails.currency) => {
  const store = toStoreAmount(displayAmount, currency);
  const rate = currency === "USD" ? 1 : getCurrencyRate(currency);
  if (!rate || rate <= 0) return store;
  const displayed = round2(store * rate);
  if (displayed === round2(displayAmount)) return store;
  return round6(store + (round2(displayAmount) - displayed) / rate);
};
const EXPENSE_CATEGORIES = ["Food", "Groceries", "Transport", "Shopping", "Travel", "Subscription", "Bills", "Entertainment", "Health", "Other"];
function deriveBudgetSpent() {
  const key = periodKey(today);
  return round6(dashboardDetails.transactions
    .filter((tx) => tx.amount < 0 && transactionPeriodKey(tx) === key)
    .reduce((sum, tx) => sum + Math.abs(tx.amount), 0));
}
function deriveSpendingMonths() {
  // One entry per month for the last 6 months, oldest first, from transactions.
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth() - 5 + i, 1);
    const key = periodKey(d);
    const amount = round6(dashboardDetails.transactions
      .filter((tx) => tx.amount < 0 && transactionPeriodKey(tx) === key)
      .reduce((sum, tx) => sum + Math.abs(tx.amount), 0));
    return { label: monthShort.format(d).toUpperCase(), amount };
  });
}
function deriveTrends() {
  // Top 2 categories by expense in the last 6 months; each series is the
  // monthly expense for that category, oldest month first.
  const keys = Array.from({ length: 6 }, (_, i) => periodKey(new Date(today.getFullYear(), today.getMonth() - 5 + i, 1)));
  const totals = {};
  dashboardDetails.transactions.forEach((tx) => {
    if (tx.amount < 0 && keys.includes(transactionPeriodKey(tx))) {
      totals[tx.category] = (totals[tx.category] || 0) + Math.abs(tx.amount);
    }
  });
  const categories = Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c]) => c);
  while (categories.length < 2) categories.push(categories.length ? "Other" : "Travel");
  const series = categories.map((cat) => keys.map((key) => round6(dashboardDetails.transactions
    .filter((tx) => tx.amount < 0 && tx.category === cat && transactionPeriodKey(tx) === key)
    .reduce((sum, tx) => sum + Math.abs(tx.amount), 0))));
  return { categories: categories.slice(0, 2), series: series.slice(0, 2) };
}
// FIX (12 Dec 2026, live-check failure 1): the old badge was a plain,
// unstyled <p> after the top bar — no .demo-badge rule exists in styles.css,
// so in a live check it was never recognised as a badge at all. It is now a
// styled amber pill INSIDE the header title-block, with a bold DEMO prefix,
// and the demo-persona switcher is synced to the same state.
function syncDemoPersonaState() {
  try {
    const box = document.querySelector(".pocket-persona");
    if (!box) return;
    const label = box.querySelector("p");
    const buttons = box.querySelectorAll(".pocket-persona-btn");
    if (dashboardDetails.isDemo) {
      if (label) label.textContent = "Demo persona";
      let active = null;
      try { active = localStorage.getItem("pocketPersona"); } catch (e) {}
      buttons.forEach((btn) => {
        const on = active ? btn.dataset.persona === active : btn.dataset.persona === "alex";
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        btn.style.background = on ? "#e0e7ff" : "#fff";
      });
    } else {
      if (label) label.textContent = "Demo persona \u2014 you are using your own data";
      buttons.forEach((btn) => {
        btn.setAttribute("aria-pressed", "false");
        btn.style.background = "#fff";
      });
    }
  } catch (e) { /* badge/persona sync must never break the dashboard */ }
}
function renderDemoBadge() {
  const badge = document.querySelector("#demo-badge");
  if (!dashboardDetails.isDemo) {
    if (badge) badge.remove();
    syncDemoPersonaState();
    return;
  }
  let el = badge;
  if (!el) {
    el = document.createElement("p");
    el.id = "demo-badge";
    el.className = "demo-badge";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    // Inline styling on purpose: styles.css has no .demo-badge rule, and
    // this file is the only thing being replaced in this fix.
    el.style.cssText = "display:inline-flex;align-items:center;gap:6px;margin:8px 0 0;padding:4px 12px;border:1px solid #f59e0b;border-radius:999px;background:#fef3c7;color:#92400e;font-size:12px;font-weight:700;line-height:1.4;";
    el.textContent = "\u25CF DEMO \u2014 Demo data \u00B7 Reset to start fresh";
    // In the header, under the title/subtitle, so it cannot be missed.
    const titleBlock = document.querySelector(".title-block");
    if (titleBlock) titleBlock.append(el);
    else { const topbar = document.querySelector(".topbar"); if (topbar) topbar.after(el); else document.body.prepend(el); }
  }
  syncDemoPersonaState();
}
function resetPocketData(empty = true) {
  // FIX (12 Dec 2026, live-check failure 2): the old reset wrote a fresh
  // state with budgetLimit 500 — but 500 is the USD-store default, so in INR
  // it displayed as a stray ₹46,286.97 budget on an otherwise empty
  // dashboard. It also left the P1-3 pocket.field.* mirrors (and the persona
  // flag) behind, so a stale budget could come back. Reset-to-empty now
  // means budgetLimit 0, and EVERY Pocket key is cleared before the fresh
  // state is saved (via persistDashboardDetails, so the mirrors sync too).
  // empty=true: start with no transactions/balance/budget (isDemo=false).
  // empty=false: reload with the built-in demo data (isDemo=true, $500 budget).
  const POCKET_KEY_PREFIXES = ["fintech-dashboard-", "pocket.", "pocket"];
  const POCKET_KEYS = [
    "fintech-dashboard-details", "fintech-dashboard-budget",
    "fintech-dashboard-accounts", profilePhotoKey,
    "fintech-dashboard-welcome-complete",
    "pocketOnboardingV2", "pocketOnboardingChoice", "pocketPersona",
    "pocketWelcomeBannerDismissed", "pocketLastTransferDestination",
    "pocketInrRateHistory",
  ];
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && POCKET_KEY_PREFIXES.some((p) => k === p || k.startsWith(p))) keys.push(k);
    }
    keys.forEach((k) => { try { localStorage.removeItem(k); } catch (e) {} });
  } catch (e) { /* fall through to the explicit list below */ }
  POCKET_KEYS.forEach((key) => {
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
  });
  if (empty) {
    const fresh = structuredClone(defaultDashboardDetails);
    fresh.isDemo = false;
    fresh.transactions = [];
    fresh.balance = 0;
    fresh.savings = 0;
    fresh.budgetSpent = 0;
    fresh.budgetLimit = 0; // empty dashboard: ₹0.00 of ₹0.00, never ₹46,286.97
    fresh.spendingMonths = deriveSpendingMonthsFor(fresh, []);
    fresh.trendCategories = ["Travel", "Eating out"];
    fresh.trendSeries = [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]];
    fresh.savingsPeriod = periodLabel(periodKey(today));
    dashboardDetails = fresh;
    balance = 0;
    budgetLimit = 0;
    persistDashboardDetails(); // also refreshes pocket.field.* mirrors + budget key
  }
  window.location.reload();
}
// Helper for reset: monthly spending for an explicit (empty) transaction list.
function deriveSpendingMonthsFor(details, transactions) {
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth() - 5 + i, 1);
    const key = periodKey(d);
    const amount = round6((transactions || []).filter((tx) => tx.amount < 0 && transactionPeriodKey(tx) === key)
      .reduce((sum, tx) => sum + Math.abs(tx.amount), 0));
    return { label: monthShort.format(d).toUpperCase(), amount };
  });
}
// Exposed for the Reset button in index.html and for manual testing.
window.PocketReset = resetPocketData;
window.PocketAddExpense = () => showAddExpenseDialog();

function getSupportedCurrencies() {
  const currencies = new Set(["USD"]);
  const liveCodes = Object.keys(liveRates);
  if (liveCodes.length) {
    // Once live rates load, only offer currencies that can actually be converted.
    liveCodes.forEach((currency) => currencies.add(currency));
  } else if (typeof Intl.supportedValuesOf === "function") {
    Intl.supportedValuesOf("currency").forEach((currency) => currencies.add(currency));
  }
  dashboardDetails.rates.forEach((rate) => currencies.add(rate.currency));
  currencies.add(dashboardDetails.currency);
  return ["USD", ...[...currencies].filter((currency) => currency !== "USD").sort()];
}

function showStorageMessage(message) {
  if (!dataNotice) {
    // index.html has no notice element, so create one on demand (styled by .data-notice).
    dataNotice = document.createElement("section");
    dataNotice.className = "data-notice";
    const badge = document.createElement("strong");
    badge.textContent = "Storage";
    dataNotice.append(badge);
    const topbar = document.querySelector(".topbar");
    if (topbar) topbar.after(dataNotice);
    else document.body.prepend(dataNotice);
  }
  let status = dataNotice.querySelector(".storage-status");
  if (!status) {
    status = document.createElement("p");
    status.className = "storage-status";
    status.setAttribute("role", "status");
    dataNotice.append(status);
  }
  status.textContent = message;
}

function readLocalValue(key, fallback, validate = () => true) {
  try {
    const value = localStorage.getItem(key);
    if (value === null) return fallback;
    const parsed = JSON.parse(value);
    if (!validate(parsed)) throw new TypeError(`Invalid saved value for ${key}.`);
    return parsed;
  } catch (error) {
    console.error(`Could not read ${key} from this browser.`, error);
    showStorageMessage("Some preferences could not be loaded from this browser.");
    return fallback;
  }
}

function saveLocalValue(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error(`Could not save ${key} in this browser.`, error);
    showStorageMessage("Your latest change works for this visit but could not be saved in this browser.");
    return false;
  }
}

const legacyBudgetLimit = readLocalValue("fintech-dashboard-budget", null, (value) => (
  Number.isFinite(value) && value > 0
));
savedAccounts = readLocalValue("fintech-dashboard-accounts", [], (value) => (
  Array.isArray(value) && value.every((account) => (
    account && typeof account.name === "string" && Number.isFinite(account.balance)
  ))
));
const loadedDetails = readLocalValue(
  "fintech-dashboard-details",
  null,
  (value) => value && typeof value === "object"
    && (value.version === undefined || Number.isInteger(value.version))
    && typeof value.greeting === "string"
    && typeof value.name === "string"
    && typeof value.subtitle === "string"
    && typeof value.period === "string"
    && /^[A-Z]{3}$/.test(value.currency)
    && Number.isFinite(value.balance)
    && Number.isFinite(value.savings)
    && typeof value.savingsPeriod === "string"
    && Number.isFinite(value.budgetSpent)
    && Number.isFinite(value.budgetLimit)
    && (value.isDemo === undefined || typeof value.isDemo === "boolean")
    && Array.isArray(value.spendingMonths)
    && value.spendingMonths.length === 6
    && value.spendingMonths.every((item) => item && typeof item.label === "string" && Number.isFinite(item.amount))
    && Array.isArray(value.rates)
    && value.rates.length >= 3
    && value.rates.every((item) => item && typeof item.currency === "string" && Number.isFinite(item.value) && item.value > 0 && Number.isFinite(item.change))
    && (value.manualRates === undefined || typeof value.manualRates === "boolean")
    && Array.isArray(value.transactions)
    && value.transactions.every((item) => item && typeof item.name === "string" && typeof item.category === "string" && Number.isFinite(item.amount) && typeof item.time === "string" && (item.date === undefined || typeof item.date === "string"))
    && Array.isArray(value.trendCategories)
    && value.trendCategories.length === 2
    && value.trendCategories.every((item) => typeof item === "string")
    && Array.isArray(value.trendSeries)
    && value.trendSeries.length === 2
    && value.trendSeries.every((series) => Array.isArray(series) && series.length === 6 && series.every(Number.isFinite))
);
if (loadedDetails) {
  dashboardDetails = loadedDetails;
} else if (legacyBudgetLimit !== null) {
  // Older versions saved the budget under its own key; keep it on upgrade.
  dashboardDetails.budgetLimit = legacyBudgetLimit;
}
// P0-4: period can never freeze. Whatever was saved ("May 2026" or an old
// YYYY-MM), it is re-derived from today on every load.
dashboardDetails.period = periodKey(today);
if (typeof dashboardDetails.isDemo !== "boolean") dashboardDetails.isDemo = !loadedDetails;
dashboardDetails.transactions.forEach((tx) => { if (!tx.date) tx.date = todayIsoDate(); });
// P0-3: stored budgetSpent / spendingMonths / trendSeries are legacy fallbacks
// only; the rendered values are always derived from transactions.
dashboardDetails.budgetSpent = deriveBudgetSpent();
balance = round6(dashboardDetails.balance);
budgetLimit = dashboardDetails.budgetLimit;
// FIX (12 Dec 2026, live-check failure 4): normalise stored amounts that
// were saved by older rounding (e.g. a budget stored as $5.40 by the old
// 2-decimal store, or float noise like 499.8999938964844). Round every stored
// amount through the current round6 store model and re-save if anything
// changed. Real user transactions are NEVER deleted or re-valued here —
// only their numeric precision is normalised. The one exception is the
// Alex demo set: when isDemo is true and the persona is Alex, the data is
// by definition demo data, so a polluted demo set (e.g. a leftover test
// Swiggy row of -₹249.95) is restored to the canonical demo transactions.
(function normaliseStoredAmounts() {
  try {
    let changed = false;
    const norm = (v) => { const r = round6(v); if (r !== v) changed = true; return r; };
    dashboardDetails.balance = norm(dashboardDetails.balance);
    dashboardDetails.savings = norm(dashboardDetails.savings);
    dashboardDetails.budgetLimit = norm(dashboardDetails.budgetLimit);
    dashboardDetails.budgetSpent = norm(dashboardDetails.budgetSpent);
    (dashboardDetails.spendingMonths || []).forEach((m) => { m.amount = norm(m.amount); });
    (dashboardDetails.trendSeries || []).forEach((series) => {
      for (let i = 0; i < series.length; i++) series[i] = norm(series[i]);
    });
    (dashboardDetails.transactions || []).forEach((tx) => { tx.amount = norm(tx.amount); });
    const CANONICAL_DEMO = [
      { name: "Spotify Premium", category: "Subscription", amount: -9.99, time: "2:56 PM" },
      { name: "Nike", category: "Shopping", amount: -128, time: "1:14 PM" },
      { name: "United Airlines", category: "Travel", amount: -412.8, time: "10:32 AM" },
    ];
    const isCanonicalDemo = (dashboardDetails.transactions || []).length === CANONICAL_DEMO.length
      && CANONICAL_DEMO.every((d, i) => {
        const tx = dashboardDetails.transactions[i];
        return tx && tx.name === d.name && tx.category === d.category && tx.amount === d.amount;
      });
    if (dashboardDetails.isDemo === true && dashboardDetails.name === "Alex" && !isCanonicalDemo) {
      dashboardDetails.transactions = CANONICAL_DEMO.map((d) => ({ ...d, date: todayIsoDate() }));
      dashboardDetails.budgetSpent = deriveBudgetSpent();
      changed = true;
    }
    if (changed) {
      // Also overwrite the legacy single-key budget, which could otherwise
      // resurrect a stale value on a future load.
      saveLocalValue("fintech-dashboard-details", dashboardDetails);
      saveLocalValue("fintech-dashboard-budget", dashboardDetails.budgetLimit);
    }
  } catch (e) { console.warn("Pocket load normalisation:", e); }
})();

const dialog = document.createElement("dialog");
dialog.className = "action-dialog";
dialog.setAttribute("aria-labelledby", "dialog-title");
dialog.innerHTML = `
  <div class="dialog-header">
    <h2 id="dialog-title"></h2>
    <button class="dialog-close" type="button" aria-label="Close dialog">&times;</button>
  </div>
  <div class="dialog-content"></div>
`;
document.body.append(dialog);

const dialogTitle = dialog.querySelector("#dialog-title");
const dialogContent = dialog.querySelector(".dialog-content");
const profilePhotoKey = "fintech-dashboard-profile-photo";

// Downscale to a small JPEG so the photo fits comfortably in localStorage.
function resizeImageToDataUrl(file, maxSize = 256) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.addEventListener("load", () => {
      try {
        if (!image.naturalWidth || !image.naturalHeight) throw new Error("Image has no size.");
        const scale = Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        context.fillStyle = "#fff"; // JPEG has no transparency
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      } catch (error) {
        reject(error);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    });
    image.addEventListener("error", () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Image could not be decoded."));
    });
    image.src = objectUrl;
  });
}

function updateProfilePhotos(photoData) {
  document.querySelectorAll(".profile-photo-image").forEach((image) => {
    image.src = photoData;
    image.alt = image.closest(".profile-ring")
      ? `${dashboardDetails.name}'s profile photo`
      : "";
    image.hidden = false;
    image.parentElement.classList.add("has-profile-photo");
  });
}

try {
  const savedPhoto = localStorage.getItem(profilePhotoKey);
  if (savedPhoto) updateProfilePhotos(savedPhoto);
} catch (error) {
  console.error("Could not load the saved profile photo.", error);
}

function getCurrencyRate(currency) {
  if (currency === "USD") return 1;
  const rate = dashboardDetails.rates.find((item) => item.currency === currency);
  if (dashboardDetails.manualRates && rate && rate.value > 0) return rate.value;
  if (Number.isFinite(liveRates[currency]) && liveRates[currency] > 0) return liveRates[currency];
  return rate && rate.value > 0 ? rate.value : null;
}

function formatDashboardCurrency(value) {
  const rate = getCurrencyRate(dashboardDetails.currency);
  return rate === null ? `Rate unavailable (${dashboardDetails.currency})` : formatCurrency(value * rate);
}

function populateCurrencySelect(select, selectedCurrency) {
  const currencies = getSupportedCurrencies();
  const currencyNames = typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["en"], { type: "currency" })
    : null;
  select.replaceChildren();
  currencies.forEach((currency) => {
    const option = document.createElement("option");
    option.value = currency;
    const name = currencyNames ? currencyNames.of(currency) : null;
    const countries = currencyCountries[currency] || [];
    const extra = countries.length > 2 ? ` +${countries.length - 2} more` : "";
    const countryLabel = countries.length ? `${countries.slice(0, 2).join(", ")}${extra}` : "Country/region not listed";
    option.textContent = `${currency}${name && name !== currency ? ` — ${name}` : ""} · ${countryLabel}`;
    option.title = countries.length ? countries.join(", ") : "Country/region not listed";
    select.append(option);
  });
  select.value = currencies.includes(selectedCurrency) ? selectedCurrency : "INR";
}

function updateCurrencyConverter() {
  const amountInput = document.querySelector("#converter-amount");
  const fromSelect = document.querySelector("#converter-from");
  const toSelect = document.querySelector("#converter-to");
  const result = document.querySelector(".converter-result");
  if (!amountInput || !fromSelect || !toSelect || !result) return;

  const amount = Number(amountInput.value);
  const fromRate = getCurrencyRate(fromSelect.value);
  const toRate = getCurrencyRate(toSelect.value);
  if (amountInput.value.trim() === "" || !Number.isFinite(amount) || amount < 0) {
    result.textContent = "Enter a valid amount.";
    return;
  }
  if (fromRate === null || toRate === null) {
    result.textContent = `Rate unavailable for ${fromRate === null ? fromSelect.value : toSelect.value}.`;
    return;
  }
  const converted = (amount / fromRate) * toRate;
  result.textContent = `${formatCurrency(amount, fromSelect.value)} = ${formatCurrency(converted, toSelect.value)}`;
}

function formatCurrency(value, currency = dashboardDetails.currency) {
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
  }).format(value);
}

async function loadExchangeRates() {
  try {
    const response = await fetch("https://open.er-api.com/v6/latest/USD", {
      signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(8000) : undefined,
    });
    if (!response.ok) throw new Error(`Exchange-rate service returned ${response.status}.`);
    const data = await response.json();
    if (data.result !== "success" || !data.rates || typeof data.rates !== "object") {
      throw new TypeError("The exchange-rate service returned an invalid response.");
    }

    liveRates = Object.fromEntries(
      Object.entries(data.rates).filter(([currency, value]) => (
        /^[A-Z]{3}$/.test(currency) && Number.isFinite(value) && value > 0
      )),
    );
    if (!dashboardDetails.manualRates) {
      dashboardDetails.rates = dashboardDetails.rates.map((rate) => ({
        ...rate,
        value: liveRates[rate.currency] || rate.value,
      }));
    }
    const updated = new Date(data.time_last_update_utc);
    const updatedAt = Number.isNaN(updated.getTime())
      ? "latest available"
      : `${new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(updated)} UTC`;
    rateStatus = `Updated ${updatedAt} · open.er-api.com`;
  } catch (error) {
    console.error("Could not load live exchange rates.", error);
    rateStatus = "Live rates unavailable; using configured rates where available.";
  }
  renderDashboardDetails();
}

function getDashboardCurrencySelect() {
  return document.querySelector("#dashboard-currency");
}

function persistDashboardDetails() {
  saveLocalValue("fintech-dashboard-details", dashboardDetails);
  saveLocalValue("fintech-dashboard-budget", dashboardDetails.budgetLimit);
}

function brandClassFor(name) {
  const key = name.toLowerCase();
  if (key.includes("spotify")) return "brand-spotify";
  if (key.includes("nike")) return "brand-nike";
  return "brand-airlines";
}

function renderTransactions() {
  transactionList.replaceChildren();
  dashboardDetails.transactions.forEach((transaction, index) => {
    const item = document.createElement("li");
    item.dataset.amount = String(Math.abs(transaction.amount));
    item.dataset.created = String(dashboardDetails.transactions.length - index);

    const brand = document.createElement("div");
    brand.className = `brand ${brandClassFor(transaction.name)}`;
    brand.textContent = transaction.name.trim().charAt(0).toUpperCase() || "?";

    const meta = document.createElement("div");
    meta.className = "meta";
    const title = document.createElement("strong");
    title.textContent = transaction.name;
    const category = document.createElement("span");
    category.textContent = transaction.category;
    meta.append(title, category);

    const amount = document.createElement("div");
    amount.className = transaction.amount < 0 ? "amount negative" : "amount";
    amount.textContent = `${transaction.amount < 0 ? "-" : "+"}${formatDashboardCurrency(Math.abs(transaction.amount))}`;

    const time = document.createElement("div");
    time.className = "time-stamp";
    time.textContent = transaction.time;
    item.append(brand, meta, amount, time);
    transactionList.append(item);
  });
  sortTransactions();
  applySearch();
}

function makeTrendPath(values) {
  const width = 320;
  const height = 130;
  const max = Math.max(1, ...values);
  return values.map((value, index) => {
    const x = (index / (values.length - 1)) * width;
    const y = height - (value / max) * (height - 12) - 6;
    return `${index === 0 ? "M" : "L"}${x},${y}`;
  }).join(" ");
}

function renderDashboardDetails() {
  const title = document.querySelector(".title-block h1");
  title.firstChild.textContent = `${dashboardDetails.greeting}, `;
  title.querySelector("span").textContent = dashboardDetails.name;
  document.querySelector(".profile-button").setAttribute("aria-label", `${dashboardDetails.name}'s profile`);
  document.querySelectorAll(".sidebar .profile-ring > .profile-photo-image").forEach((image) => {
    image.alt = `${dashboardDetails.name}'s profile photo`;
  });
  document.querySelector(".title-block p").textContent = dashboardDetails.subtitle;

  renderDemoBadge();
  document.querySelector(".date").textContent = `Period · ${periodLabel(dashboardDetails.period)}`;
  document.querySelector(".balance-label").textContent = `Total balance · ${dashboardDetails.currency}`;
  document.querySelector(".small-label").textContent = `Balance · ${dashboardDetails.currency}`;
  document.querySelector(".mini-copy strong").textContent = formatDashboardCurrency(dashboardDetails.savings);
  document.querySelector(".mini-meta").textContent = dashboardDetails.savingsPeriod;

  const budgetLabel = document.querySelector(".goal-row > span");
  budgetLabel.textContent = `Budget · ${periodLabel(dashboardDetails.period)}`;
  updateBalance();
  updateBudgetSummary();

  document.querySelector(".spending-card .card-header > span").textContent =
    `Monthly spending · ${dashboardDetails.currency}`;
  const derivedMonths = deriveSpendingMonths();
  const bars = document.querySelectorAll(".chart-line .bar");
  const maxSpending = Math.max(1, ...derivedMonths.map((month) => month.amount));
  derivedMonths.forEach((month, index) => {
    bars[index].style.height = `${Math.max(4, (month.amount / maxSpending) * 100)}%`;
    bars[index].title = `${month.label}: ${formatDashboardCurrency(month.amount)}`;
    bars[index].setAttribute("role", "img");
    bars[index].setAttribute("aria-label", `${month.label}: ${formatDashboardCurrency(month.amount)}`);
  });
  document.querySelectorAll(".chart-scale span").forEach((label, index) => {
    label.textContent = derivedMonths[index].label;
  });

  document.querySelectorAll(".rate-row").forEach((row, index) => {
    const rate = dashboardDetails.rates[index];
    if (!rate) return;
    row.querySelector(".currency").textContent = rate.currency;
    const selectedRate = getCurrencyRate(dashboardDetails.currency);
    const currentRate = getCurrencyRate(rate.currency);
    const displayedRate = selectedRate === null || currentRate === null ? null : currentRate / selectedRate;
    row.querySelector(".value").textContent = displayedRate === null
      ? "—"
      : new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(displayedRate);
    const trend = row.querySelector(".trend");
    const usesCustomRate = dashboardDetails.manualRates
      && dashboardDetails.rates.some((item) => item.currency === rate.currency);
    trend.textContent = displayedRate === null
      ? "Unavailable"
      : usesCustomRate
        ? "Custom"
        : liveRates[rate.currency] > 0
          ? "Feed"
          : "Saved";
    trend.classList.remove("up", "down");
  });
  document.querySelector(".vs-usd").textContent = `vs ${dashboardDetails.currency}`;
  const customRateCurrencies = dashboardDetails.manualRates
    ? dashboardDetails.rates.map((rate) => rate.currency).join(", ")
    : "";
  document.querySelector(".converter-heading span").textContent = customRateCurrencies
    ? `Custom: ${customRateCurrencies} · ${rateStatus}`
    : rateStatus;
  const currencySelector = getDashboardCurrencySelect();
  if (currencySelector) populateCurrencySelect(currencySelector, dashboardDetails.currency);
  const editorCurrencySelector = document.querySelector('.details-editor [name="currency"]');
  if (editorCurrencySelector) populateCurrencySelect(editorCurrencySelector, dashboardDetails.currency);
  const converterFrom = document.querySelector("#converter-from");
  const converterTo = document.querySelector("#converter-to");
  if (converterFrom && converterTo) {
    populateCurrencySelect(converterFrom, converterFrom.value || "USD");
    populateCurrencySelect(converterTo, converterTo.value || (dashboardDetails.currency === "USD" ? "EUR" : dashboardDetails.currency));
    updateCurrencyConverter();
  }

  const derivedTrends = deriveTrends();
  document.querySelectorAll(".trend-legend .legend-tag").forEach((tag, index) => {
    tag.textContent = derivedTrends.categories[index];
  });
  document.querySelectorAll(".trend-chart path").forEach((path, index) => {
    path.setAttribute("d", makeTrendPath(derivedTrends.series[index]));
  });
  document.querySelectorAll(".section-context, .trend-panel .card-description").forEach((context) => {
    context.textContent = `${periodLabel(dashboardDetails.period)} · ${dashboardDetails.currency}`;
  });
  renderTransactions();
}

function updateBalance() {
  dashboardDetails.balance = balance;
  const formattedBalance = formatDashboardCurrency(balance);
  balanceValue.textContent = formattedBalance;
  cardAmount.textContent = formattedBalance;
  balanceValue.classList.toggle("balance-hidden", balancesHidden);
  cardAmount.classList.toggle("balance-hidden", balancesHidden);
}

function updateBudgetSummary() {
  dashboardDetails.budgetSpent = deriveBudgetSpent();
  document.querySelector(".budget-summary").textContent =
    `${formatDashboardCurrency(dashboardDetails.budgetSpent)} of ${formatDashboardCurrency(dashboardDetails.budgetLimit)} budget`;
}

renderDashboardDetails();
updateBudgetSummary();

// Accessible names for controls that only have an icon or an ambiguous label.
searchInput.setAttribute("aria-label", "Search transactions");
searchInput.placeholder = "Search transactions";
const trendSvg = document.querySelector(".trend-chart svg");
if (trendSvg) trendSvg.setAttribute("role", "img");

getDashboardCurrencySelect().addEventListener("change", (event) => {
  dashboardDetails.currency = event.currentTarget.value;
  document.querySelector("#converter-to").value = dashboardDetails.currency;
  renderDashboardDetails();
  persistDashboardDetails();
});

document.querySelector("#converter-amount").addEventListener("input", updateCurrencyConverter);
document.querySelector("#converter-from").addEventListener("change", updateCurrencyConverter);
document.querySelector("#converter-to").addEventListener("change", updateCurrencyConverter);
document.querySelector(".converter-swap").addEventListener("click", () => {
  const from = document.querySelector("#converter-from");
  const to = document.querySelector("#converter-to");
  [from.value, to.value] = [to.value, from.value];
  updateCurrencyConverter();
});

function showWelcomeDialog() {
  const content = document.createElement("div");
  content.className = "welcome-content";

  const intro = document.createElement("p");
  intro.textContent = "A simple place to understand your balances, spending, and budgets.";

  const privacy = document.createElement("p");
  privacy.className = "trust-copy";
  privacy.textContent = "Your Pocket data follows your account when you sign in, and a phone number is required for your account. As a guest, your data stays on this device and no phone number is needed. Never enter your bank credentials on this page.";

  const actions = document.createElement("div");
  actions.className = "welcome-actions";
  actions.append(
    makeButton("Connect an account", "connect-account"),
    makeButton("Explore dashboard", "explore-dashboard"),
  );
  content.append(intro, privacy, actions);
  openDialog("Welcome to your finance dashboard", content);
  // Closing with X or Esc counts as "seen" too, so the welcome doesn't return on every load.
  dialog.addEventListener("close", () => saveLocalValue("fintech-dashboard-welcome-complete", true), { once: true });
}

function showConnectInfo() {
  const content = document.createElement("div");
  const message = document.createElement("p");
  message.textContent = "Live bank connections are not available on this page. Do not enter bank credentials here. You can add an account manually or continue to the dashboard.";
  content.append(
    message,
    makeButton("Add an account", "add-account"),
    makeButton("Explore dashboard", "explore-dashboard"),
  );
  openDialog("Connect an account", content);
}

function showBudgetDialog() {
  const form = document.createElement("form");
  form.className = "amount-form";
  const description = document.createElement("p");
  description.textContent = "Set a monthly budget. It is saved only in this browser and does not affect a real account.";
  const label = document.createElement("label");
  label.htmlFor = "monthly-budget";
  label.textContent = `Monthly budget (${dashboardDetails.currency})`;
  const input = document.createElement("input");
  input.id = "monthly-budget";
  input.name = "budget";
  input.type = "number";
  input.min = "0.01";
  input.step = "0.01";
  input.required = true;
  input.value = String(fromStoreAmount(budgetLimit));
  const error = document.createElement("p");
  error.className = "dialog-error";
  error.setAttribute("aria-live", "polite");
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "dialog-action";
  submit.textContent = "Save budget";
  form.append(description, label, input, error, submit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = Number(input.value);
    if (!Number.isFinite(value) || value <= 0) {
      error.textContent = "Enter a budget greater than zero.";
      return;
    }
    budgetLimit = toStoreAmountExact(value);
    dashboardDetails.budgetLimit = budgetLimit;
    updateBudgetSummary();
    persistDashboardDetails();
    dialog.close();
  });
  openDialog("Set a monthly budget", form);
}

function addEditorField(container, labelText, name, value, type = "text", options = {}) {
  const label = document.createElement("label");
  label.className = "editor-field";
  label.textContent = labelText;
  const input = document.createElement("input");
  input.name = name;
  input.type = type;
  input.value = String(value);
  input.required = options.required !== false;
  if (type === "number") {
    input.min = String(options.min ?? 0);
    input.step = String(options.step ?? "0.01");
  }
  if (options.maxLength) input.maxLength = options.maxLength;
  if (options.pattern) input.pattern = options.pattern;
  label.append(input);
  container.append(label);
  return input;
}

function addEditorSelect(container, labelText, name, selectedValue, values) {
  const label = document.createElement("label");
  label.className = "editor-field";
  label.textContent = labelText;
  const select = document.createElement("select");
  select.name = name;
  select.required = true;
  values.forEach((value) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    select.append(option);
  });
  select.value = selectedValue;
  label.append(select);
  container.append(label);
  return select;
}

function addEditorGroup(form, title) {
  const group = document.createElement("fieldset");
  group.className = "editor-group";
  const legend = document.createElement("legend");
  legend.textContent = title;
  group.append(legend);
  form.append(group);
  return group;
}

function showEditDetailsDialog() {
  const form = document.createElement("form");
  form.className = "details-editor";
  const note = document.createElement("p");
  note.className = "editor-note";
  note.textContent = `Changes are saved in this browser and are visible to anyone using this browser profile. Amount fields use ${dashboardDetails.currency} (your dashboard currency); they are stored in USD. Rates are units per USD, and displayed amounts are converted with those rates. Budget spent, monthly spending and trends are now worked out from your transactions, so they cannot be edited here. Period is always the current month.`;
  form.append(note);

  const profile = addEditorGroup(form, "Profile and period");
  addEditorField(profile, "Greeting", "greeting", dashboardDetails.greeting, "text", { maxLength: 40 });
  addEditorField(profile, "Name", "name", dashboardDetails.name, "text", { maxLength: 40 });
  addEditorField(profile, "Subtitle", "subtitle", dashboardDetails.subtitle, "text", { maxLength: 100 });
  addEditorField(profile, "Period (current month, YYYY-MM)", "period", dashboardDetails.period, "text", { maxLength: 7 });
  addEditorSelect(
    profile,
    "Currency",
    "currency",
    dashboardDetails.currency,
    getSupportedCurrencies(),
  );

  const totals = addEditorGroup(form, "Balances and budget");
  addEditorField(totals, `Total balance (${dashboardDetails.currency})`, "balance", fromStoreAmount(dashboardDetails.balance), "number");
  addEditorField(totals, `Savings (${dashboardDetails.currency})`, "savings", fromStoreAmount(dashboardDetails.savings), "number");
  addEditorField(totals, "Savings period", "savingsPeriod", dashboardDetails.savingsPeriod, "text", { maxLength: 30 });
  addEditorField(totals, `Budget limit (${dashboardDetails.currency})`, "budgetLimit", fromStoreAmount(dashboardDetails.budgetLimit), "number", { min: 0.01 });

  // Monthly spending is derived from transactions now (P0-3) — shown, not edited.
  const months = addEditorGroup(form, "Monthly spending chart (from transactions)");
  const monthsNote = document.createElement("p");
  monthsNote.className = "editor-note editor-group-note";
  monthsNote.textContent = deriveSpendingMonths().map((m) => `${m.label}: ${formatDashboardCurrency(m.amount)}`).join(" · ");
  months.append(monthsNote);

  const rates = addEditorGroup(form, "Exchange rates");
  const ratesNote = document.createElement("p");
  ratesNote.className = "editor-note editor-group-note";
  ratesNote.textContent = "Each rate is the number of currency units equal to 1 USD.";
  rates.append(ratesNote);
  dashboardDetails.rates.forEach((rate, index) => {
    addEditorField(rates, `Currency ${index + 1}`, `rateCurrency${index}`, rate.currency, "text", {
      maxLength: 3,
      pattern: "[A-Za-z]{3}",
    });
    addEditorField(rates, `Rate ${index + 1}`, `rateValue${index}`, rate.value, "number", {
      min: 0.000001,
      step: "any",
    });
    addEditorField(rates, `Change % ${index + 1}`, `rateChange${index}`, rate.change, "number", {
      min: -100000,
      step: "0.01",
    });
  });

  const transactions = addEditorGroup(form, "Transactions");
  const transactionRows = document.createElement("div");
  transactionRows.className = "transaction-editor-rows";
  transactions.append(transactionRows);
  let nextTransactionIndex = dashboardDetails.transactions.length;
  const appendTransactionRow = (transaction, index) => {
    const row = document.createElement("div");
    row.className = "transaction-editor-row";
    addEditorField(row, "Merchant", `transactionName${index}`, transaction.name, "text", {
      maxLength: 60,
    });
    addEditorField(row, "Category", `transactionCategory${index}`, transaction.category, "text", {
      maxLength: 40,
    });
    addEditorField(row, `Amount in ${dashboardDetails.currency} (negative for expense)`, `transactionAmount${index}`, fromStoreAmount(transaction.amount), "number", {
      min: -1000000000,
    });
    addEditorField(row, "Date", `transactionDate${index}`, transaction.date || todayIsoDate(), "date");
    addEditorField(row, "Time", `transactionTime${index}`, transaction.time, "text", {
      maxLength: 20,
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "transaction-remove";
    remove.dataset.removeTransaction = "";
    remove.textContent = "Remove transaction";
    row.append(remove);
    transactionRows.append(row);
  };
  dashboardDetails.transactions.forEach(appendTransactionRow);
  const addTransactionButton = document.createElement("button");
  addTransactionButton.type = "button";
  addTransactionButton.className = "editor-add-transaction";
  addTransactionButton.textContent = "Add transaction";
  transactions.append(addTransactionButton);
  form.addEventListener("click", (event) => {
    if (event.target.closest(".editor-add-transaction")) {
      appendTransactionRow({ name: "", category: "", amount: 0, time: "", date: todayIsoDate() }, nextTransactionIndex);
      nextTransactionIndex += 1;
    } else if (event.target.closest("[data-remove-transaction]")) {
      event.target.closest(".transaction-editor-row").remove();
    }
  });

  // Spending trends are derived from transactions now (P0-3) — shown, not edited.
  const trends = addEditorGroup(form, "Spending trends (from transactions)");
  const trendsNote = document.createElement("p");
  trendsNote.className = "editor-note editor-group-note";
  const derived = deriveTrends();
  trendsNote.textContent = derived.categories.map((c, i) => `${c}: ${derived.series[i].map((v) => formatDashboardCurrency(v)).join(", ")}`).join(" · ");
  trends.append(trendsNote);

  const error = document.createElement("p");
  error.className = "dialog-error";
  error.setAttribute("aria-live", "polite");
  const save = document.createElement("button");
  save.type = "submit";
  save.className = "dialog-action editor-save";
  save.textContent = "Save all changes";
  form.append(error, save);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    const readText = (key) => String(formData.get(key) || "").trim();
    const readNumber = (key) => Number(formData.get(key));
    const updated = {
      greeting: readText("greeting"),
      name: readText("name"),
      subtitle: readText("subtitle"),
      period: periodKey(today), // always the current month (P0-4)
      currency: readText("currency").toUpperCase(),
      isDemo: dashboardDetails.isDemo,
      manualRates: false, // decided below, once the rate fields are compared
      balance: toStoreAmountExact(readNumber("balance"), updated.currency),
      savings: toStoreAmountExact(readNumber("savings"), updated.currency),
      savingsPeriod: readText("savingsPeriod"),
      budgetSpent: 0, // recomputed from transactions below (P0-3)
      budgetLimit: toStoreAmountExact(readNumber("budgetLimit"), updated.currency),
      spendingMonths: deriveSpendingMonths().map((m) => ({ label: m.label, amount: m.amount })),
      rates: dashboardDetails.rates.map((rate, index) => ({
        currency: readText(`rateCurrency${index}`).toUpperCase(),
        value: readNumber(`rateValue${index}`),
        change: readNumber(`rateChange${index}`),
      })),
      transactions: [...transactionRows.querySelectorAll(".transaction-editor-row")].map((row) => {
        const getValue = (prefix) => row.querySelector(`[name^="${prefix}"]`).value.trim();
        return {
          name: getValue("transactionName"),
          category: getValue("transactionCategory"),
          amount: toStoreAmountExact(Number(row.querySelector('[name^="transactionAmount"]').value), updated.currency),
          date: getValue("transactionDate") || todayIsoDate(),
          time: getValue("transactionTime"),
        };
      }),
      trendCategories: deriveTrends().categories,
      trendSeries: deriveTrends().series,
    };

    // Only freeze the live feed when the user actually changed a tracked rate.
    updated.manualRates = Boolean(dashboardDetails.manualRates) || dashboardDetails.rates.some((rate, index) => (
      rate.currency !== updated.rates[index].currency || rate.value !== updated.rates[index].value
    ));
    updated.version = 1;

    try {
      new Intl.NumberFormat("en-US", { style: "currency", currency: updated.currency });
    } catch (currencyError) {
      error.textContent = "Enter a valid three-letter currency code.";
      return;
    }

    if (!updated.greeting || !updated.name || !updated.subtitle || !updated.period
      || !updated.savingsPeriod
      || updated.spendingMonths.some((month) => !month.label || month.amount < 0)
      || updated.rates.some((rate) => !/^[A-Z]{3}$/.test(rate.currency) || rate.value <= 0)
      || !getSupportedCurrencies().includes(updated.currency)
      || updated.transactions.some((transaction) => !transaction.name || !transaction.category || !transaction.time)
      || updated.trendCategories.some((category) => !category)
      || updated.trendSeries.some((series) => series.some((value) => value < 0))) {
      error.textContent = "Fill in all text fields and use valid non-negative amounts.";
      return;
    }

    dashboardDetails = updated;
    dashboardDetails.budgetSpent = deriveBudgetSpent();
    balance = updated.balance;
    budgetLimit = updated.budgetLimit;
    renderDashboardDetails();
    persistDashboardDetails();
    dialog.close();
  });
  openDialog("Edit dashboard details", form);
}

function showAccountsDialog() {
  const content = document.createElement("div");
  const privacy = document.createElement("p");
  privacy.textContent = "Account details you add are saved in this browser and are not included in the total balance.";
  content.append(privacy);

  if (savedAccounts.length) {
    const list = document.createElement("ul");
    list.className = "account-list";
    savedAccounts.forEach((account, index) => {
      const item = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = account.name;
      const amount = document.createElement("span");
      amount.textContent = formatDashboardCurrency(account.balance);
      const actions = document.createElement("div");
      actions.className = "account-actions";
      const edit = makeButton("Edit", "edit-account");
      edit.dataset.accountIndex = String(index);
      edit.setAttribute("aria-label", `Edit ${account.name}`);
      const remove = makeButton("Remove", "remove-account");
      remove.dataset.accountIndex = String(index);
      remove.setAttribute("aria-label", `Remove ${account.name}`);
      actions.append(edit, remove);
      item.append(name, amount, actions);
      list.append(item);
    });
    content.append(list);
  } else {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "No accounts yet. Add one manually to see how account summaries work.";
    content.append(empty);
  }

  const form = document.createElement("form");
  form.className = "amount-form";
  const nameLabel = document.createElement("label");
  nameLabel.htmlFor = "account-name";
  nameLabel.textContent = "Account name";
  const nameInput = document.createElement("input");
  nameInput.id = "account-name";
  nameInput.name = "name";
  nameInput.type = "text";
  nameInput.maxLength = 40;
  nameInput.required = true;
  nameInput.placeholder = "e.g. Savings";
  const balanceLabel = document.createElement("label");
  balanceLabel.htmlFor = "account-balance";
  balanceLabel.textContent = `Balance (${dashboardDetails.currency})`;
  const accountBalance = document.createElement("input");
  accountBalance.id = "account-balance";
  accountBalance.name = "balance";
  accountBalance.type = "number";
  accountBalance.min = "0";
  accountBalance.step = "0.01";
  accountBalance.required = true;
  accountBalance.placeholder = "0.00";
  const error = document.createElement("p");
  error.className = "dialog-error";
  error.setAttribute("aria-live", "polite");
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "dialog-action";
  submit.textContent = "Add account";
  form.append(nameLabel, nameInput, balanceLabel, accountBalance, error, submit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    const value = Number(accountBalance.value);
    if (!name || !Number.isFinite(value) || value < 0) {
      error.textContent = "Enter an account name and a valid non-negative balance.";
      return;
    }
    savedAccounts.push({ name, balance: toStoreAmount(value) });
    saveLocalValue("fintech-dashboard-accounts", savedAccounts);
    showAccountsDialog();
  });
  content.append(form);
  openDialog("Accounts", content);
}

function openDialog(title, content) {
  dialogTitle.textContent = title;
  dialogContent.replaceChildren();
  if (typeof content === "string") {
    const message = document.createElement("p");
    message.textContent = content;
    dialogContent.append(message);
  } else {
    dialogContent.append(content);
  }
  if (!dialog.open) dialog.showModal();
}

function makeButton(label, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "dialog-action";
  button.textContent = label;
  button.dataset.dialogAction = action;
  return button;
}

function makeAmountDialog(action) {
  const form = document.createElement("form");
  form.className = "amount-form";

  const message = document.createElement("p");
  message.textContent = action === "add"
    ? `Choose an amount in ${dashboardDetails.currency} to add to your account balance.`
    : `Choose an amount in ${dashboardDetails.currency} to transfer from your account balance.`;

  const label = document.createElement("label");
  label.htmlFor = "transaction-amount";
  label.textContent = `Amount (${dashboardDetails.currency})`;

  const input = document.createElement("input");
  input.id = "transaction-amount";
  input.name = "amount";
  input.type = "number";
  input.min = "0.01";
  input.step = "0.01";
  input.required = true;
  input.placeholder = "0.00";

  const error = document.createElement("p");
  error.className = "dialog-error";
  error.setAttribute("aria-live", "polite");

  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "dialog-action";
  submit.textContent = action === "add" ? "Add money" : "Transfer";

  form.append(message, label, input, error, submit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const amount = Number(input.value);
    if (!Number.isFinite(amount) || amount <= 0) {
      error.textContent = "Enter an amount greater than zero.";
      return;
    }
    const storeAmount = toStoreAmountExact(amount);
    if (action === "transfer" && storeAmount > balance) {
      error.textContent = "This amount is higher than your available balance.";
      return;
    }

    balance = round6(balance + (action === "add" ? storeAmount : -storeAmount));
    updateBalance();
    addTransaction(action === "add" ? "Money added" : "Transfer", storeAmount, action);
    // FIX (12 Dec 2026, live-check failure 3): a Transfer is a negative
    // transaction, so the budget line and monthly chart must move with it.
    // addTransaction only re-renders the list; do a full render here too.
    renderDashboardDetails();
    dialog.close();
  });

  openDialog(action === "add" ? "Add money" : "Transfer money", form);
  input.focus();
}

function addTransaction(name, amount, action) {
  const timestamp = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date());
  dashboardDetails.transactions.unshift({
    name,
    category: action === "add" ? "Deposit" : "Transfer",
    amount: action === "add" ? amount : -amount,
    date: todayIsoDate(),
    time: timestamp,
  });
  renderTransactions();
  persistDashboardDetails();
}

// ---- P0-1: Add expense ----
// Amount is typed in the dashboard currency and stored in USD (see header).
function showAddExpenseDialog() {
  const form = document.createElement("form");
  form.className = "amount-form";
  const description = document.createElement("p");
  description.textContent = "Add what you spent. It is saved only in this browser.";
  const nameLabel = document.createElement("label");
  nameLabel.htmlFor = "expense-name";
  nameLabel.textContent = "Merchant / what you spent";
  const nameInput = document.createElement("input");
  nameInput.id = "expense-name";
  nameInput.name = "name";
  nameInput.type = "text";
  nameInput.maxLength = 60;
  nameInput.required = true;
  nameInput.placeholder = "e.g. Swiggy";
  const amountLabel = document.createElement("label");
  amountLabel.htmlFor = "expense-amount";
  amountLabel.textContent = `Amount (${dashboardDetails.currency})`;
  const amountInput = document.createElement("input");
  amountInput.id = "expense-amount";
  amountInput.name = "amount";
  amountInput.type = "number";
  amountInput.min = "0.01";
  amountInput.step = "0.01";
  amountInput.required = true;
  amountInput.placeholder = "0.00";
  const categoryLabel = document.createElement("label");
  categoryLabel.htmlFor = "expense-category";
  categoryLabel.textContent = "Category";
  const categorySelect = document.createElement("select");
  categorySelect.id = "expense-category";
  categorySelect.name = "category";
  EXPENSE_CATEGORIES.forEach((cat) => {
    const option = document.createElement("option");
    option.value = cat;
    option.textContent = cat;
    categorySelect.append(option);
  });
  const dateLabel = document.createElement("label");
  dateLabel.htmlFor = "expense-date";
  dateLabel.textContent = "Date";
  const dateInput = document.createElement("input");
  dateInput.id = "expense-date";
  dateInput.name = "date";
  dateInput.type = "date";
  dateInput.required = true;
  dateInput.value = todayIsoDate();
  const error = document.createElement("p");
  error.className = "dialog-error";
  error.setAttribute("aria-live", "polite");
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "dialog-action";
  submit.textContent = "Add expense";
  form.append(description, nameLabel, nameInput, amountLabel, amountInput, categoryLabel, categorySelect, dateLabel, dateInput, error, submit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    const displayAmount = Number(amountInput.value);
    const category = categorySelect.value;
    const date = dateInput.value || todayIsoDate();
    if (!name || !Number.isFinite(displayAmount) || displayAmount <= 0) {
      error.textContent = "Enter what you spent and an amount greater than zero.";
      return;
    }
    const storeAmount = toStoreAmountExact(displayAmount);
    if (storeAmount > balance) {
      error.textContent = "This amount is higher than your available balance.";
      return;
    }
    const timestamp = date === todayIsoDate()
      ? new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date())
      : "12:00 PM";
    balance = round6(balance - storeAmount);
    dashboardDetails.isDemo = false; // first real expense ends the demo
    dashboardDetails.transactions.unshift({ name, category, amount: -storeAmount, date, time: timestamp });
    dashboardDetails.budgetSpent = deriveBudgetSpent();
    // FIX (12 Dec 2026, live-check failure 3): updating only the balance /
    // budget text left the monthly chart (and trend lines) one expense
    // behind — DEC still showed ₹51,238.75 after the budget line moved to
    // ₹51,488.75. Re-render the whole dashboard in the same pass, which
    // also re-renders the demo badge (now removed, since isDemo is false).
    renderDashboardDetails();
    persistDashboardDetails();
    dialog.close();
  });
  openDialog("Add expense", form);
  nameInput.focus();
}

function sortTransactions() {
  const items = [...transactionList.children];
  if (sortMode === "amount-asc") {
    items.sort((a, b) => Number(a.dataset.amount) - Number(b.dataset.amount));
  } else if (sortMode === "amount-desc") {
    items.sort((a, b) => Number(b.dataset.amount) - Number(a.dataset.amount));
  } else {
    items.sort((a, b) => Number(b.dataset.created) - Number(a.dataset.created));
  }
  items.forEach((item) => transactionList.append(item));
}

function applySearch() {
  const query = searchInput.value.trim().toLowerCase();
  const items = [...transactionList.children];
  items.forEach((item) => {
    item.hidden = !item.textContent.toLowerCase().includes(query);
  });
  document.querySelector(".transactions-empty").hidden =
    items.some((item) => !item.hidden);
}

function showChat() {
  const container = document.createElement("div");
  const note = document.createElement("p");
  note.textContent = "Messages stay in this page and aren't sent to a support team.";

  const messages = document.createElement("div");
  messages.className = "chat-messages";
  messages.setAttribute("aria-live", "polite");

  const form = document.createElement("form");
  form.className = "chat-form";
  const input = document.createElement("input");
  input.name = "message";
  input.type = "text";
  input.placeholder = "Write a message";
  input.setAttribute("aria-label", "Write a message");
  input.required = true;
  const send = document.createElement("button");
  send.type = "submit";
  send.className = "dialog-action";
  send.textContent = "Send";
  form.append(input, send);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const message = document.createElement("p");
    message.className = "chat-message";
    message.textContent = input.value.trim();
    if (!message.textContent) return;
    messages.append(message);
    input.value = "";
    input.focus();
  });

  container.append(note, messages, form);
  openDialog("Chats", container);
  input.focus();
}

function showSettings() {
  const container = document.createElement("div");
  const description = document.createElement("p");
  description.textContent = "Manage how amounts appear on this dashboard.";
  const toggle = makeButton(balancesHidden ? "Show balances" : "Hide balances", "toggle-balances");
  const resetNote = document.createElement("p");
  resetNote.textContent = "Reset clears the demo data and your saved data in this browser, then starts fresh.";
  const reset = makeButton("Reset Pocket data", "reset-pocket");
  container.append(description, toggle, resetNote, reset);
  openDialog("Settings", container);
}

// FIX (12 Dec 2026, smoke-test failure 3): Reset used window.confirm()
// after closing the Settings dialog. That native confirm never appeared
// in the smoke-test browser (suppressed / auto-dismissed), so it returned
// false and nothing was ever cleared. Use an in-app confirm step instead,
// so Reset works in every browser, including ones that block window.confirm().
function showResetConfirmDialog() {
  const container = document.createElement("div");
  const warning = document.createElement("p");
  warning.textContent = "Reset Pocket? This clears the demo data and your saved data in this browser, then starts fresh.";
  const confirmButton = makeButton("Yes, reset everything", "confirm-reset");
  const cancelButton = makeButton("Cancel", "close");
  container.append(warning, confirmButton, cancelButton);
  openDialog("Reset Pocket", container);
}

function showMoreActions() {
  const container = document.createElement("div");
  const description = document.createElement("p");
  description.textContent = "Jump to another area of your dashboard.";
  container.append(
    description,
    makeButton("Recent transactions", "transactions"),
    makeButton("Spending trends", "trends"),
    makeButton("Accounts", "accounts"),
  );
  openDialog("More actions", container);
}

document.querySelectorAll(".nav-item").forEach((button) => {
  button.type = "button";
  button.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((item) => {
      item.classList.remove("active");
      item.removeAttribute("aria-current");
    });
    button.classList.add("active");
    button.setAttribute("aria-current", "page");

    const section = button.textContent.trim();
    if (section === "Chats") {
      showChat();
    } else if (section === "Settings") {
      showSettings();
    } else {
      const target = section === "Home"
        ? document.querySelector(".topbar")
        : section === "Wallets"
          ? document.querySelector(".hero-card")
          : document.querySelector(".spending-card");
      target.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
    }
  });
});

document.querySelector(".bell-icon").addEventListener("click", () => {
  openDialog("Notifications", "You're all caught up. There are no new notifications.");
});

document.querySelector(".profile-button").addEventListener("click", () => {
  const profile = document.createElement("div");
  profile.className = "profile-details";

  const avatar = document.createElement("div");
  avatar.className = "profile-ring";
  avatar.setAttribute("aria-hidden", "true");
  const face = document.createElement("span");
  face.className = "profile-face";
  face.innerHTML = '<span class="hair"></span><span class="face-shade"></span><span class="eyes"></span><span class="nose"></span><span class="mouth"></span>';
  avatar.append(face);
  const photo = document.createElement("img");
  photo.className = "profile-photo-image";
  photo.alt = "";
  photo.hidden = true;
  avatar.append(photo);
  const savedPhoto = document.querySelector(".profile-photo-image:not([hidden])");
  if (savedPhoto) {
    photo.src = savedPhoto.src;
    photo.hidden = false;
    avatar.classList.add("has-profile-photo");
  }

  const name = document.createElement("strong");
  name.textContent = dashboardDetails.name;
  const accountType = document.createElement("p");
  accountType.textContent = "Personal account";
  const uploadLabel = document.createElement("label");
  uploadLabel.className = "photo-upload-button";
  uploadLabel.htmlFor = "profile-photo-upload";
  uploadLabel.textContent = "Upload profile photo";
  const uploadInput = document.createElement("input");
  uploadInput.id = "profile-photo-upload";
  uploadInput.type = "file";
  uploadInput.accept = "image/*";
  uploadInput.className = "photo-upload-input";
  const uploadStatus = document.createElement("p");
  uploadStatus.className = "photo-upload-status";
  uploadStatus.setAttribute("aria-live", "polite");
  uploadInput.addEventListener("change", () => {
    const file = uploadInput.files && uploadInput.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      uploadStatus.textContent = "Choose an image file to continue.";
      uploadInput.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      uploadStatus.textContent = "Choose an image smaller than 5 MB.";
      uploadInput.value = "";
      return;
    }

    resizeImageToDataUrl(file).then((dataUrl) => {
      try {
        localStorage.setItem(profilePhotoKey, dataUrl);
        updateProfilePhotos(dataUrl);
        photo.src = dataUrl;
        photo.hidden = false;
        avatar.classList.add("has-profile-photo");
        uploadStatus.textContent = "Profile photo updated.";
      } catch (error) {
        console.error("Could not save the selected profile photo.", error);
        uploadStatus.textContent = "The photo could not be saved in this browser.";
      }
    }).catch((error) => {
      console.error("Could not read the selected photo.", error);
      uploadStatus.textContent = "The selected photo could not be read.";
    });
  });
  profile.append(avatar, name, accountType, uploadLabel, uploadInput, uploadStatus);
  openDialog("Profile", profile);
});

sidebar.id = sidebar.id || "sidebar";
menuButton.setAttribute("aria-controls", sidebar.id);
menuButton.addEventListener("click", () => {
  const isExpanded = menuButton.getAttribute("aria-expanded") === "true";
  sidebar.hidden = isExpanded;
  menuButton.setAttribute("aria-expanded", String(!isExpanded));
  dashboardShell.classList.toggle("menu-collapsed", isExpanded);
});

const balanceButtons = document.querySelectorAll(".balance-actions button");
balanceButtons[0].setAttribute("aria-label", `Add 10 ${dashboardDetails.currency} to balance`);
balanceButtons[1].setAttribute("aria-label", `Subtract 10 ${dashboardDetails.currency} from balance`);
balanceButtons[0].addEventListener("click", () => {
  balance = round6(balance + toStoreAmountExact(10));
  updateBalance();
  persistDashboardDetails();
});
balanceButtons[1].addEventListener("click", () => {
  const step = toStoreAmountExact(10);
  if (balance < step) {
    openDialog("Balance", "The account balance cannot be reduced below zero.");
    return;
  }
  balance = round6(balance - step);
  updateBalance();
  persistDashboardDetails();
});

// Add Expense button: use the static #add-expense-btn if index.html has one;
// otherwise create it in the quick-actions row so the feature works as-is.
let addExpenseButton = document.querySelector("#add-expense-btn");
if (!addExpenseButton) {
  addExpenseButton = document.createElement("button");
  addExpenseButton.id = "add-expense-btn";
  addExpenseButton.type = "button";
  addExpenseButton.className = "quick-btn";
  addExpenseButton.innerHTML = '<span class="q-icon plus-icon"></span> Add expense';
  const quickActions = document.querySelector(".quick-actions");
  // Appended at the end on purpose: the code below wires quickButtons by index
  // (0=Add money, 1=Transfer, 2=Accounts, 3=More), so inserting in the middle
  // would shift those bindings onto the wrong buttons.
  if (quickActions) quickActions.append(addExpenseButton);
}
addExpenseButton.addEventListener("click", showAddExpenseDialog);
// Reset button, if index.html has one with id="reset-pocket-btn".
const resetButton = document.querySelector("#reset-pocket-btn");
if (resetButton) {
  resetButton.addEventListener("click", showResetConfirmDialog);
}

const quickButtons = document.querySelectorAll(".quick-btn");
quickButtons[0].addEventListener("click", () => makeAmountDialog("add"));
quickButtons[1].addEventListener("click", () => makeAmountDialog("transfer"));
quickButtons[2].addEventListener("click", showAccountsDialog);
quickButtons[3].addEventListener("click", showMoreActions);
document.querySelector(".edit-details-button").addEventListener("click", showEditDetailsDialog);

document.querySelector(".more-vert").addEventListener("click", () => {
  const container = document.createElement("div");
  const description = document.createElement("p");
  description.textContent = "Download your transactions as a CSV file. Amounts are in USD (the stored currency); the dashboard shows them converted.";
  const exportButton = makeButton("Download transactions CSV", "export-spending");
  container.append(description, exportButton);
  openDialog("Spending options", container);
});

document.querySelector(".upgrade-card button").addEventListener("click", () => {
  const container = document.createElement("div");
  const description = document.createElement("p");
  description.textContent = "Bank connections, paid plans, and live transfers are not available on this page.";
  container.append(description, makeButton("Got it", "close"));
  openDialog("About account services", container);
});

document.querySelectorAll(".next-step-button").forEach((button) => {
  button.addEventListener("click", () => {
    if (button.dataset.nextAction === "transactions") {
      document.querySelector(".transactions-panel").scrollIntoView({ behavior: scrollBehavior(), block: "center" });
    } else if (button.dataset.nextAction === "budget") {
      showBudgetDialog();
    } else if (button.dataset.nextAction === "account") {
      showAccountsDialog();
    }
  });
});

document.querySelector(".sort-btn").addEventListener("click", (event) => {
  const button = event.currentTarget;
  if (sortMode === "default") {
    sortMode = "amount-asc";
    button.textContent = "Amount: low to high";
  } else if (sortMode === "amount-asc") {
    sortMode = "amount-desc";
    button.textContent = "Amount: high to low";
  } else {
    sortMode = "default";
    button.textContent = "Sort by";
  }
  sortTransactions();
});

searchInput.addEventListener("input", applySearch);

dialog.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
// Close only when the press AND the click both land on the backdrop. This stops a
// text-selection drag that ends outside an input from closing the dialog.
let pressStartedOnBackdrop = false;
dialog.addEventListener("pointerdown", (event) => {
  pressStartedOnBackdrop = event.target === dialog;
});
dialog.addEventListener("click", (event) => {
  if (event.target === dialog && pressStartedOnBackdrop) dialog.close();
  pressStartedOnBackdrop = false;
});
dialog.addEventListener("click", (event) => {
  const button = event.target.closest("[data-dialog-action]");
  if (!button) return;

  if (button.dataset.dialogAction === "toggle-balances") {
    balancesHidden = !balancesHidden;
    updateBalance();
    button.textContent = balancesHidden ? "Show balances" : "Hide balances";
  } else if (button.dataset.dialogAction === "reset-pocket") {
    showResetConfirmDialog();
  } else if (button.dataset.dialogAction === "confirm-reset") {
    dialog.close();
    resetPocketData(true);
  } else if (button.dataset.dialogAction === "close") {
    dialog.close();
  } else if (button.dataset.dialogAction === "transactions") {
    dialog.close();
    document.querySelector(".transactions-panel").scrollIntoView({ behavior: scrollBehavior(), block: "center" });
  } else if (button.dataset.dialogAction === "trends") {
    dialog.close();
    document.querySelector(".trend-panel").scrollIntoView({ behavior: scrollBehavior(), block: "center" });
  } else if (button.dataset.dialogAction === "accounts") {
    dialog.close();
    showAccountsDialog();
  } else if (button.dataset.dialogAction === "edit-account") {
    const index = Number(button.dataset.accountIndex);
    const account = savedAccounts[index];
    if (!account) return;
    const content = document.createElement("form");
    content.className = "amount-form";
    const nameLabel = document.createElement("label");
    nameLabel.htmlFor = "edit-account-name";
    nameLabel.textContent = "Account name";
    const nameInput = document.createElement("input");
    nameInput.id = "edit-account-name";
    nameInput.value = account.name;
    nameInput.required = true;
    nameInput.maxLength = 40;
    const balanceLabel = document.createElement("label");
    balanceLabel.htmlFor = "edit-account-balance";
    balanceLabel.textContent = `Balance (${dashboardDetails.currency})`;
    const balanceInput = document.createElement("input");
    balanceInput.id = "edit-account-balance";
    balanceInput.type = "number";
    balanceInput.min = "0";
    balanceInput.step = "0.01";
    balanceInput.value = String(fromStoreAmount(account.balance));
    balanceInput.required = true;
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "dialog-action";
    save.textContent = "Save account";
    const editError = document.createElement("p");
    editError.className = "dialog-error";
    editError.setAttribute("aria-live", "polite");
    content.append(nameLabel, nameInput, balanceLabel, balanceInput, editError, save);
    content.addEventListener("submit", (submitEvent) => {
      submitEvent.preventDefault();
      const updatedName = nameInput.value.trim();
      const updatedBalance = round2(Number(balanceInput.value));
      if (!updatedName || !Number.isFinite(updatedBalance) || updatedBalance < 0) {
        editError.textContent = "Enter an account name and a valid non-negative balance.";
        return;
      }
      savedAccounts[index] = { name: updatedName, balance: toStoreAmountExact(updatedBalance) };
      saveLocalValue("fintech-dashboard-accounts", savedAccounts);
      showAccountsDialog();
    });
    openDialog("Edit account", content);
  } else if (button.dataset.dialogAction === "remove-account") {
    const index = Number(button.dataset.accountIndex);
    if (index >= 0 && index < savedAccounts.length) {
      savedAccounts.splice(index, 1);
      saveLocalValue("fintech-dashboard-accounts", savedAccounts);
      showAccountsDialog();
    }
  } else if (button.dataset.dialogAction === "export-spending") {
    const csvRows = [
      ["Merchant", "Category", "Amount (USD)", "Time"],
      ...dashboardDetails.transactions.map((transaction) => [
        transaction.name,
        transaction.category,
        transaction.amount,
        transaction.time,
      ]),
    ];
    // Quote every cell and neutralise spreadsheet formulas (= + - @) in text fields.
    const csvCell = (field) => {
      const text = String(field);
      const guarded = typeof field === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
      return `"${guarded.replace(/"/g, '""')}"`;
    };
    const csv = csvRows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    // The BOM keeps non-ASCII merchant names readable when opened in Excel.
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "transactions.csv";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    dialog.close();
  } else if (button.dataset.dialogAction === "connect-account") {
    showConnectInfo();
  } else if (button.dataset.dialogAction === "add-account") {
    showAccountsDialog();
  } else if (button.dataset.dialogAction === "explore-dashboard") {
    saveLocalValue("fintech-dashboard-welcome-complete", true);
    dialog.close();
  }
});

if (!readLocalValue("fintech-dashboard-welcome-complete", false, (value) => (
  typeof value === "boolean"
))) {
  showWelcomeDialog();
}

loadExchangeRates();

/* Pocket P1-2 — INR tracked rates (12 Dec 2026).
 * The app already fetches live rates and falls back to a saved INR rate. This
 * module TRACKS the INR rate over time: every day it records the rate in use
 * (live, saved or manual) in pocketInrRateHistory (max 30 days) and shows a
 * tracked-rate line under the converter card, with the 7-day move. Runs on
 * window load so the main script has finished rendering the rates card. */
(function pocketP1InrRates() {
  if (window.__pocketP1InrRates) return; window.__pocketP1InrRates = true;
  window.addEventListener('load', function () {
    try {
      var KEY = 'pocketInrRateHistory';
      var today = new Date().toISOString().slice(0, 10);
      var rate = null, source = 'saved';
      try { rate = getCurrencyRate('INR'); } catch (e) {}
      if (typeof rate !== 'number' || !isFinite(rate) || rate <= 0) return;
      try { if (liveRates && liveRates.INR) source = 'live'; } catch (e) {}
      try { if (dashboardDetails && dashboardDetails.manualRates) source = 'manual'; } catch (e) {}
      var history = [];
      try { history = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { history = []; }
      if (!Array.isArray(history)) history = [];
      if (!history.length || history[history.length - 1].date !== today) {
        history.push({ date: today, rate: Math.round(rate * 10000) / 10000, source: source });
      } else { history[history.length - 1].rate = Math.round(rate * 10000) / 10000; history[history.length - 1].source = source; }
      history = history.slice(-30);
      try { localStorage.setItem(KEY, JSON.stringify(history)); } catch (e) {}
      window.PocketInrRates = { rate: rate, source: source, history: history };
      var card = document.querySelector('.currency-converter');
      if (!card || document.querySelector('.pocket-inr-tracked')) return;
      var old = history.length >= 8 ? history[history.length - 8].rate : (history[0] ? history[0].rate : rate);
      var move = old ? ((rate - old) / old * 100) : 0;
      var moveText = (move >= 0 ? '+' : '') + (Math.round(move * 100) / 100) + '%';
      var line = document.createElement('p');
      line.className = 'pocket-inr-tracked';
      line.style.cssText = 'margin:8px 0 0;font-size:12px;color:#475569;';
      line.textContent = 'INR tracked: 1 USD = \u20B9' + rate.toFixed(2) + ' (' + source + ', ' + today + ') \u00B7 7-day move ' + moveText + ' \u00B7 ' + history.length + ' day' + (history.length === 1 ? '' : 's') + ' tracked';
      var anchor = card.querySelector('.converter-heading') || card;
      anchor.insertAdjacentElement('afterend', line);
    } catch (err) { console.warn('Pocket P1-2 INR rates:', err); }
  });
})();

/* Pocket P1-3 — Per-field localStorage migration (12 Dec 2026).
 * Until now the dashboard kept everything in one JSON blob
 * (fintech-dashboard-details) plus a couple of single keys. This module
 * mirrors each field into its own localStorage key (pocket.field.<name>),
 * so one corrupted field can no longer take the whole dashboard with it,
 * and other tools can read a single field without parsing the blob.
 * The original keys are kept untouched (non-destructive migration), the
 * mirror is refreshed on every save by wrapping persistDashboardDetails,
 * and progress is recorded in pocket.migration.*. */
(function pocketP1PerFieldMigration() {
  if (window.__pocketP1PerField) return; window.__pocketP1PerField = true;
  var PREFIX = 'pocket.field.';
  var FIELDS = ['name', 'greeting', 'subtitle', 'period', 'currency', 'isDemo', 'manualRates', 'balance', 'savings', 'savingsPeriod', 'budgetSpent', 'budgetLimit', 'spendingMonths', 'transactions', 'rates', 'trendCategories', 'trendSeries'];
  function readDetails() {
    try { var raw = localStorage.getItem('fintech-dashboard-details'); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function sync(details) {
    if (!details || typeof details !== 'object') return 0;
    var count = 0;
    FIELDS.forEach(function (field) {
      if (Object.prototype.hasOwnProperty.call(details, field)) {
        try { localStorage.setItem(PREFIX + field, JSON.stringify(details[field])); count++; } catch (e) {}
      }
    });
    try { localStorage.setItem('pocket.migration.version', '1'); localStorage.setItem('pocket.migration.at', new Date().toISOString()); localStorage.setItem('pocket.migration.fields', JSON.stringify(FIELDS)); } catch (e) {}
    return count;
  }
  function readField(field, fallback) {
    try { var raw = localStorage.getItem(PREFIX + field); return raw === null ? fallback : JSON.parse(raw); } catch (e) { return fallback; }
  }
  window.PocketFields = { sync: sync, read: readField, fields: FIELDS.slice() };
  try { sync(readDetails()); } catch (err) { console.warn('Pocket P1-3 migration (initial):', err); }
  try {
    var origPersist = persistDashboardDetails;
    persistDashboardDetails = function () {
      origPersist();
      try { sync(dashboardDetails); } catch (e) {}
    };
  } catch (err) { console.warn('Pocket P1-3 migration (wrap):', err); }
  window.addEventListener('load', function () { try { sync(readDetails()); } catch (e) {} });
})();

/* Pocket P1-4 — Balance / transactions connection (12 Dec 2026).
 * The balance used to sit apart from the transaction list. This module
 * connects them visibly: a reconciliation caption under the balance shows
 * this month's money in, money out and transaction count, recomputed from
 * the same transactions the list renders. It updates on every render (by
 * wrapping renderTransactions) and clicking it scrolls to the list.
 * Display only — it never changes the balance itself. */
(function pocketP1BalanceLink() {
  if (window.__pocketP1BalanceLink) return; window.__pocketP1BalanceLink = true;
  function reconcile() {
    try {
      var txs = (dashboardDetails && Array.isArray(dashboardDetails.transactions)) ? dashboardDetails.transactions : [];
      var month = periodKey(new Date());
      var income = 0, expenses = 0, count = 0;
      txs.forEach(function (tx) {
        if (transactionPeriodKey(tx) !== month) return;
        count++;
        if (tx.amount >= 0) income += tx.amount; else expenses += -tx.amount;
      });
      return { balance: balance, income: income, expenses: expenses, count: count, net: income - expenses, month: month };
    } catch (e) { return null; }
  }
  window.PocketReconcile = reconcile;
  function updateCaption() {
    try {
      var data = reconcile();
      if (!data) return;
      var row = document.querySelector('.balance-box');
      if (!row) return;
      var caption = document.querySelector('.pocket-balance-link');
      if (!caption) {
        caption = document.createElement('button');
        caption.type = 'button';
        caption.className = 'pocket-balance-link';
        caption.style.cssText = 'display:block;margin:6px 0 0;padding:0;border:0;background:none;color:#475569;font-size:12px;text-align:left;cursor:pointer;text-decoration:underline;';
        caption.addEventListener('click', function () {
          var panel = document.querySelector('.transactions-panel');
          if (panel) panel.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
        });
        row.insertAdjacentElement('afterend', caption);
      }
      var label = data.month.slice(0, 4) + '-' + data.month.slice(5);
      caption.textContent = formatDashboardCurrency(data.income) + ' in \u00B7 ' + formatDashboardCurrency(data.expenses) + ' out \u00B7 ' + data.count + ' transaction' + (data.count === 1 ? '' : 's') + ' in ' + label + ' \u2014 balance updates with every expense';
      caption.title = 'See the transactions behind this balance';
    } catch (err) { console.warn('Pocket P1-4 balance link:', err); }
  }
  window.addEventListener('load', function () {
    try {
      updateCaption();
      var origRender = renderTransactions;
      renderTransactions = function () {
        origRender();
        try { updateCaption(); } catch (e) {}
      };
    } catch (err) { console.warn('Pocket P1-4 balance link (load):', err); }
  });
})();

/* Pocket P1-5 — Dead-end UI (12 Dec 2026).
 * Some controls did nothing when clicked: the "See all" link had no href
 * and no handler, and tapping a transaction gave no feedback. This module
 * wires them: "See all" clears the search, shows every transaction and
 * focuses the search box; tapping a transaction shows its date and amount
 * in a small toast. A shared window.PocketToast is provided for later steps. */
(function pocketP1DeadEnds() {
  if (window.__pocketP1DeadEnds) return; window.__pocketP1DeadEnds = true;
  window.PocketToast = function (message) {
    try {
      var toast = document.querySelector('.pocket-toast');
      if (!toast) {
        toast = document.createElement('div');
        toast.className = 'pocket-toast';
        toast.setAttribute('role', 'status');
        toast.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:10000;background:#111827;color:#fff;padding:10px 16px;border-radius:999px;font-size:14px;box-shadow:0 8px 30px rgba(0,0,0,.3);max-width:90vw;text-align:center;';
        document.body.appendChild(toast);
      }
      toast.textContent = message;
      toast.style.display = 'block';
      clearTimeout(toast.__timer);
      toast.__timer = setTimeout(function () { toast.style.display = 'none'; }, 3500);
    } catch (e) {}
  };
  window.addEventListener('load', function () {
    try {
      var seeAll = document.querySelector('.see-all');
      if (seeAll) {
        seeAll.setAttribute('role', 'button');
        seeAll.setAttribute('tabindex', '0');
        seeAll.setAttribute('aria-label', 'See all transactions');
        seeAll.style.cursor = 'pointer';
        var showAll = function () {
          try {
            var search = document.querySelector('.transactions-search input, .search-box input');
            if (search) { search.value = ''; search.dispatchEvent(new Event('input', { bubbles: true })); }
            var panel = document.querySelector('.transactions-panel');
            if (panel) panel.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
            if (search) search.focus({ preventScroll: true });
            window.PocketToast('Showing all transactions');
          } catch (e) {}
        };
        seeAll.addEventListener('click', function (ev) { ev.preventDefault(); showAll(); });
        seeAll.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); showAll(); } });
      }
      var list = document.querySelector('.transactions-list');
      if (list) {
        list.addEventListener('click', function (ev) {
          var item = ev.target.closest('li');
          if (!item) return;
          try {
            var name = item.querySelector('.meta strong') ? item.querySelector('.meta strong').textContent : '';
            var amount = item.querySelector('.amount') ? item.querySelector('.amount').textContent.trim() : '';
            var date = item.dataset.date || '';
            window.PocketToast(date ? (name + ' \u00B7 ' + amount + ' \u00B7 ' + date) : (name + ' \u00B7 ' + amount));
          } catch (e) {}
        });
      }
      document.querySelectorAll('a:not([href])').forEach(function (link) {
        if (link.classList.contains('see-all')) return;
        if (link.dataset.pocketWired) return;
        link.dataset.pocketWired = '1';
        link.setAttribute('role', 'button');
        link.setAttribute('tabindex', '0');
        link.addEventListener('click', function (ev) { ev.preventDefault(); window.PocketToast('This opens in the full Pocket app.'); });
      });
    } catch (err) { console.warn('Pocket P1-5 dead ends:', err); }
  });
})();

/* Pocket P1-6 — Transfer destination (12 Dec 2026).
 * A transfer used to record only "Transfer" with no destination. This
 * module adds a destination picker (Pocket Wallet, Bank \u2014 HDFC ****1234,
 * UPI) to the Transfer dialog, remembers the last choice, and records the
 * chosen destination on the transaction itself ("Transfer \u2192 Bank \u2014
 * HDFC ****1234"). The app's own submit handler still runs first; this
 * only annotates the transfer it just created, then re-renders and saves. */
(function pocketP1TransferDestination() {
  if (window.__pocketP1TransferDest) return; window.__pocketP1TransferDest = true;
  var DEST_KEY = 'pocketLastTransferDestination';
  var DESTINATIONS = ['Pocket Wallet', 'Bank \u2014 HDFC ****1234', 'UPI \u2014 user@okhdfc'];
  function toast(message) { try { if (typeof window.PocketToast === 'function') window.PocketToast(message); } catch (e) {} }
  window.addEventListener('load', function () {
    try {
      var transferBtn = null;
      document.querySelectorAll('.quick-btn').forEach(function (btn) {
        if (btn.textContent && btn.textContent.indexOf('Transfer') !== -1) transferBtn = btn;
      });
      if (!transferBtn) return;
      transferBtn.addEventListener('click', function () {
        setTimeout(function () {
          try {
            var form = document.querySelector('dialog .amount-form');
            if (!form || form.querySelector('#transfer-destination')) return;
            var last = null;
            try { last = localStorage.getItem(DEST_KEY); } catch (e) {}
            var wrap = document.createElement('label');
            wrap.style.cssText = 'display:block;margin:10px 0 0;font-size:13px;font-weight:600;';
            wrap.textContent = 'Destination';
            var select = document.createElement('select');
            select.id = 'transfer-destination';
            select.setAttribute('aria-label', 'Transfer destination');
            select.style.cssText = 'display:block;width:100%;margin-top:4px;padding:10px;border:1px solid #cbd5e1;border-radius:8px;';
            DESTINATIONS.forEach(function (dest) {
              var opt = document.createElement('option');
              opt.value = dest; opt.textContent = dest;
              if (dest === last) opt.selected = true;
              select.appendChild(opt);
            });
            select.addEventListener('change', function () {
              try { localStorage.setItem(DEST_KEY, select.value); } catch (e) {}
            });
            wrap.appendChild(select);
            var submitBtn = form.querySelector('button[type="submit"], .dialog-actions button');
            if (submitBtn && submitBtn.parentNode) submitBtn.parentNode.insertBefore(wrap, submitBtn);
            else form.appendChild(wrap);
            form.addEventListener('submit', function () {
              setTimeout(function () {
                try {
                  var dest = select.value;
                  if (!dest) return;
                  var txs = dashboardDetails && dashboardDetails.transactions;
                  if (!txs || !txs.length) return;
                  var tx = txs[0];
                  if (tx.category !== 'Transfer' || typeof tx.name !== 'string') return;
                  if (tx.name.indexOf('\u2192') !== -1) return;
                  tx.name = tx.name + ' \u2192 ' + dest;
                  try { localStorage.setItem(DEST_KEY, dest); } catch (e) {}
                  persistDashboardDetails();
                  renderTransactions();
                  toast('Transfer recorded: ' + tx.name);
                } catch (err) { console.warn('Pocket P1-6 transfer (submit):', err); }
              }, 60);
            });
          } catch (err) { console.warn('Pocket P1-6 transfer (dialog):', err); }
        }, 60);
      });
    } catch (err) { console.warn('Pocket P1-6 transfer:', err); }
  });
})();

/* Pocket P1-7 — Transaction dates (12 Dec 2026).
 * Transactions already carried a date, but the list only showed the time,
 * so a row could not be dated at a glance and dates were not searchable.
 * This module adds the date to every row ("12 Dec 2026 \u00B7 2:56 PM"),
 * sets data-date on each row (used by sorting in P1-9) and makes dates
 * searchable. It runs after every render by wrapping renderTransactions,
 * so dates survive sorting, searching and live-rate refreshes. The add-
 * expense form already defaults its date to today, so new entries are dated. */
(function pocketP1TransactionDates() {
  if (window.__pocketP1TxDates) return; window.__pocketP1TxDates = true;
  var dateFmt = null;
  try { dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) {}
  function formatTxDate(iso) {
    if (!iso) return '';
    try { return dateFmt ? dateFmt.format(new Date(iso + 'T12:00:00')) : iso; } catch (e) { return iso; }
  }
  function addDates() {
    try {
      var txs = (dashboardDetails && Array.isArray(dashboardDetails.transactions)) ? dashboardDetails.transactions : [];
      if (!txs.length) return;
      var used = {};
      document.querySelectorAll('.transactions-list li').forEach(function (item) {
        try {
          var nameEl = item.querySelector('.meta strong');
          var timeEl = item.querySelector('.time-stamp');
          if (!nameEl || !timeEl) return;
          var name = nameEl.textContent;
          var time = timeEl.textContent.trim();
          var tx = null;
          for (var i = 0; i < txs.length; i++) {
            if (used[i]) continue;
            if (txs[i].name === name && txs[i].time === time) { tx = txs[i]; used[i] = true; break; }
          }
          if (!tx) return;
          var dateText = formatTxDate(tx.date);
          item.dataset.date = tx.date || '';
          if (dateText && timeEl.textContent.indexOf(dateText) === -1) {
            timeEl.textContent = dateText + ' \u00B7 ' + time;
          }
        } catch (e) {}
      });
    } catch (err) { console.warn('Pocket P1-7 dates:', err); }
  }
  window.PocketTxDates = { addDates: addDates, format: formatTxDate };
  window.addEventListener('load', function () {
    try {
      addDates();
      var origRender = renderTransactions;
      renderTransactions = function () {
        origRender();
        try { addDates(); } catch (e) {}
      };
    } catch (err) { console.warn('Pocket P1-7 dates (load):', err); }
  });
})();

/* Pocket P1-8 — Full JSON backup / import (12 Dec 2026).
 * Pocket data lived only in localStorage. This module adds a visible
 * "Backup JSON" button (next to the sort button) that downloads every
 * Pocket localStorage key — dashboard, budget, accounts, profile photo,
 * per-field mirror, onboarding and rates — as one pocket-backup-*.json
 * file, and an "Import JSON" button that validates a backup (app must be
 * Pocket, keys must be strings) and restores it after an in-app confirm,
 * then reloads. Invalid files are rejected with an error, never applied. */
(function pocketP1JsonBackup() {
  if (window.__pocketP1JsonBackup) return; window.__pocketP1JsonBackup = true;
  function collectKeys() {
    var keys = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (!key) continue;
        if (key.indexOf('fintech-dashboard-') === 0 || key.indexOf('pocket') === 0) keys[key] = localStorage.getItem(key);
      }
    } catch (e) {}
    return keys;
  }
  function download(filename, text) {
    var blob = new Blob([text], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 500);
  }
  /* Pocket encrypted backup crypto:start (17 Dec 2026, security round 3).
   * Password-encrypted backup envelope: PBKDF2-SHA-256 (>=210k iterations,
   * random 16-byte salt) derives an AES-GCM-256 key; random 12-byte IV.
   * The plaintext is the same version-1 payload plain export writes, so
   * validateBackup (H3 key whitelist) still runs after decryption. */
  var ENCRYPTED_BACKUP_FORMAT = 'pocket-encrypted-backup';
  var BACKUP_PBKDF2_ITERATIONS = 210000;
  function bytesToBase64(bytes) {
    var binary = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  }
  function base64ToBytes(text) {
    var binary = atob(String(text));
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  function isEncryptedBackup(data) {
    return !!(data && typeof data === 'object' && data.app === 'Pocket' &&
      data.encrypted === true && data.format === ENCRYPTED_BACKUP_FORMAT);
  }
  function checkBackupPassword(password) {
    var pw = String(password || '');
    if (pw.length < 8) return { ok: false, error: 'Use a password of at least 8 characters.' };
    var classes = (/[a-z]/.test(pw) ? 1 : 0) + (/[A-Z]/.test(pw) ? 1 : 0) +
      (/[0-9]/.test(pw) ? 1 : 0) + (/[^A-Za-z0-9]/.test(pw) ? 1 : 0);
    if (pw.length < 12 || classes < 3) {
      return { ok: true, warning: 'This password is weak. A longer password with a mix of letters, numbers and symbols protects your backup much better.' };
    }
    return { ok: true };
  }
  function deriveBackupKey(password, salt, iterations) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode(String(password)), 'PBKDF2', false, ['deriveKey'])
      .then(function (material) {
        return crypto.subtle.deriveKey(
          { name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iterations },
          material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      });
  }
  function encryptBackupPayload(payload, password) {
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return deriveBackupKey(password, salt, BACKUP_PBKDF2_ITERATIONS).then(function (key) {
      return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key,
        new TextEncoder().encode(JSON.stringify(payload)));
    }).then(function (ciphertext) {
      return {
        app: 'Pocket', encrypted: true, format: ENCRYPTED_BACKUP_FORMAT, version: 2,
        exportedAt: payload.exportedAt || new Date().toISOString(),
        kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: BACKUP_PBKDF2_ITERATIONS, salt: bytesToBase64(salt) },
        cipher: { name: 'AES-GCM', iv: bytesToBase64(iv) },
        data: bytesToBase64(new Uint8Array(ciphertext))
      };
    });
  }
  function decryptBackupEnvelope(envelope, password) {
    if (!isEncryptedBackup(envelope)) return Promise.reject(new Error('That file is not an encrypted Pocket backup.'));
    var kdf = envelope.kdf || {}, cipher = envelope.cipher || {};
    var iterations = Number(kdf.iterations);
    var salt, iv, data;
    try { salt = base64ToBytes(kdf.salt); iv = base64ToBytes(cipher.iv); data = base64ToBytes(envelope.data); }
    catch (e) { return Promise.reject(new Error('That encrypted backup is damaged.')); }
    if (kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256' || cipher.name !== 'AES-GCM' ||
        !isFinite(iterations) || iterations < 100000 || iterations > 5000000 ||
        salt.length < 16 || iv.length !== 12 || !data.length) {
      return Promise.reject(new Error('That encrypted backup is damaged or uses unsupported settings.'));
    }
    return deriveBackupKey(password, salt, iterations).then(function (key) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, data);
    }).then(function (plaintext) {
      return JSON.parse(new TextDecoder().decode(plaintext));
    }).catch(function (err) {
      if (err && /damaged|unsupported|not an encrypted/.test(err.message || '')) throw err;
      throw new Error('Wrong password, or that backup file is damaged. Nothing was restored.');
    });
  }
  /* Pocket encrypted backup crypto:end */
  function exportBackup() {
    var keys = collectKeys();
    var payload = { app: 'Pocket', version: 1, exportedAt: new Date().toISOString(), keyCount: Object.keys(keys).length, keys: keys };
    var today = new Date().toISOString().slice(0, 10);
    download('pocket-backup-' + today + '.json', JSON.stringify(payload, null, 2));
    if (typeof window.PocketToast === 'function') window.PocketToast('Backup downloaded: ' + payload.keyCount + ' keys');
    return payload;
  }
  function validateBackup(data) {
    if (!data || typeof data !== 'object') return 'That file is not a Pocket backup.';
    if (data.app !== 'Pocket') return 'That file is not a Pocket backup (app is not Pocket).';
    if (!data.keys || typeof data.keys !== 'object') return 'That backup has no data to restore.';
    var names = Object.keys(data.keys);
    if (!names.length) return 'That backup is empty.';
    for (var i = 0; i < names.length; i++) {
      // Security (H3, 17 Dec 2026): all Tech-X-Ventures sites share one
      // origin, so a backup must only ever write Pocket's own keys --
      // never another product's data. Same prefixes export collects.
      if (names[i].indexOf('fintech-dashboard-') !== 0 && names[i].indexOf('pocket') !== 0) {
        return 'That backup contains data that does not belong to Pocket, so it was not restored.';
      }
      if (typeof data.keys[names[i]] !== 'string') return 'That backup is damaged (one of its entries is not text).';
    }
    return null;
  }
  function importBackupData(data) {
    var error = validateBackup(data);
    if (error) return { ok: false, error: error };
    try {
      Object.keys(data.keys).forEach(function (key) { localStorage.setItem(key, data.keys[key]); });
    } catch (e) { return { ok: false, error: 'Could not write the backup into this browser: ' + e.message }; }
    return { ok: true, keyCount: Object.keys(data.keys).length, exportedAt: data.exportedAt || '' };
  }
  function exportEncryptedBackup(password) {
    var keys = collectKeys();
    var payload = { app: 'Pocket', version: 1, exportedAt: new Date().toISOString(), keyCount: Object.keys(keys).length, keys: keys };
    return encryptBackupPayload(payload, password).then(function (envelope) {
      var today = new Date().toISOString().slice(0, 10);
      download('pocket-backup-' + today + '.json', JSON.stringify(envelope, null, 2));
      if (typeof window.PocketToast === 'function') window.PocketToast('Encrypted backup downloaded: ' + payload.keyCount + ' keys');
      return envelope;
    });
  }
  function makePasswordField(labelText, autocomplete) {
    var label = document.createElement('label');
    label.style.display = 'block'; label.style.margin = '12px 0 4px'; label.style.fontWeight = '600';
    label.textContent = labelText;
    var input = document.createElement('input');
    input.type = 'password'; input.autocomplete = autocomplete;
    input.style.width = '100%'; input.style.boxSizing = 'border-box';
    input.style.padding = '10px 12px'; input.style.borderRadius = '8px';
    input.style.border = '1px solid #cbd5e1'; input.style.fontSize = '16px';
    label.appendChild(input);
    return { label: label, input: input };
  }
  function confirmExportBackup() {
    var content = document.createElement('div');
    var intro = document.createElement('p');
    intro.textContent = 'Protect this backup with a password. You will need the same password to restore it, and there is no way to recover it if you forget it.';
    content.appendChild(intro);
    var pw = makePasswordField('Backup password', 'new-password');
    var confirm = makePasswordField('Confirm password', 'new-password');
    content.appendChild(pw.label); content.appendChild(confirm.label);
    var message = document.createElement('p');
    message.setAttribute('role', 'alert'); message.style.color = '#b91c1c'; message.style.minHeight = '1.2em';
    content.appendChild(message);
    var weakConfirmed = false, plainConfirmed = false;
    function resetConfirmations() {
      weakConfirmed = false; plainConfirmed = false;
      downloadBtn.textContent = 'Download encrypted backup';
      plainBtn.textContent = 'Download without password';
    }
    pw.input.addEventListener('input', resetConfirmations);
    confirm.input.addEventListener('input', resetConfirmations);
    var actions = document.createElement('div');
    actions.className = 'dialog-actions';
    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button'; cancelBtn.className = 'secondary-btn'; cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', function () { if (dialog.open) dialog.close(); });
    var downloadBtn = document.createElement('button');
    downloadBtn.type = 'button'; downloadBtn.className = 'primary-btn'; downloadBtn.textContent = 'Download encrypted backup';
    downloadBtn.addEventListener('click', function () {
      message.textContent = '';
      if (pw.input.value !== confirm.input.value) { message.textContent = 'The two passwords do not match.'; return; }
      var check = checkBackupPassword(pw.input.value);
      if (!check.ok) { message.textContent = check.error; return; }
      if (check.warning && !weakConfirmed) {
        weakConfirmed = true;
        message.textContent = check.warning + ' Tap "Use this password anyway" only if you are sure.';
        downloadBtn.textContent = 'Use this password anyway';
        return;
      }
      downloadBtn.disabled = true; downloadBtn.textContent = 'Encrypting...';
      exportEncryptedBackup(pw.input.value).then(function () {
        if (dialog.open) dialog.close();
      }).catch(function () {
        downloadBtn.disabled = false; downloadBtn.textContent = 'Download encrypted backup';
        message.textContent = 'Could not encrypt the backup in this browser. Nothing was downloaded.';
      });
    });
    actions.appendChild(cancelBtn); actions.appendChild(downloadBtn);
    content.appendChild(actions);
    var plainWarning = document.createElement('p');
    plainWarning.style.marginTop = '16px';
    plainWarning.textContent = 'Without a password, anyone who gets the backup file can read everything in it, including your financial data and your profile photo.';
    content.appendChild(plainWarning);
    var plainBtn = document.createElement('button');
    plainBtn.type = 'button'; plainBtn.className = 'secondary-btn'; plainBtn.textContent = 'Download without password';
    plainBtn.addEventListener('click', function () {
      if (!plainConfirmed) {
        plainConfirmed = true;
        message.textContent = 'This backup will not be encrypted. Store it somewhere private and do not share it.';
        plainBtn.textContent = 'Download unencrypted anyway';
        return;
      }
      if (dialog.open) dialog.close();
      exportBackup();
    });
    content.appendChild(plainBtn);
    openDialog('Download backup', content);
    setTimeout(function () { pw.input.focus(); }, 50);
  }
  function showRestoreConfirm(data) {
    var content = document.createElement('div');
    var count = Object.keys(data.keys).length;
    var summary = document.createElement('p');
    summary.textContent = 'This backup has ' + count + ' keys' + (data.exportedAt ? ' exported on ' + String(data.exportedAt).slice(0, 10) : '') + '.';
    var replaceNote = document.createElement('p');
    replaceNote.textContent = 'Restoring it replaces all Pocket data in this browser. Keep your current data? Export a backup first if you have not already.';
    content.appendChild(summary); content.appendChild(replaceNote);
    var actions = document.createElement('div');
    actions.className = 'dialog-actions';
    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button'; cancelBtn.className = 'secondary-btn'; cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', function () { if (dialog.open) dialog.close(); });
    var restoreBtn = document.createElement('button');
    restoreBtn.type = 'button'; restoreBtn.className = 'primary-btn'; restoreBtn.textContent = 'Restore backup';
    restoreBtn.addEventListener('click', function () {
      var result = importBackupData(data);
      if (!result.ok) {
        if (typeof window.PocketToast === 'function') window.PocketToast(result.error);
        if (dialog.open) dialog.close();
        return;
      }
      if (dialog.open) dialog.close();
      location.reload();
    });
    actions.appendChild(cancelBtn); actions.appendChild(restoreBtn);
    content.appendChild(actions);
    openDialog('Import backup', content);
  }
  function showImportError(error) {
    var content = document.createElement('div');
    var p = document.createElement('p');
    p.className = 'dialog-error'; p.style.color = '#b91c1c'; p.textContent = error;
    var hint = document.createElement('p');
    hint.textContent = 'Choose a pocket-backup-*.json file exported from Pocket.';
    content.appendChild(p); content.appendChild(hint);
    openDialog('Import backup', content);
  }
  function promptImportPassword(envelope) {
    var content = document.createElement('div');
    var intro = document.createElement('p');
    intro.textContent = 'This backup is password-protected. Enter its password to continue.';
    content.appendChild(intro);
    var pw = makePasswordField('Backup password', 'current-password');
    content.appendChild(pw.label);
    var message = document.createElement('p');
    message.setAttribute('role', 'alert'); message.style.color = '#b91c1c'; message.style.minHeight = '1.2em';
    content.appendChild(message);
    var actions = document.createElement('div');
    actions.className = 'dialog-actions';
    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button'; cancelBtn.className = 'secondary-btn'; cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', function () { if (dialog.open) dialog.close(); });
    var unlockBtn = document.createElement('button');
    unlockBtn.type = 'button'; unlockBtn.className = 'primary-btn'; unlockBtn.textContent = 'Unlock backup';
    function unlock() {
      if (!pw.input.value) { message.textContent = 'Enter the backup password.'; return; }
      unlockBtn.disabled = true; unlockBtn.textContent = 'Unlocking...';
      decryptBackupEnvelope(envelope, pw.input.value).then(function (data) {
        var error = validateBackup(data);
        if (error) { showImportError(error); return; }
        showRestoreConfirm(data);
      }).catch(function (err) {
        unlockBtn.disabled = false; unlockBtn.textContent = 'Unlock backup';
        message.textContent = err && err.message ? err.message : 'Wrong password, or that backup file is damaged. Nothing was restored.';
        pw.input.select();
      });
    }
    unlockBtn.addEventListener('click', unlock);
    pw.input.addEventListener('keydown', function (e) { if (e.key === 'Enter') unlock(); });
    actions.appendChild(cancelBtn); actions.appendChild(unlockBtn);
    content.appendChild(actions);
    openDialog('Import backup', content);
    setTimeout(function () { pw.input.focus(); }, 50);
  }
  window.PocketBackup = { exportBackup: exportBackup, exportEncryptedBackup: exportEncryptedBackup, importBackupData: importBackupData, validateBackup: validateBackup, collectKeys: collectKeys, encryptBackupPayload: encryptBackupPayload, decryptBackupEnvelope: decryptBackupEnvelope, isEncryptedBackup: isEncryptedBackup, checkBackupPassword: checkBackupPassword };
  window.addEventListener('load', function () {
    try {
      var sortBtn = document.querySelector('.sort-btn');
      if (!sortBtn || !sortBtn.parentNode) return;
      var container = sortBtn.parentNode;
      if (container.querySelector('.pocket-backup-btn')) return;
      var backupBtn = document.createElement('button');
      backupBtn.type = 'button';
      backupBtn.className = 'sort-btn pocket-backup-btn';
      backupBtn.textContent = 'Backup JSON';
      backupBtn.setAttribute('aria-label', 'Download a full JSON backup of Pocket');
      backupBtn.addEventListener('click', function () { try { confirmExportBackup(); } catch (e) {} });
      container.appendChild(backupBtn);
      var fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'application/json,.json';
      fileInput.className = 'pocket-import-input';
      fileInput.style.display = 'none';
      fileInput.setAttribute('aria-label', 'Choose a Pocket backup file to import');
      container.appendChild(fileInput);
      var importBtn = document.createElement('button');
      importBtn.type = 'button';
      importBtn.className = 'sort-btn pocket-import-btn';
      importBtn.textContent = 'Import JSON';
      importBtn.setAttribute('aria-label', 'Import a Pocket JSON backup');
      importBtn.addEventListener('click', function () { fileInput.click(); });
      container.appendChild(importBtn);
      fileInput.addEventListener('change', function () {
        var file = fileInput.files && fileInput.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          var data = null, parseError = null;
          try { data = JSON.parse(String(reader.result)); } catch (e) { parseError = 'That file is not valid JSON.'; }
          if (parseError) { showImportError(parseError); return; }
          if (isEncryptedBackup(data)) { promptImportPassword(data); return; }
          var error = validateBackup(data);
          if (error) { showImportError(error); return; }
          showRestoreConfirm(data);
        };
        reader.readAsText(file);
        fileInput.value = '';
      });
    } catch (err) { console.warn('Pocket P1-8 JSON backup:', err); }
  });
})();

/* Pocket P1-9 — Signed sort (12 Dec 2026).
 * The sort button only cycled absolute amounts, so income and expenses
 * were mixed by size and the sign was ignored. This module adds a sort
 * menu next to it: newest / oldest by date, income first or expenses
 * first by SIGNED amount (so a \u2212\u20B9500 expense sorts below a +\u20B9200
 * deposit, not above it), and amount low/high. The choice survives
 * re-renders by wrapping sortTransactions; the old button still works and
 * resets the menu to match. */
(function pocketP1SignedSort() {
  if (window.__pocketP1SignedSort) return; window.__pocketP1SignedSort = true;
  var mode = 'default';
  function signedAmount(item) {
    var value = Number(item.dataset.amount) || 0;
    var amountEl = item.querySelector('.amount');
    var negative = amountEl && amountEl.classList.contains('negative');
    return negative ? -value : value;
  }
  function applySort() {
    try {
      if (!transactionList) return;
      if (mode === 'default') return;
      var items = Array.prototype.slice.call(transactionList.children);
      if (mode === 'signed-income') items.sort(function (a, b) { return signedAmount(b) - signedAmount(a); });
      else if (mode === 'signed-expense') items.sort(function (a, b) { return signedAmount(a) - signedAmount(b); });
      else if (mode === 'date-asc') items.sort(function (a, b) { return (a.dataset.date || '').localeCompare(b.dataset.date || '') || (Number(a.dataset.created) - Number(b.dataset.created)); });
      else if (mode === 'date-desc') items.sort(function (a, b) { return (b.dataset.date || '').localeCompare(a.dataset.date || '') || (Number(b.dataset.created) - Number(a.dataset.created)); });
      else if (mode === 'amount-asc') items.sort(function (a, b) { return (Number(a.dataset.amount) || 0) - (Number(b.dataset.amount) || 0); });
      else if (mode === 'amount-desc') items.sort(function (a, b) { return (Number(b.dataset.amount) || 0) - (Number(a.dataset.amount) || 0); });
      else return;
      items.forEach(function (item) { transactionList.appendChild(item); });
    } catch (err) { console.warn('Pocket P1-9 sort:', err); }
  }
  window.PocketSort = { apply: applySort, getMode: function () { return mode; } };
  window.addEventListener('load', function () {
    try {
      var sortBtn = document.querySelector('.sort-btn');
      if (!sortBtn || !sortBtn.parentNode) return;
      var container = sortBtn.parentNode;
      if (container.querySelector('#pocket-sort-select')) return;
      var select = document.createElement('select');
      select.id = 'pocket-sort-select';
      select.className = 'sort-btn pocket-sort-select';
      select.setAttribute('aria-label', 'Sort transactions');
      var options = [
        ['default', 'Sort: newest first'],
        ['date-asc', 'Date: oldest first'],
        ['signed-income', 'Signed: income first'],
        ['signed-expense', 'Signed: expenses first'],
        ['amount-asc', 'Amount: low to high'],
        ['amount-desc', 'Amount: high to low']
      ];
      options.forEach(function (pair) {
        var opt = document.createElement('option');
        opt.value = pair[0]; opt.textContent = pair[1];
        select.appendChild(opt);
      });
      select.addEventListener('change', function () {
        mode = select.value;
        try {
          if (mode === 'amount-asc' || mode === 'amount-desc') sortMode = mode;
          else if (mode === 'default') sortMode = 'default';
          else sortMode = 'default';
          if (sortBtn) sortBtn.textContent = mode === 'amount-asc' ? 'Amount: low to high' : mode === 'amount-desc' ? 'Amount: high to low' : 'Sort by';
        } catch (e) {}
        applySort();
      });
      container.appendChild(select);
      sortBtn.addEventListener('click', function () {
        setTimeout(function () {
          try {
            mode = sortMode === 'amount-asc' ? 'amount-asc' : sortMode === 'amount-desc' ? 'amount-desc' : 'default';
            select.value = mode;
          } catch (e) {}
        }, 0);
      });
      var origSort = sortTransactions;
      sortTransactions = function () {
        origSort();
        try { applySort(); } catch (e) {}
      };
    } catch (err) { console.warn('Pocket P1-9 sort (load):', err); }
  });
})();

/* Pocket P2-2 — Visible CSV Export (12 Dec 2026).
 * CSV export already existed, but only behind the "\u22EF" Spending options
 * menu, so most people never found it. This module adds a visible
 * "Export CSV" button next to the sort button. It downloads the same
 * transactions as CSV (Merchant, Category, Amount in USD with its sign,
 * Date, Time) using the app's own CSV escaping, including the Date column
 * the hidden export lacked. */
(function pocketP2CsvExport() {
  if (window.__pocketP2CsvExport) return; window.__pocketP2CsvExport = true;
  function exportCsv() {
    try {
      var txs = (dashboardDetails && Array.isArray(dashboardDetails.transactions)) ? dashboardDetails.transactions : [];
      var rows = txs.map(function (tx) {
        return [tx.name || '', tx.category || '', (typeof tx.amount === 'number' ? tx.amount.toFixed(2) : ''), tx.date || '', tx.time || ''];
      });
      downloadCsv('transactions.csv', ['Merchant', 'Category', 'Amount (USD)', 'Date', 'Time'], rows);
      if (typeof window.PocketToast === 'function') window.PocketToast('CSV downloaded: ' + rows.length + ' transaction' + (rows.length === 1 ? '' : 's'));
      return rows.length;
    } catch (err) { console.warn('Pocket P2-2 CSV export:', err); return 0; }
  }
  window.PocketCsvExport = exportCsv;
  window.addEventListener('load', function () {
    try {
      var sortBtn = document.querySelector('.sort-btn');
      if (!sortBtn || !sortBtn.parentNode) return;
      var container = sortBtn.parentNode;
      container.style.flexWrap = 'wrap';
      if (container.querySelector('.pocket-csv-btn')) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sort-btn pocket-csv-btn';
      btn.textContent = 'Export CSV';
      btn.setAttribute('aria-label', 'Download transactions as a CSV file');
      btn.addEventListener('click', function () { exportCsv(); });
      container.appendChild(btn);
    } catch (err) { console.warn('Pocket P2-2 CSV export (load):', err); }
  });
})();

/* Pocket P2-2 fix (12 Dec 2026): the first P2-2 version called a
 * downloadCsv() helper that does not exist in this file — the hidden
 * export builds its CSV inline. This fix replaces the Export CSV button
 * with a clone (dropping the broken listener) and wires a correct CSV
 * download built the same way as the hidden export: quoted cells, a
 * formula guard for strings, a UTF-8 BOM, and the amount as a number so
 * negative amounts are not mangled by the guard. It also replaces
 * window.PocketCsvExport with the corrected function. */
(function pocketP2CsvExportFix() {
  if (window.__pocketP2CsvExportFix) return; window.__pocketP2CsvExportFix = true;
  function csvCell(field) {
    var text = String(field);
    var guarded = typeof field === 'string' && /^[=+\-@\t\r]/.test(text) ? "'" + text : text;
    return '"' + guarded.replace(/"/g, '""') + '"';
  }
  function exportCsvFixed() {
    try {
      var txs = (dashboardDetails && Array.isArray(dashboardDetails.transactions)) ? dashboardDetails.transactions : [];
      var header = ['Merchant', 'Category', 'Amount (USD)', 'Date', 'Time'];
      var rows = txs.map(function (tx) { return [tx.name || '', tx.category || '', tx.amount, tx.date || '', tx.time || '']; });
      var csv = [header].concat(rows).map(function (row) { return row.map(csvCell).join(','); }).join('\r\n');
      var url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
      var a = document.createElement('a');
      a.href = url; a.download = 'transactions.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      if (typeof window.PocketToast === 'function') window.PocketToast('CSV downloaded: ' + rows.length + ' transaction' + (rows.length === 1 ? '' : 's'));
      return rows.length;
    } catch (err) { console.warn('Pocket P2-2 CSV export (fixed):', err); return 0; }
  }
  window.PocketCsvExport = exportCsvFixed;
  window.addEventListener('load', function () {
    try {
      var btn = document.querySelector('.pocket-csv-btn');
      if (!btn || !btn.parentNode) return;
      var clone = btn.cloneNode(true);
      btn.parentNode.replaceChild(clone, btn);
      clone.addEventListener('click', function () { exportCsvFixed(); });
    } catch (err) { console.warn('Pocket P2-2 CSV fix (load):', err); }
  });
})();

/* Pocket P2-3 — Accessibility (12 Dec 2026).
 * The app already had focus outlines, labelled search and chart bars with
 * text alternatives. What was missing: no way to skip past the sidebar,
 * no landmark for the main content, balance changes were silent for
 * screen readers, and the onboarding overlay could not be closed with
 * Escape. This module adds a skip link (visible on focus), marks the
 * dashboard as the main landmark, announces balance and demo-badge
 * changes via live regions, labels the transaction list, and makes
 * Escape close the onboarding overlay. */
(function pocketP2Accessibility() {
  if (window.__pocketP2A11y) return; window.__pocketP2A11y = true;
  var style = document.createElement('style');
  style.textContent = '.pocket-skip-link{position:fixed;top:-60px;left:16px;z-index:10001;background:#111827;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-size:14px;transition:top .15s ease;}' +
    '.pocket-skip-link:focus{top:12px;color:#fff;outline:3px solid rgba(13,79,216,.45);outline-offset:2px;}' +
    '@media (prefers-reduced-motion: reduce){.pocket-skip-link{transition:none;}}';
  document.head.appendChild(style);
  var skip = document.createElement('a');
  skip.className = 'pocket-skip-link';
  skip.href = '#main-content';
  skip.textContent = 'Skip to main content';
  if (document.body.firstChild) document.body.insertBefore(skip, document.body.firstChild);
  else document.body.appendChild(skip);
  window.addEventListener('load', function () {
    try {
      var main = document.querySelector('.dashboard');
      if (main) {
        main.id = 'main-content';
        main.setAttribute('tabindex', '-1');
        if (!main.getAttribute('role')) main.setAttribute('role', 'main');
      }
      var balanceValue = document.querySelector('.balance-value');
      if (balanceValue) balanceValue.setAttribute('aria-live', 'polite');
      var budgetSummary = document.querySelector('.budget-summary');
      if (budgetSummary) budgetSummary.setAttribute('aria-live', 'polite');
      var list = document.querySelector('.transactions-list');
      if (list) list.setAttribute('aria-label', 'Transactions');
      var badge = document.querySelector('#demo-badge');
      if (badge) badge.setAttribute('role', 'status');
      document.addEventListener('keydown', function (ev) {
        if (ev.key !== 'Escape') return;
        var overlay = document.querySelector('#pocket-onboarding-v2');
        if (!overlay) return;
        try {
          var skipBtn = overlay.querySelector('#pob-skip');
          if (skipBtn) skipBtn.click();
        } catch (e) {}
      });
    } catch (err) { console.warn('Pocket P2-3 accessibility:', err); }
  });
})();

/* Pocket P2-4 — Welcome banner (12 Dec 2026).
 * Returning users got no greeting beyond the static dashboard. This
 * module shows a dismissible banner under the top bar on return visits:
 * "Welcome back, Alex" with the current balance and this month's
 * transaction count, plus an Add expense shortcut. It never appears on a
 * first visit (while onboarding is incomplete) and, once dismissed, stays
 * away for 7 days. Escape also dismisses it. */
(function pocketP2WelcomeBanner() {
  if (window.__pocketP2WelcomeBanner) return; window.__pocketP2WelcomeBanner = true;
  var KEY = 'pocketWelcomeBannerDismissed';
  window.addEventListener('load', function () {
    try {
      var onboarding = null;
      try { onboarding = JSON.parse(localStorage.getItem('pocketOnboardingV2') || 'null'); } catch (e) {}
      if (!onboarding || !onboarding.completed) return;
      var dismissed = null;
      try { dismissed = localStorage.getItem(KEY); } catch (e) {}
      if (dismissed) {
        var days = (Date.now() - new Date(dismissed + 'T00:00:00').getTime()) / 86400000;
        if (days < 7) return;
      }
      var topbar = document.querySelector('.topbar');
      if (!topbar || document.querySelector('.pocket-welcome-banner')) return;
      var name = (dashboardDetails && dashboardDetails.name) || 'there';
      var month = periodKey(new Date());
      var count = 0;
      try {
        (dashboardDetails.transactions || []).forEach(function (tx) { if (transactionPeriodKey(tx) === month) count++; });
      } catch (e) {}
      var banner = document.createElement('div');
      banner.className = 'pocket-welcome-banner';
      banner.setAttribute('role', 'status');
      banner.style.cssText = 'display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:#eef2ff;border:1px solid #c7d2fe;border-radius:12px;padding:10px 14px;margin:12px 0;font-size:14px;color:#1e293b;';
      var text = document.createElement('span');
      text.style.cssText = 'flex:1;min-width:200px;';
      text.textContent = 'Welcome back, ' + name + ' \u2014 balance ' + formatDashboardCurrency(balance) + ' \u00B7 ' + count + ' transaction' + (count === 1 ? '' : 's') + ' this month.';
      var addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'primary-btn pocket-welcome-add';
      addBtn.textContent = 'Add expense';
      addBtn.addEventListener('click', function () { try { showAddExpenseDialog(); } catch (e) {} });
      var dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'secondary-btn pocket-welcome-dismiss';
      dismissBtn.textContent = '\u00D7 Dismiss';
      dismissBtn.setAttribute('aria-label', 'Dismiss welcome banner');
      var dismiss = function () {
        try { localStorage.setItem(KEY, new Date().toISOString().slice(0, 10)); } catch (e) {}
        if (banner.parentNode) banner.parentNode.removeChild(banner);
      };
      dismissBtn.addEventListener('click', dismiss);
      banner.appendChild(text); banner.appendChild(addBtn); banner.appendChild(dismissBtn);
      topbar.insertAdjacentElement('afterend', banner);
      document.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape' && document.querySelector('.pocket-welcome-banner')) dismiss();
      });
    } catch (err) { console.warn('Pocket P2-4 welcome banner:', err); }
  });
})();

/* Pocket P2-7 — Demo persona (12 Dec 2026).
 * The demo only ever showed Alex. This module adds a "Demo persona"
 * switcher in the sidebar: Alex (the original demo), Priya (a student
 * in INR — \u20B932,400 balance, \u20B930,000 monthly budget, small INR
 * expenses), and Empty (start from zero). Alex and Empty use the app's
 * own reset; Priya clones the saved dashboard, rewrites it in INR and
 * saves it through the app's own save, then reloads. The active persona
 * is remembered in pocketPersona. */
(function pocketP2DemoPersona() {
  if (window.__pocketP2DemoPersona) return; window.__pocketP2DemoPersona = true;
  function inrToStore(inr) {
    try { var rate = getCurrencyRate('INR'); return round6(inr / rate); } catch (e) { return round6(inr / 92.57); }
  }
  function loadPriya() {
    try {
      var current = null;
      try { current = JSON.parse(localStorage.getItem('fintech-dashboard-details') || 'null'); } catch (e) {}
      if (!current || typeof current !== 'object') current = dashboardDetails;
      if (!current || typeof current !== 'object') return false;
      var today = todayIsoDate();
      var priya = JSON.parse(JSON.stringify(current));
      priya.name = 'Priya';
      priya.currency = 'INR';
      priya.isDemo = true;
      priya.balance = inrToStore(32400);
      priya.savings = inrToStore(8000);
      priya.budgetLimit = inrToStore(30000);
      priya.budgetSpent = inrToStore(4200);
      priya.transactions = [
        { name: 'Swiggy', category: 'Food', amount: inrToStore(-299), date: today, time: '12:30 PM' },
        { name: 'Metro card', category: 'Transport', amount: inrToStore(-60), date: today, time: '9:05 AM' },
        { name: 'Bookstore', category: 'Shopping', amount: inrToStore(-499), date: today, time: '6:40 PM' },
        { name: 'Chai point', category: 'Food', amount: inrToStore(-40), date: today, time: '4:15 PM' },
        { name: 'Monthly allowance', category: 'Deposit', amount: inrToStore(5000), date: today, time: '8:00 AM' }
      ];
      saveLocalValue('fintech-dashboard-details', priya);
      saveLocalValue('fintech-dashboard-budget', priya.budgetLimit);
      try { localStorage.setItem('pocketPersona', 'priya'); } catch (e) {}
      return true;
    } catch (err) { console.warn('Pocket P2-7 Priya:', err); return false; }
  }
  window.PocketPersona = { loadPriya: loadPriya };
  window.addEventListener('load', function () {
    try {
      var nav = document.querySelector('.sidebar-nav');
      if (!nav || document.querySelector('.pocket-persona')) return;
      var active = null;
      try { active = localStorage.getItem('pocketPersona'); } catch (e) {}
      var box = document.createElement('div');
      box.className = 'pocket-persona';
      box.style.cssText = 'margin:16px 12px 0;padding:12px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc;';
      var label = document.createElement('p');
      label.textContent = 'Demo persona';
      label.style.cssText = 'margin:0 0 8px;font-size:12px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:.04em;';
      box.appendChild(label);
      var personas = [
        ['alex', 'Alex \u2014 demo'],
        ['priya', 'Priya \u2014 student \u00B7 \u20B9'],
        ['empty', 'Empty \u2014 start fresh']
      ];
      personas.forEach(function (pair) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pocket-persona-btn';
        btn.dataset.persona = pair[0];
        btn.textContent = pair[1];
        btn.setAttribute('aria-pressed', active === pair[0] ? 'true' : 'false');
        btn.style.cssText = 'display:block;width:100%;text-align:left;margin:0 0 6px;padding:8px 10px;border-radius:8px;border:1px solid #cbd5e1;background:' + (active === pair[0] ? '#e0e7ff' : '#fff') + ';cursor:pointer;font-size:13px;';
        btn.addEventListener('click', function () {
          try { localStorage.setItem('pocketPersona', pair[0]); } catch (e) {}
          if (pair[0] === 'priya') {
            if (loadPriya()) location.reload();
            else if (typeof window.PocketToast === 'function') window.PocketToast('Could not load the Priya demo.');
          } else if (pair[0] === 'empty') {
            try { window.PocketReset(true); } catch (e) { location.reload(); }
          } else {
            try { window.PocketReset(false); } catch (e) { location.reload(); }
          }
        });
        box.appendChild(btn);
      });
      nav.insertAdjacentElement('afterend', box);
      try { renderDemoBadge(); } catch (e) {} // sync badge + persona state now the box exists
    } catch (err) { console.warn('Pocket P2-7 demo persona:', err); }
  });
})();

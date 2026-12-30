# rigledger-site

The RigLedger landing site, served by GitHub Pages at https://rigledger.gsa-company.com.

Plain HTML and one CSS file. No build step, no framework, no analytics. The only JavaScript is the
Kit form embeds, `ifta-calc.js` on the IFTA calculator page, and the few lines on `/how-to-calculate-ifta` that load the
YouTube player when a visitor presses play (`privacy.html` promises nothing loads before that).

## Pages

| File | URL | Purpose |
|---|---|---|
| `index.html` | `/` | What RigLedger is, the three products with store links, the free Cost Per Mile Lite signup, About. |
| `ifta-calculator.html` | `/ifta-calculator` | Free, ungated IFTA calculator (miles and gallons by jurisdiction in, by date range where a rate changed mid-quarter; fleet MPG, per-state tax/credit, KY/VA surcharges, total out), the IFTA reminder opt-in, and an IFTA FAQ. **No store links, prices, or buy buttons** (same guard as `/free`, so it can be shared where store links are barred); it links to our own guide pages and `/ifta-app`, and carries no iPhone app banner. Saves the visitor's lines in their own browser (localStorage). |
| `ifta-thanks.html` | `/ifta-thanks` | Where the IFTA reminder opt-in lands: confirm-your-email step (the confirmation email delivers the checklist), then one offer (listing b on Etsy, UTM-tagged, no price). Marked `noindex` and left out of the sitemap, like `/bonus`. |
| `ifta-rates.html` | `/ifta-rates` | Diesel rate for every state and province, mid-quarter changes, last quarter's rate. **Generated**: never edit it by hand (see "IFTA rates"). |
| `ifta-due-dates.html` | `/ifta-due-dates` | Due dates through January 2028 (weekends moved), late-filing cost, and the calendar file `ifta-due-dates-2027.ics`. |
| `how-to-file-ifta.html` | `/how-to-file-ifta` | The return in six steps. |
| `how-to-calculate-ifta.html` | `/how-to-calculate-ifta` | Worked four-state example; its numbers match what the calculator returns. |
| `ifta-mileage-log.html` | `/ifta-mileage-log` | Printable trip log (print styles hide everything but the sheet) and `ifta-mileage-log.csv`. |
| `ifta-app.html` | `/ifta-app` | What the app does, the waitlist, three real screens. Store badges replace the waitlist (see "App launch day"). |
| `support.html`, `ifta-app-privacy.html` | `/support`, `/ifta-app-privacy` | App support and the app's privacy policy (both named in the store listings). |
| `bonus.html` | `/bonus` | Bonus pack claim page linked from the last page of every delivery PDF. **No store links, prices, or buy buttons on this page** (Etsy policy: buyers reach it from a purchased file, so it must not read as a way around Etsy fees). Marked `noindex`. |
| `privacy.html` | `/privacy` | Plain privacy notice. |
| `404.html` | any missing path | GitHub Pages serves this automatically. |

Supporting files: `style.css`, `favicon.svg`, `ifta-calc.js` (calculator math + page wiring),
`ifta-rates.json` (the quarter's IFTA rate table, generated: see below), `img/` (real product screenshots, resized only),
`CNAME` (custom domain), `robots.txt`, `sitemap.xml`, `.nojekyll` (tells Pages to serve files as-is).

## Deploy

Push to `main`. GitHub Pages is configured to serve the root of `main`; the `CNAME` file keeps the
custom domain attached. There is nothing to build. Changes are live within a minute or two.

## Kit form placeholders

Two HTML comments mark where the Kit embed scripts go. Replace each comment with the embed
script Kit gives you for that form, and delete the `form loads here` paragraph beneath it.

| Placeholder | File | Kit form |
|---|---|---|
| `<!-- KIT_FORM_CPM_LITE -->` | `index.html`, inside `<div class="signup" id="cpm-lite-form">` | `cpm-lite` (incentive: `RigLedger-Cost-Per-Mile-Lite.zip`, tag `source:cpm-lite`) |
| `<!-- KIT_FORM_BONUS -->` | `bonus.html`, inside `<div class="signup" id="bonus-form">` | `bonus-pack` (incentive: `RigLedger-Bonus-Pack.zip`, tag `source:bonus`) |

The yellow dashed box (`.signup`) stays; the Kit form renders inside it.

The IFTA reminder form works differently: `ifta-calculator.html` carries its own email form,
`<form id="ifta-optin" ... data-kit-form="10117092">` (Kit form "RigLedger - IFTA reminders", live 2026-10-29). That
id is the whole hookup: `ifta-calc.js` posts the email to `https://app.kit.com/forms/<id>/subscriptions` and sends the subscriber to
`/ifta-thanks` only when Kit answers with JSON `"status": "success"` (the same reply Kit's own embed script reads).
`"quarantined"` (Kit's bot check) and a network failure fall back to a plain form post, so Kit shows its own page; any
other answer shows Kit's error message under the form and keeps the visitor on the page. While it says `TODO`, a
submit only shows a "list opens soon" note and sends nothing. The form's box ships `hidden` and `ifta-calc.js`
reveals it, so a visitor without JavaScript never sees a form that would post to the page itself (a 405 on GitHub
Pages). Do not swap before every item in "Going live" below is done: the page and the thank-you page promise what
those items deliver.

## Going live (IFTA calculator)

The calculator is built on the local branch `ifta-calculator`.

**Status 2026-10-28:** with Ryan's OK, the calculator, the rates file and the app pages went live ahead of the Kit
pieces. The whole reminder box (`<section class="optin-box" ... hidden>`) ships hidden, so the live page promises
nothing that isn't set up yet. Items 2-7 below are still owed before the reminder box can turn on. At the swap in
item 7, also remove `hidden` from that section, then push.

**Status 2026-10-29:** Ryan re-approved the email copy. Item 4 is DONE: the four 2027 reminders are scheduled in Kit
(broadcasts 26687484, 26687485, 26687487, 26687488, 8:00 AM Central, to the segment `IFTA calculator sign-ups`
alone) by rigledger `ledger/ifta_reminders_schedule.py 2027 --apply` on the NAS. Item 6 is DONE: timer
`jarvis-rigledger-ifta-reminders` (daily 12:45 UTC) is live, its first run passed, and `REMINDERS_LIVE_FROM` is set.
Item 5's copy is drafted (email README 3.1). **LIVE 2026-10-29 (main df0eaeb):** items 7-8 passed, locally and on the live
page, with exactly one POST to app.kit.com (200) and the move to /ifta-thanks. The local run's one confirmation email
matched the approved copy, and its button ended at the 5482-byte checklist PDF. Items 2-3 DONE after Ryan's Kit login: form 10117092 (confirmation
email = the approved copy, download = the checklist PDF, redirect /ifta-thanks), segment 602822. Then 7 and 8.
(An unused tag `source:ifta-calculator` was created before the free plan's no-tagging limit was found; it's harmless.)

These are hard prerequisites, in this order, before the `TODO` swap:

1. Ryan's OK after a fresh review of the branch.
2. **Kit form**: a new form (not the Cost Per Mile Lite form), email only, after-subscribe redirect
   `https://rigledger.gsa-company.com/ifta-thanks`. The free plan's forms can't add a tag (Kit rules need the Creator
   plan), so the audience is the Kit segment `IFTA calculator sign-ups` = subscribed to this form. DONE 10/29: form
   10117092, segment 602822.
3. **Incentive email with the checklist**: the form's confirmation (incentive) email turned on, with
   `rigledger/products/ifta-checklist/RigLedger-IFTA-Quarter-End-Checklist.pdf` as the download. `/ifta-thanks` tells
   the subscriber the button in that email confirms them and downloads the checklist.
4. **All four 2027 reminder broadcasts, scheduled now**, each to the segment `IFTA calculator sign-ups` alone (no tag, second
   segment or exclusion). A reminder's subject contains `IFTA` and `due` or `reminder`, never `rates` (the reminder
   check enforces both; the drafts in rigledger `marketing/emails/ifta-funnel/README.md` already comply). Each goes out
   10 days before the weekend-shifted due date (`python ledger/ifta_reminders_check.py plan 2027` in the rigledger repo
   prints these):

   | Return | Due | Send the reminder | Schedule by |
   |---|---|---|---|
   | 4th quarter 2026 | Mon Feb 1, 2027 | Fri Jan 22, 2027 | Fri Jan 8, 2027 |
   | 1st quarter 2027 | Fri Apr 30, 2027 | Tue Apr 20, 2027 | Tue Apr 6, 2027 |
   | 2nd quarter 2027 | Mon Aug 2, 2027 | Fri Jul 23, 2027 | Fri Jul 9, 2027 |
   | 3rd quarter 2027 | Mon Nov 1, 2027 | Fri Oct 22, 2027 | Fri Oct 8, 2027 |

   **Every December**, schedule the next year's four the same way: fill the next year's four in the email README
   (`plan 2028` gives the dates), then on the NAS `python3 ledger/ifta_reminders_schedule.py 2028` (dry run) and again
   with `--apply`. The opt-in promises a
   reminder every quarter, so a year with nothing scheduled breaks that promise.
5. **New-rates email, tied to the rate watcher's ping**: the Jarvis rate watcher (`jarvis nas/income/rigledger_check.py`)
   posts "IFTA <Q> tax matrix is posted" to Discord when a quarter's matrix appears (4th Quarter 2026: expected early
   December). Within 3 days of that ping: run the rates refresh below, push the site, then send a broadcast to
   the segment `IFTA calculator sign-ups` with `IFTA`, `rates` and the quarter in the subject (for example "New IFTA rates: 4th Quarter
   2026"). Draft its copy before go-live.
6. **Deploy the reminder check on the NAS** (`rigledger/ledger/ifta_reminders_check.py`, read-only Kit calls). It pages
   Discord when the next reminder isn't scheduled 14 days before its send date or isn't sent to exactly the segment, or two are scheduled for one return, and when the
   rates email hasn't gone out 3 days after the watcher's ping. Pull the rigledger checkout on the NAS, run it once
   with `--no-post` (it needs the Kit key the drip uses), then add a daily user timer. Unit, next to the drip's:

   ```
   [Service]
   Type=oneshot
   EnvironmentFile=-/etc/jarvis/jarvis.env
   Environment=RIGLEDGER_KIT_ENV=%h/.config/rigledger/kit.env
   ExecStart=/usr/bin/python3 %h/rigledger/ledger/ifta_reminders_check.py
   ```

   Then set `REMINDERS_LIVE_FROM = date(<go-live day>)` in jarvis `nas/income/rigledger_check.py`, commit, and pull it
   on the NAS. The 06:40 sentinel already reads `ifta-reminders-status.json`: it warns when the check goes stale (36 h)
   and, from that date on, every Monday it has never run. Left at `None`, a check that was never deployed stays silent.
7. Swap `TODO` for the form id on the branch and run **one real test signup** from the local server (see Local
   preview): the browser moves to `/ifta-thanks` (the local server 404s on that extension-less path; GitHub Pages
   serves it), the subscriber shows in Kit as active on form 10117092 (so in the segment), the confirmation email arrives, and its button downloads the
   checklist. Keep DevTools > Network open for it: there must be **exactly one POST to `app.kit.com`**, answered with
   JSON `"status": "success"`, and **exactly one confirmation email** must arrive. The page leaves out the
   `X-CKJS-Version` header Kit's own embed script sends, so if Kit answered differently (a redirect, HTML), the page
   could fall back to a second, plain post without saying so. Then one bad address (for example `test@`) to see Kit's
   error message show under the form. If the real signup shows an error or lands on a Kit page instead, read the
   message and fix the form in Kit first.
8. Merge to `main` and push (the deploy), then repeat the real signup once on the live page, with the same one-POST,
   one-email check.

## IFTA rates (quarterly refresh)

`ifta-rates.json` is generated from the rigledger repo's harness model, never edited by hand:

```
python ledger/ifta_rates.py diff 4Q2026          # in the rigledger repo: retype changed rows in both tables
python marketing/site/export_ifta_rates.py       # writes ../rigledger-site/ifta-rates.json
python marketing/site/build_ifta_rates_page.py   # writes ../rigledger-site/ifta-rates.html from that JSON
python harness/ifta_calc_parity.py --site ../rigledger-site   # JS vs Python ifta() on this repo's engine and rates: must be 100 %
node --test harness/ifta_calc_page.test.js       # the page tests (the file form: the directory form fails on Node 25)
```

The full steps (diff, notices, both tables, proofs, the app, the dated re-checks) are the "IFTA quarterly refresh" section of
the rigledger README. Never push this repo to deploy a rates change without Ryan's OK: a push is the live calculator.
After any change to a quarter's file, bump `RATES_RETRIEVED` in rigledger before re-exporting: the export refuses to change
the live file on its own `retrieved` date, and installed apps take a file only when its `retrieved` is later.

A state whose diesel rate changes, or whose tax is suspended, inside the quarter carries `periods` (dated rates running
back to back across the quarter, `taxable:false` for a suspension). They come from the rigledger model's rates plus its
hand-kept notices file, which `ifta_rates.py diff` checks against IFTA's XML chart: add or remove a period there, not
in the JSON. The calculator shows one pair of boxes for each period of a state that has them, and the results table
has one line for each distinct rate. A quarter with no periods looks and prices exactly as before.

**Engine cache-buster.** `ifta-calculator.html` and `ifta-app.html` (for the sign-up box) load `/ifta-calc.js?v=<first 8 hex of its sha256>`, so a browser that
cached an old engine never runs it against a new rates file. After any change to `ifta-calc.js`, set `?v=` to
`python -c "import hashlib;print(hashlib.sha256(open('ifta-calc.js','rb').read().replace(b'\r\n',b'\n')).hexdigest()[:8])"`.
The page test (`script_tag_version_matches_engine`) fails while they differ.

**Saved state.** The calculator remembers lines under `rigledger-ifta-calc-v2` (v1 is read once and converted, with no
date ranges). A date range the current file no longer has (a re-export moved or removed it) is never dropped silently:
the figures typed under it move to the state's plain pair, and a state that still has ranges shows them ("Saved before
the rate split: ...") with a Clear button and never prices them.

`return_due` in the JSON is the last day of the month after the quarter, moved off a Saturday or Sunday (R960.100;
weekends only, see the SHORTCUT note in the exporter).

The calculator, the rates box (quarter, period, due date with its weekday), and the footer's rates line read the
quarter from the JSON. Text that still names a quarter by hand in `ifta-calculator.html`: `<title>`, the meta and og
descriptions, the JSON-LD (WebApplication description, the surcharge, due-date and rates answers), the eyebrow
(`.kicker`), the rates box's sentence naming the states with date ranges, the "Why do Kentucky and Virginia cost more?",
"Why does Ohio have two lines?", "When is IFTA due?" (worked dates) and "Which rates" FAQ answers, and the fallback text
inside the `data-rates` spans. Drop or rewrite the Ohio FAQ and the date-range sentences when a quarter has no periods.
Keep the visible FAQ and the JSON-LD answers word for word the same (the page test checks it).
Other pages that name a quarter by hand: `index.html` (the "IFTA" section's due date), `how-to-file-ifta.html` (the deadline line, step 4's
split states), `how-to-calculate-ifta.html` (the example and its rates; `img/ifta-share.png` shows the same example) and `ifta-due-dates.html` (the next deadline, and
each January the table, title and `.ics`).
Search for `4th Quarter 2026`, `4Q 2026`, `Ohio` and `2026`. If the surcharge states change, rewrite that FAQ
answer. The checklist PDF names the 3rd and 4th quarter 2026 due dates too: refresh it each January.

## App launch day

The waitlist is the IFTA reminder list: `/ifta-app` posts to the same Kit form (10117092) through the same handler in
`ifta-calc.js`, so a sign-up gets the checklist, the reminders and the launch email. The day a store has the app live:

0. Until then, keep the box's "in review with Apple and Google" line true: reword it if either store rejects the app.
1. Replace the `#waitlist` box on `/ifta-app` with that store's badge and link, and add a short line for the store still pending.
2. `grep -rn -i "waitlist\|out soon" *.html` and reword every hit, plus `GUIDES` in rigledger `marketing/site/build_ifta_rates_page.py`.
   The gsa-company.com repo says it once too (`rigledger.html`).
   Reword the app cards too (`grep -rn "app-card" *.html`, and `APP_CARD` in the same generator): "In review with Apple and
   Google now." becomes "On the App Store and Google Play.", and the button becomes "Get the app", linking to `/ifta-app`.
3. Send the segment `IFTA calculator sign-ups` the download link. Both sign-up boxes promise it, and nothing
   checks that it went out.
4. The calculator page stays free of store links: its app links keep going to `/ifta-app`.

## Store links

Etsy: `https://rigledger.etsy.com`. Gumroad: `https://gsasales.gumroad.com` (slugs in
`rigledger/gumroad/products.md`). The home page shows no prices, so a sale on either store can't make it wrong.

## Search engines

`sitemap.xml` lists every page meant to be found; set `<lastmod>` when a page's content really changes. After a push that adds
or changes pages, tell Bing and the other IndexNow engines (the key file `ebf2cb724a1a2298f084fed602a817b1.txt` proves the site is ours; it is
public by design):

```
curl "https://api.indexnow.org/indexnow?url=https://rigledger.gsa-company.com/<page>&key=ebf2cb724a1a2298f084fed602a817b1"
```

Google doesn't use IndexNow: it reads the sitemap through Search Console. The property
`https://rigledger.gsa-company.com/` is on the sales@ Google account, verified by `googledf4329a4e15be415.html` and the
`google-site-verification` tag on the home page: keep both.

## Images

Everything in `img/` is a real render copied from `rigledger/products/*/screenshots/` and resized
to 1100 px wide. Nothing is cropped, retouched, or fabricated. If a product changes, re-export the
screenshot in the product repo and copy it over.

## Local preview

Links are root-relative (`/style.css`, `/bonus`), so open the site through a local server rather
than `file://`. From this directory:

```
python -m http.server 8000
```

Then browse to http://localhost:8000/ (use `/bonus.html`, `/privacy.html` and `/ifta-calculator.html` locally;
GitHub Pages resolves the extension-less paths on its own). The calculator fetches `/ifta-rates.json`, so it needs
the server too.

## Checks before pushing

- Every internal link resolves to a file in this repo.
- `bonus.html`, `free.html`, and `ifta-calculator.html` still have no store links, prices, or buy buttons.
- `ifta-thanks.html` names no price.
- `python harness/ifta_calc_parity.py` (rigledger repo) passes 100 % after any change to `ifta-calc.js` or the rates.
- `node --test harness/ifta_calc_page.test.js` (rigledger repo; run it by file, the `harness/` directory form fails on Node 25)
  passes: input parsing, headline and error text, date ranges, the page itself in jsdom (found from `RIGLEDGER_JSDOM`,
  `node_modules`, or `../rigledger-app/node_modules`), Kit reply handling, the due date, FAQ = JSON-LD, and the `?v=`
  on the script tag.
- Both IFTA pages carry a Content-Security-Policy meta tag (self, plus `app.kit.com` for the opt-in post). Load
  `/ifta-calculator` and `/ifta-thanks` through the local server and check the browser console shows no CSP errors.
- Footer on every page carries the not-advice line, the AI-assisted line, the trademark line, and
  the Privacy link.
- Phone-width check (390 px) and the dark theme (`prefers-color-scheme: dark`).

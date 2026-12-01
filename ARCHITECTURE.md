# How Legwork is built

One small Node server and one SQLite file, both on your computer. No accounts, no cloud, no packages to install.

```
 employer career systems                 your computer
 ┌─────────────────────┐   read    ┌──────────────────────────────────────────────┐
 │ Greenhouse  Lever   │ ────────► │ connectors/   one file per system            │
 │ Ashby  Workday      │           │      │ normalised postings                   │
 │ SmartRecruiters     │           │      ▼                                       │
 └─────────────────────┘           │ scraper.js    title gate, track tagging,     │
 ┌─────────────────────┐   check   │               level, pay, flags, geo  ──┐    │
 │ company careers page│ ◄──────── │ verify.js     company-link + posting-live│   │
 │ + the posting page  │           │      ▼                                   ▼    │
 └─────────────────────┘           │ data/legwork.db (SQLite)  ◄──── companies,  │
                                   │      ▲                          jobs, apps  │
                                   │      │ ranked at request time               │
                                   │ score.js + money.js   (pay first)           │
                                   │      ▼                                       │
                                   │ index.js  JSON API on localhost:4173        │
                                   │      ▼                                       │
                                   │ public/   the web page (no build step)      │
                                   └──────────────────────────────────────────────┘
```

## The pipeline, in order

1. **Read** (`server/scraper.js`, `server/connectors/*`). Every enabled company's official feed is read with
   a pool of 6 workers. Career keeps titles matching your target roles (software titles if you list none). Seasonal, part-time and temp roles are
   kept for Right now (only from companies marked `quick` or `both`). Workday is search-based, so each
   track runs its own searches there.
2. **Store**. A posting's ID is `system|board|posting-id`, so re-reading is an update, not a duplicate.
   Anything a board stops listing is marked closed. Tracked roles never disappear from your tracker.
3. **Verify** (`server/verify.js`). After each read, the top 100 roles per track are checked: the posting
   page must load and not say it's closed, and the company's own careers page must point at the board.
   Strict mode (default) hides anything that hasn't passed both.
4. **Rank** (`server/score.js`, `server/money.js`). Scores are computed when you load the page, not when
   postings are read, so changing your city or settings re-ranks instantly without re-reading anything.
5. **Track** (`applications` + `events` tables). Every status change is timestamped. The tracker is a
   spreadsheet view over the same data, and it exports to CSV.

Auto-refresh: while `npm start` is running, postings are re-read every 12 hours.

## Database

| table | what it holds |
|---|---|
| `companies` | each employer: system, board name, track, official careers URL, pay tier, link-check result |
| `jobs` | each posting: title, location (+ parsed coordinates), pay, level, flags, verification, open/closed |
| `applications` | your status, applied date, follow-up date, contact, next step, notes |
| `events` | history of status changes (powers "applied → interviewing" timelines) |
| `settings` | your city, radii, toggles, skills |

## Gaps found in the review, and what was done

| Gap | Why it mattered | Fix |
|---|---|---|
| Pay wasn't comparable across cities | $150k in SF ≈ $104k in Fort Lauderdale after state tax + rent. Pay is the #1 factor, so this skewed the ranking | `money.js` converts every salary into what it's worth where you live; ranking uses that |
| Total comp invisible | Equity and bonus are real money for new grads | Postings mentioning RSUs/equity/bonus are tagged; equity gives a small ranking bump |
| Old postings ranked like new ones | New-grad roles fill fast; 3-month-old postings are often already filled | "Posted Nd ago" tag, fresh roles get a bump, stale ones a penalty |
| Hidden blockers | Defense roles often need a clearance / US citizenship; "2027 start" programs fit a December grad | `needs clearance` and `2027 start` tags, plus a setting to hide clearance roles |
| Same role in 5 cities = 5 rows | Floods the list | Collapsed to one row with "+4 more locations" |
| Couldn't log applications found elsewhere | Career fairs, referrals and recruiter emails are a big share of new-grad offers | "+ Add application" in the tracker |
| No follow-ups, contacts or next steps | Recruiters rarely write first | Spreadsheet columns, a follow-up date set automatically a week after you apply, overdue ones turn red |
| No export | You may want it in Excel or Google Sheets | Export to CSV |
| No undo on Pass | Easy mis-click | Undo in the toast |
| Nothing refreshed on its own | Easy to miss new roles | 12-hour auto-refresh while running, plus "new since your last visit" tags |
| `npm run verify` pointed to a missing script | Couldn't check the company list | `scripts/verify-companies.js` written |
| Tier edits lost on restart | Startup re-seeding overwrote your pay tiers | Re-seeding no longer touches tier, enabled or confirmations |

## Second review (job-search effectiveness)

| Gap | Why it mattered | Fix |
|---|---|---|
| Strict gate hid ~98% of roles | Only the top 100 roles were ever verified, and a JS-built careers page counted as "not linked". A live DB showed 24 career roles and 0 right-now roles out of ~7,700 | Strict mode now needs the posting checked and open; the company-link proof is a separate opt-in setting (`requireCompanyLink`). Each refresh verifies the top 300 career and 150 right-now roles, 10 at a time |
| Right-now search was national | Workday returns relevance-ranked results, so a retailer's 2,000 seasonal listings buried the handful near you | Quick searches add nearby city names ("seasonal Boca Raton"), taken from your radius via `nearbyCityNames` |
| Mid-level roles diluted the list | "Software Engineer II" is a 2-4 year role | `earlyCareerOnly` (default on) hides them; senior stays under its own toggle |
| Garbage salary (`$179,300,152` max) | A bad number could rank a role first | `sanePay` validates every range at read time and falls back to the posting text; bad stored rows are cleared on start |
| Chewy (Dania Beach) failed with HTTP 422 | Wrong Workday host/site pair, so no local roles | Corrected to `wd5/External`; Citi and Wells Fargo (Tampa / Jacksonville hubs) added |

## Known limits (not fixed, by choice)

- **Companies with fully custom careers sites** (no ATS behind them) can't be read. Add them by hand in the tracker.
- **The pay adjustment is approximate**: a state-tax rate plus a living-cost index for ~100 metros. It's for ranking, not budgeting.
- **Board names and careers URLs in `data/companies.json` are best guesses** until `npm run verify` runs on a machine with internet access.
- **One user, one computer.** The server only listens on localhost. Moving to multiple devices would mean hosting it and adding login, which isn't worth it for a personal tool.

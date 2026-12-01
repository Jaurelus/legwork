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
3. **Verify** (`server/verify.js`). After each read, the top roles per track are checked (300 career, 150 short-term): the posting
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

## How postings are sourced (the hard part)

Most company career pages are a thin skin over an applicant-tracking system (ATS), and the big ATS
vendors expose the company's own open roles as JSON. Legwork talks to those feeds directly:

| ATS | Feed | Typical employers |
|---|---|---|
| Greenhouse | `boards-api.greenhouse.io/v1/boards/<slug>/jobs` | tech / startups |
| Lever | `api.lever.co/v0/postings/<slug>` | tech / startups |
| Ashby | `api.ashbyhq.com/posting-api/job-board/<slug>` | newer startups |
| SmartRecruiters | `api.smartrecruiters.com/v1/companies/<id>/postings` | mid/large cos |
| Workday | `<tenant>.wdN.myworkdayjobs.com/wday/cxs/...` | defense, finance, logistics (big in FL) |

Each posting links to the employer's own apply page, so the Apply button takes you to the real thing.

**Growing the list:** Sources tab > paste any careers page or job link. `server/detect.js` works out
which ATS powers it (from the URL, or by scanning the page for embeds) and verifies the board exists
before saving. Aggregator domains are refused. Companies with a fully custom careers site (no ATS)
are the one gap; see "Not covered" below.

**Freshness:** each refresh re-reads every enabled board. New roles get a `new` tag; roles that vanish
from a board are marked closed (still visible if you'd tracked them).

## Verification ("is it really open on their site?")

Greenhouse, Lever, Ashby, SmartRecruiters and Workday are the systems behind employers' own career
pages, but their links (e.g. `boards.greenhouse.io`) can look like job boards. So every role must pass
two checks before it is shown (strict mode, on by default):

1. **Company link**: the company's own careers page (on its own domain, listed as `site` in
   `data/companies.json`) points at the board we read. That proves the feed is the employer's official one.
   Careers pages that build their list with JavaScript can hide the link, so Sources has a **Confirm**
   button for when you've checked by eye.
2. **Posting live**: the posting page still loads and doesn't say it's closed. This runs for the top career and
   short-term roles after every refresh, again when you open a role, and once more right before Apply
   opens the page. A closed role is removed instead of opened.

## Ranking

**Career:** `score = 0.50 pay + 0.25 experience fit + 0.13 skills + 0.12 location`, plus up to +4 for very fresh postings and up to -6 for stale ones (`server/score.js`).

Pay is compared by **what it's worth where you live**: each salary is adjusted for state income tax and cost of living (`server/money.js`). $150k in San Francisco ranks like ~$104k in Fort Lauderdale; $150k in Austin like ~$154k. Turn this off in settings to rank on gross pay.

Tags on each role: `+ equity`, `+ bonus`, `2027 start`, `needs clearance`, `hybrid`, `posted Nd ago`, `+N more locations`.

**Right now:** `score = 0.38 commute + 0.25 shift + 0.20 type of work + 0.15 hourly pay + 0.02 how short-term it is`. The commute radius is separate (default 20 mi), there is no relocation, and a posting that only names a state doesn't count as nearby.

- **Pay:** posted salary when present (new-grad roles use the low end of a band, since that's where
  new grads land). When a posting lists none, it falls back to a per-company tier guess in
  `data/companies.json`, always shown as "estimated" and slightly discounted. **Tune the tiers.**
- **Experience fit:** the title level, capped by the years the posting asks for. New grad / entry / "0-2 years" up; senior, staff and internships hidden by default.
- **Skills:** keywords you list in the search settings.
- **Location:** your city + radius, remote, or "will relocate". Computed offline from a built-in
  city list (plus the town you add, if yours isn't on it), so your location never goes to a geocoding service.

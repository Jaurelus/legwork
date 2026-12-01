# Legwork

A personal job finder and application tracker. It reads **official employer career sites only**
(no Indeed, LinkedIn, Glassdoor, etc.), **verifies each role is open on the company's own site**, and
keeps two separate searches:

- **Career**: full-time roles matching the positions you list, ranked with **pay weighted at 50%**.
- **Right now**: seasonal / part-time / temp work near you for the next couple of months, ranked by hourly pay and commute.

Every application is tracked from "saved" to "offer".

## Getting it running (first time, about 10 minutes)

1. **Install Node.js** (version 22.13 or newer). Get the "LTS" installer from https://nodejs.org and click through it.
   Check it worked by opening a terminal (Mac: Terminal app. Windows: PowerShell) and typing `node -v`.
   You should see `v22.13` or higher.
2. **Download Legwork.** On the GitHub page, press **Code > Download ZIP** and unzip it somewhere easy, or
   `git clone` it. If the repository is private, sign in with the GitHub account that was invited.
3. **Start it.** Either:
   - **Double-click** `start.command` (Mac) or `start.bat` (Windows), or
   - in a terminal, go into the folder and run:
     ```bash
     npm start
     ```
4. **Open http://localhost:4173** in your browser.
   - **Step 1, your search:** the positions you want, your city, remote or relocation, pay floor, skills.
     Pick your city from the suggestions, press **Use my location**, or add any other US town under
     **My town isn't listed**.
   - **Step 2, about you (Profile tab):** upload your resume, answer the questions, press **Save profile**.

   The first read of all career sites takes a few minutes.
5. **Leave the terminal window open** while you use it. Closing it stops the app. Your data stays saved in `data/legwork.db`.

## Letting Claude fill applications (optional)

The finder and tracker work on their own. To have applications filled for you, you also need:

- [Claude Code](https://claude.com/claude-code) (desktop app or terminal) with your own Claude account
- the **Claude in Chrome** browser extension

Open this folder in Claude Code and say **"set me up"**. Claude reads your resume, suggests positions,
interviews you about the rest and saves the answers. After that, say **"give me 5 applications"**. Claude picks roles, writes cover letters and fills
the forms in Chrome. **It never presses Submit**: you review each one and send it yourself.

On Mac, if double-clicking `start.command` is blocked, right-click it and choose **Open**.

Your profile, database, resume and cover letters stay on your computer and are listed in `.gitignore`.
What you share with Claude during setup and form filling is processed by your Claude account.

Optional:

```bash
npm run verify   # checks every company board + careers page against the live internet
npm test         # tests, run offline against a local stand-in for the career systems
```

**Back up your tracker** with "Export to Excel (CSV)" on the Tracker tab, or copy `data/legwork.db`.

## Searching outside software

List the job titles you want in the first step (you can change them from the location button at the top).
Two things to know:

- The built-in company list leans toward tech, plus some large retail and logistics employers. Add the
  employers in your field on the **Sources** tab by pasting their careers page.
- Pay estimates for postings with no listed salary are rough and tuned for tech.

## The tracker

A spreadsheet of everything you've saved or applied to. Click a cell to edit it; it saves when you leave the
cell. Click a column header to sort. Columns: company, role, track, status, applied date, follow-up date,
pay, location, contact, next step, notes, posting link. Applying sets a follow-up date a week out, and
overdue follow-ups turn red. "+ Add application" logs roles you found yourself (career fair, referral,
recruiter email). Export downloads a CSV that opens in Excel or Google Sheets.

See `ARCHITECTURE.md` for how it all fits together and the gaps fixed in the latest review.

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
2. **Posting live**: the posting page still loads and doesn't say it's closed. This runs for the top 100
   roles per track after every refresh, again when you open a role, and once more right before Apply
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

## Apply flow

Apply opens the official posting in a new tab and leaves a banner behind: **Yes, mark applied / Not yet,
save it / Not for me.** Statuses: saved, applied, interviewing, offer, rejected, I declined, not for me.
Each change is timestamped, and notes are stored per role.

## Known limits

- Company slugs in `data/companies.json` are best guesses and **have not been verified against the live
  APIs** (the build environment blocked those hosts). Sources shows "board not found" for any wrong one;
  fix or disable it.
- Not covered: custom-built career sites with no ATS, and Workday tenants beyond the four seeded
  (add them by URL). US only. The city list covers ~100 US metros; apart from your own town, a job in a smaller town falls back to its state.
- SmartRecruiters' list feed has no description, so those roles are matched on title/level only.

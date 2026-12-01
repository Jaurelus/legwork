# Legwork

Legwork is a job finder and application tracker that runs **on your own computer**. You tell it what jobs you
want and where. It reads employers' own career sites (not Indeed or LinkedIn), checks that each posting is
still open, ranks the results with pay counting most, and keeps a spreadsheet of everything you save or
apply to. With Claude, it can also fill out application forms for you, stopping before the final Submit.

It is a small website that only you can see. Nothing is hosted online and there is no account to make for the
app itself.

**Contents**

1. [Words you'll see](#1-words-youll-see)
2. [Install Node.js](#2-install-nodejs-once)
3. [Get Legwork onto your computer](#3-get-legwork-onto-your-computer)
4. [The terminal, and why the folder matters](#4-the-terminal-and-why-the-folder-matters)
5. [Start and stop the app](#5-start-and-stop-the-app)
6. [First-time setup](#6-first-time-setup)
7. [Using Legwork](#7-using-legwork)
8. [Letting Claude fill applications](#8-letting-claude-fill-applications-optional)
9. [Your data, backups and updates](#9-your-data-backups-and-updates)
10. [Troubleshooting](#10-troubleshooting)
11. [Limits](#11-limits)

---

## 1. Words you'll see

| Word | What it means |
|---|---|
| **GitHub** | A website that stores code. This project lives there. |
| **Repository** ("repo") | One project on GitHub: a folder of files plus its history. |
| **Download ZIP** | Getting the whole folder as a single compressed file. |
| **git clone** | A command that copies a repo to your computer and remembers where it came from, so you can update it later. |
| **Terminal** | A window where you type commands instead of clicking. Mac calls it Terminal. Windows has PowerShell and Command Prompt. |
| **Node.js** | A free program that runs Legwork. You install it once. |
| **localhost** | "This computer". `http://localhost:4173` is a page served by your own machine. |

You do **not** need to know how to code.

## 2. Install Node.js (once)

1. Go to https://nodejs.org
2. Download the **LTS** version and run the installer. Click through with the default choices.
3. Check that it worked. Open a terminal (see [section 4](#4-the-terminal-and-why-the-folder-matters)), type
   this and press Enter:

   ```bash
   node -v
   ```

   You should see a number such as `v22.18.0`. It must be **22.13 or higher**. If you see "command not found",
   close the terminal, open a new one and try again.

There is nothing else to install. Legwork has no extra packages, so you never need `npm install`.

## 3. Get Legwork onto your computer

Pick **one** of these.

### Option A: someone sent you a ZIP file (or a link to one)

1. Save the file, for example to your **Downloads** folder.
2. Unzip it. **Mac:** double-click it. **Windows:** right-click it and choose **Extract All**.
3. You now have a folder called `legwork`. Move it somewhere you'll remember, such as **Documents**.

On Windows, make sure you extract it. Running files from inside the ZIP preview does not work.

### Option B: download the ZIP from GitHub

The project page is **https://github.com/Jaurelus/legwork**.

The repository is **private**. Before the link works for you:

1. Make a free account at https://github.com
2. Send the owner your GitHub username. They invite you.
3. Accept the invitation (it arrives by email, or appears at https://github.com/notifications).

If you see a "404" page, you are not signed in or have not accepted the invitation yet.

Then on the project page press the green **Code** button, choose **Download ZIP**, and unzip it as in
Option A. The folder may be called `legwork-main`.

### Option C: git clone (easiest to update later)

`git clone` needs a program called **git**.

- **Mac:** type `git --version` in Terminal. If git is missing, a window offers to install the developer
  tools. Accept it and wait.
- **Windows:** install it from https://git-scm.com/download/win with the default choices, then open a new
  terminal.

Now decide **where** the project should go. `git clone` creates the new folder **inside whatever folder your
terminal is currently in**, so move there first:

```bash
cd Documents
```

Then copy the project:

```bash
git clone https://github.com/Jaurelus/legwork.git
```

This creates `Documents/legwork`. Because the repository is private, GitHub asks you to prove who you are:

- **Windows:** a browser window opens. Sign in and approve.
- **Mac:** it may ask for a username and password. GitHub does **not** accept your normal password here. At
  https://github.com/settings/tokens choose **Generate new token (classic)**, tick **repo**, create it, and
  paste that token when asked for the password. Nothing appears while you paste; that is normal. Treat the
  token like a password.

If signing in gives you trouble, use Option B instead.

## 4. The terminal, and why the folder matters

### Open a terminal

- **Mac:** press `Cmd` + `Space`, type `Terminal`, press Enter.
- **Windows:** press the Windows key, type `PowerShell`, press Enter.

### "Which folder am I in?"

A terminal is always **inside one folder**. Commands act on that folder. A new terminal usually starts in your
home folder, which is not where Legwork is.

This matters because `npm start` looks for a file called `package.json` **in the current folder**. If you run
it anywhere else, you get an error like `Could not read package.json` or `ENOENT`. The fix is to move into the
Legwork folder first.

| What you want | Mac | Windows (PowerShell) |
|---|---|---|
| Show the folder you're in | `pwd` | `pwd` |
| List what's inside it | `ls` | `ls` |
| Go into a folder | `cd Documents` | `cd Documents` |
| Go up one level | `cd ..` | `cd ..` |

`cd` means "change directory" (directory is another word for folder).

### Get into the Legwork folder

If you put it in Documents:

```bash
cd Documents/legwork
```

(Use `legwork-main` if that is what your folder is called.)

**Shortcut:** type `cd` followed by a space, drag the Legwork folder from Finder or File Explorer onto the
terminal window, and press Enter. If you type a path yourself and it contains spaces, put quotes around it:
`cd "My Stuff/legwork"`.

Check you are in the right place:

```bash
ls
```

You should see `package.json`, `README.md`, `server` and `public` in the list.

## 5. Start and stop the app

From inside the Legwork folder:

```bash
npm start
```

When it prints `Legwork running at http://localhost:4173`, open your browser and go to
**http://localhost:4173**

- **Keep the terminal window open** while you use Legwork. Closing it stops the app.
- To stop on purpose, click the terminal and press `Ctrl` + `C` (on Mac too).
- To use it again another day, open a terminal, `cd` into the folder, and run `npm start`.

### Without typing: double-click

- **Mac:** double-click `start.command`. The first time, macOS may block it. Open **System Settings >
  Privacy & Security**, scroll down and press **Open Anyway**, then double-click it again. If it still will
  not run, use `npm start` above.
- **Windows:** double-click `start.bat`. If a blue "Windows protected your PC" box appears, press **More
  info > Run anyway**.

The app also opens your browser for you.

## 6. First-time setup

The first screen asks about **your search**.

| Question | Tips |
|---|---|
| **Positions you're searching for** | Job titles separated by commas, for example `data analyst, business analyst`. A job appears only if its title contains **every word** of one entry, so short entries find more. `nurse` finds more than `registered intensive care nurse`. |
| **City** | Type `City, ST` and pick a suggestion, or press **Use my location**. If your town is missing, open **My town isn't listed**, keep the `City, ST` text, and add coordinates (in Google Maps, right-click your town and click the numbers to copy them). |
| **Distances** | How far still counts as "nearby" for career jobs, and how far you would commute for short-term work. |
| **Remote / relocate** | Whether to include remote jobs, and jobs elsewhere in the US. |
| **Pay floor** | Optional. Hides jobs paying less. |
| **Skills** | Words to look for in postings, such as `excel, sql, python`. |

Press **Start search**. Legwork now reads the career sites. **The first read takes several minutes**; leave it
running.

Next you land on the **Profile** tab (step 2, about you):

1. **Upload your resume** (PDF or Word).
2. Fill in contact details, links, education, work eligibility and the short answers. Skip anything you
   prefer not to say.
3. Press **Save profile**.

The profile is only used when Claude fills applications. Never type your Social Security number, date of birth
or passwords into it.

To change your search later, click your **city name** at the top of the page.

## 7. Using Legwork

| Tab | What it's for |
|---|---|
| **Career** | Full-time jobs matching your positions, with a match score out of 100. |
| **Right now** | Seasonal, part-time and temporary work near you. Empty if no employer on the list has any nearby. |
| **Tracker** | Spreadsheet of everything you saved or applied to. |
| **Profile** | Your resume and answers. |
| **Sources** | The employers being read, and where you add more. |

**On each job:**

- Click the title to read the posting and see why it got its score.
- **Apply** opens the real posting on the employer's site. A banner then asks whether you submitted it.
- **Save** keeps it for later. **Pass** hides it.

**Refresh postings** (top right) reads the career sites again. While the app is running it also refreshes by
itself every 12 hours.

If it says more jobs match but "haven't been verified yet", press **Verify the next 150**.

**Add an employer:** on **Sources**, paste the company's careers page or a link to one of its jobs, and choose
whether it is for Career, Right now or both. This works for companies using common hiring systems
(Greenhouse, Lever, Ashby, SmartRecruiters, Workday and similar). Fully custom career sites can't be read.

**Tracker:** click a cell to edit it; it saves when you leave the cell. Click a column header to sort. Applying
sets a follow-up date a week out, and overdue ones turn red. **+ Add application** logs jobs you found
yourself. **Export to Excel (CSV)** downloads a copy.

## 8. Letting Claude fill applications (optional)

Everything above works without this. To have forms filled for you, you also need:

- [Claude Code](https://claude.com/claude-code) (desktop app or terminal), signed in to **your own** Claude
  account on a plan that includes it
- the **Claude in Chrome** browser extension, in Google Chrome

Then:

1. Open the Legwork folder in Claude Code. In the desktop app, choose the folder in the Code tab. In a
   terminal, `cd` into the folder and run `claude`.
2. Type **set me up**. Claude reads your resume, suggests positions, asks about the rest and saves it.
3. Type **give me 5 applications**. Claude picks jobs, writes cover letters and fills the forms in Chrome.
4. Read each filled form, fix anything wrong, and **press Submit yourself**. Claude never submits.

Tips: keep the computer on and Chrome open until you have submitted, because a closed tab loses the filled
form. Read every cover letter before sending it. What you share with Claude is processed by your Claude
account.

## 9. Your data, backups and updates

Everything about you stays in two places inside the Legwork folder:

- `data/legwork.db`: your settings, jobs and tracker
- `applications/`: your resume, cover letters and notes

Both are excluded from GitHub (see `.gitignore`). **Do not email your own Legwork folder to someone** after you
have used it, because it contains these files.

**Back up:** stop the app, then copy those two to a safe place.

**Update to a newer version:**

- If you used `git clone`: `cd` into the folder and run `git pull`.
- If you used a ZIP: download the new one, then copy your old `data/legwork.db` (and any files next to it
  starting with `legwork.db`) and your `applications` folder into the new folder. Upload your resume again on
  the Profile tab.

## 10. Troubleshooting

| Problem | Fix |
|---|---|
| `Could not read package.json` or `ENOENT` | Your terminal is in the wrong folder. See [section 4](#4-the-terminal-and-why-the-folder-matters). |
| `npm: command not found` / "not recognized" | Install Node.js, then open a **new** terminal. |
| PowerShell says "running scripts is disabled" | Type `npm.cmd start` instead, or use Command Prompt. |
| `No such built-in module: node:sqlite` | Your Node.js is too old. Install the current LTS version. |
| `EADDRINUSE` | Legwork is already running in another window. Use it, or close that window. |
| Browser says it can't connect | The app isn't running. Run `npm start` and keep the window open. |
| No jobs show up | Wait for the first read to finish, use shorter position names, turn on relocate or remote, or add employers on Sources. |
| A company shows "board not found" | It moved to another system. Turn it off on Sources, or add its new careers link. |
| GitHub shows 404 | Sign in and accept the invitation. |

## 11. Limits

- **United States only.**
- The built-in employer list leans toward tech, plus some large retail and logistics employers. In other
  fields, add employers on the Sources tab.
- Pay estimates for postings without a listed salary are rough and tuned for tech.
- The built-in city list covers major metro areas. Besides your own town, a job in a small town is placed by
  its state.
- The app saves your resume but does not read it. Claude does that during "set me up".

---

How it works inside (sources, verification, ranking) is described in [ARCHITECTURE.md](ARCHITECTURE.md).
Developers: `npm test` runs the tests offline, and `npm run verify` checks every company board against the live
internet.

---
name: setup
description: Interview a new Legwork user and save their search settings, profile and resume. Use for "set me up", first-time use, or when the profile is empty or outdated.
---

# Set up Legwork for this person

## 1. Start the app

Start the `legwork` server from `.claude/launch.json`. Read what is already saved with
`GET http://localhost:4173/api/state` (`settings` and `settings.profile`) and only ask about what is missing.

## 2. Get the resume first

If `profile.resumeFile` is already set (they uploaded it on the Profile tab), read that file. Otherwise ask
for the resume and copy it into `applications/`. Use it to pre-fill name, contact details, links, school,
degree, graduation date and skills, and to suggest target positions. Show what you found and ask them to
correct it.

## 3. Ask the rest, a few questions at a time

Never guess an answer. "Skip" is always allowed.

**Search**
- Which positions are they searching for? Suggest 3 to 8 job titles from the resume and let them edit the list.
  A posting shows up only when its title contains every word of one entry, so keep entries short.
- City, and how far counts as nearby
- Remote OK? Willing to relocate?
- Entry-level only, or also mid-level and senior?
- Lowest acceptable yearly pay
- Most roles to apply to at one company
- Also looking for short-term work? If so: commute distance, type of work, preferred shift
- Skills to match

**Profile**
- Anything the resume did not cover: address, links, start date, salary expectation
- Authorized to work in the US? Need sponsorship now or later? Citizenship?
- U.S. person for export-control questions?
- Ever worked at, or know anyone at, companies they may apply to? Government employment?
- Answer for "How did you hear about us?"
- May Claude tick required terms, privacy and arbitration boxes? Explain that arbitration gives up the
  right to sue in court. Record exactly what they allow. If they don't answer, the default is to leave
  those boxes for them.

**Voluntary self-identification** (say these are optional): gender, pronouns, race or ethnicity,
Hispanic or Latino, disability, veteran status.

**Writing**
- Two or three sentences about themselves
- A project they are proud of and what they learned
- The kind of work they want and why

If their field is outside software, tell them the built-in company list leans toward tech, and offer to add
employers they name (Sources tab, or `POST /api/companies` with `{"url": "<careers page>", "track": "career"}`).

Do not ask for passwords, SSN, date of birth or bank details.

## 4. Save

Settings: `PUT /api/settings` with any of `targetRoles` (list of lowercase job titles), `locationLabel`, `radiusMiles`, `quickRadius`, `remoteOk`,
`relocate`, `earlyCareerOnly`, `showSenior`, `minPay`, `maxPerCompany`, `workPref` (`warehouse` or `any`),
`shiftPref` (`afternoon`, `morning` or `any`), `skills` (list of lowercase strings), `onboarded: true`.
If the city is rejected, ask for the town's coordinates (or look them up and have the user confirm them) and send
`customPlace: {"label": "Town, ST", "coords": "latitude, longitude"}` instead of `locationLabel`. Only US
locations are supported.

Profile: `PUT /api/settings` with `{"profile": {...}}`. This **replaces** the whole profile, so merge with
the saved one first. Keys: `firstName lastName email phone address1 city state zip linkedin github
portfolio school degree major gradDate gpa workAuth sponsorship relocate startDate salary resumeFile
citizenship usPerson priorEmployment relationships govEmployment howHeard consents gender pronouns race
hispanic disability veteran summary whyUs project lookingFor other`. `resumeFile` is the full path of the copy in
`applications/`.

## 5. Finish

Start the first read with `POST /api/scrape` (it takes a few minutes), read the profile back to them in a
short list, and tell them they can edit it on the Profile tab.

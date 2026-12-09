# Job Tracker 2.0: store submission kit

Everything to paste into the Chrome Web Store form (and Firefox / Edge).
Upload file: a zip of the `extension` folder's contents, with `manifest.json` at the top of the zip (`cd extension && zip -r ../job-tracker-2.0.0.zip .`).

---

## 1. Store listing tab

**Name**
Job Tracker

> Tip: there are many extensions called "Job Tracker". A distinctive name is
> easier to find and remember, e.g. "Job Tracker – Application Board". You can
> change the name in a later update too.

**Summary (max 132 characters)**
Save job postings from any site in one click and track every application on a calm, private board. Your data stays on your device.

**Category**
Workflow & Planning (or: Tools)

**Language**
English

**Description**

Job hunting means dozens of tabs, career sites and "did I already apply there?" moments. Job Tracker keeps all of it in one place.

SAVE IN ONE CLICK
• Open any job posting and a small card offers to save it: title, company, location and link are filled in for you.
• Works on LinkedIn, Indeed, Naukri, Glassdoor, Internshala, Greenhouse, Lever, Workday, Ashby, SmartRecruiters and most company career pages.
• Wrong detail? Edit it in the popup before saving.

TRACK EVERY STAGE
• Five stages: Saved, Applied, Interview, Offer, Rejected.
• A full-page board: drag cards between columns.
• See how long each job has sat in its stage, and get a nudge to follow up after two weeks of silence.
• Search across all your jobs.

YOUR DATA STAYS YOURS
• Everything is stored in your browser only. No account, no servers, no tracking.
• One-click backup and restore with a file you keep.
• Export to CSV for Excel or Google Sheets.

DESIGNED LIKE A DARKROOM
• Black, white and a touch of safelight red: bold block type, numbered rows and a live film-grain background, by night or day.
• A short burst of motivation each time you open it, then a red highlight sweeps across your board.
• Day and night mode.
• Turn the save card off for any site with one click.

**Screenshots (1280×800)**
1. `store-1-popup.png`: Save any job posting in one click
2. `store-2-card.png`: The save card appears on job pages by itself
3. `store-3-board-night.png`: Every application on one board
4. `store-4-board-day.png`: Day mode

**Small promo tile (440×280)**
`store-promo-tile-440x280.png`

**Store icon (128×128)**
`icons/icon128.png` from the zip

---

## 2. Privacy tab

**Single purpose description**
Job Tracker saves job postings the user is viewing and lets them track the status of their job applications.

**Permission justifications**

- **storage**: Keeps the user's saved jobs, their stages, and settings (day/night mode, sites where the save card is turned off) in the browser's local storage.
- **activeTab**: When the user clicks the toolbar icon, reads the job title, company, location and link from the posting in the current tab so they can be saved.
- **scripting**: Adds the job reader to tabs that were already open before the extension was installed, so the toolbar button works on them without a page reload.
- **Host permissions (http://\*/\*, https://\*/\*) and the content script on all sites**: Job postings live on thousands of different company career sites that cannot be listed in advance. The content script checks whether the current page is a job posting and, only if it is, shows a card offering to save it. It reads only the job title, company, location, link and site icon. Nothing is sent anywhere: all data stays in the user's browser.

**Are you using remote code?**
No. All JavaScript is included in the package.

**Data usage**
Tick only what applies. Job Tracker stores the job details from pages you save (website content) **on your device only**. It does not send them to any server. If the form asks what you *collect*, the honest answer is the job details from pages you choose to save, kept locally. When unsure, disclose more rather than less: under-disclosing is a common reason for rejection.

Certify:
- I do not sell or transfer user data to third parties outside the approved use cases. ✔
- I do not use or transfer user data for purposes unrelated to my item's single purpose. ✔
- I do not use or transfer user data to determine creditworthiness or for lending purposes. ✔

**Privacy policy URL**
Required. Use the GitHub Pages copy of `docs/privacy.html`.

---

## 3. Privacy policy (host this publicly)

**Job Tracker: Privacy Policy**
Last updated: 9 December 2026

Job Tracker is a browser extension that helps you save job postings and track your applications.

**What it reads.** When you are on a web page, Job Tracker checks whether the page is a job posting. If it is, it reads the job title, company name, location, link and the site's icon so it can offer to save them. It does not read form fields, passwords, messages or any other content.

**Where data is stored.** Jobs you save, their stages, and your settings are stored only in your browser's local extension storage on your device. Job Tracker has no servers and no accounts. The developer cannot see your data.

**What is sent over the network.** Nothing is sent to the developer or to any third party. To show a company's icon, your browser loads that icon directly from the job site you saved it from, as it would when visiting that site.

**Backups and exports.** Backup (JSON) and export (CSV) files are created only when you click those buttons, and are saved to your own computer.

**Analytics and ads.** None.

**Deleting your data.** Remove any job from the list, or uninstall the extension to delete everything it stored.

**Contact.** Use the support or contact link on Job Tracker's page in the Chrome Web Store or on Firefox Add-ons.

---

## 4. Firefox (addons.mozilla.org): free

The same zip works. Submit at addons.mozilla.org → Developer Hub → Submit a New Add-on → "On this site" (listed) or "On your own" (unlisted, signed for your own install). Use the same description and privacy policy. Mozilla may ask for source code: it isn't minified, so the zip itself is the source.

## 5. Microsoft Edge Add-ons: free

Partner Center → Microsoft Edge → Create new extension → upload the same zip. Reuse the same listing text and screenshots.

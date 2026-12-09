# Job Tracker

A browser extension that spots the job posting you are viewing, offers to save it in one click, and keeps every application on a board, from Saved to Offer. Your list stays in your browser: no account, no server, no tracking.

![The Job Tracker board at night](store/screenshots/store-3-board-night.png)

Works in Chrome, Edge, Brave, Opera, Vivaldi, Arc and Firefox 121+ (Manifest V3).

## Features

- **Save in one click.** On a job page a small card appears with the title, company, location and link already filled in. Pick a stage and save.
- **Reads most job sites.** Site rules for LinkedIn, Indeed, Naukri, Glassdoor, Internshala, Greenhouse, Lever, Workday, Ashby and SmartRecruiters; schema.org `JobPosting` data on company career pages; a best guess everywhere else.
- **Five stages:** Saved, Applied, Interview, Offer, Rejected. Move a job with one click in the popup or by dragging it on the board.
- **Follow-up nudges** on applications with no change for 14 days.
- **Search, filter by stage, CSV export, and backup / restore** to a file you keep.
- **Day and night mode**, a live film-grain background, and a short motivation line each time it opens (click to skip; off when your system asks for reduced motion).

| Popup | On a job page | Board by day |
| --- | --- | --- |
| ![Popup](store/screenshots/store-1-popup.png) | ![Save card on a job page](store/screenshots/store-2-card.png) | ![Board in day mode](store/screenshots/store-4-board-day.png) |

## Install

Store listings are on their way. Until then, install it from this repository:

1. Download `job-tracker-2.0.0.zip` from the [latest release](https://github.com/Rai-Shikhar/job-tracker/releases/latest) and unzip it somewhere permanent (or `git clone` this repository and use its `extension` folder).
2. **Chrome, Edge, Brave and other Chromium browsers:** open `chrome://extensions` (or `edge://extensions`, `brave://extensions`…), turn on **Developer mode**, click **Load unpacked** and choose the unzipped folder (the one with `manifest.json` in it).
3. **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and pick its `manifest.json`. A temporary add-on is removed when Firefox restarts.
4. Pin Job Tracker from the puzzle-piece menu.

After changing any file, press the reload arrow on the extension's card, then reload the job pages you already have open.

## How to use it

**On a job page**, the card in the bottom-right corner shows the job it found. Pick a stage and press **Save job**. **×** closes the card for that job; **Don't ask on (site)** turns it off for that whole site. The toolbar icon shows **+** when a job was found and **✓** when it is already saved.

**Click the toolbar icon** to check or edit the details before saving. The **Saved** tab shows a bar split by stage (its legend filters the list), each job with how long it has sat in its stage, and a row of squares to move it along.

**The board** (Open board) has one column per stage. Drag a card to another column, or use its "Move to" menu.

**Backup** saves the whole list as a `.json` file; **Restore** merges a backup back in without wiping anything. Use it to move your list between browsers or computers.

## How it works

```
content.js ──PAGE_JOB──▶ background.js        (sets the toolbar badge, says whether to show the card)
content.js ──SAVE_JOB / DISMISS_PROMPT / MUTE_SITE──▶ background.js ──▶ chrome.storage.local

popup.js ──SCRAPE_TAB──▶ background.js ──SCRAPE_JOB──▶ content.js (in the page)
popup.js ──SAVE_JOB / GET_JOBS / UPDATE_STATUS / DELETE_JOB / RESET_MUTED──▶ background.js ──▶ chrome.storage.local
board.js ──GET_JOBS / UPDATE_STATUS / DELETE_JOB──▶ background.js ──▶ chrome.storage.local
```

| File (in `extension/`) | Role |
| --- | --- |
| `manifest.json` | Permissions, popup, content script, background script |
| `content.js` | Runs in each page: reads the job details and shows the save card |
| `background.js` | Relays messages and owns every storage read and write |
| `popup.*` | The menu from the toolbar icon |
| `board.*` | The full-page board |
| `shared.js`, `base.css` | Code and styles used by both: stages, company tiles, timing, CSV, colours |
| `theme.js` | Day / night mode, applied before the page is drawn |
| `fx.js` | The live background (WebGL): safelight glow, dot grid, film grain; pauses when hidden |
| `intro.js` | The short title sequence and the red highlight on the headline |
| `fonts/` | Chakra Petch and Geist Mono (SIL Open Font License), bundled so nothing is fetched |

### How the details are read

For each field, `content.js` tries, in order:

1. **Site rules**: CSS selectors per job site (the `ADAPTERS` list).
2. **Structured data**: the schema.org `JobPosting` JSON-LD block many career sites include for Google Jobs.
3. **Best guess**: headings and the tab title scored for role words; the company from the site's meta tags, the tab title or the domain; the location from elements marked as a location.

Job sites change their HTML often. When one stops being read correctly, inspect it in DevTools and add the new selector to the front of that site's list in `ADAPTERS`.

## Privacy

Everything is stored in `chrome.storage.local` in your browser. Nothing is sent to the developer or anyone else; the only network request is a company site's own icon, loaded from that site. Full policy: [docs/privacy.html](docs/privacy.html).

**Permissions:** access to all websites (so the card can appear on any company's career page; the script only reads the job details of the page you are on), `storage`, and `activeTab` + `scripting` (so the popup also works on tabs opened before the extension was installed).

## Known limits

- The list lives in one browser profile. Removing the extension deletes it, so make a backup first.
- Browsers block extensions on their own pages (`chrome://`, the Web Store, the PDF viewer). The popup lets you type the job in by hand there.
- Postings embedded in an iframe from another domain can't be read.
- Best guesses can be wrong on unusual pages; the popup marks them so you can check before saving.

## Author

Built by Shikhar Rai. Website: [rai-shikhar.github.io/job-tracker](https://rai-shikhar.github.io/job-tracker/)

## License

[MIT](LICENSE). The bundled fonts (Chakra Petch, Geist Mono) are under the SIL Open Font License; their licence files are in `extension/fonts/`.

/*
 * shared.js — helpers used by both extension pages (the popup and the board).
 * Loaded with a plain <script> tag before popup.js / board.js.
 */

// Must match "version" in manifest.json. Page files are read from disk every
// time they open, but the background script and manifest only change when the
// extension is reloaded — so a mismatch means a reload is still needed.
const BUILD = "2.0.0";
const needsReload = () => chrome.runtime.getManifest().version !== BUILD;
const RELOAD_NOTE = "Job Tracker was updated. Reload it on the browser's extensions page to finish.";

// Stored value -> short label shown on screen.
const STAGES = [
  ["Saved", "Saved"],
  ["Applied", "Applied"],
  ["Interviewing", "Interview"],
  ["Offer", "Offer"],
  ["Rejected", "Rejected"],
];
const STAGE_VALUES = STAGES.map(([value]) => value);
const stageLabel = (value) => (STAGES.find(([key]) => key === value) || [value, value])[1];

// The four steps a job moves through; Rejected is an exit, not a step.
const STEPS = ["Saved", "Applied", "Interviewing", "Offer"];

const isHttpUrl = (value) => /^https?:\/\//i.test(value || "");

// The access the save card needs to appear on job pages by itself. Chrome
// grants it when the extension is loaded. Firefox treats it as optional and
// does not grant it when an already-installed extension is updated, so the
// popup checks for it and offers a button to turn it on.
const ALL_SITES = { origins: ["http://*/*", "https://*/*"] };

/* ------------------------- talking to the background ------------------------ */

async function send(type, payload = {}) {
  const reply = await chrome.runtime.sendMessage({ type, ...payload });
  if (!reply) throw new Error("The extension did not respond. Close this and open it again.");
  if (!reply.ok) {
    const error = new Error(reply.error || "Something went wrong.");
    error.code = reply.code;
    throw error;
  }
  return reply.data;
}

/* ----------------------------------- time ----------------------------------- */

function formatDate(iso, withYear = true) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const options = { day: "numeric", month: "short" };
  if (withYear) options.year = "numeric";
  return date.toLocaleDateString(undefined, options);
}

// Whole calendar days between a timestamp and now.
function daysSince(iso) {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return 0;
  const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.max(0, Math.round((startOfDay(new Date()) - startOfDay(then)) / 86400000));
}

function ago(iso) {
  const days = daysSince(iso);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}

const FOLLOW_UP_AFTER_DAYS = 14;

// "Applied 5 days ago" — and whether it has sat long enough to chase.
function jobTiming(job) {
  const since = job.statusChangedAt || job.updatedAt || job.savedAt;
  const when = ago(since);
  const text = {
    Saved: `Saved ${when}`,
    Applied: `Applied ${when}`,
    Interviewing: `Interviewing since ${when === "today" || when === "yesterday" ? when : when.replace(" ago", "")}`,
    Offer: `Offer ${when}`,
    Rejected: `Rejected ${when}`,
  }[job.status] || `Updated ${when}`;

  const waiting = job.status === "Applied" || job.status === "Interviewing";
  const stale = waiting && daysSince(since) >= FOLLOW_UP_AFTER_DAYS;
  return { text: stale ? `${text}. Time to follow up?` : text, stale };
}

/* ---------------------------------- avatar ---------------------------------- */

// A stable colour per company, so the same employer always looks the same.
function hueFor(text) {
  let hash = 0;
  for (const char of String(text || "")) hash = (hash * 31 + char.codePointAt(0)) % 360;
  return hash;
}

// A square tile with the company's initial; the site's own icon sits on top
// when there is one and it loads.
function buildAvatar(job) {
  const name = String(job.company || job.title || "").trim();
  const tile = document.createElement("span");
  tile.className = "avatar";
  tile.setAttribute("aria-hidden", "true");
  tile.style.setProperty("--hue", String(hueFor(name.toLowerCase())));
  tile.textContent = (name.match(/[\p{L}\p{N}]/u) || ["?"])[0].toUpperCase();

  if (isHttpUrl(job.icon)) {
    const image = document.createElement("img");
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.hidden = true; // the letter shows until the icon has actually loaded
    image.addEventListener("load", () => (image.hidden = false));
    image.addEventListener("error", () => image.remove());
    image.src = job.icon;
    tile.append(image);
  }
  return tile;
}

/* -------------------------------- stage track ------------------------------- */

// Four dots (Saved → Applied → Interview → Offer) plus a Rejected marker.
// Clicking one moves the job there.
function buildStageTrack(job, onChange) {
  const track = document.createElement("div");
  track.className = "track";
  track.dataset.status = job.status;
  track.setAttribute("role", "group");
  track.setAttribute("aria-label", `Stage for ${job.title}`);

  const reached = STEPS.indexOf(job.status);
  const addButton = (value, className) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.title = stageLabel(value);
    button.setAttribute("aria-label", `${stageLabel(value)}${value === job.status ? " (current stage)" : ""}`);
    button.setAttribute("aria-pressed", String(value === job.status));
    button.addEventListener("click", () => {
      if (value !== job.status) onChange(value);
    });
    track.append(button);
  };

  STEPS.forEach((value, index) => addButton(value, index <= reached ? "step done" : "step"));
  addButton("Rejected", job.status === "Rejected" ? "step reject done" : "step reject");
  return track;
}

/* ------------------------------- pipeline bar ------------------------------- */

function stageCounts(jobs) {
  const counts = new Map(STAGE_VALUES.map((value) => [value, 0]));
  for (const job of jobs) counts.set(job.status, (counts.get(job.status) || 0) + 1);
  return counts;
}

// One bar split in proportion to how many jobs sit in each stage.
function renderPipelineBar(container, jobs) {
  const counts = stageCounts(jobs);
  const segments = [];
  for (const [value, label] of STAGES) {
    const count = counts.get(value);
    if (!count) continue;
    const segment = document.createElement("span");
    segment.className = "pipeline-segment";
    segment.dataset.status = value;
    segment.style.flexGrow = String(count);
    segment.title = `${label}: ${count}`;
    segments.push(segment);
  }
  container.replaceChildren(...segments);
  container.hidden = segments.length === 0;
  container.setAttribute("role", "img");
  container.setAttribute(
    "aria-label",
    STAGES.filter(([value]) => counts.get(value)).map(([value, label]) => `${label} ${counts.get(value)}`).join(", ")
  );
}

/* --------------------------------- CSV export -------------------------------- */

function csvCell(value) {
  let text = String(value ?? "");
  // Stop spreadsheet apps from treating scraped text as a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function buildCsv(jobs) {
  const rows = [["Title", "Company", "Location", "Stage", "Link", "Site", "Saved at", "Stage changed at", "Updated at"]];
  for (const job of jobs) {
    rows.push([job.title, job.company, job.location, job.status, job.url, job.site, job.savedAt, job.statusChangedAt || "", job.updatedAt]);
  }
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

// Returns a short sentence to show the user.
function exportCsv(jobs) {
  if (jobs.length === 0) return "";
  // The BOM makes Excel open the file as UTF-8.
  const blob = new Blob(["﻿", buildCsv(jobs)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `job-tracker-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return `Exported ${jobs.length} job${jobs.length === 1 ? "" : "s"}.`;
}

/* ----------------------------- backup and restore ---------------------------- */

const BACKUP_NOTE =
  "Your list is stored only in this browser. Removing the extension erases it, and so does closing Firefox while the add-on is loaded temporarily. A backup file keeps it safe and lets you move it to another browser.";

function downloadText(text, filename, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildBackupFile(jobs) {
  return JSON.stringify({ app: "job-tracker", format: 1, exportedAt: new Date().toISOString(), jobs }, null, 2);
}

// Returns the list of jobs in a backup file, or throws with a readable message.
function parseBackupFile(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a Job Tracker backup.");
  }
  if (data?.app !== "job-tracker" || !Array.isArray(data.jobs)) throw new Error("That file isn't a Job Tracker backup.");
  return data.jobs;
}

// A line to show above the list when a backup is overdue, or "" when it isn't.
function backupReminder(jobs, lastBackupAt) {
  if (jobs.length < 5) return "";
  if (!lastBackupAt) return `${jobs.length} jobs saved, no backup yet.`;
  const days = daysSince(lastBackupAt);
  return days >= 14 ? `Last backup was ${days} days ago.` : "";
}

// Download the backup file and remember when it was made.
async function saveBackup(jobs, say) {
  if (jobs.length === 0) {
    say("Nothing to back up yet.", "error");
    return "";
  }
  downloadText(buildBackupFile(jobs), `job-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`, "application/json");
  let when = new Date().toISOString();
  try {
    when = (await send("MARK_BACKUP")).lastBackupAt;
  } catch {
    /* the file was still saved */
  }
  say(`Backup saved with ${jobs.length} job${jobs.length === 1 ? "" : "s"}.`);
  return when;
}

/*
 * The Backup button and the panel it opens. Returns { button, panel, open }
 * so each page can place them: the board floats the panel under the button,
 * the popup shows it inline.
 *
 *   getJobs()        -> the current list
 *   say(text, tone)  -> show a status message on the page
 *   onBackedUp(when) -> called after a backup file is saved
 *   onRestored(r)    -> called with { jobs, added, updated, skipped }
 *   restoreHere      -> false in the popup: choosing a file would close the
 *                       popup, so Restore opens the board and continues there
 */
function buildBackup({ getJobs, say, onBackedUp, onRestored, restoreHere }) {
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  const button = make("button", "ghost", "Backup");
  button.type = "button";
  button.setAttribute("aria-expanded", "false");

  const panel = make("div", "backup-panel");
  panel.hidden = true;
  const save = make("button", "ghost", "Save a backup");
  const restore = make("button", "ghost", "Restore from a file");
  save.type = restore.type = "button";
  const actions = make("div", "backup-actions");
  actions.append(save, restore);

  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = ".json,application/json";
  picker.hidden = true;
  panel.append(make("p", "backup-note", BACKUP_NOTE), actions, picker);

  const setOpen = (open) => {
    panel.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (open) panel.scrollIntoView({ block: "nearest" }); // the popup may need to scroll to show it
  };
  button.addEventListener("click", () => setOpen(panel.hidden));
  document.addEventListener("click", (event) => {
    if (!panel.contains(event.target) && !button.contains(event.target)) setOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setOpen(false);
  });

  save.addEventListener("click", async () => {
    const when = await saveBackup(getJobs(), say);
    if (when) onBackedUp(when);
    setOpen(false);
  });

  restore.addEventListener("click", () => {
    if (restoreHere) return picker.click();
    chrome.tabs.create({ url: chrome.runtime.getURL("board.html#restore") });
    window.close();
  });

  picker.addEventListener("change", async () => {
    const file = picker.files[0];
    picker.value = ""; // so the same file can be chosen again
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("That file is too large to be a Job Tracker backup.");
      const result = await send("IMPORT_JOBS", { jobs: parseBackupFile(await file.text()) });
      onRestored(result);
      say(`Restored: ${result.added} added, ${result.updated} updated, ${result.skipped} already up to date.`);
    } catch (error) {
      say(error.message, "error");
    }
    setOpen(false);
  });

  return { button, panel, open: () => setOpen(true) };
}

/* ------------------------------ day / night -------------------------------- */

// Hook up the sun/moon button that both pages have in their HTML.
// The colours themselves are switched by theme.js and base.css.
function wireThemeToggle(button) {
  const label = () => {
    const night = window.jobTrackerTheme.current() === "dark";
    const text = night ? "Switch to day mode" : "Switch to night mode";
    button.setAttribute("aria-label", text);
    button.title = text;
  };
  button.addEventListener("click", () => {
    window.jobTrackerTheme.set(window.jobTrackerTheme.current() === "dark" ? "light" : "dark");
    label();
  });
  label();
}

/* ----------------------------------- icons ---------------------------------- */

// Small line drawings, one per stage plus the brand mark. Each entry is a
// list of [tag, attributes] drawn on a 24 x 24 grid.
const ICONS = {
  Saved: [["circle", { cx: 10.5, cy: 10.5, r: 6 }], ["path", { d: "M15 15l5.5 5.5" }]], // found it
  Applied: [["rect", { x: 4, y: 5, width: 16, height: 11, rx: 1.5 }], ["path", { d: "M2 19.5h20M8 9h8M8 12.5h5" }]], // sent from the laptop
  Interviewing: [["circle", { cx: 8.5, cy: 10, r: 3 }], ["path", { d: "M2.5 20.5c0-3.4 2.7-6 6-6s6 2.600 6 6M14 3.500h7.500v5.500h-3l-2.200 2.200v-2.200H14z" }]], // someone asking
  Offer: [["path", { d: "M6 3h8l4 4v14H6zM14 3v4h4M9 17.500l1-3 5.500-5.500 2 2-5.500 5.500z" }]], // paper to sign
  Rejected: [["circle", { cx: 12, cy: 12, r: 8.5 }], ["path", { d: "M9 9l6 6M15 9l-6 6" }]],
  brand: [["rect", { x: 3, y: 7.5, width: 18, height: 12, rx: 2 }], ["path", { d: "M9 7.500v-2h6v2M3 12.500h18" }]], // briefcase
};

function buildIcon(name) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const [tag, attributes] of ICONS[name] || []) {
    const shape = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, String(value));
    svg.append(shape);
  }
  return svg;
}

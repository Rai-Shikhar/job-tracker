/*
 * background.js — the Manifest V3 service worker (an event page in Firefox).
 *
 * It is the middleman and the only file that touches storage:
 *
 *   popup   --SCRAPE_TAB-->  background  --SCRAPE_JOB-->  content script
 *   popup   --SAVE_JOB / GET_JOBS / UPDATE_STATUS / DELETE_JOB / RESET_MUTED / IMPORT_JOBS-->  background
 *   content --PAGE_JOB / SAVE_JOB / DISMISS_PROMPT / MUTE_SITE-->  background
 *
 * Browsers shut this script down when idle, so nothing important is kept in
 * variables — everything lives in chrome.storage.local.
 */

const JOBS_KEY = "jobs";
const MUTED_KEY = "mutedSites"; // sites where the in-page prompt is turned off
const DISMISSED_KEY = "dismissedUrls"; // job links whose prompt was closed
const DISMISSED_LIMIT = 300;
const BACKUP_KEY = "lastBackupAt"; // when a backup file was last saved
const STATUSES = ["Saved", "Applied", "Interviewing", "Offer", "Rejected"];

/* --------------------------------- storage --------------------------------- */

async function readList(key) {
  const stored = await chrome.storage.local.get(key);
  return Array.isArray(stored[key]) ? stored[key] : [];
}

const readJobs = () => readList(JOBS_KEY);
const writeJobs = (jobs) => chrome.storage.local.set({ [JOBS_KEY]: jobs });

// Run read-modify-write operations one at a time so two quick clicks can't
// overwrite each other.
let writeQueue = Promise.resolve();
function withWriteLock(task) {
  const run = writeQueue.then(task);
  writeQueue = run.catch(() => {});
  return run;
}

/* --------------------------------- helpers --------------------------------- */

function fail(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

const trimTo = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// Two links are "the same job" if they match apart from a trailing slash.
function urlKey(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

function sanitizeJob(input) {
  const title = trimTo(input?.title, 300);
  if (!title) throw fail("Add a job title before saving.", "INVALID");

  const rawUrl = String(input?.url ?? "").trim().slice(0, 2000);
  let url = "";
  if (rawUrl) {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw fail("The job link isn't a full web address. It should start with https://", "INVALID");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw fail("The job link must start with http:// or https://", "INVALID");
    }
    url = parsed.toString();
  }

  // The site's icon, shown next to the job. Only plain web addresses are kept.
  const rawIcon = String(input?.icon ?? "").trim();
  const icon = /^https?:\/\//i.test(rawIcon) && rawIcon.length <= 1000 ? rawIcon : "";

  return {
    title,
    company: trimTo(input?.company, 200),
    location: trimTo(input?.location, 200),
    url,
    site: trimTo(input?.site, 100),
    icon,
    status: STATUSES.includes(input?.status) ? input.status : "Saved",
  };
}

// The small marker on the toolbar icon: "+" = job found, "✓" = already saved.
async function setBadge(tabId, kind) {
  if (!Number.isInteger(tabId)) return;
  const text = kind === "saved" ? "✓" : kind === "found" ? "+" : "";
  try {
    await chrome.action.setBadgeText({ tabId, text });
    if (text) await chrome.action.setBadgeBackgroundColor({ tabId, color: kind === "saved" ? "#1b7a45" : "#2747c7" });
    if (text && chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ tabId, color: "#ffffff" });
  } catch {
    /* the tab was closed */
  }
}

/* ------------------------------ popup handlers ----------------------------- */

// Ask the content script in the given tab for the job details.
async function scrapeTab({ tabId }) {
  if (!Number.isInteger(tabId)) throw fail("No active tab found.", "NO_TAB");

  const ask = () => chrome.tabs.sendMessage(tabId, { type: "SCRAPE_JOB" }, { frameId: 0 });

  let reply;
  try {
    reply = await ask(); // content.js is normally already in the page
  } catch {
    // It isn't there: the tab was open before the extension was installed,
    // or it's a page extensions can't touch. Try putting it there.
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    } catch {
      // chrome:// pages, the Chrome Web Store, the PDF viewer, etc.
      throw fail("The browser doesn't allow extensions to read this page.", "READ_BLOCKED");
    }
    try {
      reply = await ask();
    } catch {
      throw fail("The page did not respond. Reload it and try again.", "NO_RESPONSE");
    }
  }
  if (!reply?.ok) throw fail(reply?.error || "The page could not be read.", "SCRAPE_FAILED");

  const jobs = await readJobs();
  const key = urlKey(reply.data.url);
  const existing = (key && jobs.find((job) => urlKey(job.url) === key)) || null;
  return { job: reply.data, existing };
}

function saveJob({ job, tabId }, sender) {
  return withWriteLock(async () => {
    const clean = sanitizeJob(job);
    const jobs = await readJobs();
    const now = new Date().toISOString();
    const key = urlKey(clean.url);
    const index = key ? jobs.findIndex((item) => urlKey(item.url) === key) : -1;

    let saved;
    if (index !== -1) {
      // Same link saved before: update it instead of adding a duplicate.
      const old = jobs[index];
      saved = { ...old, ...clean, icon: clean.icon || old.icon || "", updatedAt: now };
      if (clean.status !== old.status || !old.statusChangedAt) saved.statusChangedAt = now;
      jobs[index] = saved;
    } else {
      saved = { id: crypto.randomUUID(), ...clean, savedAt: now, statusChangedAt: now, updatedAt: now };
      jobs.unshift(saved); // newest first
    }
    await writeJobs(jobs);

    // Mark the job's tab as saved. When the popup did the saving, also tell
    // the page so it can close its prompt.
    const fromPopup = senderKind(sender) === "popup";
    const pageTabId = fromPopup ? tabId : sender.tab?.id;
    await setBadge(pageTabId, "saved");
    if (fromPopup && Number.isInteger(tabId)) {
      chrome.tabs.sendMessage(tabId, { type: "JOB_SAVED" }, { frameId: 0 }).catch(() => {});
    }

    return { job: saved, updated: index !== -1, jobs };
  });
}

async function getJobs() {
  const stored = await chrome.storage.local.get(BACKUP_KEY);
  return { jobs: await readJobs(), mutedSites: await readList(MUTED_KEY), lastBackupAt: stored[BACKUP_KEY] || "" };
}

function updateStatus({ id, status }) {
  return withWriteLock(async () => {
    if (!STATUSES.includes(status)) throw fail("Unknown stage.", "INVALID");
    const jobs = await readJobs();
    const job = jobs.find((item) => item.id === id);
    if (!job) throw fail("That job is no longer in the list.", "NOT_FOUND");
    const now = new Date().toISOString();
    if (job.status !== status) job.statusChangedAt = now; // drives "Applied 5 days ago"
    job.status = status;
    job.updatedAt = now;
    await writeJobs(jobs);
    return { jobs };
  });
}

function deleteJob({ id }) {
  return withWriteLock(async () => {
    const jobs = (await readJobs()).filter((item) => item.id !== id);
    await writeJobs(jobs);
    return { jobs };
  });
}

function resetMuted() {
  return withWriteLock(async () => {
    await chrome.storage.local.set({ [MUTED_KEY]: [], [DISMISSED_KEY]: [] });
    return { mutedSites: [] };
  });
}

// A backup file was just saved: remember when, so the reminder goes quiet.
async function markBackup() {
  const lastBackupAt = new Date().toISOString();
  await chrome.storage.local.set({ [BACKUP_KEY]: lastBackupAt });
  return { lastBackupAt };
}

// Restore from a backup file. Jobs are merged into the current list, never
// wiped: a job with the same link is replaced only if the backup's copy is
// newer; everything else in the backup is added.
function importJobs({ jobs: incoming }) {
  return withWriteLock(async () => {
    if (!Array.isArray(incoming) || incoming.length > 5000) throw fail("That file isn't a Job Tracker backup.", "INVALID");

    const jobs = await readJobs();
    const now = new Date().toISOString();
    const dateOr = (value, fallback) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : fallback);
    let added = 0;
    let updated = 0;
    let skipped = 0;

    for (const raw of incoming) {
      let clean;
      try {
        clean = sanitizeJob(raw); // same checks as a normal save
      } catch {
        skipped += 1;
        continue;
      }
      const updatedAt = dateOr(raw?.updatedAt, now);
      const job = {
        id: typeof raw?.id === "string" && /^[\w-]{1,64}$/.test(raw.id) ? raw.id : crypto.randomUUID(),
        ...clean,
        savedAt: dateOr(raw?.savedAt, now),
        statusChangedAt: dateOr(raw?.statusChangedAt, updatedAt),
        updatedAt,
      };

      const key = urlKey(job.url);
      const index = jobs.findIndex((item) => (key ? urlKey(item.url) === key : item.id === job.id));
      if (index === -1) {
        if (jobs.some((item) => item.id === job.id)) job.id = crypto.randomUUID();
        jobs.push(job);
        added += 1;
      } else if (Date.parse(job.updatedAt) > (Date.parse(jobs[index].updatedAt) || 0)) {
        jobs[index] = { ...job, id: jobs[index].id };
        updated += 1;
      } else {
        skipped += 1; // the copy already here is the same or newer
      }
    }

    jobs.sort((a, b) => (Date.parse(b.savedAt) || 0) - (Date.parse(a.savedAt) || 0)); // newest first
    await writeJobs(jobs);
    return { jobs, added, updated, skipped };
  });
}

/* ------------------------- content-script handlers ------------------------- */

// The content script found (or didn't find) a job on its page.
// Sets the toolbar badge and says whether to show the in-page prompt.
async function pageJob({ job }, sender) {
  const tabId = sender.tab?.id;
  if (!job) {
    await setBadge(tabId, "none");
    return { show: false };
  }

  const key = urlKey(job.url);
  const site = trimTo(job.site, 100);
  const [jobs, muted, dismissed] = await Promise.all([readJobs(), readList(MUTED_KEY), readList(DISMISSED_KEY)]);
  const saved = Boolean(key) && jobs.some((item) => urlKey(item.url) === key);

  await setBadge(tabId, saved ? "saved" : "found");
  return { show: !saved && !muted.includes(site) && !dismissed.includes(key), saved };
}

function dismissPrompt({ url }) {
  return withWriteLock(async () => {
    const key = urlKey(url).slice(0, 2000);
    if (!key) return {};
    const dismissed = (await readList(DISMISSED_KEY)).filter((item) => item !== key);
    dismissed.push(key);
    await chrome.storage.local.set({ [DISMISSED_KEY]: dismissed.slice(-DISMISSED_LIMIT) });
    return {};
  });
}

function muteSite({ site }) {
  return withWriteLock(async () => {
    const name = trimTo(site, 100);
    if (!name) return {};
    const muted = await readList(MUTED_KEY);
    if (!muted.includes(name)) muted.push(name);
    await chrome.storage.local.set({ [MUTED_KEY]: muted.slice(-200) });
    return {};
  });
}

/* ------------------------------ message router ----------------------------- */

// Who may ask for what. "popup" = the extension's own pages; "page" = this
// extension's content script running in a tab. Web pages themselves can never
// send messages here.
const HANDLERS = {
  SCRAPE_TAB: { from: ["popup"], run: scrapeTab },
  GET_JOBS: { from: ["popup"], run: getJobs },
  UPDATE_STATUS: { from: ["popup"], run: updateStatus },
  DELETE_JOB: { from: ["popup"], run: deleteJob },
  RESET_MUTED: { from: ["popup"], run: resetMuted },
  IMPORT_JOBS: { from: ["popup"], run: importJobs },
  MARK_BACKUP: { from: ["popup"], run: markBackup },
  SAVE_JOB: { from: ["popup", "page"], run: saveJob },
  PAGE_JOB: { from: ["page"], run: pageJob },
  DISMISS_PROMPT: { from: ["page"], run: dismissPrompt },
  MUTE_SITE: { from: ["page"], run: muteSite },
};

function senderKind(sender) {
  if (sender.id !== chrome.runtime.id) return "other";
  if (String(sender.url || "").startsWith(chrome.runtime.getURL(""))) return "popup";
  return sender.tab ? "page" : "other";
}

// Registered at the top level so the listener exists every time the browser
// wakes this script.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = HANDLERS[message?.type];
  if (!handler || !handler.from.includes(senderKind(sender))) return false;

  Promise.resolve()
    .then(() => handler.run(message, sender))
    .then(
      (data) => sendResponse({ ok: true, data }),
      (error) => sendResponse({ ok: false, error: String(error?.message || error), code: error?.code || "ERROR" })
    );

  return true; // keep the channel open for the async reply
});

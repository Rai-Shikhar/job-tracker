/*
 * popup.js — the menu that opens when you click the extension icon.
 *
 * It never touches the web page or storage directly. Everything goes through
 * the background script (see send() in shared.js).
 */

const $ = (id) => document.getElementById(id);

const els = {
  tabCurrent: $("tab-current"),
  tabSaved: $("tab-saved"),
  panelCurrent: $("panel-current"),
  panelSaved: $("panel-saved"),
  savedCount: $("saved-count"),
  access: $("access"),
  accessText: $("access-text"),
  accessButton: $("access-button"),
  source: $("source"),
  stamp: $("stamp"),
  form: $("job-form"),
  avatarSlot: $("avatar-slot"),
  title: $("field-title"),
  company: $("field-company"),
  location: $("field-location"),
  url: $("field-url"),
  stageTrack: $("stage-track"),
  saveButton: $("save-button"),
  saveMessage: $("save-message"),
  reminder: $("reminder"),
  reminderText: $("reminder-text"),
  reminderButton: $("reminder-button"),
  pipeline: $("pipeline"),
  filters: $("filters"),
  filter: $("filter"),
  list: $("job-list"),
  empty: $("empty-state"),
  mutedNote: $("muted-note"),
  mutedText: $("muted-text"),
  resetMuted: $("reset-muted"),
  listMessage: $("list-message"),
  boardButton: $("board-button"),
  exportButton: $("export-button"),
};

const state = {
  jobs: [], // everything in storage, newest first
  mutedSites: [], // sites where the in-page prompt is switched off
  lastBackupAt: "", // when a backup file was last saved
  site: "", // hostname of the page being viewed
  icon: "", // that page's icon, saved with the job
  tabId: null, // the tab the popup was opened on
  stageFilter: "", // "" = all stages
};

/* ----------------------------------- tabs ----------------------------------- */

function showTab(name) {
  const saved = name === "saved";
  els.tabCurrent.setAttribute("aria-selected", String(!saved));
  els.tabSaved.setAttribute("aria-selected", String(saved));
  els.tabCurrent.tabIndex = saved ? -1 : 0;
  els.tabSaved.tabIndex = saved ? 0 : -1;
  els.panelCurrent.hidden = saved;
  els.panelSaved.hidden = !saved;
  if (!saved) fitTitle();
}

/* ------------------------------ "This page" tab ------------------------------ */

function setSource(text, tone = "info") {
  els.source.textContent = text;
  els.source.dataset.tone = tone;
}

function setMessage(element, text, tone = "ok") {
  element.textContent = text;
  element.dataset.tone = tone;
}

// The stamp in the corner shows the stage this job is saved under.
function showStamp(status, fresh) {
  els.stamp.textContent = stageLabel(status);
  els.stamp.dataset.status = status;
  els.stamp.hidden = false;
  els.stamp.classList.remove("fresh");
  if (fresh) {
    void els.stamp.offsetWidth; // restart the animation
    els.stamp.classList.add("fresh");
  }
}

// The title is a textarea so long titles wrap; grow it to fit its text.
function fitTitle() {
  els.title.style.height = "auto";
  els.title.style.height = `${els.title.scrollHeight + 2}px`;
}

function refreshAvatar() {
  els.avatarSlot.replaceChildren(buildAvatar({ company: els.company.value, title: els.title.value, icon: state.icon }));
}

function buildStagePicker() {
  for (const [value, label] of STAGES) {
    const option = document.createElement("label");
    option.className = "stage-option";
    option.dataset.status = value;

    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "status";
    radio.value = value;

    const text = document.createElement("span");
    text.textContent = label;

    option.append(radio, text);
    els.stageTrack.append(option);
  }
}

const stageRadios = () => [...els.stageTrack.querySelectorAll("input")];
const selectedStage = () => stageRadios().find((radio) => radio.checked)?.value || "Saved";

function selectStage(value) {
  const wanted = STAGE_VALUES.includes(value) ? value : "Saved";
  for (const radio of stageRadios()) radio.checked = radio.value === wanted;
}

function setFormDisabled(disabled) {
  for (const field of [els.title, els.company, els.location, els.url, els.saveButton, ...stageRadios()]) {
    field.disabled = disabled;
  }
}

function fillForm(job) {
  els.title.value = job.title || "";
  els.company.value = job.company || "";
  els.location.value = job.location || "";
  els.url.value = job.url || "";
  state.icon = job.icon || "";
  selectStage(job.status);
  fitTitle();
  refreshAvatar();
}

async function loadCurrentPage() {
  setFormDisabled(true);

  let tab;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    tab = undefined;
  }
  state.tabId = tab?.id ?? null;

  try {
    const { job, existing } = await send("SCRAPE_TAB", { tabId: tab?.id });
    state.site = job.site || "";

    if (existing) {
      // Show what was saved before, so re-saving doesn't wipe manual edits.
      fillForm({ ...existing, icon: existing.icon || job.icon });
      els.saveButton.textContent = "Update job";
      setSource(`Saved on ${formatDate(existing.savedAt)}`);
      showStamp(existing.status, false);
    } else {
      fillForm(job);
      if (!job.confident) {
        setSource("Best guess from this page. Check it before saving.", "warn");
      } else if (!job.title || !job.company) {
        setSource("Some details weren't on this page. Fill in the gaps.", "warn");
      } else {
        setSource(job.detectedBy === "site" ? `Read from ${job.siteName}` : "Read from this page's job data");
      }
    }
  } catch (error) {
    // Still let the user type a job in by hand.
    const tabUrl = /^https?:/i.test(tab?.url || "") ? tab.url : "";
    fillForm({ url: tabUrl });
    setSource(
      error.code === "READ_BLOCKED"
        ? "This page can't be read by extensions. Type the job in instead."
        : `${error.message} You can type the job in instead.`,
      "warn"
    );
  } finally {
    setFormDisabled(false);
    if (needsReload()) setSource(RELOAD_NOTE, "warn");
  }
}

async function onSave(event) {
  event.preventDefault();

  const job = {
    title: els.title.value,
    company: els.company.value,
    location: els.location.value,
    url: els.url.value,
    status: selectedStage(),
    site: state.site,
    icon: state.icon,
  };

  if (!job.title.trim()) {
    setMessage(els.saveMessage, "Add a job title before saving.", "error");
    els.title.focus();
    return;
  }

  els.saveButton.disabled = true;
  try {
    const result = await send("SAVE_JOB", { job, tabId: state.tabId });
    if (Array.isArray(result?.jobs)) state.jobs = result.jobs;
    renderSaved();
    els.saveButton.textContent = "Update job";
    setSource(result.updated ? "Updated just now" : "Saved just now");
    showStamp(result.job.status, true);
    setMessage(els.saveMessage, "");
  } catch (error) {
    setMessage(els.saveMessage, error.message, "error");
  } finally {
    els.saveButton.disabled = false;
  }
}

/* -------------------------------- "Saved" tab -------------------------------- */

function matchesSearch(job, query) {
  if (!query) return true;
  return [job.title, job.company, job.location, job.status, job.site].join(" ").toLowerCase().includes(query);
}

// The legend under the pipeline bar: one entry per stage that has jobs in it.
// Clicking an entry filters the list to that stage.
function renderFilters() {
  const counts = stageCounts(state.jobs);
  if (state.stageFilter && !counts.get(state.stageFilter)) state.stageFilter = "";

  const chips = [];
  const addChip = (value, label, count) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    if (value) chip.dataset.status = value;
    chip.setAttribute("aria-pressed", String(state.stageFilter === value));
    const number = document.createElement("b");
    number.textContent = String(count);
    chip.append(label, number);
    chip.addEventListener("click", () => {
      state.stageFilter = value;
      renderSaved();
    });
    chips.push(chip);
  };

  if (state.jobs.length > 0) {
    addChip("", "All", state.jobs.length);
    for (const [value, label] of STAGES) {
      if (counts.get(value)) addChip(value, label, counts.get(value));
    }
  }
  els.filters.replaceChildren(...chips);
}

async function changeStage(job, status) {
  try {
    const result = await send("UPDATE_STATUS", { id: job.id, status });
    if (Array.isArray(result?.jobs)) state.jobs = result.jobs;
    renderSaved();
    setMessage(els.listMessage, `Moved to ${stageLabel(status)}.`);
  } catch (error) {
    setMessage(els.listMessage, error.message, "error");
  }
}

function buildJobItem(job) {
  const item = document.createElement("li");
  item.className = "job";

  const main = document.createElement("div");
  main.className = "job-main";

  // Title (a link when there is one). textContent only — never innerHTML —
  // because this text came from a web page.
  let title;
  if (isHttpUrl(job.url)) {
    title = document.createElement("a");
    title.href = job.url;
    title.target = "_blank";
    title.rel = "noopener noreferrer";
  } else {
    title = document.createElement("span");
  }
  title.className = "job-title";
  title.textContent = job.title;
  main.append(title);

  const subText = [job.company, job.location].filter(Boolean).join(", ");
  if (subText) {
    const sub = document.createElement("p");
    sub.className = "job-sub";
    sub.textContent = subText;
    main.append(sub);
  }

  const timing = jobTiming(job);
  const time = document.createElement("p");
  time.className = "job-time";
  time.dataset.stale = String(timing.stale);
  time.textContent = timing.text;
  time.title = `First saved ${formatDate(job.savedAt)}`;
  main.append(time);

  const actions = document.createElement("div");
  actions.className = "job-actions";

  // Two clicks to remove: the first arms the button for a few seconds.
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "delete";
  remove.textContent = "Remove";
  remove.setAttribute("aria-label", `Remove ${job.title}`);
  let disarmTimer;
  remove.addEventListener("click", async () => {
    if (remove.dataset.armed !== "true") {
      remove.dataset.armed = "true";
      remove.textContent = "Click again to remove";
      disarmTimer = setTimeout(() => {
        remove.dataset.armed = "false";
        remove.textContent = "Remove";
      }, 3000);
      return;
    }
    clearTimeout(disarmTimer);
    try {
      const result = await send("DELETE_JOB", { id: job.id });
      if (Array.isArray(result?.jobs)) state.jobs = result.jobs;
      renderSaved();
      setMessage(els.listMessage, "Removed.");
    } catch (error) {
      setMessage(els.listMessage, error.message, "error");
    }
  });

  actions.append(buildStageTrack(job, (status) => changeStage(job, status)), remove);
  main.append(actions);

  item.append(buildAvatar(job), main);
  return item;
}

function renderSaved() {
  const reminder = backupReminder(state.jobs, state.lastBackupAt);
  els.reminder.hidden = !reminder;
  els.reminderText.textContent = reminder;

  renderPipelineBar(els.pipeline, state.jobs);
  renderFilters();

  const query = els.filter.value.trim().toLowerCase();
  const visible = state.jobs.filter((job) => (!state.stageFilter || job.status === state.stageFilter) && matchesSearch(job, query));

  els.savedCount.textContent = String(state.jobs.length);
  els.list.replaceChildren(...visible.map(buildJobItem));
  els.exportButton.disabled = state.jobs.length === 0;
  els.filter.hidden = state.jobs.length < 4; // search only earns its space on a longer list

  if (state.jobs.length === 0) {
    els.empty.textContent = "Nothing saved yet. Open a job posting and save it from the This page tab.";
    els.empty.hidden = false;
  } else if (visible.length === 0) {
    els.empty.textContent = "No saved jobs match that search.";
    els.empty.hidden = false;
  } else {
    els.empty.hidden = true;
  }

  const muted = state.mutedSites.length;
  els.mutedNote.hidden = muted === 0;
  els.mutedText.textContent = muted === 1 ? `Save prompts are off on ${state.mutedSites[0]}.` : `Save prompts are off on ${muted} sites.`;
}

/* ------------------------------- site access ------------------------------- */

// Without access to job pages the card can only appear after the toolbar icon
// is clicked. Show the bar when that access is missing.
async function checkAccess() {
  try {
    els.access.hidden = await chrome.permissions.contains(ALL_SITES);
  } catch {
    els.access.hidden = true; // can't tell — don't nag
  }
}

function onAllowAccess() {
  // Must be called straight from the click, with nothing awaited before it,
  // or the browser refuses to show its permission prompt.
  let asking;
  try {
    asking = chrome.permissions.request(ALL_SITES);
  } catch {
    asking = Promise.resolve(false);
  }
  Promise.resolve(asking).then(
    (granted) => {
      if (granted) {
        els.accessText.textContent = "Allowed. Reload your open job tabs and the card will appear by itself.";
        els.accessButton.hidden = true;
      } else {
        els.accessText.textContent = "Not allowed yet. Without it, the card only appears after you click the toolbar icon.";
      }
    },
    () => {
      els.accessText.textContent = "The browser didn't show its prompt. Turn it on under this extension's Permissions in the add-ons page.";
    }
  );
}

/* ----------------------------------- start ----------------------------------- */

async function loadSavedJobs() {
  try {
    const data = await send("GET_JOBS");
    state.jobs = Array.isArray(data?.jobs) ? data.jobs : [];
    state.mutedSites = Array.isArray(data?.mutedSites) ? data.mutedSites : [];
    state.lastBackupAt = data?.lastBackupAt || "";
  } catch (error) {
    setMessage(els.listMessage, error.message, "error");
  }
  renderSaved();
}

async function onResetMuted() {
  try {
    const data = await send("RESET_MUTED");
    state.mutedSites = Array.isArray(data?.mutedSites) ? data.mutedSites : [];
    renderSaved();
    setMessage(els.listMessage, "Save prompts are back on.");
  } catch (error) {
    setMessage(els.listMessage, error.message, "error");
  }
}

function init() {
  buildStagePicker();
  selectStage("Saved");
  refreshAvatar();

  els.tabCurrent.addEventListener("click", () => showTab("current"));
  els.tabSaved.addEventListener("click", () => showTab("saved"));
  for (const tab of [els.tabCurrent, els.tabSaved]) {
    tab.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const other = tab === els.tabCurrent ? els.tabSaved : els.tabCurrent;
      showTab(other === els.tabSaved ? "saved" : "current");
      other.focus();
    });
  }

  els.title.addEventListener("input", () => {
    fitTitle();
    if (!els.company.value) refreshAvatar();
  });
  els.title.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault(); // a title is one line of text; Enter saves
    els.form.requestSubmit();
  });
  els.company.addEventListener("input", refreshAvatar);

  els.accessButton.addEventListener("click", onAllowAccess);
  els.form.addEventListener("submit", onSave);
  els.filter.addEventListener("input", renderSaved);
  els.resetMuted.addEventListener("click", onResetMuted);
  els.exportButton.addEventListener("click", () => setMessage(els.listMessage, exportCsv(state.jobs)));
  els.boardButton.addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("board.html") });
    window.close();
  });

  // Backup and restore: a plain button beside Export CSV, plus a reminder
  // line above the list when a backup is overdue.
  const backedUp = (when) => {
    state.lastBackupAt = when;
    renderSaved();
  };
  const backup = buildBackup({
    getJobs: () => state.jobs,
    say: (text, tone) => setMessage(els.listMessage, text, tone),
    onBackedUp: backedUp,
    onRestored: () => {},
    restoreHere: false,
  });
  $("backup-slot").append(backup.button);
  $("backup-panel-slot").append(backup.panel);
  els.reminderButton.addEventListener("click", async () => {
    const when = await saveBackup(state.jobs, (text, tone) => setMessage(els.listMessage, text, tone));
    if (when) backedUp(when);
  });

  wireThemeToggle($("theme-toggle"));
  document.querySelector(".brand").prepend(buildIcon("brand"));
  checkAccess();
  loadSavedJobs();
  loadCurrentPage();
}

init();

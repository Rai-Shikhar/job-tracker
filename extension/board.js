/*
 * board.js — the full-page board (board.html), opened from the popup.
 *
 * One column per stage. Drag a card to another column to move the job, or use
 * the "Move to" menu on the card. Like the popup, it reads and writes only
 * through the background script (see send() in shared.js).
 */

const $ = (id) => document.getElementById(id);

const els = {
  summary: $("summary"),
  search: $("search"),
  exportButton: $("export-button"),
  pipeline: $("pipeline"),
  message: $("message"),
  columns: $("columns"),
  empty: $("empty"),
};

const state = {
  jobs: [],
  lastBackupAt: "",
  draggingId: null,
};

function setMessage(text, tone = "ok") {
  els.message.textContent = text;
  els.message.dataset.tone = tone;
}

/* ---------------------------------- data ---------------------------------- */

async function load() {
  try {
    const data = await send("GET_JOBS");
    state.jobs = Array.isArray(data?.jobs) ? data.jobs : [];
    state.lastBackupAt = data?.lastBackupAt || "";
  } catch (error) {
    setMessage(error.message, "error");
  }
  render();
  if (needsReload()) setMessage(RELOAD_NOTE, "error");
}

async function moveJob(id, status) {
  const job = state.jobs.find((item) => item.id === id);
  if (!job || job.status === status) return;
  try {
    const result = await send("UPDATE_STATUS", { id, status });
    if (Array.isArray(result?.jobs)) state.jobs = result.jobs;
    render();
    setMessage(`Moved "${job.title}" to ${stageLabel(status)}.`);
  } catch (error) {
    setMessage(error.message, "error");
  }
}

async function removeJob(id) {
  try {
    const result = await send("DELETE_JOB", { id });
    if (Array.isArray(result?.jobs)) state.jobs = result.jobs;
    render();
    setMessage("Removed.");
  } catch (error) {
    setMessage(error.message, "error");
  }
}

/* ---------------------------------- cards --------------------------------- */

function buildCard(job) {
  const card = document.createElement("li");
  card.className = "card";
  card.draggable = true;
  card.dataset.id = job.id;

  card.addEventListener("dragstart", (event) => {
    state.draggingId = job.id;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", job.id);
    card.classList.add("dragging");
  });
  card.addEventListener("dragend", () => {
    state.draggingId = null;
    card.classList.remove("dragging");
    for (const column of els.columns.querySelectorAll(".column.over")) column.classList.remove("over");
  });

  const head = document.createElement("div");
  head.className = "card-head";

  const words = document.createElement("div");
  words.className = "card-words";

  // textContent only — never innerHTML — because this text came from a web page.
  let title;
  if (isHttpUrl(job.url)) {
    title = document.createElement("a");
    title.href = job.url;
    title.target = "_blank";
    title.rel = "noopener noreferrer";
    title.draggable = false; // drag the card, not the link
  } else {
    title = document.createElement("span");
  }
  title.className = "job-title";
  title.textContent = job.title;
  words.append(title);

  const subText = [job.company, job.location].filter(Boolean).join(", ");
  if (subText) {
    const sub = document.createElement("p");
    sub.className = "job-sub";
    sub.textContent = subText;
    words.append(sub);
  }
  head.append(buildAvatar(job), words);

  const timing = jobTiming(job);
  const time = document.createElement("p");
  time.className = "job-time";
  time.dataset.stale = String(timing.stale);
  time.textContent = timing.text;
  time.title = `First saved ${formatDate(job.savedAt)}`;

  const foot = document.createElement("div");
  foot.className = "card-foot";

  const move = document.createElement("select");
  move.className = "move";
  move.setAttribute("aria-label", `Move ${job.title} to another stage`);
  move.add(new Option("Move to…", ""));
  for (const [value, label] of STAGES) {
    if (value !== job.status) move.add(new Option(label, value));
  }
  move.addEventListener("change", () => {
    if (move.value) moveJob(job.id, move.value);
  });

  // Two clicks to remove: the first arms the button for a few seconds.
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "delete";
  remove.textContent = "Remove";
  remove.setAttribute("aria-label", `Remove ${job.title}`);
  let disarmTimer;
  remove.addEventListener("click", () => {
    if (remove.dataset.armed !== "true") {
      remove.dataset.armed = "true";
      remove.textContent = "Click again";
      disarmTimer = setTimeout(() => {
        remove.dataset.armed = "false";
        remove.textContent = "Remove";
      }, 3000);
      return;
    }
    clearTimeout(disarmTimer);
    removeJob(job.id);
  });

  foot.append(move, remove);
  card.append(head, time, foot);
  return card;
}

/* --------------------------------- columns -------------------------------- */

function buildColumn(value, label, jobs) {
  const column = document.createElement("section");
  column.className = "column";
  column.dataset.status = value;
  column.setAttribute("aria-label", `${label}, ${jobs.length} job${jobs.length === 1 ? "" : "s"}`);

  const head = document.createElement("div");
  head.className = "column-head";
  const name = document.createElement("h2");
  name.className = "column-name";
  name.append(buildIcon(value), label);
  const count = document.createElement("span");
  count.className = "column-count";
  count.textContent = String(jobs.length);
  head.append(name, count);

  const cards = document.createElement("ul");
  cards.className = "cards";
  cards.append(...jobs.map(buildCard));

  column.append(head, cards);
  if (jobs.length === 0) {
    const empty = document.createElement("p");
    empty.className = "column-empty";
    empty.textContent = "Drag a job here";
    cards.before(empty);
  }

  // Dropping a card anywhere on the column moves the job to that stage.
  column.addEventListener("dragover", (event) => {
    if (!state.draggingId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    column.classList.add("over");
  });
  column.addEventListener("dragleave", (event) => {
    if (!column.contains(event.relatedTarget)) column.classList.remove("over");
  });
  column.addEventListener("drop", (event) => {
    event.preventDefault();
    column.classList.remove("over");
    const id = state.draggingId || event.dataTransfer.getData("text/plain");
    if (id) moveJob(id, value);
  });

  return column;
}

function summarise(jobs) {
  if (jobs.length === 0) return "";
  const counts = stageCounts(jobs);
  const waiting = counts.get("Applied") + counts.get("Interviewing");
  const followUps = jobs.filter((job) => jobTiming(job).stale).length;
  const parts = [`${jobs.length} job${jobs.length === 1 ? "" : "s"} tracked`];
  if (waiting) parts.push(`${waiting} waiting on a reply`);
  if (followUps) parts.push(`${followUps} to follow up`);
  return `${parts.join(", ")}.`;
}

function render() {
  const query = els.search.value.trim().toLowerCase();
  const visible = state.jobs.filter(
    (job) => !query || [job.title, job.company, job.location, job.site].join(" ").toLowerCase().includes(query)
  );

  els.summary.textContent = summarise(state.jobs);
  const reminder = backupReminder(state.jobs, state.lastBackupAt);
  $("reminder").hidden = !reminder;
  $("reminder-text").textContent = reminder;
  renderPipelineBar(els.pipeline, state.jobs);
  els.exportButton.disabled = state.jobs.length === 0;
  els.empty.hidden = state.jobs.length > 0;

  els.columns.replaceChildren(
    ...STAGES.map(([value, label]) => buildColumn(value, label, visible.filter((job) => job.status === value)))
  );
}

/* ----------------------------------- start ---------------------------------- */

els.search.addEventListener("input", render);
els.exportButton.addEventListener("click", () => setMessage(exportCsv(state.jobs)));

const backedUp = (when) => {
  state.lastBackupAt = when;
  render();
};
const backup = buildBackup({
  getJobs: () => state.jobs,
  say: setMessage,
  onBackedUp: backedUp,
  onRestored: (result) => {
    if (Array.isArray(result?.jobs)) state.jobs = result.jobs;
    render();
  },
  restoreHere: true,
});
$("backup-slot").append(backup.button, backup.panel);
$("reminder-button").addEventListener("click", async () => {
  const when = await saveBackup(state.jobs, setMessage);
  if (when) backedUp(when);
});
if (window.location.hash === "#restore") backup.open(); // sent here by the popup's Restore button

wireThemeToggle($("theme-toggle"));
document.querySelector(".brand").prepend(buildIcon("brand"));

// Stay current when a job is saved or moved from another tab or the popup.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.jobs && !state.draggingId) load();
});

load();

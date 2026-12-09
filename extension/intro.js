/*
 * intro.js — a short title sequence before the popup or the board appears.
 *
 * A few motivation lines flash one after another in the display face, with a
 * blinking red cursor, then the page underneath is revealed and <html> gets
 * the class "intro-done", which starts the page's own entrance animations
 * (the red highlight that sweeps across the board's headline, for example).
 *
 *   - board: three lines, about 1.6 seconds in all
 *   - popup: one line, under a second, so saving a job stays quick
 *   - a click or any key skips it
 *   - skipped completely when the system asks for reduced motion, and on the
 *     board when it was opened to restore a backup
 */
(() => {
  const root = document.documentElement;
  const done = () => root.classList.add("intro-done");

  const LINES = [
    "One more application.",
    "Today counts.",
    "Your offer is loading.",
    "Apply. Follow up. Repeat.",
    "Every no is data.",
    "Stay in the room.",
    "Small steps, every day.",
    "The next one could be it.",
    "Show up again.",
    "Develop your future.",
    "Keep the streak alive.",
    "Send it.",
  ];

  const isBoard = document.body.classList.contains("board") || !!document.getElementById("columns");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || (isBoard && window.location.hash === "#restore")) {
    done();
    return;
  }

  // pick distinct lines at random
  const count = isBoard ? 3 : 1;
  const pool = [...LINES];
  const picked = [];
  while (picked.length < count && pool.length) picked.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);

  const overlay = document.createElement("div");
  overlay.className = isBoard ? "intro intro-board" : "intro intro-popup";
  overlay.setAttribute("aria-hidden", "true");

  const tag = document.createElement("span");
  tag.className = "intro-tag";
  tag.textContent = "[ Job Tracker ]";

  const line = document.createElement("p");
  line.className = "intro-line";

  const bar = document.createElement("span");
  bar.className = "intro-bar";
  bar.style.setProperty("--intro-ms", `${picked.length * (isBoard ? 480 : 620)}ms`);

  overlay.append(tag, line, bar);
  document.body.append(overlay);

  let index = 0;
  let timer = 0;
  let finished = false;

  function show(text) {
    line.textContent = text;
    line.classList.remove("flash");
    void line.offsetWidth; // restart the blink
    line.classList.add("flash");
  }

  function finish() {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    overlay.classList.add("out");
    done();
    setTimeout(() => overlay.remove(), 320);
    window.removeEventListener("keydown", finish, true);
  }

  function next() {
    if (index >= picked.length) return finish();
    show(picked[index]);
    index += 1;
    timer = setTimeout(next, isBoard ? 480 : 620);
  }

  overlay.addEventListener("pointerdown", finish);
  window.addEventListener("keydown", finish, true);
  next();
})();

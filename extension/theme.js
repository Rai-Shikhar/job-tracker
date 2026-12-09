/*
 * theme.js — day / night mode. Loaded first in <head> on the popup and the
 * board so the right colours are in place before anything is drawn.
 *
 * The choice is kept in two places:
 *   - localStorage (shared by the extension's own pages, readable instantly)
 *   - chrome.storage.local "theme" (so the card on job pages can follow it)
 * Until a choice is made, the pages follow the computer's own setting.
 */
(() => {
  const KEY = "job-tracker-theme";
  const system = window.matchMedia("(prefers-color-scheme: dark)");

  const chosen = () => {
    try {
      const value = localStorage.getItem(KEY);
      return value === "light" || value === "dark" ? value : "";
    } catch {
      return "";
    }
  };
  const current = () => chosen() || (system.matches ? "dark" : "light");
  const apply = () => {
    document.documentElement.dataset.theme = current();
  };

  apply();
  system.addEventListener("change", apply);
  window.addEventListener("storage", apply); // changed in another Job Tracker page

  window.jobTrackerTheme = {
    current,
    set(theme) {
      try {
        localStorage.setItem(KEY, theme);
      } catch {
        /* private windows: the choice just won't be remembered */
      }
      apply();
      try {
        chrome.storage.local.set({ theme });
      } catch {
        /* not fatal: only the in-page card misses the change */
      }
    },
  };
})();

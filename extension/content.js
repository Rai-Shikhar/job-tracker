/*
 * content.js — runs inside every web page (declared in manifest.json).
 *
 * It does two jobs:
 *   1. Scraping. When the popup asks (SCRAPE_JOB), it reads the page and
 *      replies with { title, company, location, url, ... }.
 *   2. Prompting. When the page looks like a job posting, it shows a small
 *      card in the corner offering to save it, so you don't have to remember
 *      to click the toolbar icon.
 *
 * Each field is looked up in three layers, most reliable first:
 *   1. Site rules      — CSS selectors for known job sites (ADAPTERS below)
 *   2. Structured data — schema.org "JobPosting" JSON-LD that many career
 *                        sites embed for Google Jobs
 *   3. Best guess      — headings, the tab title, meta tags, the hostname
 */
(() => {
  "use strict";

  // The background can also inject this file when the popup opens (for tabs
  // that were already open when the extension was installed). Run only once.
  if (window.__jobTrackerContentLoaded) return;
  window.__jobTrackerContentLoaded = true;
  if (window.top !== window) return; // never run inside iframes

  /* ============================ small helpers ============================ */

  const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

  // JSON-LD strings sometimes contain HTML entities such as &amp;
  function decodeEntities(value) {
    const text = clean(value);
    if (!text.includes("&")) return text;
    // DOMParser builds an inert document: nothing in it runs or loads.
    const parsed = new DOMParser().parseFromString(text, "text/html");
    return clean(parsed.documentElement.textContent);
  }

  function queryAll(selector) {
    try {
      return [...document.querySelectorAll(selector)];
    } catch {
      return []; // selector not supported by this browser
    }
  }

  // Text of the first element matching any selector, in order.
  function firstText(selectors, maxLength = 200) {
    for (const selector of selectors || []) {
      for (const node of queryAll(selector)) {
        const text = clean(node.textContent);
        if (text && text.length <= maxLength) return text;
      }
    }
    return "";
  }

  // Text of every element matching the first selector that matches anything.
  function allText(selectors, maxLength = 80) {
    for (const selector of selectors || []) {
      const texts = queryAll(selector)
        .map((node) => clean(node.textContent))
        .filter((text) => text && text.length <= maxLength);
      if (texts.length) return [...new Set(texts)].slice(0, 4).join(", ");
    }
    return "";
  }

  function meta(name) {
    const node = document.querySelector(`meta[property="${name}"], meta[name="${name}"]`);
    return clean(node?.getAttribute("content"));
  }

  // "PATNA" -> "Patna", "TECHNIX TECHNOLOGY" -> "Technix Technology".
  // Mixed-case text and short acronyms ("USA", "IBM") are left alone.
  function tidyCase(text) {
    const value = clean(text);
    if (value.length <= 4 || !/[a-z]/i.test(value)) return value;
    if (value !== value.toUpperCase() && value !== value.toLowerCase()) return value;
    return value
      .toLowerCase()
      .replace(/(^|[\s\-/(&.,])([a-z])/g, (_, before, letter) => before + letter.toUpperCase());
  }

  // "acme-corp" -> "Acme Corp"
  function prettifySlug(slug) {
    let text = slug || "";
    try {
      text = decodeURIComponent(text);
    } catch {
      /* keep the raw slug */
    }
    return clean(text.replace(/[-_+]+/g, " ")).replace(/\b[a-z]/g, (c) => c.toUpperCase());
  }

  const pathSegment = (index) => window.location.pathname.split("/").filter(Boolean)[index] || "";

  const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  /* ========================= 1. site-specific rules ========================= */
  // Job sites change their HTML often. When a site stops being read correctly,
  // this is the list to update: open DevTools on the job page, inspect the
  // title / company / location, and put the new selector at the front.

  const ADAPTERS = [
    {
      name: "LinkedIn",
      host: /(^|\.)linkedin\.com$/i,
      title: [
        ".job-details-jobs-unified-top-card__job-title h1",
        ".job-details-jobs-unified-top-card__job-title",
        ".jobs-unified-top-card__job-title",
        "h1.top-card-layout__title",
        "h1.topcard__title",
      ],
      company: [
        ".job-details-jobs-unified-top-card__company-name a",
        ".job-details-jobs-unified-top-card__company-name",
        ".jobs-unified-top-card__company-name a",
        ".jobs-unified-top-card__company-name",
        "a.topcard__org-name-link",
        ".topcard__flavor a",
      ],
      location: [
        ".job-details-jobs-unified-top-card__primary-description-container .tvm__text",
        ".job-details-jobs-unified-top-card__bullet",
        ".jobs-unified-top-card__bullet",
        ".topcard__flavor--bullet",
      ],
      // Search/collection pages keep the open job's id in ?currentJobId=
      link(url) {
        const id = url.searchParams.get("currentJobId") || (url.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/) || [])[1];
        return id ? `https://www.linkedin.com/jobs/view/${id}/` : "";
      },
    },
    {
      name: "Indeed",
      host: /(^|\.)indeed\.[a-z.]+$/i,
      title: [
        '[data-testid="jobsearch-JobInfoHeader-title"]',
        "h1.jobsearch-JobInfoHeader-title",
        "h2.jobsearch-JobInfoHeader-title",
      ],
      company: ['[data-testid="inlineHeader-companyName"]', '[data-company-name="true"]'],
      location: ['[data-testid="inlineHeader-companyLocation"]', '[data-testid="job-location"]', "#jobLocationText"],
      cleanTitle: (title) => title.replace(/\s*-\s*job post$/i, ""),
      link(url) {
        const id = url.searchParams.get("vjk") || url.searchParams.get("jk");
        return id ? `${url.origin}/viewjob?jk=${encodeURIComponent(id)}` : "";
      },
    },
    {
      name: "Naukri",
      host: /(^|\.)naukri\.com$/i,
      title: ['h1[class*="jd-header-title"]', "h1.jd-header-title"],
      company: ['[class*="jd-header-comp-name"] a', ".jd-header-comp-name a"],
      locationAll: ['[class*="jhc__location"] a', '[class*="jhc__loc"] a', ".loc a"],
      location: ['[class*="jhc__location"]', '[class*="jhc__loc"]'],
    },
    {
      name: "Glassdoor",
      host: /(^|\.)glassdoor\.[a-z.]+$/i,
      title: ['h1[id^="jd-job-title"]', '[data-test="job-title"]'],
      company: ['[class*="EmployerProfile_employerNameHeading"]', '[data-test="employer-name"]'],
      location: ['[data-test="location"]'],
    },
    {
      name: "Internshala",
      host: /(^|\.)internshala\.com$/i,
      title: [".profile_on_detail_page", ".heading_4_5.profile", ".profile"],
      company: [".company_name a", ".company-name", ".company_and_premium a"],
      locationAll: ["#location_names a", ".location_link"],
      location: ["#location_names"],
    },
    {
      name: "Greenhouse",
      host: /(^|\.)greenhouse\.io$/i,
      title: ["h1.app-title", ".job__title h1", "h1.section-header"],
      company: [".company-name"],
      location: [".job__location", ".location"],
      cleanCompany: (company) => company.replace(/^at\s+/i, ""),
      companyFromUrl: () => prettifySlug(pathSegment(0) === "embed" ? "" : pathSegment(0)),
    },
    {
      name: "Lever",
      host: /(^|\.)lever\.co$/i,
      title: [".posting-headline h2", ".posting-header h2"],
      company: [],
      location: [".posting-categories .location", ".posting-category.location"],
      cleanLocation: (location) => location.replace(/\s*\/\s*$/, ""),
      companyFromUrl: () => prettifySlug(pathSegment(0)),
    },
    {
      name: "Workday",
      host: /(^|\.)myworkdayjobs\.com$/i,
      title: ['[data-automation-id="jobPostingHeader"]'],
      company: [],
      location: ['[data-automation-id="locations"] dd', '[data-automation-id="locations"]'],
      cleanLocation: (location) => location.replace(/^locations?\s*/i, ""),
      companyFromUrl: () => prettifySlug(window.location.hostname.split(".")[0]),
    },
    {
      name: "Ashby",
      host: /(^|\.)ashbyhq\.com$/i,
      title: ["h1"],
      company: [],
      location: [],
      companyFromUrl: () => prettifySlug(pathSegment(0)),
    },
    {
      name: "SmartRecruiters",
      host: /(^|\.)smartrecruiters\.com$/i,
      title: ["h1.job-title", "h1"],
      company: [],
      location: ['[itemprop="jobLocation"]', ".job-details li"],
      companyFromUrl: () => prettifySlug(pathSegment(0)),
    },
  ];

  /* ===================== 2. schema.org JobPosting JSON-LD ==================== */

  function findPostingIn(node, depth) {
    if (!node || typeof node !== "object" || depth > 6) return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const hit = findPostingIn(item, depth + 1);
        if (hit) return hit;
      }
      return null;
    }
    const types = [].concat(node["@type"] || []);
    if (types.includes("JobPosting")) return node;
    return findPostingIn(node["@graph"], depth + 1) || findPostingIn(node.mainEntity, depth + 1);
  }

  function findJobPosting() {
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      let data;
      try {
        data = JSON.parse(script.textContent);
      } catch {
        continue; // malformed JSON-LD is common — ignore it
      }
      const posting = findPostingIn(data, 0);
      if (posting) return posting;
    }
    return null;
  }

  function formatAddress(address) {
    if (!address) return "";
    if (typeof address === "string") return decodeEntities(address);
    const country = address.addressCountry && typeof address.addressCountry === "object"
      ? address.addressCountry.name
      : address.addressCountry;
    // Some sites put "KA,IN" in one field and repeat the country in the next,
    // so split everything on commas and drop the repeats.
    const parts = [address.addressLocality, address.addressRegion, country]
      .map(decodeEntities)
      .flatMap((part) => part.split(","))
      .map(clean)
      .filter(Boolean);
    return [...new Set(parts)].join(", ");
  }

  function postingLocation(posting) {
    const places = [].concat(posting.jobLocation || []);
    const names = places
      .map((place) => (typeof place === "string" ? decodeEntities(place) : formatAddress(place?.address) || decodeEntities(place?.name)))
      .filter(Boolean);
    const unique = [...new Set(names)];
    let text = unique.slice(0, 3).join("; ");
    if (unique.length > 3) text += ` (+${unique.length - 3} more)`;
    const remote = [].concat(posting.jobLocationType || []).some((type) => /telecommute/i.test(String(type)));
    if (remote) text = text ? `${text} (Remote)` : "Remote";
    return text;
  }

  function postingCompany(posting) {
    const org = posting.hiringOrganization;
    return decodeEntities(typeof org === "string" ? org : org?.name);
  }

  /* ============================= 3. best guesses ============================ */

  // Words that look like a job title.
  const ROLE_WORD = /\b(engineer|developer|programmer|analyst|scientist|manager|intern|internship|trainee|designer|architect|consultant|executive|associate|specialist|lead|officer|administrator|technician|tester|sdet|sde|qa|devops|recruiter|accountant|writer|editor|representative|coordinator|director|researcher|operator|supervisor|assistant|advisor|strategist|apprentice|fresher|faculty|teacher|professor|technologist)\b/i;

  // Headings that describe the page, not the job ("Job Detail", "Careers").
  const GENERIC_HEADING = new RegExp(
    [
      "^(job|career|position|opening|vacancy|role)s?(\\s+(detail|details|description|overview|summary|opening|openings|opportunity|opportunities|listing|listings|search|board))?$",
      "^(current|open|latest|all|our)\\s+(job\\s+)?(opening|position|opportunit|vacanc|role)\\w*$",
      "^(home|about(\\s+us)?|contact(\\s+us)?|apply(\\s+now)?|proceed\\s+to\\s+apply|overview|description|summary|opening\\s+summary|responsibilities|requirements|qualifications?|preferred\\s+qualifications?|skills|benefits|notes?|share(\\s+this\\s+job)?|similar\\s+jobs|related\\s+jobs|join\\s+(us|our\\s+team)|work\\s+with\\s+us|we('| a)re\\s+hiring|log\\s?in|sign\\s+in)$",
    ].join("|"),
    "i"
  );

  // Words that show up in tab titles / og:site_name but are not an employer.
  const NOT_A_COMPANY = /^(linkedin|indeed(\.com)?|naukri(\.com)?|glassdoor|internshala|wellfound|greenhouse|lever|workday|ashby|smartrecruiters|careers?|jobs?|job (details?|search|openings?|description)|current (openings?|opportunities)|openings?|apply( now)?|home)$/i;

  function titleSegments() {
    return document.title
      .replace(/^\(\d+\+?\)\s*/, "") // "(3) Software Engineer | ..." notification counts
      .split(/\s+[|–—·•-]\s+|\s*\|\s*/)
      .map(clean)
      .filter(Boolean);
  }

  // Score every heading and every piece of the tab title, and take the best.
  // Returns { text, strong } — strong means it really looks like a job title.
  function guessTitle() {
    const marked = firstText(['[itemprop="title"]'], 150);
    if (marked) return { text: marked, strong: true };

    const tabTitle = document.title.toLowerCase();
    const scores = new Map();
    const consider = (text, score) => {
      if (!text || text.length < 3 || text.length > 120) return;
      if (GENERIC_HEADING.test(text) || NOT_A_COMPANY.test(text)) return;
      if (ROLE_WORD.test(text)) score += 2;
      if (score > (scores.get(text) ?? -Infinity)) scores.set(text, score);
    };

    const levelScore = { H1: 1, H2: 0.5, H3: 0.25 };
    for (const heading of queryAll("h1, h2, h3").slice(0, 40)) {
      if (heading.getClientRects().length === 0) continue; // hidden
      const text = clean(heading.textContent);
      const inTabTitle = text.length >= 3 && tabTitle.includes(text.toLowerCase());
      consider(text, levelScore[heading.tagName] + (inTabTitle ? 3 : 0));
    }

    consider(meta("og:title"), 1.5);

    for (const segment of titleSegments()) {
      // "Job Application for Firmware Engineer at Acme" -> "Firmware Engineer"
      const applied = segment.match(/^(?:job application for\s+)?(.+?)\s+at\s+.+$/i);
      if (applied) consider(clean(applied[1]), 2.5);
      consider(segment, 1.5);
    }

    let best = null;
    for (const [text, score] of scores) {
      if (!best || score > best.score) best = { text, score };
    }
    if (best) return { text: best.text, strong: best.score >= 3 };

    const fallback = firstText(["h1"], 150) || meta("og:title") || titleSegments()[0] || "";
    return { text: fallback, strong: false };
  }

  function companyFromTabTitle(jobTitle) {
    const wanted = jobTitle.toLowerCase();
    const segments = titleSegments();

    // "Software Engineer at Acme", "Job Application for Software Engineer at Acme"
    if (wanted) {
      for (const segment of segments) {
        const index = segment.toLowerCase().indexOf(`${wanted} at `);
        if (index !== -1) return clean(segment.slice(index + wanted.length + 4));
      }
    }

    // "Software Engineer | Acme | LinkedIn", "Acme - Software Engineer"
    const rest = segments.filter((segment) => {
      const lower = segment.toLowerCase();
      if (NOT_A_COMPANY.test(segment) || GENERIC_HEADING.test(segment)) return false;
      if (!/[a-z]/i.test(segment)) return false; // job ids, dates
      if (/\b(careers?|jobs?)\b/i.test(segment)) return false; // "Careers Marketplace"
      if (wanted && (lower.includes(wanted) || wanted.includes(lower))) return false;
      return true;
    });

    // "Java Developer - India - 305858 - Siemens Energy - Careers": the piece
    // that spells the domain (siemens-energy.com) is the company, not "India".
    const squash = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
    const domain = squash(domainLabel());
    if (domain.length >= 4) {
      const match = rest.find((segment) => {
        const name = squash(segment);
        return name.length >= 4 && (name.includes(domain) || domain.includes(name));
      });
      if (match) return match;
    }
    return rest[0] || "";
  }

  // careers.acme.com -> "acme" ; jobs.acme.co.in -> "acme"
  function domainLabel() {
    const labels = window.location.hostname.toLowerCase().split(".").filter(Boolean);
    if (labels.length < 2) return "";
    const secondLevel = new Set(["co", "com", "org", "net", "ac", "gov", "edu"]);
    let index = labels.length - 2;
    if (labels[labels.length - 1].length === 2 && secondLevel.has(labels[index]) && index > 0) index -= 1;
    return labels[index];
  }

  // A company's own site usually spells its name somewhere on the page. Find
  // text that matches the domain letter-for-letter but with real spacing:
  // technixtechnology.com + "TECHNIX TECHNOLOGY" -> "Technix Technology".
  function companyFromDomainMatch() {
    const label = domainLabel().replace(/[^a-z0-9]/g, "");
    if (label.length < 6) return "";
    const pattern = new RegExp(`(?<![a-z0-9])${label.split("").map(escapeRegExp).join("[\\s.&'’-]{0,2}")}(?![a-z0-9])`, "i");

    const sources = [
      document.title,
      meta("og:site_name"),
      meta("application-name"),
      meta("author"),
      meta("description"),
      ...queryAll("a[title], img[alt]").slice(0, 80).map((node) => node.getAttribute("title") || node.getAttribute("alt")),
      (document.body?.innerText || "").slice(0, 30000),
    ];
    for (const source of sources) {
      const match = String(source || "").match(pattern);
      if (match && /\s/.test(match[0])) return tidyCase(match[0]);
    }
    return "";
  }

  function guessCompany(jobTitle) {
    const fromMarkup = firstText(['[itemprop="hiringOrganization"] [itemprop="name"]', '[itemprop="hiringOrganization"]'], 100);
    if (fromMarkup) return fromMarkup;

    const siteName = (meta("og:site_name") || meta("application-name")).replace(/\s+(careers?|jobs?)$/i, "");
    if (siteName && !NOT_A_COMPANY.test(siteName)) return siteName;

    return (
      companyFromTabTitle(jobTitle) ||
      companyFromDomainMatch() ||
      valueAfterLabel(/^(company|employer|organi[sz]ation)(\s+name)?\s*:?$/i) ||
      prettifySlug(domainLabel())
    );
  }

  // Many career pages are laid out as "Label" followed by its value:
  //   Location            Company: Acme Ltd
  //   India, Maharashtra, Pune
  // Find a short element whose whole text is the label and read what follows.
  function valueAfterLabel(pattern) {
    const tidy = (text) => clean(text).replace(/\s+,/g, ",").replace(/^[:\-–]\s*/, "").replace(/[,:]$/, "");
    const usable = (text) => text && text.length <= 100 && !pattern.test(text);

    const candidates = queryAll("dt, th, b, strong, label, span, p, div, td, li, h3, h4, h5, h6").slice(0, 4000);
    for (const label of candidates) {
      if (label.childElementCount > 0) continue;
      const labelText = clean(label.textContent);
      if (labelText.length > 24 || !pattern.test(labelText)) continue;

      let holder = label;
      for (let level = 0; level < 3 && holder; level += 1) {
        // (a) the element(s) right after it; a value split over several
        //     elements ("India," "Maharashtra," "Pune") is joined back up
        let next = holder.nextElementSibling;
        if (next) {
          let value = clean(next.textContent);
          while (value.endsWith(",") && next.nextElementSibling && value.length <= 100) {
            next = next.nextElementSibling;
            value = `${value} ${clean(next.textContent)}`;
          }
          value = tidy(value);
          if (usable(value)) return value;
        }
        // (b) the rest of the same line: "<b>Company:</b> Acme Ltd"
        const parent = holder.parentElement;
        if (!parent) break;
        const rest = tidy(clean(parent.textContent).replace(labelText, ""));
        if (usable(rest)) return rest;
        holder = parent;
      }
    }
    return "";
  }

  function guessLocation() {
    const marked = firstText(
      ['[itemprop="jobLocation"]', '[data-testid*="location" i]', '[data-test*="location" i]', '[class*="job-location" i]', '[class*="jobLocation" i]'],
      80
    );
    return tidyCase(marked || valueAfterLabel(/^(job\s+|work\s+)?locations?\s*:?$/i) || firstText(['[class*="location" i]'], 80));
  }

  // Does an unknown page look like a single job posting? Needs two of:
  // a job-ish URL, an Apply button, several job-description section words.
  function hasJobSignals() {
    const address = `${window.location.pathname}${window.location.search}`;
    const urlHit = /(job|career|opening|position|vacanc|requisition|posting|hiring|recruit)/i.test(address);

    const applyHit = queryAll('a, button, input[type="submit"], input[type="button"]')
      .slice(0, 500)
      .some((node) => {
        const text = clean(node.textContent || node.value);
        return text.length <= 40 && /\bapply\b/i.test(text);
      });

    if (!urlHit && !applyHit) return false; // skip the expensive text scan

    const text = (document.body?.innerText || "").slice(0, 40000).toLowerCase();
    const words = ["responsibilities", "qualification", "experience", "skills", "job description", "employment type", "about the role", "requirements", "what you'll do", "salary", "ctc"];
    const keywordHit = words.filter((word) => text.includes(word)).length >= 3;

    return [urlHit, applyHit, keywordHit].filter(Boolean).length >= 2;
  }

  /* ================================ job link ================================ */

  const TRACKING_PARAM = /^(utm_\w+|gclid|fbclid|msclkid|mc_cid|mc_eid|trk|trackingId|refId|lipi|eBP|gh_src)$/i;

  function jobLink(adapter) {
    const url = new URL(window.location.href);
    const fromAdapter = adapter?.link ? adapter.link(url) : "";
    if (fromAdapter) return fromAdapter;

    // Drop tracking parameters by working on the query text directly.
    // (Firefox content scripts can't loop over url.searchParams, and this
    // also keeps the rest of the link exactly as the site wrote it.)
    const kept = url.search
      .replace(/^\?/, "")
      .split("&")
      .filter((pair) => {
        if (!pair) return false;
        let key = pair.split("=")[0];
        try {
          key = decodeURIComponent(key);
        } catch {
          /* keep the raw key */
        }
        return !TRACKING_PARAM.test(key);
      });
    url.search = kept.length ? `?${kept.join("&")}` : "";
    // Keep "#/jobs/123" style hashes (single-page apps); drop "#section" anchors.
    if (!url.hash.startsWith("#/")) url.hash = "";
    return url.toString();
  }

  /* ================================ site icon ================================ */

  // The page's own icon, used as the company's picture in the saved list.
  function pageIcon() {
    const candidates = queryAll('link[rel~="icon" i], link[rel="shortcut icon" i], link[rel="apple-touch-icon" i]');
    for (const link of candidates) {
      const href = link.getAttribute("href");
      if (!href || /^data:/i.test(href)) continue;
      try {
        const url = new URL(href, window.location.href);
        if (url.protocol === "http:" || url.protocol === "https:") return url.toString();
      } catch {
        /* not a usable address */
      }
    }
    return `${window.location.origin}/favicon.ico`;
  }

  /* ================================= scrape ================================= */

  function scrapeJob() {
    const adapter = ADAPTERS.find((candidate) => candidate.host.test(window.location.hostname)) || null;
    const posting = findJobPosting();

    // On known sites the visible page wins: single-page apps can leave stale
    // JSON-LD behind when you click from one job to the next.
    let siteTitle = adapter ? firstText(adapter.title, 200) : "";
    if (siteTitle && adapter.cleanTitle) siteTitle = clean(adapter.cleanTitle(siteTitle));

    let siteCompany = adapter ? firstText(adapter.company, 120) : "";
    if (siteCompany && adapter.cleanCompany) siteCompany = clean(adapter.cleanCompany(siteCompany));

    let siteLocation = adapter ? allText(adapter.locationAll, 60) || firstText(adapter.location, 120) : "";
    if (siteLocation && adapter.cleanLocation) siteLocation = clean(adapter.cleanLocation(siteLocation));

    const postingTitle = posting ? decodeEntities(posting.title || posting.name) : "";

    let detectedBy = "generic";
    if (siteTitle) detectedBy = "site";
    else if (postingTitle) detectedBy = "structured";

    const guess = detectedBy === "generic" ? guessTitle() : null;
    const title = siteTitle || postingTitle || guess.text;
    const company =
      siteCompany ||
      (posting ? postingCompany(posting) : "") ||
      (adapter?.companyFromUrl ? adapter.companyFromUrl() : "") ||
      guessCompany(title);
    const jobLocation = siteLocation || (posting ? postingLocation(posting) : "") || guessLocation();

    // Known site or structured data: certainly a job. Otherwise it needs a
    // convincing title AND job-page signals before we offer to save it.
    const looksLikeJob = detectedBy !== "generic" || (Boolean(title) && guess.strong && hasJobSignals());

    return {
      title,
      company,
      location: jobLocation,
      url: jobLink(adapter),
      site: window.location.hostname.replace(/^www\./, ""),
      // On a job board the page icon is the board's, not the employer's, so
      // only a company's own site contributes an icon.
      icon: adapter ? "" : pageIcon(),
      siteName: adapter ? adapter.name : "",
      detectedBy, // "site" | "structured" | "generic"
      confident: detectedBy !== "generic",
      looksLikeJob,
    };
  }

  /* ====================== talking to the background ====================== */

  async function send(type, payload = {}) {
    try {
      const reply = await chrome.runtime.sendMessage({ type, ...payload });
      return reply?.ok ? reply.data : null;
    } catch {
      return null; // extension was reloaded or removed while this page was open
    }
  }

  /* ========================== the in-page prompt ========================== */
  // A small card in the bottom-right corner. It lives in a closed shadow root
  // so the page's CSS can't restyle it and its CSS can't leak into the page.

  const PROMPT_STAGES = [
    ["Saved", "Saved"],
    ["Applied", "Applied"],
    ["Interviewing", "Interview"],
    ["Offer", "Offer"],
  ];

  const PROMPT_CSS = `
    :host { all: initial; }
    .card {
      --bg: #050505; --ink: #ededea; --on: #050505; --rule: #1d1d1d; --rule-hi: #343434;
      --dim: #8a8a87; --faint: #5a5a58;
      --act: #ef4130; --act-on: #ffffff;
      --mono: "JT Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace;
      --display: "JT Display", "Arial Narrow", Impact, sans-serif;
      position: fixed; right: 20px; bottom: 20px; z-index: 2147483647;
      box-sizing: border-box; width: 340px; max-width: calc(100vw - 40px);
      padding: 10px;
      border: 1px solid var(--rule);
      background:
        linear-gradient(var(--act), var(--act)) left -1px top -1px / 5px 5px no-repeat,
        linear-gradient(var(--act), var(--act)) right -1px top -1px / 5px 5px no-repeat,
        linear-gradient(var(--act), var(--act)) left -1px bottom -1px / 5px 5px no-repeat,
        linear-gradient(var(--act), var(--act)) right -1px bottom -1px / 5px 5px no-repeat,
        radial-gradient(120% 60% at 50% -20%, rgba(239, 65, 48, 0.06), transparent 70%),
        var(--bg);
      color: var(--ink);
      box-shadow: 0 20px 50px -12px rgba(0, 0, 0, 0.6);
      font: 400 11px/1.4 var(--mono); letter-spacing: -0.01em; text-transform: uppercase;
      -webkit-font-smoothing: antialiased;
      text-align: left;
    }
    /* day: black ink on white paper, red for the button */
    .card[data-theme="light"] {
      --bg: #ffffff; --ink: #0b0b0b; --on: #ffffff; --rule: #ececec; --rule-hi: #d2d2d2;
      --dim: #5c5c5c; --faint: #9a9a9a; --act: #e5352a; --act-on: #ffffff;
      background:
        linear-gradient(var(--act), var(--act)) left -1px top -1px / 5px 5px no-repeat,
        linear-gradient(var(--act), var(--act)) right -1px top -1px / 5px 5px no-repeat,
        linear-gradient(var(--act), var(--act)) left -1px bottom -1px / 5px 5px no-repeat,
        linear-gradient(var(--act), var(--act)) right -1px bottom -1px / 5px 5px no-repeat,
        var(--bg);
      box-shadow: 0 20px 50px -14px rgba(0, 0, 0, 0.3);
    }
    @media (prefers-reduced-motion: no-preference) {
      .card { animation: develop 600ms steps(6, end); }
      @keyframes develop { from { opacity: 0; filter: blur(4px); } }
      .brand::before { animation: blink 2.4s steps(1, end) infinite; }
      @keyframes blink { 50% { opacity: 0.25; } }
      .stamp { animation: develop 700ms steps(5, end); }
    }
    * { box-sizing: border-box; }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .brand {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 4px 7px 3px 5px; background: var(--rule); line-height: 1;
    }
    .brand::before { content: ""; width: 7px; height: 7px; background: var(--act); }
    .close {
      width: 21px; height: 19px; padding: 0; border: 0; border-radius: 0;
      background: var(--rule); color: var(--ink); font: 400 13px/1 var(--mono); cursor: pointer;
    }
    .close:hover { background: var(--ink); color: var(--on); }
    .head { display: flex; align-items: flex-start; gap: 10px; margin-top: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--rule); }
    .avatar {
      position: relative; flex: none; display: grid; place-items: center;
      width: 40px; height: 40px; border: 1px solid var(--rule-hi); overflow: hidden;
      background: var(--bg) !important; color: var(--ink); font: 700 22px/1 var(--display);
    }
    .avatar img {
      position: absolute; inset: 0; width: 100%; height: 100%; padding: 6px;
      background: var(--bg); object-fit: contain; filter: grayscale(1) contrast(1.2);
    }
    .title { margin: 0; font: 700 21px/0.98 var(--display); letter-spacing: -0.015em; overflow-wrap: anywhere; }
    .sub { margin: 6px 0 0; color: var(--dim); overflow-wrap: anywhere; }
    .stages { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3px; margin-top: 10px; }
    .stages label { position: relative; }
    .stages input { position: absolute; inset: 0; z-index: 1; margin: 0; opacity: 0; cursor: pointer; }
    .stages span {
      display: block; padding: 7px 2px 6px; background: var(--rule); color: var(--ink); text-align: center;
      transition: background 120ms, color 120ms;
    }
    .stages label:hover span { background: var(--rule-hi); }
    .stages input:checked + span { background: var(--ink); color: var(--on); }
    .stages input:checked + span::before { content: "■ "; color: var(--act); }
    .stages input:focus-visible + span { outline: 1px solid var(--ink); outline-offset: 1px; }
    .save {
      display: flex; align-items: center; justify-content: space-between; width: 100%;
      margin-top: 8px; padding: 10px 10px 9px;
      border: 1px solid var(--act); border-radius: 0; background: var(--act); color: var(--act-on);
      font: 600 12px/1 var(--mono); letter-spacing: -0.01em; text-transform: uppercase; cursor: pointer;
      transition: background 120ms, color 120ms;
    }
    .save::after { content: "→"; font-weight: 400; transition: transform 160ms; }
    .save:hover { background: var(--bg); color: var(--act); }
    .save:hover::after { transform: translateX(4px); }
    .mute {
      display: block; margin: 8px 0 0; padding: 0; border: 0; background: none;
      color: var(--faint); font: inherit; text-transform: inherit; letter-spacing: inherit; cursor: pointer;
    }
    .mute::before { content: "× "; color: var(--act); }
    .mute:hover { color: var(--ink); }
    .done { display: flex; align-items: center; gap: 10px; margin: 12px 0 2px; }
    .stamp {
      display: inline-block; padding: 4px 7px 3px; background: var(--act) !important; color: var(--act-on);
      font: 600 11px/1 var(--mono);
    }
    .stamp::before { content: "[ "; }
    .stamp::after { content: " ]"; }
    .done-text { margin: 0; color: var(--dim); }
    button:focus-visible { outline: 1px solid var(--ink); outline-offset: 2px; }
    button:disabled { opacity: 0.5; cursor: default; }
  `;

  // Load the extension's own two typefaces for the card. If the page's
  // security rules block them, the card falls back to system monospace.
  let fontsRequested = false;
  function loadCardFonts() {
    if (fontsRequested) return;
    fontsRequested = true;
    try {
      const faces = [
        new FontFace("JT Mono", `url("${chrome.runtime.getURL("fonts/geist-mono-400.woff2")}")`, { weight: "400" }),
        new FontFace("JT Display", `url("${chrome.runtime.getURL("fonts/chakra-petch-700.woff2")}")`, { weight: "700" }),
      ];
      for (const face of faces) {
        face.load().then((loaded) => document.fonts.add(loaded)).catch(() => {});
      }
    } catch {
      /* FontFace not available, or the extension was reloaded */
    }
  }

  let promptHost = null;
  let promptTimer = null;

  // Day or night: the choice made with Job Tracker's switch, else the
  // computer's own setting.
  let chosenTheme = "";
  const promptTheme = () => chosenTheme || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  try {
    chrome.storage.local.get("theme").then((stored) => {
      if (stored.theme === "light" || stored.theme === "dark") chosenTheme = stored.theme;
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes.theme) return;
      chosenTheme = changes.theme.newValue === "light" || changes.theme.newValue === "dark" ? changes.theme.newValue : "";
    });
  } catch {
    /* extension was reloaded while this page was open */
  }

  function removePrompt() {
    clearTimeout(promptTimer);
    promptHost?.remove();
    promptHost = null;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text; // textContent only: page text is untrusted
    return node;
  }

  // Same colour-per-company rule as the popup and the board.
  function hueFor(text) {
    let hash = 0;
    for (const char of String(text || "")) hash = (hash * 31 + char.codePointAt(0)) % 360;
    return hash;
  }

  function buildAvatar(job) {
    const name = clean(job.company || job.title);
    const tile = element("span", "avatar", (name.match(/[\p{L}\p{N}]/u) || ["?"])[0].toUpperCase());
    tile.setAttribute("aria-hidden", "true");
    tile.style.background = `hsl(${hueFor(name.toLowerCase())} 30% 42%)`; // overridden by the card's style
    if (job.icon) {
      const image = document.createElement("img");
      image.alt = "";
      image.style.display = "none"; // the letter shows until the icon has actually loaded
      image.addEventListener("load", () => (image.style.display = ""));
      image.addEventListener("error", () => image.remove());
      image.src = job.icon;
      tile.append(image);
    }
    return tile;
  }

  function showPrompt(job) {
    removePrompt();
    loadCardFonts();

    promptHost = document.createElement("div");
    promptHost.setAttribute("data-job-tracker", "prompt");
    const root = promptHost.attachShadow({ mode: "closed" });

    // A constructed stylesheet is not blocked by strict page CSPs; fall back
    // to a <style> tag where that isn't supported.
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(PROMPT_CSS);
      root.adoptedStyleSheets = [sheet];
    } catch {
      root.append(element("style", "", PROMPT_CSS));
    }

    const card = element("div", "card");
    card.dataset.theme = promptTheme();
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Save this job to Job Tracker");

    const top = element("div", "top");
    const close = element("button", "close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Dismiss");
    top.append(element("span", "brand", "Job Tracker — job found"), close);

    const head = element("div", "head");
    const words = element("div", "words");
    words.append(element("p", "title", job.title));
    const sub = [job.company, job.location].filter(Boolean).join(", ");
    if (sub) words.append(element("p", "sub", sub));
    head.append(buildAvatar(job), words);

    // Stage picker. "Applied" is preselected: the usual reason to save a job
    // from its page is that you just applied.
    const stages = element("div", "stages");
    stages.setAttribute("role", "radiogroup");
    stages.setAttribute("aria-label", "Stage");
    const radios = PROMPT_STAGES.map(([value, label]) => {
      const option = element("label");
      option.style.setProperty("--st", `var(--st-${value})`);
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "job-tracker-stage";
      radio.value = value;
      radio.checked = value === "Applied";
      option.append(radio, element("span", `opt-${value}`, label));
      stages.append(option);
      return radio;
    });

    const saveButton = element("button", "save", "Save job");
    saveButton.type = "button";
    const mute = element("button", "mute", `Don't ask on ${job.site}`);
    mute.type = "button";

    const body = element("div", "body");
    body.append(head, stages, saveButton, mute);
    card.append(top, body);
    root.append(card);
    document.documentElement.append(promptHost);

    saveButton.addEventListener("click", async () => {
      const status = radios.find((radio) => radio.checked)?.value || "Applied";
      const label = PROMPT_STAGES.find(([value]) => value === status)[1];
      saveButton.disabled = true;
      const result = await send("SAVE_JOB", { job: { ...job, status } });

      const done = element("div", "done");
      if (result) {
        const stamp = element("span", "stamp", label);
        stamp.style.setProperty("--st", `var(--st-${status})`); // the card's style prints every stage in ink
        done.append(stamp, element("p", "done-text", `Saved as ${label}.`));
      } else {
        done.append(element("p", "done-text", "Couldn't save. Open Job Tracker from the toolbar and try again."));
      }
      body.replaceChildren(head, done);
      promptTimer = setTimeout(removePrompt, result ? 2600 : 6000);
    });

    close.addEventListener("click", () => {
      send("DISMISS_PROMPT", { url: job.url });
      removePrompt();
    });
    mute.addEventListener("click", () => {
      send("MUTE_SITE", { site: job.site });
      removePrompt();
    });
  }

  /* ============================ auto-detection ============================ */

  let watchedUrl = window.location.href;
  let attemptTimers = [];

  // Look at the page; if it's a job, tell the background (which sets the
  // toolbar badge) and show the prompt when the background says to.
  async function evaluatePage() {
    let job;
    try {
      job = scrapeJob();
    } catch {
      return false;
    }
    if (!job.looksLikeJob || !job.title) {
      send("PAGE_JOB", { job: null });
      return false;
    }
    const reply = await send("PAGE_JOB", { job });
    if (reply?.show && window.location.href === watchedUrl) showPrompt(job);
    return true;
  }

  // Pages often fill in after load, so try a few times and stop at the first hit.
  function startDetection() {
    attemptTimers.forEach(clearTimeout);
    attemptTimers = [];
    let found = false;
    for (const delay of [0, 1500, 4000]) {
      attemptTimers.push(
        setTimeout(async () => {
          if (found) return;
          found = await evaluatePage();
        }, delay)
      );
    }
  }

  // Single-page apps (LinkedIn, Indeed) change the URL without reloading.
  setInterval(() => {
    if (window.location.href === watchedUrl) return;
    watchedUrl = window.location.href;
    removePrompt();
    startDetection();
  }, 1000);

  /* =============================== messages =============================== */

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "SCRAPE_JOB") {
      try {
        sendResponse({ ok: true, data: scrapeJob() });
      } catch (error) {
        sendResponse({ ok: false, error: String(error?.message || error) });
      }
    } else if (message?.type === "JOB_SAVED") {
      removePrompt(); // saved from the popup — the prompt is no longer needed
    }
    return false; // answered synchronously
  });

  startDetection();
})();

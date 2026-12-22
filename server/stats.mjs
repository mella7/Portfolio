// Turns the stored hits into the numbers the dashboard shows.
// Pure functions: no I/O, so they are easy to test.

const TOP = 15;

function top(counts, limit = TOP) {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    .slice(0, limit)
    .map(([label, count]) => ({ label, count }));
}

const bump = (map, key, by = 1) => {
  if (key) map.set(key, (map.get(key) || 0) + by);
};

// ------------------------------------------------------------- visits

const LEVEL = { message: 3, resume: 2, link: 1 };

/**
 * One entry per visitor and day: where they came from, the pages in order and
 * what they did. Built from the same hits as everything else.
 */
function toVisits(hits) {
  const visits = new Map();
  for (const hit of hits) {
    const key = `${hit.ts.slice(0, 10)}|${hit.id}`;
    let v = visits.get(key);
    if (!v) {
      v = {
        ts: hit.ts, country: hit.country || "", ip: hit.ip || "", device: hit.device || "", os: hit.os || "", browser: hit.browser || "",
        from: "", pages: [], seconds: 0, commands: 0, did: [], sections: new Set(),
      };
      visits.set(key, v);
    }
    const data = hit.data || {};
    const did = (kind, what) => {
      if (!v.did.some((d) => d.kind === kind && d.what === what)) v.did.push({ kind, what });
    };
    if (hit.type === "view") {
      if (!v.from) v.from = hit.src || hit.ref || "";
      if (v.pages[v.pages.length - 1] !== hit.path) v.pages.push(hit.path);
    } else if (hit.name === "qr-scan") v.from ||= `qr-${data.code || "qr"}`;
    else if (hit.name === "leave") {
      const s = Number(data.seconds);
      if (s > 0 && s < 3600) v.seconds += s;
    } else if (hit.name === "terminal") v.commands++;
    else if (hit.name === "section") v.sections.add(data.id);
    else if (hit.name === "contact") did("message", "");
    else if (hit.name === "download") did(/resume/i.test(data.file || "") ? "resume" : "file", data.file || "");
    else if (hit.name === "outbound") did("link", data.url || "");
  }
  return [...visits.values()];
}

/** How many visitors got as far as each step. */
function toSteps(visits) {
  const count = (test) => visits.filter(test).length;
  return [
    { label: "Visited the site", count: visits.length },
    { label: "Saw the projects", count: count((v) => v.sections.has("projects") || v.pages.some((p) => p.includes("/projects"))) },
    { label: "Opened GitHub or LinkedIn", count: count((v) => v.did.some((d) => d.kind === "link" && /github\.com|linkedin\.com/.test(d.what))) },
    { label: "Downloaded the resume", count: count((v) => v.did.some((d) => d.kind === "resume")) },
    { label: "Sent a message", count: count((v) => v.did.some((d) => d.kind === "message")) },
  ];
}

/** The six headline numbers of a set of hits. */
function toTotals(hits, visits) {
  const count = (test) => hits.filter(test).length;
  const seconds = hits
    .filter((h) => h.name === "leave")
    .map((h) => Number(h.data?.seconds))
    .filter((s) => s > 0 && s < 3600)
    .sort((a, b) => a - b);
  return {
    visitors: visits.length, // unique per day, added up: the id changes daily by design
    views: count((h) => h.type === "view"),
    qrScans: count((h) => h.name === "qr-scan"),
    resumeDownloads: count((h) => h.name === "download" && /resume/i.test(h.data?.file || "")),
    messages: count((h) => h.name === "contact"),
    medianSeconds: seconds.length ? seconds[Math.floor(seconds.length / 2)] : 0,
  };
}

/**
 * Everything the dashboard shows, plus the period before it to compare with.
 * @param {object[]} hits  every hit of the last 2 x `days` days (or of `days` days: then nothing to compare)
 * @param {number} days
 */
export function dashboard(hits, days) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const now = hits.filter((hit) => hit.ts >= since);
  const before = hits.filter((hit) => hit.ts < since);
  const visits = toVisits(now);
  const perHour = [];
  if (days === 1) {
    const slots = new Map();
    for (let i = 23; i >= 0; i--) {
      const hour = new Date(Date.now() - i * 3_600_000).toISOString().slice(0, 13);
      slots.set(hour, { hour: `${hour}:00:00Z`, ids: new Set(), views: 0 });
    }
    for (const hit of now) {
      const slot = slots.get(hit.ts.slice(0, 13));
      if (!slot) continue;
      slot.ids.add(hit.id);
      if (hit.type === "view") slot.views++;
    }
    for (const { hour, ids, views } of slots.values()) perHour.push({ hour, visitors: ids.size, views });
  }
  const { recent, ...summary } = summarise(now, days);
  return {
    ...summary,
    perHour,
    // Nothing to compare with on the first days of the statistics.
    previous: before.length ? toTotals(before, toVisits(before)) : null,
    steps: toSteps(visits),
    visits: visits
      .sort((a, b) => b.ts.localeCompare(a.ts))
      .slice(0, 150)
      .map(({ sections, ...v }) => ({ ...v, pages: v.pages.slice(0, 20), level: Math.max(0, ...v.did.map((d) => LEVEL[d.kind] || 0)) })),
  };
}

/**
 * @param {object[]} hits  records written by server.mjs
 * @param {number} days    length of the period, for the per-day series
 */
export function summarise(hits, days) {
  const tables = Object.fromEntries(
    ["pages", "referrers", "sources", "countries", "devices", "browsers", "systems", "languages", "timezones", "screens",
     "events", "downloads", "outbound", "terminal", "sections", "qrCodes", "appearance", "ips", "siteLanguages"].map((name) => [name, new Map()]),
  );
  const perDay = new Map();
  const dayOf = (hit) => hit.ts.slice(0, 10);
  const visitorsByDay = new Map();
  const seconds = [];
  const recent = [];

  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    perDay.set(day, { day, visitors: 0, views: 0, qr: 0 });
  }

  let views = 0;
  let qrScans = 0;
  let resumeDownloads = 0;
  let messages = 0;

  for (const hit of hits) {
    const day = dayOf(hit);
    const slot = perDay.get(day);
    if (!visitorsByDay.has(day)) visitorsByDay.set(day, new Set());
    visitorsByDay.get(day).add(hit.id);

    if (hit.type === "view") {
      views++;
      if (slot) slot.views++;
      bump(tables.pages, hit.path);
      bump(tables.referrers, hit.ref || "Direct or unknown");
      bump(tables.sources, hit.src);
      bump(tables.countries, hit.country || "Unknown");
      bump(tables.devices, hit.device);
      bump(tables.browsers, hit.browser);
      bump(tables.systems, hit.os);
      bump(tables.languages, hit.lang);
      bump(tables.timezones, hit.tz);
      bump(tables.screens, hit.screen);
      bump(tables.ips, hit.ip);
      bump(tables.siteLanguages, /^\/fr(\/|$)/.test(hit.path) ? "French" : /^\/de(\/|$)/.test(hit.path) ? "German" : "English");
      recent.push({
        ts: hit.ts, path: hit.path, ip: hit.ip || "", country: hit.country || "", device: hit.device, browser: hit.browser,
        os: hit.os, lang: hit.lang || "", ref: hit.ref || "", src: hit.src || "",
      });
      continue;
    }

    const data = hit.data || {};
    bump(tables.events, hit.name);
    switch (hit.name) {
      case "qr-scan":
        qrScans++;
        if (slot) slot.qr++;
        bump(tables.qrCodes, data.code || "qr");
        bump(tables.countries, hit.country || "Unknown");
        break;
      case "download":
        bump(tables.downloads, data.file);
        if (/resume/i.test(data.file || "")) resumeDownloads++;
        break;
      case "outbound":
        bump(tables.outbound, data.url);
        break;
      case "terminal":
        bump(tables.terminal, data.cmd);
        break;
      case "section":
        bump(tables.sections, data.id);
        break;
      case "appearance":
        bump(tables.appearance, data.value);
        break;
      case "contact":
        messages++;
        break;
      case "leave": {
        const s = Number(data.seconds);
        if (s > 0 && s < 3600) seconds.push(s);
        break;
      }
      default:
    }
  }

  let visitors = 0;
  for (const [day, ids] of visitorsByDay) {
    visitors += ids.size;
    const slot = perDay.get(day);
    if (slot) slot.visitors = ids.size;
  }
  seconds.sort((a, b) => a - b);

  return {
    generatedAt: new Date().toISOString(),
    days,
    totals: {
      visitors, // unique per day, added up: the id changes daily by design
      views,
      qrScans,
      resumeDownloads,
      messages,
      medianSeconds: seconds.length ? seconds[Math.floor(seconds.length / 2)] : 0,
    },
    perDay: [...perDay.values()],
    tables: Object.fromEntries(Object.entries(tables).map(([name, map]) => [name, top(map)])),
    recent: recent.slice(-100).reverse(),
  };
}

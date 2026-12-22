// The visitor dashboard at /stats.
//
// The passkey is sent as a Bearer header to /api/stats and kept in
// sessionStorage, so it is gone when the tab closes. Everything shown comes
// from visitors' browsers, so it is written with textContent only.

const $ = (id) => document.getElementById(id);
const KEY = "stats-token";
const OFF = "stats-off"; // read by src/client/analytics.js: don't count this browser
const PAGE = 12;

const GROUPS = [
  ["Where they come from", [
    ["referrers", "Site they came from"], ["sources", "Campaign or source tag"], ["qrCodes", "QR codes scanned"], ["countries", "Countries"],
  ]],
  ["What they look at", [
    ["pages", "Pages"], ["sections", "Homepage sections reached"], ["outbound", "Links to other sites"], ["downloads", "Downloads"],
    ["terminal", "Terminal commands"], ["siteLanguages", "Language of the site"],
  ]],
  ["Their setup", [
    ["devices", "Devices"], ["browsers", "Browsers"], ["systems", "Operating systems"], ["screens", "Screen widths"],
    ["languages", "Browser languages"], ["timezones", "Time zones"], ["ips", "IP addresses"],
  ]],
];

let days = 30;
let data = null;
let group = 0;
let filter = "good";
let limit = PAGE;

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.map((child) => (child instanceof Node ? child : String(child))));
  return node;
}
const store = {
  get(area, key) { try { return area().getItem(key) || ""; } catch { return ""; } },
  set(area, key, value) { try { value ? area().setItem(key, value) : area().removeItem(key); } catch { /* not remembered */ } },
};
const session = () => sessionStorage;
const local = () => localStorage;

// -------------------------------------------------------------- wording

const regions = new Intl.DisplayNames(["en"], { type: "region" });
function country(code) {
  if (!/^[A-Z]{2}$/.test(code)) return code || "Unknown country";
  try { return regions.of(code); } catch { return code; }
}
const SITES = [
  [/linkedin|lnkd\.in/, "LinkedIn"], [/github/, "GitHub"], [/medium\.com/, "Medium"], [/(^|\.)google\./, "Google"], [/bing\.com/, "Bing"],
  [/duckduckgo/, "DuckDuckGo"], [/^t\.co$|twitter|^x\.com/, "X"], [/reddit/, "Reddit"],
];
function source(value) {
  if (!value) return "Direct link";
  if (value.startsWith("qr-")) return value === "qr-qr" ? "QR code" : `QR code "${value.slice(3)}"`;
  return SITES.find(([test]) => test.test(value))?.[1] ?? value;
}
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const duration = (s) => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s)} s`);
const periodName = () => (days === 1 ? "24 hours" : days === 365 ? "12 months" : `${days} days`);
function ago(iso) {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(minutes)) return "";
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
}

// --------------------------------------------------------------- numbers

function renderTiles() {
  const t = data.totals;
  const p = data.previous;
  const tiles = [
    ["Visitors", "visitors"], ["Page views", "views"], ["Resume downloads", "resumeDownloads"],
    ["Messages", "messages"], ["QR scans", "qrScans"], ["Typical time on a page", "medianSeconds"],
  ];
  $("tiles").replaceChildren(
    ...tiles.map(([label, key]) => {
      const isTime = key === "medianSeconds";
      const tile = el("div", "tile", el("p", "", label), el("b", "", isTime ? (t[key] ? duration(t[key]) : "-") : t[key].toLocaleString()));
      if (p) {
        const change = t[key] - p[key];
        const small = el("small", change > 0 ? "is-up" : "", isTime
          ? `${p[key] ? duration(p[key]) : "-"} before`
          : change === 0 ? "Same as before" : `${Math.abs(change).toLocaleString()} ${change > 0 ? "more" : "fewer"} than before`);
        if (isTime) small.className = "";
        small.title = `Compared with the ${periodName()} before`;
        tile.append(small);
      }
      return tile;
    }),
  );
  $("headline").textContent = `${plural(t.visitors, "visitor")} in ${periodName()}`;
}

/** Bars to draw: hours for a day, weeks for a year, days in between. */
function buckets() {
  const day = (iso, options) => new Date(iso).toLocaleDateString("en-GB", options);
  if (days === 1) {
    return data.perHour.map((h) => {
      const label = new Date(h.hour).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
      return { label, title: `From ${label}`, visitors: h.visitors, views: h.views };
    });
  }
  const size = days > 120 ? 7 : 1;
  const out = [];
  for (let end = data.perDay.length; end > 0; end -= size) {
    const part = data.perDay.slice(Math.max(0, end - size), end);
    const label = day(part[0].day, { day: "numeric", month: "short" });
    out.unshift({
      label,
      title: size === 1 ? day(part[0].day, { weekday: "short", day: "numeric", month: "long" }) : `Week from ${label}`,
      visitors: part.reduce((sum, d) => sum + d.visitors, 0),
      views: part.reduce((sum, d) => sum + d.views, 0),
    });
  }
  return out;
}

function renderChart() {
  $("chart-title").textContent = `Visitors per ${days === 1 ? "hour" : days > 120 ? "week" : "day"}`;
  const bars = buckets();
  const peak = Math.max(...bars.map((b) => b.visitors), 1);
  // A round step that gives two to five lines, whole visitors only.
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2500, 5000].find((s) => peak / s <= 5) ?? Math.ceil(peak / 5);
  const top = Math.ceil(peak / step) * step;
  const nodes = [];
  for (let value = step; value <= top; value += step) {
    const line = el("div", "chart__line", el("span", "", value));
    line.style.bottom = `${(value / top) * 100}%`;
    nodes.push(line);
  }
  const every = Math.ceil(bars.length / Math.max(2, Math.floor($("chart").clientWidth / 80)));
  bars.forEach((b, i) => {
    const fill = el("i");
    fill.style.height = `${(b.visitors / top) * 100}%`;
    const bar = el("div", "bar", fill);
    // Count labels from the right, so the latest one is always named.
    if ((bars.length - 1 - i) % every === 0) bar.append(el("span", "", b.label));
    bar.addEventListener("pointermove", (event) => {
      const tip = $("tip");
      tip.replaceChildren(el("b", "", b.title), `${plural(b.visitors, "visitor")}, ${plural(b.views, "page view")}`);
      tip.hidden = false;
      tip.style.left = `${Math.min(event.clientX + 14, window.innerWidth - tip.offsetWidth - 8)}px`;
      tip.style.top = `${event.clientY - tip.offsetHeight - 10}px`;
    });
    bar.addEventListener("pointerleave", () => ($("tip").hidden = true));
    nodes.push(bar);
  });
  const chart = $("chart");
  chart.replaceChildren(...nodes);
  chart.setAttribute("role", "img");
  chart.setAttribute("aria-label", bars.filter((b) => b.visitors).map((b) => `${b.title}: ${b.visitors}`).join(", ") || "No visitors yet");
}

function renderSteps() {
  const all = data.steps[0].count;
  $("steps").replaceChildren(
    ...data.steps.map(({ label, count }, i) => {
      const share = all ? (count / all) * 100 : 0;
      const number = el("b", "", count);
      if (i && all) number.append(el("small", "", `${share > 0 && share < 1 ? "<1" : Math.round(share)}%`));
      const fill = el("i");
      fill.style.width = `${share}%`;
      return el("li", "", el("p", "", el("span", "", label), number), el("div", "track", fill));
    }),
  );
}

// ---------------------------------------------------------------- visits

function action({ kind, what }) {
  if (kind === "message") return ["Sent you a message", true];
  if (kind === "resume") {
    const lang = /_(EN|DE|FR)\./i.exec(what)?.[1].toUpperCase();
    return [`Downloaded the resume${lang ? ` (${lang})` : ""}`, true];
  }
  if (kind === "file") return [`Downloaded ${what}`, false];
  return [`Opened ${what.replace(/^www\./, "")}`, false];
}

function renderVisits() {
  for (const button of $("visit-filter").children) button.classList.toggle("is-on", button.dataset.filter === filter);
  // Worth a look: did something, or read three pages or more.
  const list = data.visits.filter((v) => filter === "all" || v.level > 0 || v.pages.length >= 3);
  $("more").hidden = list.length <= limit;
  if (!list.length) {
    $("visits").replaceChildren(el("li", "", el("p", "empty", filter === "all" ? "No visits yet." : "Nobody read three pages, opened a link or downloaded the resume yet.")));
    return;
  }
  $("visits").replaceChildren(
    ...list.slice(0, limit).map((v) => {
      const when = el("time", "visit__when", new Date(v.ts).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }));
      when.dateTime = v.ts;
      const facts = [`${v.device}, ${v.os}, ${v.browser}`];
      if (v.seconds) facts.push(duration(v.seconds));
      if (v.commands) facts.push(plural(v.commands, "terminal command"));
      if (v.ip) facts.push(v.ip);
      const path = el("p", "visit__path");
      v.pages.forEach((page, i) => path.append(...(i ? [el("span", "", " → ")] : []), page === "/" ? "Home" : page));
      const body = el("div", "", el("p", "visit__who", `${country(v.country)}, ${source(v.from)} `, el("span", "", facts.join(" · "))), path);
      if (v.did.length) {
        body.append(el("ul", "visit__did", ...v.did.map((d) => {
          const [text, strong] = action(d);
          return el("li", strong ? "is-strong" : "", text);
        })));
      }
      return el("li", "", when, body);
    }),
  );
}

// ----------------------------------------------------------------- lists

function renderTables() {
  [...$("groups").children].forEach((button, i) => button.classList.toggle("is-on", i === group));
  const names = { countries: country, referrers: (v) => (v === "Direct or unknown" ? "Direct link" : v), qrCodes: (v) => (v === "qr" ? "No name" : v) };
  $("tables").replaceChildren(
    ...GROUPS[group][1].map(([key, title]) => {
      const rows = data.tables[key] || [];
      const section = el("section", "", el("h3", "", title));
      if (!rows.length) {
        section.append(el("p", "empty", "Nothing yet"));
        return section;
      }
      section.append(el("ul", "rows", ...rows.map((row) => {
        const fill = el("i");
        fill.style.width = `${(row.count / rows[0].count) * 100}%`;
        const label = names[key] ? names[key](row.label) : String(row.label);
        const item = el("li", "", fill, el("span", "", label), el("b", "", row.count));
        item.title = `${label}: ${row.count}`;
        return item;
      })));
      return section;
    }),
  );
}

// -------------------------------------------------------------- telegram

function renderTelegram(tg) {
  const set = (text, className, detail) => {
    $("tg-state").textContent = text;
    $("tg-state").className = `tg__state ${className}`;
    $("tg-detail").textContent = detail;
  };
  if (!tg) return set("Telegram: no status from the server", "", "");
  const plan = `Summary every ${tg.everyDays} days${tg.newVisitors ? " and a message for each new visitor" : ""}.`;
  if (tg.problem) set("Telegram is not set up correctly", "is-bad", tg.problem);
  else if (tg.last && !tg.last.ok) set(`Telegram refused the last message (${ago(tg.last.at)})`, "is-bad", `${tg.last.description}. ${tg.last.hint || ""}`);
  else if (tg.last) set(`Telegram works, last message ${ago(tg.last.at)}`, "is-ok", plan);
  else set("Telegram is set up, nothing sent yet", "", plan);
}

// --------------------------------------------------------------- loading

function render() {
  for (const button of $("periods").children) button.classList.toggle("is-on", Number(button.dataset.days) === days);
  renderTiles();
  renderChart();
  renderSteps();
  renderVisits();
  renderTables();
  renderTelegram(data.telegram);
}

let request = 0;
async function load(token) {
  const mine = ++request;
  const wanted = days;
  const status = $("report").hidden ? $("status") : $("load-status");
  status.textContent = "Loading...";
  let response;
  try {
    response = await fetch(`/api/stats?days=${wanted}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  } catch {
    status.textContent = "Could not reach the server.";
    return false;
  }
  const answer = await response.json().catch(() => ({}));
  if (mine !== request) return false; // a newer period was picked meanwhile
  if (!response.ok) {
    status.textContent = answer.error || `Error ${response.status}`;
    return false;
  }
  status.textContent = "";
  data = answer;
  limit = PAGE;
  $("login").hidden = true;
  $("report").hidden = false;
  $("session").hidden = false;
  render();
  return true;
}
const reload = () => load(store.get(session, KEY));

$("login").addEventListener("submit", async (event) => {
  event.preventDefault();
  const token = $("token").value.trim();
  if (await load(token)) {
    store.set(session, KEY, token);
    $("token").value = "";
  }
});
$("refresh").addEventListener("click", reload);
$("logout").addEventListener("click", () => {
  store.set(session, KEY, "");
  data = null;
  $("report").hidden = $("session").hidden = true;
  $("login").hidden = false;
});
$("periods").addEventListener("click", (event) => {
  const picked = Number(event.target.dataset.days);
  if (!picked) return;
  days = picked;
  reload();
});
$("visit-filter").addEventListener("click", (event) => {
  if (!event.target.dataset.filter) return;
  filter = event.target.dataset.filter;
  limit = PAGE;
  renderVisits();
});
$("more").addEventListener("click", () => {
  limit += PAGE;
  renderVisits();
});
GROUPS.forEach(([name], i) => {
  const button = el("button", "", name);
  button.type = "button";
  button.addEventListener("click", () => {
    group = i;
    renderTables();
  });
  $("groups").append(button);
});

// Leave your own visits out, on this browser.
function showCounting() {
  const off = store.get(local, OFF) === "1";
  $("count-me").textContent = off ? "Your visits aren't counted here" : "Don't count my visits";
  $("count-me").title = off ? "Click to count this browser again" : "Leaves this browser out of the statistics from now on";
  $("count-me").setAttribute("aria-pressed", String(off));
}
$("count-me").addEventListener("click", () => {
  store.set(local, OFF, store.get(local, OFF) === "1" ? "" : "1");
  showCounting();
});
showCounting();

$("tg-test").addEventListener("click", async () => {
  const out = $("tg-result");
  const button = $("tg-test");
  button.disabled = true;
  out.className = "tg__result";
  out.textContent = "Sending...";
  try {
    const response = await fetch("/api/stats", {
      method: "POST",
      headers: { Authorization: `Bearer ${store.get(session, KEY)}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "telegram-test" }),
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Error ${response.status}`);
    out.className = `tg__result ${result.ok ? "is-ok" : "is-bad"}`;
    out.textContent = result.ok ? "Delivered, check Telegram" : `Not delivered: ${result.description}. ${result.hint || ""}`;
  } catch (error) {
    out.className = "tg__result is-bad";
    out.textContent = error.message;
  } finally {
    button.disabled = false;
    reload();
  }
});

window.addEventListener("resize", () => data && renderChart());
if (store.get(session, KEY)) reload();

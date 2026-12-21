#!/usr/bin/env node
// Draws the venue maps on the talk pages from OpenStreetMap data.
//
//   node scripts/maps.mjs                 all venues in src/data/content.mjs
//   node scripts/maps.mjs <map name>      one of them
//
// Only needed after adding a venue. For each one it asks the Overpass API for
// the streets, water, buildings and railways around the venue and writes
// src/data/maps/<name>.svg. The site serves that file itself, so visitors
// never contact a map service. OPENSTREETMAP_CACHE=<dir> reads <dir>/<name>.json
// instead of asking again.
//
// The data is (c) OpenStreetMap contributors, ODbL. The page says so.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { talks } from "../src/data/content.mjs";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "data", "maps");
const HALF = { w: 1900, h: 1200 }; // metres from the venue to the edge of the map
const UNIT = 2; // drawing units per metre

const ROADS = {
  motorway: ["motorway", "motorway_link", "trunk", "trunk_link"],
  major: ["primary", "primary_link", "secondary", "secondary_link"],
  minor: ["tertiary", "tertiary_link", "unclassified", "residential", "living_street", "pedestrian"],
  service: ["service"],
};
const roadClass = Object.fromEntries(Object.entries(ROADS).flatMap(([cls, kinds]) => kinds.map((kind) => [kind, cls])));

async function load(name, [south, west, north, east]) {
  const cache = process.env.OPENSTREETMAP_CACHE;
  if (cache) return JSON.parse(readFileSync(join(cache, `${name}.json`), "utf8"));
  const query = `[out:json][timeout:90][bbox:${south},${west},${north},${east}];(
    way[highway~"^(${Object.keys(roadClass).join("|")})$"];
    way[railway~"^(rail|light_rail|subway)$"];
    way[building];relation[building];
    way[natural~"^(water|wood)$"];relation[natural~"^(water|wood)$"];
    way[landuse~"^(forest|grass|meadow|recreation_ground|cemetery|allotments|village_green)$"];relation[landuse=forest];
    way[leisure~"^(park|garden|pitch|golf_course)$"];relation[leisure=park];
    node[railway=station];node[place~"^(suburb|quarter|neighbourhood)$"];
  );out geom qt;`;
  const response = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "User-Agent": "mella7-portfolio maps.mjs (https://mella7.me)" },
    body: new URLSearchParams({ data: query }),
  });
  if (!response.ok) throw new Error(`Overpass answered ${response.status}. Try again in a minute.`);
  return response.json();
}

// ---------------------------------------------------------------- geometry

const near = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

/** Joins the ways of a multipolygon into closed rings. */
function rings(parts) {
  const open = parts.map((p) => p.slice());
  const done = [];
  while (open.length) {
    const ring = open.pop();
    while (!near(ring[0], ring.at(-1))) {
      const end = ring.at(-1);
      const i = open.findIndex((p) => near(p[0], end) || near(p.at(-1), end));
      if (i < 0) break;
      const [part] = open.splice(i, 1);
      if (!near(part[0], end)) part.reverse();
      ring.push(...part.slice(1));
    }
    done.push(ring);
  }
  return done;
}

const X = HALF.w * UNIT;
const Y = HALF.h * UNIT;
const EDGES = [
  [0, -X, 1],
  [0, X, -1],
  [1, -Y, 1],
  [1, Y, -1],
]; // [axis, limit, side to keep]
const inside = (p, [axis, limit, side]) => (p[axis] - limit) * side >= 0;
const cross = (a, b, [axis, limit]) => {
  const t = (limit - a[axis]) / (b[axis] - a[axis]);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
};

function clipRing(ring) {
  let out = ring;
  for (const edge of EDGES) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[(i + input.length - 1) % input.length];
      const b = input[i];
      if (inside(b, edge)) {
        if (!inside(a, edge)) out.push(cross(a, b, edge));
        out.push(b);
      } else if (inside(a, edge)) out.push(cross(a, b, edge));
    }
  }
  return out;
}

function clipLine(line) {
  let lines = [line];
  for (const edge of EDGES) {
    const next = [];
    for (const l of lines) {
      let run = [];
      l.forEach((p, i) => {
        const was = i > 0 && inside(l[i - 1], edge);
        const is = inside(p, edge);
        if (i > 0 && was !== is) run.push(cross(l[i - 1], p, edge));
        if (is) run.push(p);
        else if (run.length) {
          next.push(run);
          run = [];
        }
      });
      if (run.length > 1) next.push(run);
    }
    lines = next;
  }
  return lines.filter((l) => l.length > 1);
}

/** Douglas-Peucker: drop points that change the line by less than `tolerance`. */
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points.at(-1)];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let worst = 0;
  let at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const d = length
      ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / length
      : Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (d > worst) [worst, at] = [d, i];
  }
  if (worst <= tolerance) return [a, b];
  return [...simplify(points.slice(0, at + 1), tolerance), ...simplify(points.slice(at), tolerance).slice(1)];
}

const area = (ring) => Math.abs(ring.reduce((sum, p, i) => sum + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0)) / 2 / UNIT ** 2;

/** Compact path data: whole units, relative steps. */
function pathOf(points, closed) {
  const whole = points.map(([x, y]) => [Math.round(x), Math.round(y)]).filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
  if (closed && whole.length > 1 && near(whole[0], whole.at(-1))) whole.pop();
  if (whole.length < (closed ? 3 : 2)) return "";
  const step = whole.slice(1).map((p, i) => [p[0] - whole[i][0], p[1] - whole[i][1]]);
  return `M${whole[0].join(" ")}l${step.map((s) => s.join(" ")).join(" ")}${closed ? "z" : ""}`.replace(/ -/g, "-");
}

// ----------------------------------------------------------------- drawing

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function draw(data, venue) {
  const perLon = 111320 * Math.cos((venue.lat * Math.PI) / 180);
  const xy = (p) => [(p.lon - venue.lon) * perLon * UNIT, (venue.lat - p.lat) * 110574 * UNIT];

  const paths = { water: [], green: [], building: [], venue: [], rail: [], service: [], minor: [], major: [], motorway: [] };
  const names = new Map(); // street name -> its longest visible piece
  const places = [];

  const addArea = (kind, element, smallest, tolerance) => {
    const parts = (role) => element.members.filter((m) => m.type === "way" && m.geometry && (role === "inner") === (m.role === "inner")).map((m) => m.geometry.map(xy));
    const all = element.type === "relation" ? [...rings(parts("outer")), ...rings(parts("inner"))] : [element.geometry.map(xy)];
    const path = all
      .filter((ring) => ring.length > 3)
      .map((ring) => clipRing(ring))
      .filter((ring) => ring.length > 2 && area(ring) >= smallest)
      .map((ring) => pathOf(simplify([...ring, ring[0]], tolerance), true))
      .join("");
    if (path) paths[kind].push(path);
  };

  for (const e of data.elements) {
    const t = e.tags ?? {};
    if (e.type === "node") {
      const [x, y] = xy(e);
      if (t.name && Math.abs(x) < X * 0.95 && Math.abs(y) < Y * 0.95) places.push({ x, y, name: t.name, kind: t.railway ? "station" : t.place });
    } else if (t.building && t.building !== "no") {
      addArea(venue.buildings.includes(e.id) ? "venue" : "building", e, 70, 1.6);
    } else if (t.natural === "water") addArea("water", e, 150, 2.5);
    else if (t.highway && roadClass[t.highway] && t.area !== "yes") {
      if (t.tunnel === "yes" && t.highway === "service") continue;
      if (t.service && /parking_aisle|driveway|drive-through/.test(t.service)) continue;
      for (const line of clipLine(e.geometry.map(xy))) {
        paths[roadClass[t.highway]].push(pathOf(simplify(line, 1.6), false));
        const length = line.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0);
        // The venue's own street is named near the venue, the others where they are longest.
        const size = t.name === venue.street ? length / (100 + Math.min(...line.map((p) => Math.hypot(...p)))) : length;
        if (t.name && (t.highway !== "service" || t.name === venue.street) && size > (names.get(t.name)?.size ?? 0)) names.set(t.name, { line, length, size, cls: roadClass[t.highway] });
      }
    } else if (t.railway && /^(rail|light_rail|subway)$/.test(t.railway) && t.tunnel !== "yes" && !t.service) {
      for (const line of clipLine(e.geometry.map(xy))) paths.rail.push(pathOf(simplify(line, 2), false));
    } else if (t.landuse || t.leisure || t.natural === "wood") addArea("green", e, 700, 3);
  }

  // Street names sit on the longest straight piece of the street.
  const streets = [...names]
    .map(([name, { line, length, cls }]) => {
      const flat = simplify(line, 12);
      let best = null;
      for (let i = 1; i < flat.length; i++) {
        const [a, b] = [flat[i - 1], flat[i]];
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (!best || d > best.d) best = { a, b, d };
      }
      let angle = (Math.atan2(best.b[1] - best.a[1], best.b[0] - best.a[0]) * 180) / Math.PI;
      if (angle > 90) angle -= 180;
      if (angle < -90) angle += 180;
      return { name, cls, length, room: best.d, angle: Math.round(angle), x: Math.round((best.a[0] + best.b[0]) / 2), y: Math.round((best.a[1] + best.b[1]) / 2) };
    })
    // Room for the letters at the size they are shown at when zoomed in.
    .filter((s) => s.room > s.name.length * 13);

  // Bigger things first; anything that would touch an earlier label is left out.
  const taken = [{ x: 0, y: -40, r: 190 }];
  const free = (x, y, r) => {
    if (taken.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + r)) return false;
    taken.push({ x, y, r });
    return true;
  };
  const labels = [];
  const rank = { station: 0, suburb: 1, quarter: 2, neighbourhood: 3 };
  for (const p of places.sort((a, b) => rank[a.kind] - rank[b.kind])) {
    if (venue.hideLabels?.includes(p.name)) continue;
    const name = p.name.replace(/^Quartier /, "");
    if (!free(p.x, p.y, name.length * (p.kind === "station" ? 8 : 11))) continue;
    const [x, y] = [Math.round(p.x), Math.round(p.y)];
    if (p.kind === "station") labels.push(`<g transform="translate(${x} ${y})" data-pin=""><circle class="map-station" r="4.5"/><text class="map-place map-place--station" y="-9">${esc(name)}</text></g>`);
    else labels.push(`<g transform="translate(${x} ${y})" data-pin=""><text class="map-place${p.kind === "suburb" ? " map-place--big" : ""}">${esc(name)}</text></g>`);
  }
  for (const w of venue.water ?? []) {
    const [x, y] = xy(w).map(Math.round);
    labels.push(`<g transform="translate(${x} ${y}) rotate(${w.angle ?? 0})" data-pin=""><text class="map-place map-place--water">${esc(w.name)}</text></g>`);
    taken.push({ x, y, r: 160 });
  }
  const order = { motorway: 0, major: 1, minor: 2 };
  for (const s of streets.sort((a, b) => (b.name === venue.street) - (a.name === venue.street) || order[a.cls] - order[b.cls] || b.length - a.length)) {
    if (free(s.x, s.y, s.name.length * 7)) labels.push(`<g transform="translate(${s.x} ${s.y}) rotate(${s.angle})" data-pin="" data-room="${Math.round(s.room)}"><text class="map-street" dy="3.5">${esc(s.name)}</text></g>`);
  }

  const p = (cls, list) => (list.length ? `<path class="map-${cls}" d="${list.filter(Boolean).join("")}"/>\n` : "");
  const roads = ["service", "minor", "major", "motorway"];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-X} ${-Y} ${2 * X} ${2 * Y}">\n<!-- (c) OpenStreetMap contributors, ODbL. Built by scripts/maps.mjs, data of ${data.osm3s.timestamp_osm_base.slice(0, 10)} -->\n` +
    p("green", paths.green) +
    p("water", paths.water) +
    p("building", paths.building) +
    p("rail", paths.rail) +
    p("rail-ties", paths.rail) +
    roads.map((r) => p(`road map-road--${r} map-road--edge`, paths[r])).join("") +
    roads.map((r) => p(`road map-road--${r}`, paths[r])).join("") +
    p("venue", paths.venue) +
    `<g class="map-labels">\n${labels.join("\n")}\n</g>\n</svg>\n`
  );
}

const wanted = process.argv[2];
mkdirSync(OUT, { recursive: true });
for (const { venue } of talks) {
  if (!venue?.map || (wanted && wanted !== venue.map.name)) continue;
  const { name, lat, lon } = venue.map;
  const dLat = HALF.h / 110574;
  const dLon = HALF.w / (111320 * Math.cos((lat * Math.PI) / 180));
  const data = await load(name, [lat - dLat, lon - dLon, lat + dLat, lon + dLon].map((v) => v.toFixed(5)));
  const svg = draw(data, venue.map);
  writeFileSync(join(OUT, `${name}.svg`), svg);
  console.log(`${name}.svg  ${Math.round(svg.length / 1024)} KB`);
}

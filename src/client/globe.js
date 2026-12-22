// The globe on /travel: a pixel planet with coastlines, borders, dashed
// graticule, waves and a compass ring, with the visited countries in the
// accent colour. The look comes from the astro-bento-portfolio globe that the
// first version of this site used (see THIRD_PARTY_NOTICES.md), rewritten
// without its libraries.
//
// How it works
//   1. Country outlines are painted once into a flat map where every pixel
//      holds a country number.
//   2. For every frame, each cell of the disc is turned into a point on the
//      sphere, rotated back to longitude/latitude, and looked up in that map.
//   3. Cells next to the sea become coast, cells next to another country
//      become border, and a 4x4 Bayer pattern shades the side away from the
//      light. The compass never moves, so it is drawn once.

import { $, $$, clamp, reduceMotion, root, ui } from "./util.js";

const MAP_W = 2048;
const MAP_H = 1024;
const DEG = Math.PI / 180;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const LIGHT = normalize([-0.45, 0.55, 0.7]);
const SHADE_RANGE = 0.4;
const SPIN = 8; // degrees per second when idle
const MAX_ZOOM = 4;
const OFF = 0xffff; // a cell outside the sphere

// Places too small to appear in the outline data.
const EXTRA_POINTS = { "Hong Kong": [114.17, 22.32], "Vatican City": [12.45, 41.9] };

const DARK = {
  sea: "#0d1b2a", seaShade: "#09141f", land: "#1a2e42", landShade: "#142538", landHover: "#2a4a63",
  coast: "#3d6688", border: "#2a4a63", limb: "#2a4a63", graticule: "#1a3249", equator: "#22405a",
  wave: "#23435e", ring: "#2a4a63", tick: "#1e3a52", band: "#0f1f2e",
};
const LIGHT_MODE = {
  sea: "#cfe0ec", seaShade: "#bfd4e3", land: "#fbf9f4", landShade: "#ece6db", landHover: "#dcd3c3",
  coast: "#7b9ab1", border: "#c4baa9", limb: "#7b9ab1", graticule: "#b3cad9", equator: "#9ab7ca",
  wave: "#9ab7ca", ring: "#7b9ab1", tick: "#a7bccb", band: "#e2eaf0",
};

const WAVE = ["010010", "101101"];
const FONT = {
  0: ["111", "101", "101", "101", "111"],
  1: ["010", "110", "010", "010", "111"],
  2: ["111", "001", "111", "100", "111"],
  3: ["111", "001", "111", "001", "111"],
  4: ["101", "101", "111", "001", "001"],
  5: ["111", "100", "111", "001", "111"],
  6: ["111", "100", "111", "101", "111"],
  7: ["111", "001", "001", "001", "001"],
  8: ["111", "101", "111", "101", "111"],
  9: ["111", "101", "111", "001", "111"],
  N: ["10001", "11001", "11001", "10101", "10011", "10011", "10001"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  W: ["10001", "10001", "10001", "10101", "10101", "10101", "01010"],
};
const CARDINALS = { 0: "N", 90: "E", 180: "S", 270: "W" };

function normalize([x, y, z]) {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}
const wrapLon = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;

// ---------------------------------------------------------------- colours

let probe = null;
/** Any CSS colour as [r, g, b]. The accent is a typed property, so the browser hands it back as rgb(), not as the hex it was written in. */
function toRgb(value) {
  probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  probe.fillStyle = "#808080";
  probe.fillStyle = value.trim();
  probe.fillRect(0, 0, 1, 1);
  return [...probe.getImageData(0, 0, 1, 1).data.slice(0, 3)];
}
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
/** One little-endian ABGR number, for writing into a Uint32Array. */
const pack = ([r, g, b]) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;

function readPalette() {
  const isLight = root.dataset.mode === "light";
  const base = isLight ? LIGHT_MODE : DARK;
  const accent = toRgb(getComputedStyle(root).getPropertyValue("--a"));
  const sea = toRgb(base.sea);
  const palette = Object.fromEntries(Object.entries(base).map(([key, hex]) => [key, pack(toRgb(hex))]));
  palette.visited = pack(accent);
  palette.visitedShade = pack(mix(accent, sea, 0.35));
  palette.visitedEdge = pack(mix(accent, isLight ? [255, 255, 255] : sea, 0.55));
  palette.visitedCoast = pack(mix(accent, isLight ? [0, 0, 0] : [255, 255, 255], 0.3));
  palette.visitedHover = pack(mix(accent, isLight ? [0, 0, 0] : [255, 255, 255], 0.25));
  return palette;
}

// --------------------------------------------------------------- the map

/** Even-odd scanline fill of every country into one map of country numbers. */
function paintCountries(world) {
  const map = new Uint16Array(MAP_W * MAP_H);
  world.forEach((country, index) => {
    for (const ring of country.rings) {
      const count = ring.length / 2;
      const crossings = new Map();
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        const x1 = ((ring[i * 2] + 180) / 360) * MAP_W, y1 = ((90 - ring[i * 2 + 1]) / 180) * MAP_H;
        const x2 = ((ring[j * 2] + 180) / 360) * MAP_W, y2 = ((90 - ring[j * 2 + 1]) / 180) * MAP_H;
        if (y1 === y2) continue;
        const from = Math.max(0, Math.ceil(Math.min(y1, y2) - 0.5));
        const to = Math.min(MAP_H - 1, Math.ceil(Math.max(y1, y2) - 0.5) - 1);
        for (let row = from; row <= to; row++) {
          if (!crossings.has(row)) crossings.set(row, []);
          crossings.get(row).push(x1 + ((row + 0.5 - y1) / (y2 - y1)) * (x2 - x1));
        }
      }
      for (const [row, xs] of crossings) {
        xs.sort((a, b) => a - b);
        for (let i = 0; i + 1 < xs.length; i += 2) {
          const a = Math.max(0, Math.ceil(xs[i] - 0.5));
          const b = Math.min(MAP_W, Math.ceil(xs[i + 1] - 0.5));
          if (b > a) map.fill(index + 1, row * MAP_W + a, row * MAP_W + b);
        }
      }
    }
  });
  return map;
}

/** The country number at a longitude/latitude in radians, 0 for sea. */
function lookUp(map, lon, lat) {
  const turns = lon / (2 * Math.PI) + 0.5;
  const x = Math.min(MAP_W - 1, Math.floor((turns - Math.floor(turns)) * MAP_W));
  const y = clamp(Math.floor((0.5 - lat / Math.PI) * MAP_H), 0, MAP_H - 1);
  return map[y * MAP_W + x];
}

/** Wave positions in open water, the same on every visit. */
function placeWaves(map, count, gap) {
  let seed = 42;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const open = (lon, lat) =>
    [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].every(([a, b]) => lookUp(map, (lon + a) * DEG, (lat + b) * DEG) === 0);
  const placed = [];
  for (let tries = 0; placed.length < count && tries < count * 100; tries++) {
    const lon = random() * 360 - 180;
    const lat = Math.asin(random() * 2 - 1) / DEG;
    if (Math.abs(lat) > 70 || !open(lon, lat)) continue;
    const crowded = placed.some(([l, p]) => {
      const cos = Math.sin(lat * DEG) * Math.sin(p * DEG) + Math.cos(lat * DEG) * Math.cos(p * DEG) * Math.cos((lon - l) * DEG);
      return cos > Math.cos(gap * DEG);
    });
    if (!crowded) placed.push([lon, lat]);
  }
  return placed.map(([lon, lat]) => [lon * DEG, lat * DEG]);
}

// Dashed lines: every 20 degrees, both tropics, and a stronger equator.
const LINES = [];
for (let lon = -180; lon < 180; lon += 20) {
  LINES.push({ at: (t) => [lon * DEG, (t * 160 - 80) * DEG], length: 160 * DEG, colour: "graticule", on: 2, off: 4 });
}
for (const lat of [-60, -40, -23.5, -20, 0, 20, 23.5, 40, 60]) {
  const tropic = Math.abs(lat) === 23.5;
  LINES.push({
    at: (t) => [(t * 360 - 180) * DEG, lat * DEG],
    length: 2 * Math.PI * Math.cos(lat * DEG),
    colour: lat === 0 ? "equator" : "graticule",
    on: lat === 0 ? 4 : tropic ? 1 : 2,
    off: lat === 0 ? 2 : tropic ? 3 : 4,
  });
}

// ---------------------------------------------------------------- the page

export async function initGlobe() {
  const wrap = $("[data-globe]");
  if (!wrap) return;
  const canvas = $("canvas", wrap);
  const tooltip = $("[data-globe-tip]", wrap);
  const ctx = canvas.getContext("2d");
  const visitedNames = JSON.parse(wrap.dataset.visited);
  const visitedSet = new Set(visitedNames);
  // Country names in the page's language, keyed by the English name.
  let localName = {};
  try {
    localName = JSON.parse(wrap.dataset.names || "{}");
  } catch {
    /* English names it is */
  }

  let world;
  try {
    const response = await fetch(wrap.dataset.world);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    world = await response.json();
  } catch {
    wrap.classList.add("is-failed");
    return;
  }

  const map = paintCountries(world);
  const isVisited = Uint8Array.from([0, ...world.map((country) => (visitedSet.has(country.name) ? 1 : 0))]);
  const extra = visitedNames.filter((name) => EXTRA_POINTS[name]).map((name) => ({ name, at: EXTRA_POINTS[name] }));

  // Where a country button flies to: the middle of the country's largest part.
  const places = new Map(Object.entries(EXTRA_POINTS).map(([name, at]) => [name, { at, span: 1 }]));
  for (const { name, rings } of world) {
    const ring = rings.reduce((a, b) => (b.length > a.length ? b : a), []);
    const lons = ring.filter((_, i) => i % 2 === 0), lats = ring.filter((_, i) => i % 2 === 1);
    if (!lons.length) continue;
    const [west, east, south, north] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
    places.set(name, { at: [(west + east) / 2, (south + north) / 2], span: Math.max(east - west, north - south) });
  }

  // The view: which point faces the visitor, and how close.
  const view = { lon: 12, lat: 32, zoom: 1 };
  let goal = null; // where the view is flying to
  let held = false; // a country was picked: stay on it
  let hovering = false;
  let hovered = 0;
  let dragging = false;
  let palette = readPalette();
  let grid = null;
  let dirty = true;
  let shown = 0; // how far the dithered fade-in is, 0 to 16
  let onScreen = true;
  let last = performance.now();
  let waves = [];

  // ---- layout ----

  function resize() {
    const small = wrap.clientWidth < 520;
    const cell = small ? 2 : 3;
    const box = Math.max(240, Math.min(wrap.clientWidth, window.innerHeight - (small ? 120 : 170), 780));
    const size = Math.floor(box / cell);
    // Around the sphere, from the outside in: labels, compass band, a gap.
    const labels = small ? 11 : 16;
    const band = small ? 5 : 4;
    const inner = size / 2 - labels - band;
    const radius = inner - (small ? 5 : 8);
    canvas.width = canvas.height = size;
    canvas.style.width = canvas.style.height = `${size * cell}px`;
    const image = ctx.createImageData(size, size);
    const total = size * size;
    grid = {
      size, cell, radius, inner, band, small, image,
      pixels: new Uint32Array(image.data.buffer),
      kind: new Uint8Array(total), // 0 outside, 1 sphere, 2 rim
      countries: new Uint16Array(total).fill(OFF),
      marks: new Uint32Array(total),
      compass: new Uint32Array(total),
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2);
        grid.kind[y * size + x] = d <= radius ? 1 : d <= radius + 1 ? 2 : 0;
      }
    }
    waves = placeWaves(map, small ? 40 : 80, small ? 14 : 9);
    drawCompass();
    dirty = true;
  }

  function drawCompass() {
    const { size, inner, band, small, compass } = grid;
    const centre = size / 2;
    const outer = inner + band;
    compass.fill(0);
    const plot = (x, y, colour) => {
      if (x >= 0 && y >= 0 && x < size && y < size) compass[y * size + x] = colour;
    };
    const at = (bearing, r) => {
      const angle = (bearing - 90) * DEG;
      return [Math.floor(centre + Math.cos(angle) * r), Math.floor(centre + Math.sin(angle) * r)];
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x + 0.5 - centre, y + 0.5 - centre);
        if (Math.abs(d - inner) < 0.5 || Math.abs(d - outer) < 0.5) plot(x, y, palette.ring);
        else if (d > inner && d < outer) plot(x, y, palette.band);
      }
    }
    for (let bearing = 0; bearing < 360; bearing += 5) {
      const [length, colour] =
        bearing % 90 === 0 ? [band + 2, palette.ring]
        : bearing % 30 === 0 ? [band, palette.ring]
        : [band * (bearing % 10 === 0 ? 0.6 : 0.3), palette.tick];
      for (let r = inner; r <= inner + length; r += 0.5) plot(...at(bearing, r), colour);
    }
    // North pointer in the accent colour.
    const [nx, ny] = at(0, outer);
    for (let i = 0; i < band; i++) {
      for (let dx = i - band + 1; dx < band - i; dx++) plot(nx + dx, ny + 1 + i, palette.visited);
    }
    for (let bearing = 0; bearing < 360; bearing += 30) {
      const cardinal = CARDINALS[bearing];
      if (small && !cardinal) continue;
      const glyphs = [...(cardinal ?? String(bearing))].map((char) => FONT[char]);
      const width = glyphs.reduce((sum, glyph) => sum + glyph[0].length + 1, -1);
      const height = glyphs[0].length;
      const angle = (bearing - 90) * DEG;
      const reach = outer + (cardinal ? 4 : 2) + (Math.abs(Math.cos(angle)) * width + Math.abs(Math.sin(angle)) * height) / 2;
      let left = Math.round(centre + Math.cos(angle) * reach - width / 2);
      const top = Math.round(centre + Math.sin(angle) * reach - height / 2);
      for (const glyph of glyphs) {
        glyph.forEach((line, y) => [...line].forEach((bit, x) => bit === "1" && plot(left + x, top + y, palette.ring)));
        left += glyph[0].length + 1;
      }
    }
  }

  // ---- geometry ----

  /** Longitude/latitude (radians) under a cell, or null outside the sphere. */
  function unproject(px, py) {
    const x = (px - grid.size / 2) / (grid.radius * view.zoom);
    const y = (grid.size / 2 - py) / (grid.radius * view.zoom);
    if (Math.hypot(px - grid.size / 2, py - grid.size / 2) > grid.radius) return null;
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
    const sin = Math.sin(view.lat * DEG), cos = Math.cos(view.lat * DEG);
    return [view.lon * DEG + Math.atan2(x, z * cos - y * sin), Math.asin(clamp(z * sin + y * cos, -1, 1))];
  }

  /** The cell a longitude/latitude (radians) lands on, or -1 when it can't be seen. */
  function cellAt(lon, lat, minimum = 0) {
    const sin = Math.sin(view.lat * DEG), cos = Math.cos(view.lat * DEG);
    const delta = lon - view.lon * DEG;
    const cosLat = Math.cos(lat), sinLat = Math.sin(lat), cosDelta = Math.cos(delta);
    if (sin * sinLat + cos * cosLat * cosDelta <= minimum) return -1;
    const r = grid.radius * view.zoom;
    const x = Math.floor(grid.size / 2 + cosLat * Math.sin(delta) * r);
    const y = Math.floor(grid.size / 2 - (cos * sinLat - sin * cosLat * cosDelta) * r);
    if (x < 0 || y < 0 || x >= grid.size || y >= grid.size) return -1;
    const cell = y * grid.size + x;
    return grid.kind[cell] === 1 ? cell : -1;
  }

  // ---- drawing ----

  function markSea() {
    const { size, countries, marks } = grid;
    marks.fill(0);
    for (const line of LINES) {
      const steps = Math.ceil(line.length * grid.radius * view.zoom * 2);
      const colour = palette[line.colour];
      let previous = -1;
      let crossed = 0;
      for (let step = 0; step <= steps; step++) {
        const cell = cellAt(...line.at(step / steps));
        if (cell === previous) continue;
        previous = cell;
        if (cell < 0) continue;
        if (++crossed % (line.on + line.off) < line.on && countries[cell] === 0) marks[cell] = colour;
      }
    }
    for (const [lon, lat] of waves) {
      const anchor = cellAt(lon, lat, 0.25);
      if (anchor < 0) continue;
      WAVE.forEach((bits, y) =>
        [...bits].forEach((bit, x) => {
          const cell = anchor + (y - 1) * size + x - 3;
          if (bit === "1" && countries[cell] === 0) marks[cell] = palette.wave;
        }),
      );
    }
  }

  function render() {
    const { size, radius, kind, countries, marks, compass, pixels } = grid;
    const r = radius * view.zoom;
    const sin = Math.sin(view.lat * DEG), cos = Math.cos(view.lat * DEG);
    const lon = view.lon * DEG;
    const c = palette;
    const lit = new Uint8Array(size * size);

    for (let py = 0, i = 0; py < size; py++) {
      for (let px = 0; px < size; px++, i++) {
        if (kind[i] !== 1) continue;
        const x = (px + 0.5 - size / 2) / r;
        const y = (size / 2 - py - 0.5) / r;
        const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
        countries[i] = lookUp(map, lon + Math.atan2(x, z * cos - y * sin), Math.asin(clamp(z * sin + y * cos, -1, 1)));
        const threshold = ((BAYER[(px & 3) | ((py & 3) << 2)] + 0.5) / 16) * SHADE_RANGE;
        lit[i] = x * LIGHT[0] + y * LIGHT[1] + z * LIGHT[2] >= threshold ? 1 : 0;
      }
    }
    // Single cells of land look like noise, unless it's a small place I've been to.
    for (let i = size; i < countries.length - size; i++) {
      const country = countries[i];
      if (country === 0 || country === OFF || isVisited[country]) continue;
      if (countries[i - 1] !== country && countries[i + 1] !== country && countries[i - size] !== country && countries[i + size] !== country) countries[i] = 0;
    }
    markSea();

    for (let py = 0, i = 0; py < size; py++) {
      for (let px = 0; px < size; px++, i++) {
        if (shown < 16 && BAYER[(px & 3) | ((py & 3) << 2)] >= shown) {
          pixels[i] = 0;
          continue;
        }
        if (kind[i] !== 1) {
          pixels[i] = kind[i] === 2 ? c.limb : compass[i];
          continue;
        }
        const country = countries[i];
        if (country === 0) {
          pixels[i] = marks[i] || (lit[i] ? c.sea : c.seaShade);
          continue;
        }
        const right = countries[i + 1], below = countries[i + size];
        const coast = right === 0 || below === 0 || countries[i - 1] === 0 || countries[i - size] === 0;
        const edge = (right !== country && right !== OFF) || (below !== country && below !== OFF);
        if (isVisited[country]) {
          // A visited country keeps its colour right up to an unvisited one,
          // so the small ones don't disappear into their own borders.
          const sharedEdge = (right !== country && isVisited[right]) || (below !== country && isVisited[below]);
          pixels[i] = country === hovered ? c.visitedHover : coast ? c.visitedCoast : sharedEdge ? c.visitedEdge : lit[i] ? c.visited : c.visitedShade;
        } else if (coast) pixels[i] = c.coast;
        else if (edge) pixels[i] = c.border;
        else pixels[i] = country === hovered ? c.landHover : lit[i] ? c.land : c.landShade;
      }
    }
    // Visited places that have no outline of their own.
    if (shown >= 16) {
      for (const { at } of extra) {
        const cell = cellAt(at[0] * DEG, at[1] * DEG);
        if (cell < 0) continue;
        for (const step of [0, 1, -1, size, -size]) if (kind[cell + step] === 1) pixels[cell + step] = c.visitedHover;
      }
    }
    ctx.putImageData(grid.image, 0, 0);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!onScreen || document.hidden) return;
    if (shown < 16) {
      shown = reduceMotion ? 16 : Math.min(16, shown + dt * 25);
      dirty = true;
    }
    if (goal) {
      const ease = reduceMotion ? 1 : Math.min(1, dt * 4);
      const turn = wrapLon(goal.lon - view.lon); // shortest way round
      view.lon += turn * ease;
      view.lat += (goal.lat - view.lat) * ease;
      view.zoom += (goal.zoom - view.zoom) * ease;
      if (Math.abs(turn) < 0.1 && Math.abs(goal.lat - view.lat) < 0.1 && Math.abs(goal.zoom - view.zoom) < 0.01) goal = null;
      dirty = true;
    } else if (!dragging && !hovering && !held && !reduceMotion) {
      view.lon += (SPIN * dt) / view.zoom;
      dirty = true;
    }
    if (!dirty) return;
    dirty = false;
    render();
  }

  // ---- interaction: drag to turn, zoom, hover for the country name ----

  const setZoom = (zoom) => {
    goal = null;
    view.zoom = clamp(zoom, 1, MAX_ZOOM);
    dirty = true;
  };
  const setHovered = (country) => {
    if (country === hovered) return;
    hovered = country;
    dirty = true;
  };
  const leave = () => {
    hovering = false;
    setHovered(0);
    tooltip.hidden = true;
  };

  const touches = new Map();
  let pinch = null;
  let from = null;
  const spread = () => {
    const [a, b] = [...touches.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  canvas.addEventListener("pointerdown", (event) => {
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.setPointerCapture(event.pointerId);
    goal = null;
    held = false;
    tooltip.hidden = true;
    if (touches.size === 2) {
      pinch = { spread: spread(), zoom: view.zoom };
      dragging = false;
      return;
    }
    dragging = true;
    from = { x: event.clientX, y: event.clientY, lon: view.lon, lat: view.lat };
    canvas.classList.add("is-dragging");
  });

  canvas.addEventListener("pointermove", (event) => {
    if (touches.has(event.pointerId)) touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch && touches.size === 2) {
      setZoom((pinch.zoom * spread()) / pinch.spread);
      return;
    }
    if (dragging) {
      const scale = 60 / (grid.radius * grid.cell) / view.zoom;
      view.lon = from.lon - (event.clientX - from.x) * scale;
      view.lat = clamp(from.lat + (event.clientY - from.y) * scale, -85, 85);
      dirty = true;
      return;
    }
    const box = canvas.getBoundingClientRect();
    const at = unproject((event.clientX - box.left) / grid.cell, (event.clientY - box.top) / grid.cell);
    if (!at) return leave();
    hovering = true;
    const near = extra.find(({ at: [lon, lat] }) => Math.hypot(wrapLon(at[0] / DEG - lon), at[1] / DEG - lat) < 1.2 / view.zoom + 0.3);
    const country = near ? 0 : lookUp(map, ...at);
    setHovered(country);
    const name = near?.name ?? world[country - 1]?.name;
    tooltip.hidden = !name;
    if (!name) return;
    const label = localName[name] ?? name;
    tooltip.textContent = visitedSet.has(name) ? `${label} · ${ui("visited")}` : label;
    tooltip.classList.toggle("is-visited", visitedSet.has(name));
    const wrapBox = wrap.getBoundingClientRect();
    tooltip.style.left = `${event.clientX - wrapBox.left + 14}px`;
    tooltip.style.top = `${event.clientY - wrapBox.top + 14}px`;
  });

  const release = (event) => {
    touches.delete(event.pointerId);
    if (touches.size < 2) pinch = null;
    dragging = false;
    canvas.classList.remove("is-dragging");
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("pointerleave", leave);

  // The wheel zooms only after a click on the globe (or a trackpad pinch), so
  // it never gets in the way of scrolling the page.
  canvas.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey && document.activeElement !== canvas) return;
      const next = clamp(view.zoom * Math.exp(-event.deltaY * 0.0015 * (event.ctrlKey ? 5 : 1)), 1, MAX_ZOOM);
      if (next === view.zoom && !event.ctrlKey) return;
      event.preventDefault();
      setZoom(next);
    },
    { passive: false },
  );

  // Keyboard: arrows turn the globe, + and - zoom.
  canvas.addEventListener("keydown", (event) => {
    if (event.key === "+" || event.key === "=") return setZoom(view.zoom * 1.25);
    if (event.key === "-") return setZoom(view.zoom / 1.25);
    const step = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[event.key];
    if (!step) return;
    event.preventDefault();
    held = true;
    goal = { lon: (goal?.lon ?? view.lon) + step[0] / view.zoom, lat: clamp((goal?.lat ?? view.lat) + step[1] / view.zoom, -85, 85), zoom: view.zoom };
  });

  // The country buttons fly to that country, closer for the small ones.
  for (const button of $$("[data-country]")) {
    button.addEventListener("click", () => {
      const place = places.get(button.dataset.country);
      if (!place) return;
      held = true;
      goal = { lon: place.at[0], lat: clamp(place.at[1], -85, 85), zoom: clamp(26 / place.span, 1, 3) };
      setHovered(world.findIndex((country) => country.name === button.dataset.country) + 1);
      for (const other of $$("[data-country]")) other.classList.toggle("is-active", other === button);
      const box = canvas.getBoundingClientRect();
      if (box.top < 0 || box.bottom > window.innerHeight) canvas.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    });
  }

  const recolour = () => {
    palette = readPalette();
    drawCompass();
    dirty = true;
  };
  document.addEventListener("appearance:change", recolour);
  // The accent fades from one colour to the next, so read it again at the end.
  root.addEventListener("transitionend", (event) => event.propertyName.startsWith("--a") && recolour());
  new IntersectionObserver(([entry]) => (onScreen = entry.isIntersecting)).observe(canvas);
  new ResizeObserver(() => resize()).observe(wrap);
  window.addEventListener("resize", resize);

  resize();
  wrap.classList.add("is-ready");
  requestAnimationFrame(frame);
}

// The venue maps on the talk pages. The map is one of the site's own files
// (src/data/maps, drawn by scripts/maps.mjs), fetched when it comes near the
// screen. Drag to move it. Zoom with the buttons, a pinch, a double click,
// Ctrl + scroll, or the keyboard (arrows, + and -).

import { $, $$, clamp } from "./util.js";

const SVG = "http://www.w3.org/2000/svg";
// Zoom is counted in drawing units per screen pixel; a unit is half a metre.
const START = 3;
const CLOSEST = 0.5;
const LETTER = 6.4; // average letter of a street name, in screen pixels

export function initMaps() {
  const watcher = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        watcher.unobserve(target);
        load(target).catch(() => target.classList.add("is-failed"));
      }
    },
    { rootMargin: "600px" },
  );
  $$("[data-map]").forEach((wrap) => watcher.observe(wrap));
}

async function load(wrap) {
  const response = await fetch(wrap.dataset.map);
  if (!response.ok) throw new Error(`Map: ${response.status}`);
  const file = new DOMParser().parseFromString(await response.text(), "image/svg+xml");
  if (file.querySelector("parsererror")) throw new Error("Map: not readable");
  const svg = document.importNode(file.documentElement, true);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
  svg.append(pin(wrap.dataset.name));

  const view = $("[data-map-view]", wrap);
  view.append(svg);

  const [left, top, width, height] = svg.getAttribute("viewBox").split(" ").map(Number);
  const pins = $$("[data-pin]", svg).map((el) => ({
    el,
    at: el.getAttribute("transform") ?? "",
    room: Number(el.dataset.room ?? Infinity),
    letters: el.textContent.length,
  }));

  let x = 0; // the middle of the view; the venue is at 0, 0
  let y = 0;
  let zoom = START;
  let shown = 0; // the zoom the labels were last sized for

  function draw() {
    const w = view.clientWidth;
    const h = view.clientHeight;
    if (!w || !h) return;
    zoom = clamp(zoom, CLOSEST, Math.min(width / w, height / h));
    x = clamp(x, left + (w * zoom) / 2, left + width - (w * zoom) / 2);
    y = clamp(y, top + (h * zoom) / 2, top + height - (h * zoom) / 2);
    svg.setAttribute("viewBox", `${x - (w * zoom) / 2} ${y - (h * zoom) / 2} ${w * zoom} ${h * zoom}`);
    if (zoom === shown) return;
    shown = zoom;
    // Labels keep their size on screen; a street too short for its name goes without.
    for (const { el, at, room, letters } of pins) {
      el.setAttribute("transform", `${at} scale(${zoom.toFixed(3)})`);
      el.classList.toggle("is-off", letters * LETTER * zoom > room);
    }
  }

  /** Zoom by `factor`, keeping the point under (px, py) where it is. */
  function zoomBy(factor, px = view.clientWidth / 2, py = view.clientHeight / 2) {
    const fromMiddle = [px - view.clientWidth / 2, py - view.clientHeight / 2];
    const before = zoom;
    zoom = clamp(zoom * factor, CLOSEST, Math.min(width / view.clientWidth, height / view.clientHeight));
    x += fromMiddle[0] * (before - zoom);
    y += fromMiddle[1] * (before - zoom);
    draw();
  }
  const place = (event) => {
    const box = view.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };

  const fingers = new Map();
  view.addEventListener("pointerdown", (event) => {
    if (event.button) return;
    fingers.set(event.pointerId, place(event));
    view.setPointerCapture(event.pointerId);
    view.classList.add("is-dragging");
  });
  view.addEventListener("pointermove", (event) => {
    const old = fingers.get(event.pointerId);
    if (!old) return;
    const now = place(event);
    const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const gap = (p) => Math.hypot(p[0] - other[0], p[1] - other[1]) || 1;
      zoomBy(gap(old) / gap(now), (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
    } else {
      x -= (now[0] - old[0]) * zoom;
      y -= (now[1] - old[1]) * zoom;
      draw();
    }
    fingers.set(event.pointerId, now);
  });
  const release = (event) => {
    fingers.delete(event.pointerId);
    if (!fingers.size) view.classList.remove("is-dragging");
  };
  view.addEventListener("pointerup", release);
  view.addEventListener("pointercancel", release);
  view.addEventListener("dblclick", (event) => zoomBy(0.6, ...place(event)));
  view.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return; // plain scrolling moves the page
      event.preventDefault();
      zoomBy(Math.exp(clamp(event.deltaY, -60, 60) * 0.006), ...place(event));
    },
    { passive: false },
  );
  const home = () => {
    [x, y, zoom] = [0, 0, START];
    draw();
  };
  view.addEventListener("keydown", (event) => {
    const step = 60 * zoom;
    const keys = {
      ArrowLeft: () => (x -= step),
      ArrowRight: () => (x += step),
      ArrowUp: () => (y -= step),
      ArrowDown: () => (y += step),
      "+": () => zoomBy(0.75),
      "=": () => zoomBy(0.75),
      "-": () => zoomBy(1.33),
      0: home,
    };
    if (!Object.hasOwn(keys, event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    keys[event.key]();
    draw();
  });
  $("[data-map-in]", wrap).addEventListener("click", () => zoomBy(0.65));
  $("[data-map-out]", wrap).addEventListener("click", () => zoomBy(1.54));
  $("[data-map-home]", wrap).addEventListener("click", home);

  new ResizeObserver(draw).observe(view);
  draw();
  wrap.classList.add("is-ready");
}

/** The marker on the venue, with its name. */
function pin(name) {
  const make = (tag, attributes, parent) => {
    const el = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
    parent?.append(el);
    return el;
  };
  const group = make("g", { class: "map-pin", "data-pin": "" });
  make("circle", { class: "map-pin__ring", r: 9 }, group);
  make("path", { class: "map-pin__drop", d: "M0 0C-4-9-13-14-13-25a13 13 0 0 1 26 0C13-14 4-9 0 0z" }, group);
  make("circle", { class: "map-pin__eye", cy: -25, r: 4.5 }, group);
  make("text", { class: "map-pin__name", y: -48 }, group).textContent = name;
  return group;
}

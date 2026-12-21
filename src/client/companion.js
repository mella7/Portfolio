// The walking avatar: a small character that strolls along the bottom of the
// window and, every so often, shows off.
//
// Two sprite sheets per accent colour (scripts/walker.py): the everyday clips
// (public/avatar-walk-<theme>.webp) and the tricks, which need more room per
// frame (public/avatar-tricks-<theme>.webp). Every pose is drawn. Only the
// flips are turned here, round the middle of the body.
//
// Click the avatar for a trick, or use the terminal: avatar <trick>.
// It is hidden on small screens and with reduced motion, pauses when the tab
// is in the background, and the walk button in the dock switches it off.

import { $, clamp, reduceMotion, store } from "./util.js";

const WALK_SPEED = 62; // px per second
const EDGE = 16;
const RIGHT_MARGIN = 190; // keep clear of the dock buttons
const GRAVITY = 900; // px per second squared, about right for his height
const TRICKS = ["wave", "jump", "backflip", "frontflip", "breakdance", "handstand", "skate", "kick", "dance", "moonwalk", "code", "sit"];

export const trickNames = () => TRICKS.slice();

// ---- Timelines ------------------------------------------------------------
// A trick is { length, at(t) }. `at` gives the pose `t` seconds in:
//   clip, frame   what to draw
//   lift          px above the floor
//   turn          degrees, positive is forwards
//   speed         px per second along the floor, positive is forwards

const total = (steps) => steps.reduce((sum, [, seconds]) => sum + seconds, 0);

/** The frame showing at time `t` in a list of [frame, seconds]. */
function stepAt(steps, t) {
  for (const [frame, seconds] of steps) {
    if (t < seconds) return frame;
    t -= seconds;
  }
  return steps[steps.length - 1][0];
}

/** Several parts, one after the other. */
function sequence(...parts) {
  return {
    length: parts.reduce((sum, part) => sum + part.length, 0),
    at(t) {
      for (const part of parts.slice(0, -1)) {
        if (t < part.length) return part.at(t);
        t -= part.length;
      }
      return parts[parts.length - 1].at(t);
    },
  };
}

const play = (clip, steps, extra) => ({
  length: total(steps),
  at: (t) => ({ clip, frame: stepAt(steps, t), ...extra }),
});

// Bend, push off, fly, land on bent knees, stand up. The time in the air
// follows from the height, so high and low jumps feel equally heavy.
function leap({ height, turns = 0, travel = 0 }) {
  const air = 2 * Math.sqrt((2 * height) / GRAVITY);
  const poses = turns
    ? [["flip", 0], ["flip", 1], ["flip", 2], ["flip", 3], ["flip", 4], ["flip", 4], ["flip", 4], ["flip", 4], ["flip", 3], ["flip", 5], ["flip", 6], ["air", 4]]
    : [["air", 0], ["air", 1], ["air", 2], ["air", 2], ["air", 3], ["air", 4]];
  return sequence(
    play("dip", [[0, 0.06], [1, 0.08], [2, 0.07], [3, 0.16], [4, 0.05], [5, 0.05]]),
    {
      length: air,
      at(t) {
        const p = clamp(t / air, 0, 1);
        const [clip, frame] = poses[Math.min(poses.length - 1, Math.floor(p * poses.length))];
        return {
          clip,
          frame,
          // Leaves the floor on his toes and meets it with the knees bent.
          lift: 5 - 8 * p + 4 * height * p * (1 - p),
          // Slow while stretched, fast while tucked.
          turn: 360 * turns * (p - (0.8 / (2 * Math.PI)) * Math.sin(2 * Math.PI * p)),
          speed: travel / air,
        };
      },
    },
    play("land", [[0, 0.05], [1, 0.14], [2, 0.09], [3, 0.09], [4, 0.09]]),
  );
}

const KICK_UP = [[0, 0.1], [1, 0.17], [2, 0.1], [3, 0.09], [4, 0.09], [5, 0.12]];
const ontoHands = play("kickUp", KICK_UP, { speed: 36 });
const offHands = play("kickUp", KICK_UP.slice().reverse(), { speed: -36 });

const handstand = sequence(ontoHands, { length: 2.6, at: (t) => ({ clip: "hands", frame: Math.floor(t * 9) % 8, speed: 24 }) }, offHands);

const SPIN = 2.8;
const breakdance = sequence(
  ontoHands,
  {
    length: SPIN,
    at(t) {
      // Four turns on the head: winds up, whirls, slows down.
      const p = clamp(t / SPIN, 0, 1);
      return { clip: "headspin", frame: Math.floor(48 * (p - (0.7 / (2 * Math.PI)) * Math.sin(2 * Math.PI * p))) % 12 };
    },
  },
  offHands,
);

const kick = play("kick", [[0, 0.24], [1, 0.06], [2, 0.14], [3, 0.06], [4, 0.07], [5, 0.06], [6, 0.06], [7, 0.05], [8, 0.42], [9, 0.07], [10, 0.12], [0, 0.26]]);

const dance = sequence({ length: 2.64, at: (t) => ({ clip: "dance", frame: Math.floor(t / 0.11) % 8 }) }, play("dance", [[8, 1.1]]));

// Two pushes, a kickflip, and roll on.
const ROLL_IN = [[1, 0.16], [0, 0.26], [1, 0.2], [0, 0.26], [1, 0.16], [2, 0.3], [3, 0.26], [4, 0.26], [5, 0.08]];
const FLIP = [[6, 0.13], [7, 0.12], [8, 0.12], [9, 0.11], [10, 0.1]];
function skate(speed) {
  const air = total(FLIP);
  const height = (GRAVITY * air * air) / 8;
  return sequence(
    play("skate", ROLL_IN, { speed }),
    {
      length: air,
      at(t) {
        const p = clamp(t / air, 0, 1);
        return { clip: "skate", frame: stepAt(FLIP, t), lift: 4 * height * p * (1 - p), speed };
      },
    },
    play("skate", [[11, 0.24], [2, 0.3], [3, 0.3], [2, 0.3]], { speed }),
  );
}
const SKATE_TIME = skate(0).length;

export function initCompanion() {
  const el = $("#companion");
  const toggle = $("#companion-toggle");
  if (!el || !toggle) return;
  if (reduceMotion || !el.dataset.sprite) {
    toggle.hidden = true;
    return;
  }

  const sprite = JSON.parse(el.dataset.sprite);
  const sheets = [sprite, sprite.tricks]; // in the order of the CSS backgrounds
  const W = sprite.cell[0];
  el.style.backgroundSize = sheets.map(({ cell, cols, rows }) => `${cols * cell[0]}px ${rows * cell[1]}px`).join(", ");

  let enabled = store.get("companion") !== "off";
  let raf = 0;
  let last = 0;

  // Where it is and what it is doing.
  let x = EDGE;
  let target = x;
  let facing = 1;
  let action = "idle";
  let timeline = null; // for actions that follow one
  let actionTime = 0; // seconds spent in the current action
  let actionLength = 1.2;
  let queued = null; // a trick asked for by a click or the terminal
  let lastTrick = "";
  let sheet = null; // the sheet in use

  const maxX = () => Math.max(EDGE, window.innerWidth - W - RIGHT_MARGIN);
  const clipOf = (name) => sprite.clips[name] ?? sprite.tricks.clips[name];

  function drawFrame(clipName, index) {
    const next = clipName in sprite.clips ? sprite : sprite.tricks;
    if (next !== sheet) {
      sheet = next;
      el.style.width = `${sheet.cell[0]}px`;
      el.style.height = `${sheet.cell[1]}px`;
      el.style.transformOrigin = `50% ${sheet.middle ?? 50}%`;
    }
    const clip = sheet.clips[clipName];
    const cell = clip.offset + clamp(index, 0, clip.frames - 1);
    const position = `${-(cell % sheet.cols) * sheet.cell[0]}px ${-Math.floor(cell / sheet.cols) * sheet.cell[1]}px`;
    // The other sheet waits outside the box, loaded and ready.
    el.style.backgroundPosition = sheets.map((s) => (s === sheet ? position : "-99999px 0")).join(", ");
  }
  const loopFrame = (clipName, time) => Math.floor(time * clipOf(clipName).fps) % clipOf(clipName).frames;
  const clipSeconds = (clipName) => clipOf(clipName).frames / clipOf(clipName).fps;

  /** Face the side with more room and say how much there is. */
  function faceRoom() {
    facing = maxX() - x > x - EDGE ? 1 : -1;
    return facing > 0 ? maxX() - x : x - EDGE;
  }

  function sitDown(up = false) {
    const { frames, fps } = clipOf("sitDown");
    return { length: frames / fps, at: (t) => ({ clip: "sitDown", frame: up ? frames - 1 - Math.floor(t * fps) : Math.floor(t * fps) }) };
  }

  const timelines = {
    jump: () => leap({ height: 58 }),
    backflip: () => leap({ height: 98, turns: -1, travel: -18 }),
    frontflip: () => {
      faceRoom();
      return leap({ height: 92, turns: 1, travel: 64 });
    },
    handstand: () => {
      faceRoom();
      return handstand;
    },
    breakdance: () => breakdance,
    kick: () => kick,
    dance: () => dance,
    skate: () => skate(Math.min(180, faceRoom() / SKATE_TIME)),
    code: () =>
      sequence(
        sitDown(),
        { length: 2.8, at: (t) => ({ clip: "code", frame: Math.floor(t * 9) % 2 }) },
        play("code", [[2, 0.8]]), // it works
        sitDown(true),
      ),
  };

  function start(name) {
    action = name;
    actionTime = 0;
    timeline = null;
    if (TRICKS.includes(name)) lastTrick = name;
    if (name === "walk") {
      target = EDGE + Math.random() * (maxX() - EDGE);
      if (Math.abs(target - x) < 80) target = x > maxX() / 2 ? EDGE : maxX();
      facing = target > x ? 1 : -1;
      actionLength = Infinity;
    } else if (name === "moonwalk") {
      target = clamp(x + (x > maxX() / 2 ? -1 : 1) * 220, EDGE, maxX());
      facing = target > x ? -1 : 1; // faces away from where it is going
      actionLength = Infinity;
    } else if (timelines[name]) {
      timeline = timelines[name]();
      actionLength = timeline.length;
    } else {
      actionLength =
        {
          idle: 1.2 + Math.random() * 2,
          wave: clipSeconds("wave") * 2,
          sit: clipSeconds("sitDown") * 2 + 3,
        }[name] ?? 1;
    }
  }

  /** Any trick but the one just shown. */
  function anyTrick() {
    const others = TRICKS.filter((name) => name !== lastTrick);
    return others[Math.floor(Math.random() * others.length)];
  }

  function next() {
    if (queued) {
      const trick = queued;
      queued = null;
      return start(trick);
    }
    if (action === "walk") return start(Math.random() < 0.75 ? anyTrick() : "idle");
    if (action === "idle") return start("walk");
    return start("idle");
  }

  function tick(now) {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    actionTime += dt;

    let lift = 0; // px above the floor
    let rotate = 0; // degrees, positive is forwards

    if (timeline) {
      const pose = timeline.at(Math.min(actionTime, actionLength));
      drawFrame(pose.clip, pose.frame);
      lift = pose.lift ?? 0;
      rotate = pose.turn ?? 0;
      x += (pose.speed ?? 0) * facing * dt;
    } else {
      switch (action) {
        case "walk":
        case "moonwalk": {
          const speed = action === "walk" ? WALK_SPEED : WALK_SPEED * 0.6;
          const step = Math.sign(target - x) * speed * dt;
          x = Math.abs(target - x) <= Math.abs(step) ? target : x + step;
          const frame = loopFrame("walk", actionTime);
          drawFrame("walk", action === "walk" ? frame : clipOf("walk").frames - 1 - frame);
          if (x === target || queued) next();
          break;
        }
        case "wave":
          drawFrame("wave", loopFrame("wave", actionTime));
          break;
        case "sit": {
          const fold = clipSeconds("sitDown");
          const { frames, fps } = clipOf("sitDown");
          if (actionTime < fold) {
            drawFrame("sitDown", Math.floor(actionTime * fps));
          } else if (actionTime > actionLength - fold) {
            drawFrame("sitDown", frames - 1 - Math.floor((actionTime - (actionLength - fold)) * fps));
          } else {
            drawFrame("sit", loopFrame("sit", actionTime));
            // Meditating: it floats up, hovers, and is back down in time to stand.
            const p = (actionTime - fold) / (actionLength - 2 * fold);
            lift = Math.min(1, Math.sin(p * Math.PI) * 1.6) * (12 + Math.sin(actionTime * 3) * 3);
          }
          break;
        }
        default:
          drawFrame("idle", loopFrame("idle", actionTime));
      }
    }

    if (actionLength !== Infinity && actionTime >= actionLength) next();
    else if (queued && action === "idle") next();

    x = clamp(x, 0, maxX());
    const left = x - (sheet.cell[0] - W) / 2;
    el.style.transform = `translate3d(${left.toFixed(1)}px, ${(-lift).toFixed(1)}px, 0) rotate(${(rotate * facing).toFixed(1)}deg) scaleX(${facing})`;
  }

  function apply() {
    toggle.setAttribute("aria-pressed", String(enabled));
    el.classList.toggle("is-on", enabled);
    cancelAnimationFrame(raf);
    if (enabled && !document.hidden) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
  }

  function perform(name) {
    if (!enabled) return false;
    queued = TRICKS.includes(name) ? name : anyTrick();
    return true;
  }

  el.addEventListener("click", () => {
    perform();
    document.dispatchEvent(new CustomEvent("track", { detail: { name: "avatar", data: { via: "click" } } }));
  });
  document.addEventListener("companion:do", (event) => perform(event.detail));
  toggle.addEventListener("click", () => {
    enabled = !enabled;
    store.set("companion", enabled ? "on" : "off");
    apply();
  });
  document.addEventListener("visibilitychange", apply);
  window.addEventListener("resize", () => {
    target = clamp(target, 0, maxX());
  });

  start("wave"); // says hello first
  apply();
}

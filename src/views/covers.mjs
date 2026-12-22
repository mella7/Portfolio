// Project covers made from a project's own terminal output, set as text.
//
//   cover: { output: { cmd, lines: [...], result } }
//
// `cmd` is the command, `lines` are lines it really printed (leave out the
// ones that don't matter, don't reword the rest) and `result` is the part
// worth reading from across the room. Projects with a UI use a screenshot
// instead: cover: { image: "projects/<name>" }.

import { html } from "../lib/html.mjs";

export function outputCover({ cmd, lines, result }) {
  return html`<span class="out">
    <span class="out__cmd">${cmd}</span>
    <span class="out__lines">${lines.map((line) => html`<span>${line}</span>`)}</span>
    <span class="out__result">${result}</span>
  </span>`;
}

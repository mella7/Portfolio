// Refreshes src/data/contributions.json: the pull requests I opened in other
// people's repositories, shown in the "Open source" section of the homepage.
//
//   npm run contributions
//
// Asks the public GitHub API, no token needed. Only merged pull requests and
// open ones that are ready for review are kept: no drafts, nothing that was
// closed without a merge. The build itself never goes online.

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { SITE } from "../src/data/site.mjs";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "data", "contributions.json");
const user = SITE.author.handle;

async function api(path) {
  const response = await fetch(`https://api.github.com/${path}`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": `${user}-portfolio` },
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`);
  return response.json();
}

const query = encodeURIComponent(`author:${user} -user:${user} type:pr`);
const { items } = await api(`search/issues?q=${query}&per_page=100`);
const kept = items.filter((pr) => pr.pull_request.merged_at || (pr.state === "open" && !pr.draft));

const stars = new Map();
for (const url of new Set(kept.map((pr) => pr.repository_url))) stars.set(url, (await api(url.replace("https://api.github.com/", ""))).stargazers_count);

const list = kept
  .map((pr) => ({
    repo: pr.repository_url.replace("https://api.github.com/repos/", ""),
    number: pr.number,
    title: pr.title,
    url: pr.html_url,
    merged: pr.pull_request.merged_at?.slice(0, 10) ?? null,
    stars: stars.get(pr.repository_url),
  }))
  // Merged first, newest on top; then the open ones, best-known project on top.
  .sort((a, b) => Number(Boolean(b.merged)) - Number(Boolean(a.merged)) || (a.merged ? b.merged.localeCompare(a.merged) : b.stars - a.stars))
  .map(({ stars: _, ...pr }) => pr);

writeFileSync(FILE, `${JSON.stringify(list, null, 1)}\n`);
console.log(`${list.filter((pr) => pr.merged).length} merged, ${list.filter((pr) => !pr.merged).length} in review`);

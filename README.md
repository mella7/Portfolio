# mella7.me

The personal portfolio of Mohamed Ali Mellah: a bento-grid homepage, an
interactive terminal, talks with a slide viewer, projects, certifications,
photos and a blog.

The site itself has **zero dependencies**. A small Node script turns the data
in `src/data/` into plain HTML, CSS and JavaScript. There is no framework and
no bundler.

## Quick start

You need Node 20 or newer.

```bash
npm run dev      # build, serve http://localhost:4321, rebuild on change
npm run build    # build into dist/
npm run check    # build, then check links, assets and the CSP rules
npm start        # build, then serve the site on :8080
```

## What is on the site

Every page exists in English (`/`), French (`/fr/`) and German (`/de/`). The
bar at the top links all pages and switches the language; see "Languages"
below.

| Page | Path | Notes |
| --- | --- | --- |
| Home | `/` | Opening animation, bento grid, photo strip, terminal, pinned highlights, horizontal projects, open source contributions, experience, skills, kind words, contact form |
| Projects | `/projects/` | Every project with its cover and links |
| Talks | `/talks/`, `/talks/<slug>/` | Slide viewer (arrow keys, swipe, fullscreen) and PDF download |
| Certifications | `/certifications/` | |
| Moments | `/moments/` | Photo gallery with a lightbox |
| Blog | `/blog/`, `/blog/<id>/` | Markdown posts, RSS at `/rss.xml` |
| Travel | `/travel/` | A pixel globe with a compass ring that you can drag and zoom, with visited countries in the accent colour |
| Privacy | `/privacy/` | |

## Project layout

```
scripts/
  build.mjs      builds the site into dist/
  dev.mjs        local preview server with rebuild on change
  check.mjs      checks links, assets and the CSP rules in dist/
  images.py      builds responsive photos and slides (optional, needs Pillow)
  contributions.mjs  updates the open source list from GitHub (optional)
  maps.mjs       draws the venue maps from OpenStreetMap data (optional)
  walker.py      colours the avatar sprite sheets (optional, needs Pillow)
netlify/         functions that run next to the site on Netlify
server/          the same for any other host, as one Node server
src/
  data/          site.mjs (settings) and content.mjs (everything the site says)
  i18n/          the languages: interface text (ui.mjs) and the French and
                 German content (content.fr.mjs, content.de.mjs)
  content/blog/  blog posts in Markdown (<id>.md, <id>.fr.md, <id>.de.md)
  views/         page templates: layout, home, the other pages, project covers
  lib/           html escaping, Markdown renderer, card-frame generator
  styles/        CSS, concatenated in the order listed in build.mjs
  client/        browser scripts, one ES module per feature
public/          copied to dist/ as is: photos, slides, fonts, resume files
media/           original photos, the input of scripts/images.py (not served)
```

## Editing the content

Almost everything is in two files:

- `src/data/site.mjs`: name, links, e-mail, resume files, the "Now" card,
  accent colours, visited countries.
- `src/data/content.mjs`: intro text, highlights, projects, talks,
  experience, education, skills, certifications, photos, testimonials.

When you change a text there, change it in the French and German files too
(next section). Anything you leave out of a translation shows in English.

### Languages

| What | English | French and German |
| --- | --- | --- |
| About me: intro, projects, talks, jobs... | `src/data/content.mjs` | `src/i18n/content.fr.mjs`, `content.de.mjs` |
| Buttons, headings, page texts, privacy page | `src/i18n/ui.mjs` (`en`) | same file (`fr`, `de`) |
| Blog posts | `src/content/blog/<id>.md` | `<id>.fr.md`, `<id>.de.md` |

- The translation files only hold the text that changes. Lists are matched by
  position (experience, education...) or by slug, file or short name
  (projects, talks, photos), so a new project needs an entry in all three
  files only for its description.
- A blog post without a `.fr.md` / `.de.md` shows the English text on the
  French and German pages, with a short "written in English" note.
- Talk titles, testimonials and the terminal stay in English on purpose.
- The resume button in the top bar offers the resume in the page's language.
- `src/i18n/index.mjs` lists the languages. To add one, add it to `LANGS`,
  add its block to `ui.mjs` and a `content.<code>.mjs`.

### Resume files

Replace the PDFs in `public/resume/`. The file names are set in `SITE.resume`.

### A new project

Add an entry to `projects` in `content.mjs`, and its description to
`content.fr.mjs` and `content.de.mjs`. The homepage shows the first
`HOME_PROJECTS` of them, `/projects/` shows all.

Covers show the real thing, no drawings. If the project has a UI, put a
screenshot in `media/projects/`, run `python3 scripts/images.py projects` and
use `cover: { image: "projects/<name>" }`. If it lives in a terminal, use
`cover: { output: { cmd, lines, result } }` with lines it really printed.
`live` adds a link to a live demo, `demo` one to a video.

### Open source contributions

`npm run contributions` asks GitHub for the pull requests opened in other
people's repositories and updates `src/data/contributions.json`, merged ones
first. Run it before a deploy when something was merged or closed.

### A new talk

1. Put the PDF at `public/talks/slides/<slug>.pdf`.
2. Run `python3 scripts/images.py slides`. It renders every slide as AVIF and
   WebP into `public/talks/slides/<slug>/`. Note how many slides it wrote.
3. Add the talk to `talks` in `content.mjs` and its abstract to
   `src/data/talk-abstracts.json`.
4. Optional banner: put a 16:9 picture in `media/banners/<slug>.png`, run
   `python3 scripts/images.py banners` and set `banner: "banners/<slug>"`. It
   becomes the cover on `/talks/` and in link previews.
5. Optional map: give the talk's `venue` a `map` with the position and the
   OpenStreetMap ids of the venue's buildings, then run `node scripts/maps.mjs`.
   It draws `src/data/maps/<name>.svg` from OpenStreetMap data. The site serves
   that file itself, so visitors never contact a map service.

### A new photo

Put the original in `media/moments/`, run `python3 scripts/images.py moments`,
then add it to `moments` in `content.mjs`. The script strips EXIF and GPS data.

### A new blog post

Add a Markdown file to `src/content/blog/`:

```markdown
---
title: "Post title"
pubDate: 2026-12-01
description: "One sentence for the list and for search engines."
---

Text of the post.
```

The built-in renderer supports headings, paragraphs, bold, italic, inline
code, links, images, fenced code blocks, lists, quotes and rules. Raw HTML is
escaped on purpose.

For an article published elsewhere, add `link` (the button under the post) and
`minutes` (the reading time shown there). The build only works out the reading
time itself for posts without a `link`.

For a banner above the text, put the picture in `media/banners/`, run
`python3 scripts/images.py banners`, and add `banner: "banners/<name>"` and
`bannerAlt` (what it shows, also in the translations) to the front matter.

For the French and German versions, add `<id>.fr.md` and `<id>.de.md` with
their own `title`, `description` and text; the date, link and categories come
from the English file.

### The terminal

Commands live in `src/client/terminal.js` in the `COMMANDS` object. The data
they print is generated by `scripts/build.mjs` (`termData`), so it follows
`content.mjs` automatically.

## Appearance

- **Light and dark**: the sun/moon button in the bottom-right corner, or
  `mode light` in the terminal. Dark is the default; the choice is remembered.
  Colours for both modes are tokens at the top of `src/styles/base.css`
  (`MODES` in `site.mjs` feeds the card frames).
- **Accent colour**: every visit opens on a random colour and moves to the
  next one every 45 seconds (`theme.cycleSeconds` in `site.mjs`; `0` stops
  it). Picking a colour in the Theme card, or `theme blue` in the terminal,
  pins it. The rainbow swatch, or `theme auto`, starts the rotation again.

## Walking avatar

A small character walks along the bottom of the window. Now and then it shows
a trick: `wave`, `jump`, `backflip`, `frontflip`, `breakdance`, `handstand`,
`skate`, `kick`, `dance`, `moonwalk`, `code` or `sit`. Click it for a random
one, or type `avatar backflip` in the terminal. The walk button in the
bottom-right corner hides it.

It uses two sprite sheets per accent colour: `public/avatar-walk-<theme>.webp`
for the everyday moves and `public/avatar-tricks-<theme>.webp` for the tricks.
The seated avatar on the homepage is `public/avatar-spin-<theme>.webp`. All
share the same head and are coloured by `python3 scripts/walker.py` from the
`*-tones.png` files in `media/avatar/`: indexed images with five tones each. To
change the character, edit those files and run the script again. Frame layout:
`SITE.companion` in `site.mjs`. Timing of the tricks: `src/client/companion.js`.

The walking poses started from `media/avatar/walk-atlas.webp`, the render that
comes with the astro-bento-portfolio template.

## Deploying

The site is the `dist/` folder. Any static host works.

- **Container**: `docker build -t portfolio .`; see the comments in the
  `Dockerfile`. Put a TLS proxy in front and set
  `TRUST_PROXY=1`.
- **Netlify**: build command `npm run build`, publish directory `dist`,
  functions directory `netlify/functions`. The contact form uses Netlify Forms
  (`public/__forms.html` registers it); turn on form detection in the Netlify
  dashboard.
- **Cloudflare Pages**: build command `node scripts/build.mjs`, output `dist`.
  `dist/_headers` is read automatically. Point `contactFormAction` in
  `site.mjs` at your own form endpoint on the same origin.
- **GitHub Pages**: for a project page served from a sub-path, build with
  `BASE_PATH=/<repo> node scripts/build.mjs`. GitHub Pages cannot set response
  headers, so only the `<meta>` Content-Security-Policy applies there, and the
  contact form needs an endpoint of its own.

## Security

See [SECURITY.md](SECURITY.md). In short: no dependencies, no third-party
requests, a strict Content-Security-Policy with no inline scripts or styles,
escaping by default, and a check script that keeps it that way.

## Accessibility and motion

All motion is switched off for visitors who ask their system to reduce
motion: the opening animation, scroll effects, marquees and the wandering
avatar. The site also works without JavaScript; the terminal, lightbox and
scroll scenes fall back to plain content.

## Licence and credits

Code: [MIT](LICENSE). Photos, slides, resume files, the avatar and the text
are not covered by that licence; replace them if you fork the project.

The card frames, the bento layout and the walking-avatar source render are
adapted from the astro-bento-portfolio template by Gianmarco Cavallo (MIT). See
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

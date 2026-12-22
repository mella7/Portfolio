# Third-party notices

## astro-bento-portfolio (MIT)

The notched card and button frames (the outline in `src/lib/nine-slice.mjs`
and the border-image / mask technique in `src/styles/cards.css`) and the
bento layout of the homepage are adapted from the astro-bento-portfolio
template. The 3D avatar is based on that template's lotus model, customised
and re-rendered. `media/avatar/walk-atlas.webp`, which the walking-avatar
sprite sheets are drawn from, is the template's own render. The globe on the
travel page (`src/client/globe.js`) is a rewrite of the template's globe and
keeps its look: the colours, compass, waves and pixel font.

    Copyright (c) 2024 Gianmarco Cavallo and others
    
    Permission is hereby granted, free of charge, to any person obtaining
    a copy of this software and associated documentation files (the
    "Software"), to deal in the Software without restriction, including
    without limitation the rights to use, copy, modify, merge, publish,
    distribute, sublicense, and/or sell copies of the Software, and to
    permit persons to whom the Software is furnished to do so, subject to
    the following conditions:
    
    The above copyright notice and this permission notice shall be
    included in all copies or substantial portions of the Software.
    
    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
    EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
    MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
    NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
    LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
    OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
    WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## OpenStreetMap (ODbL)

The venue maps on the talk pages (`src/data/maps/`) are drawn from
OpenStreetMap data, (c) OpenStreetMap contributors, available under the Open
Database License: https://www.openstreetmap.org/copyright. The credit under
each map has to stay.

## Fonts

Cabinet Grotesk and Satoshi (`public/fonts/`) are published by Indian Type
Foundry through Fontshare under their own font licence, which is separate
from the MIT licence above. Check its terms before redistributing the font
files in a fork.

## Certification badges and logos

The badges in `public/certs/` are trademarks of their issuers (CNCF, Red Hat,
AWS, Cisco, INE) and are shown to indicate certifications held.

## Country outlines

`src/data/world.json` (the globe on the travel page) is the low-resolution
country boundary file that shipped with the template. Its original source is
not recorded there; confirm it before relying on a specific licence.

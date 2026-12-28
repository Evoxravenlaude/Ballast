# Ballast brand

**Idea.** An ordinary cloud weighs about 500 tonnes and still floats, because something pushes back. Ballast works the same way: it carries HYPE, and a counterweight on Hyperliquid pushes back.

**Story.** One drop, one day. Morning at sea, up into a cloud, a busy noon, a heavy afternoon, a storm, rain, and the sun going down. In the app every round is one day too, and people are let in or paid out at sunset.

| What you see | What it means | The trade word |
|---|---|---|
| Your drop | The USDC you put in | deposit |
| The cloud, or the pot | Everyone's money together | vault |
| Swifts | Traders | takers |
| The gap | Buys a little under, sells a little over | spread |
| The counterweight | A bet that earns when HYPE falls | hedge, short |
| Sunset | Everyone waiting is served at one price | settlement |
| The storm | Moves too fast to balance, and coins that can't be balanced | |
| Rain | Money coming back to you | withdrawal |

**Words.** Write for someone who has never bought crypto. Short sentences, plain verbs. If an odd word is needed, give it a dotted line so it explains itself when touched, and add it to `scripts/words.json`. Risks are never softened. No promises of returns. Practice and example numbers are always labelled. No long dashes, no emojis.

**The mark.** A painted coral sun on one ink stroke: `site/img/mark.svg`, `icon-180.png`, `icon-512.png`. The sun is also the theme button.

**Art, kept small.** One painted sun (and a moon at night), and twelve brush-and-ink drawings with a single coral touch each. The same dry stroke underlines links. Nothing else. No characters with faces. `art/brush.py` draws them all; `art/share.py` makes the icons and the share picture.

**Clouds.** Realistic, sculpted, lit by the sun of the hour. Type sits straight on the sky with no panels. Only the thing you act on gets a panel, with slightly uneven corners.

**Five looks.** The sun in the header changes them, and the choice is remembered.

| Look | Feel |
|---|---|
| Follow the day | Blue morning at the top, sunset at the bottom. The default |
| Daylight | Blue all the way |
| Sunset | Lilac, rose and gold |
| Night | Deep blue, stars, a moon |
| Paper | Ink on white, with one coral sun |

**Colours.** Ink `#1b2150`, morning sky `#4aa6ee`, sunset `#7c97de` to `#f2b9bb` to `#ffb873`, night `#0e1440` to `#47528f`, storm `#1c2249`. Coral `#ff7a5c` for the one thing to notice (never for text), green `#0e6a55` for HYPE in the pot, blue `#2c7fd0` for the counterweight. Every colour is a variable at the top of `site/css/site.css`, one set per look. The live sky has its own set at the top of `site/js/sky.js`.

**Type.** Caprasimo for headings, names and big numbers. Figtree for everything else. Both are open licensed and sit in `site/fonts/`.

**Movement.** "Calm the motion", under the sun button and in the menu, turns movement off. So does the reduced-motion setting on a phone or computer.

**Making more clouds.** `art/bake.c` sculpts them and `art/bake.py` writes them into `site/img/`. Each `name.webp` holds four grey pictures (light from the left, from the right, from above, and cover), which `site/js/sky.js` lights live. Each `name-lit.webp` is the same cloud already lit, for pages and devices without 3D graphics.

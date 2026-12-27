# Ballast brand

**Idea.** An ordinary cloud weighs about 500 tonnes and still floats, because something pushes back. Ballast works the same way: it carries HYPE, and a matching short on Hyperliquid pushes back.

**Story.** The life of one drop, told to the visitor as "you". Sea, rise, join a cloud, trade, feel the weight, storm, rain, sea again.

| What you see | What it means |
|---|---|
| Your drop | The USDC you put in |
| The cloud | The vault |
| Swifts carrying coins | Traders |
| The cloud sinking | HYPE falling with no hedge |
| Air pushing back | The short on Hyperliquid |
| The storm | Moves too fast to hedge, and tokens that cannot be hedged |
| Rain | Withdrawals, at one price for everyone in the round |

**Look.** Realistic, sculpted clouds lit by a moving sun. Type sits straight on the sky with no panels. Inner pages stand on a white cloud top. No characters with faces.

**Colours.** Ink `#1b2150`, noon sky `#3d9deb` to `#c9e9fb`, dusk `#ffcdb8`, storm `#1c2249`, coral `#ff7a5c` for the one thing to notice, mint `#6fe0c4` for HYPE, blue `#2c7fd0` for the short, green `#137a63` for what is held.

**Type.** Caprasimo for headings, names and big numbers. Figtree for everything else. Both are open licensed and sit in `site/fonts/`.

**Parts.** The header is a masthead with the name in the middle and no box. The footer is the sea, with the name standing in the sky and in the water. The main button is solid ink, and a real cloud swells up behind it. Risks are real cloud types from the International Cloud Atlas.

**Rules.** Risks are never softened. No promises of returns. Example and demo numbers are always labelled. No long dashes, no emojis. "Calm the motion" in the footer turns movement off, and so does the reduced-motion setting on a phone or computer.

**Making more clouds.** `art/bake.c` sculpts them and `art/bake.py` writes them into `site/img/`. Each `name.webp` holds four grey pictures (light from the left, from the right, from above, and cover), which `site/js/sky.js` lights live. Each `name-lit.webp` is the same cloud already lit, for pages and devices without 3D graphics.

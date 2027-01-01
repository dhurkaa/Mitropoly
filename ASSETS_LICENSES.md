# Assets and their licences

Everything in MakPub that is not program code: where it comes from, and what allows us to use it, also in
something that is sold.

The open-source software the game is made with is listed separately, in `THIRD_PARTY_LICENSES`.

## Fonts

All three are under the [SIL Open Font License 1.1](https://openfontlicense.org/), which allows commercial use.
The full text comes with each font. The files are the unchanged web fonts from the
[Fontsource](https://fontsource.org/) packages.

| Files | Font | Credit | Licence |
|---|---|---|---|
| `fonts/fredoka-latin-500-normal.woff2`, `fonts/fredoka-latin-600-normal.woff2`, `fonts/fredoka-latin-700-normal.woff2`, `fonts/fredoka-latin-ext-500-normal.woff2`, `fonts/fredoka-latin-ext-600-normal.woff2`, `fonts/fredoka-latin-ext-700-normal.woff2` | Fredoka | Copyright 2016 The Fredoka Project Authors (https://github.com/hafontia/Fredoka-One) | `fonts/OFL-Fredoka.txt` |
| `fonts/gochi-hand-latin-400-normal.woff2` | Gochi Hand | Copyright (c) 2011, Juan Pablo del Peral (juandelperal@htfonts.com) | `fonts/OFL-GochiHand.txt` |
| `fonts/inter-latin-400-normal.woff2`, `fonts/inter-latin-500-normal.woff2`, `fonts/inter-latin-600-normal.woff2`, `fonts/inter-latin-700-normal.woff2`, `fonts/inter-latin-ext-400-normal.woff2`, `fonts/inter-latin-ext-500-normal.woff2`, `fonts/inter-latin-ext-600-normal.woff2`, `fonts/inter-latin-ext-700-normal.woff2` | Inter | Copyright 2020 The Inter Project Authors (https://github.com/rsms/inter) | `fonts/OFL-Inter.txt` |

## Pictures

| Files | What | Source | Licence |
|---|---|---|---|
| `icons/favicon-64.png`, `icons/icon-192.png`, `icons/icon-512.png`, `icons/maskable-512.png`, `icons/apple-touch-icon.png` | The gold Maka coin with "MP" on it | Drawn by the game's own code (`js/brand.js`) | Our own |

## Made by the game itself

There are no files for these. The game's own code draws, builds or plays them, so there is nobody else to credit.

| What | Made in |
|---|---|
| The logo, the neon signs, the coin | `js/brand.js` |
| The Mitro Tycoon board, its pictures, cards, banknotes, tokens, houses and villas | `js/boardArt.js`, `js/boardLayout.js`, `js/pieces.js`, `js/tycoonTable.js`, `js/propertyFan.js` |
| Playing cards, chips, Okey tiles, the cards and cups of Gënjeshtari, role cards, folders | `js/pokerTable.js`, `js/okeyTable.js`, `js/liarCards.js`, `js/liarsTable.js`, `js/backRoomTables.js` |
| Posters, wallpapers, floors, carpets, felt, wood, labels on bottles and packs (every brand on them is invented) | `js/posters.js`, `js/textures.js`, `js/paint.js`, `js/room.js`, `js/venue.js` |
| Characters, clothes, uniforms, and how they move (no motion capture) | `js/avatar.js`, `js/avatarPoses.js`, `js/dealer.js`, `js/raid.js` |
| Furniture, the building, the sky and the town outside | `js/room.js`, `js/venue.js`, `js/geo.js`, `js/sky.js` |
| Every sound, the music in the menu, the piano, the jukebox and the entrance tunes | `js/sfx.js`, `js/menuMusic.js`, `js/ambience.js`; notes written for the game |

## From the player's own device

| What | Whose |
|---|---|
| Emoji | The device's own emoji font. The game doesn't contain or send any |
| The announcer's voice | The speech of the browser or the system. The game contains no recordings |
| Pictures and voice lines players add | Theirs. They are shown or played in their lobby and aren't part of the game (see the Terms of Use) |

## Data

| What | Credit | Licence |
|---|---|---|
| The weather at the windows | [Weather data by Open-Meteo.com](https://open-meteo.com/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We turn it into clear, cloudy, fog, rain, snow or storm. Their free service is for non-commercial use; a server that earns money needs one of their plans (`OPEN_METEO_KEY`) |

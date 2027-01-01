// A small picture for every page, beside its name in the menus. Eleven pixels wide and eleven high, a character for every
// pixel (`components/Pixels.tsx`), and mostly bone, so that it still shows when the blood stands behind it.

import { HEART, RPC_GLYPH } from "./art.ts";
import { BLOOD, OURS } from "./pages.ts";

export const GLYPHS: Record<string, string> = {
  "/": `
.......9...
.......98..
9999999988.
8888888887.
.......87..
...d...7...
..dd.......
.dddddddddd
.cccccccccc
..cc.......
...b.......`,
  "/screener": `
.........d.
.....d..ddd
.....d..ddc
.9..ddd.ddc
.9..ddc.ddc
999.ddc.ccc
998.ddc..c.
998.ccc..c.
998..c.....
888..c.....
.8.........`,
  "/pools": `
.....9.....
....999....
....a98....
....888....
...........
d.........d
d.99...99.d
d999999999d
d888888888d
dc7777777cd
.ccccccccc.`,
  "/launchpad": `
.....d.....
....ddd....
....ddc....
...ddddc...
...d989c...
...d888c...
...ddddc...
..8ddddc7..
.88dcccb77.
.8..a9a..7.
.....9.....`,
  "/hackathon": `
..ddddddd..
dddddddcccc
d.ddddddc.c
d.ddddddc.c
dddddddcccc
...ddddc...
....ddc....
.....d.....
....ddc....
...99998...
..9999988..`,
  "/explorer": `
..dddd.....
.d....d....
d..9...d...
d..98..d...
d.9988.d...
d.a888.d...
.d.77.dd...
..dddd.cc..
.......ccc.
........ccb
.........b.`,
  "/rpc": RPC_GLYPH,
  "/docs": `
...........
.dddd.dddd.
ddddd8ddddd
d999d8d999d
ddddd8ddddd
d99dd8d99dd
ddddd8ddddd
d999d8d999d
ccccc8ccccc
77777777777
.....7.....`,
  "/physics": `
....ddd....
...d...d...
...d...d...
.ccdcccdcc.
c..d999d..c
c..d989d..c
c..d888d..c
.ccdcccdcc.
...d...d...
...d...d...
....ddd....`,
  "/shreds": `
dddd.......
dddd.99....
dddc.98....
ddcc...dd..
.......dc..
.99.dd.....
.98.dc...99
.........98
...dd.9....
...dc.....d
........9..`,
  "/race": `
.....d.....
.....dd....
..99.ddd...
.999.dddd..
9998.dddc..
9988.ddcc..
.....c.....
ccccccccccc
.bbbbbbbbb.
..7777777..
a..a..a..a.`,
  "/alpenglow": `
........aa.
....9...aa.
...999.....
...9998....
..99988.d..
.d99888ddd.
.dd988ddddc
ddddddddccc
dddddcccccc
ccccccbbbbb
...........`,
  "/pulse": `${HEART}
...........`,
  "/verify": `
...........
.........d.
........dd.
.......ddd.
d.....ddd8.
dd...ddd8..
ddd.ddd8...
.ddddd8....
..ddd8.....
...d8......
...........`,
  "/nodes": `
dd.......dd
dd.......dd
..7.....7..
...7.9.7...
....999....
....a98....
....888....
...7.7.7...
..7.....7..
dd.......dd
dd.......dd`,
  "/bank": `
.....c.....
....c.c....
..ddddddd..
..d.....d..
..d99999d..
..d99d99d..
..d9ddd8d..
..d88d88d..
..d88888d..
..ddddddd..
.....8.....`,
  "/clients": `
ddd.ddd.ddd
d.d.d.d.d.d
d.d.d9d.d.d
d.d.d9d.d.d
d9d.d9d.d.d
d9d.d9d.d9d
d9d.d9d.d9d
d8d.d8d.d8d
d8d.d8d.d8d
.d...d...d.
...........`,
  "/reach": `
.7.......7.
7..9...9..7
7.9..d..9.7
7.9.ddd.9.7
7.9..d..9.7
7..9.c.9..7
.7..ccc..7.
....c.c....
...cc.cc...
...c...c...
..cc...cc..`,
  "/record": `
..ddddddd..
..d777d7d..
..ddddddd..
..d7777dd..
..ddddddd..
..d77dddd..
..dddd999..
..ddd99a99.
..ddd99999.
..cccc888..
.....8..8..`,
  "/verify-rpc": `
.ddddddddd.
.d9999999d.
.d99999d9d.
.d9999d99d.
.d9d9d998d.
.d99d9988d.
.d9999888d.
..d99888d..
...d988d...
....d8d....
.....d.....`,
  "/zk": `
...........
...ddddd...
..d.....d..
.d..999..d.
d..99899..d
d..98189..d
.d..888..d.
..d.....d..
...ddddd...
...........
...........`,
  "/trace": `
....ddddddd
...........
9...ddddd..
99.........
999.9999999
99.........
9...ddddddd
...........
....dddd...
...........
....dddddd.`,
  "/studio": `
...ddddd...
....d.d....
....d.d....
....d.d....
...d...d...
..d..9..d..
.d9999999d.
.d99a9998d.
d999999888d
d888888887d
.ddddddddd.`,
  "/replay": `
....ddd..9.
..dd...d99.
.d.....999.
.d.........
d..........
d.........d
d.........d
.d.......d.
.d.......d.
..dd...dd..
....ddd....`,
  "/roadmap": `
....d......
....d9999..
....d99998.
....d9998..
....d......
....d......
....c......
...dddd....
..ddddddd..
.ddddddddd.
ccccccccccc`,
  "/source": `
...........
......9....
..d...9.d..
.dd...9.dd.
dd...9...dd
.dd..9..dd.
..d.9...d..
....9......
....9......
...........
...........`,
  "/api/live": `
...........
...dd.dd...
..d.....d..
..d.....d..
..d..9..d..
dd..999..dd
..d..9..d..
..d.....d..
..d.....d..
...dd.dd...
...........`,
  [OURS]: `
.d.......d.
.dd.....dd.
.ddddddddd.
.ddddddddd.
.dd8ddd8dd.
.ddddddddd.
..ddddddd..
....ddd..d.
...ddddd.d.
...ddddddd.
...d.d.d...`,
  [BLOOD]: `
.....9.....
.....9.....
....999....
....999....
...99998...
...a9998...
..9a99988..
..9a99888..
..9998888..
...88888...
....777....`,
};

/** What is no page: the wallet tracker, the wallet, and the menu that opens and closes. */
export const TRACKER = `
.d.......d.
d..d...d..d
d.d..9..d.d
d.d.999.d.d
d.d..9..d.d
d..d...d..d
.d.......d.`;
export const PURSE = `
ddddddddd..
ddddddddddd
ddddddddddd
ddddddd666d
ddddddd6d6d
ddddddd666d
ddddddddddd
ddddddddddd
.ccccccccc.`;
export const BARS = `
ddddddddddd
ddddddddddd
...........
...........
ddddddddddd
ddddddddddd
...........
...........
99999999999
98989899898
.8....8..8.`;
/** What somebody enters for the hackathon: something that rings, and something else. */
export const BELL = `
.....d.....
....ddd....
...ddddc...
..dddddcc..
..dddddcc..
..dddddcc..
.ddddddccc.
ddddddddccc
...........
....998....
.....8.....`;
export const STAR = `
.....9.....
.....9.....
....d9d....
....ddd....
ddddddddddd
.ddddddddc.
..dddddcc..
..dddddcc..
.dddd.cccc.
.dd.....cc.
d.........c`;
/** Three levers, for the filters. */
export const LEVERS = `
...88......
ddd88dddddd
...77......
...........
.......88..
ddddddd88dd
.......77..
...........
..88.......
dd88ddddddd
..77.......`;

export const CROSS = `
dd.......dd
ddd.....ddd
.ddd...ddd.
..ddd.ddd..
...ddddd...
....ddd....
...ddddd...
..ddd.ddd..
.ddd...ddd.
ddd.....ddd
dd.......dd`;
export const DOWN = `
dd...dd
ddd.ddd
.ddddd.
..ddd..
...d...`;

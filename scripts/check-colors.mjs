#!/usr/bin/env node
// Fails on raw colour values in frontend code: components use design tokens only (ADR-003,
// "Frontend"). The tokens themselves live in TOKENS, the one file allowed to hold colour values.
// Usage: node scripts/check-colors.mjs [repo root]; scripts/check-colors.test.ts proves it fires.
// Known gaps: it checks line by line, so a value split over lines is missed; CSS system colours
// (Canvas, ButtonText, ...) and JSX expression attributes such as fill={"red"} are not flagged.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(process.argv[2] ?? join(import.meta.dirname, ".."));
const SCANNED = ["apps/web/src", "apps/admin/src", "packages/ui/src"];
const TOKENS = "packages/ui/src/styles/globals.css";
const EXTENSIONS = /\.(?:[cm]?[jt]sx?|css)$/;

const PALETTE =
  "red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|" +
  "pink|rose|slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|black|white";
const COLOR_UTILITIES =
  "bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|decoration|" +
  "divide|placeholder|caret|accent|shadow|inset-shadow|inset-ring|drop-shadow|text-shadow";

const RULES = [
  { name: "hex colour", pattern: /(?<![\w&/])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi },
  {
    name: "colour function",
    pattern:
      /\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color-mix)\(|\bcolor\(\s*(?:srgb|display-p3)/gi,
  },
  {
    name: "Tailwind palette colour",
    pattern: new RegExp(`(?<![\\w-])(?:${COLOR_UTILITIES})-(?:${PALETTE})(?:-\\d{2,3})?\\b`, "g"),
  },
];

// CSS named colours, checked only in values of colour-bearing properties (CSS declarations and JS
// object keys such as style={{ color: "red" }}). Keywords like transparent or currentColor pass.
const NAMED = new Set(
  (
    "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue " +
    "blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk " +
    "crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki " +
    "darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen " +
    "darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue " +
    "dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite " +
    "gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki " +
    "lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan " +
    "lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen " +
    "lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen " +
    "magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen " +
    "mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream " +
    "mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid " +
    "palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum " +
    "powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
    "seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen " +
    "steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
  ).split(" "),
);
const COLOR_PROPERTY = "color|background|border|outline|fill|stroke|shadow|caret|accent|decoration";
const CSS_DECLARATION = new RegExp(
  `(?:^|[;{\\s])([a-z-]*(?:${COLOR_PROPERTY})[a-z-]*)\\s*:\\s*([^;{}]+)`,
  "gi",
);
// CSS-in-JS keys that take a colour, matched by shape (style={{ borderTop: "1px solid red" }});
// keys such as colorLabel pass.
const JS_COLOR_KEYS =
  "\\w*Color|color|background|backgroundImage|outline|fill|stroke|boxShadow|textShadow|" +
  "border(?:Top|Right|Bottom|Left|Block|Inline)?(?:Start|End)?|textDecoration|columnRule";
const JS_PROPERTY = new RegExp(
  `(?<![\\w$-])["']?(?:${JS_COLOR_KEYS})["']?\\s*:\\s*(["'\`])([^"'\`]*)\\1`,
  "g",
);
// JSX and SVG attributes that take a colour: <svg fill="red">.
const JSX_ATTRIBUTE =
  /(?<![\w-])(?:fill|stroke|color|stopColor|floodColor|lightingColor)=(["'])([^"']*)\1/g;
const WORD = /(?<![\w#./-])[a-z]+(?![\w./(-])/gi;

function namedColours(line, isCss) {
  const values = isCss
    ? [...line.matchAll(CSS_DECLARATION)].map((match) => match[2])
    : [...line.matchAll(JS_PROPERTY), ...line.matchAll(JSX_ATTRIBUTE)].map((match) => match[2]);
  return values.flatMap((value) =>
    [...value.matchAll(WORD)].map(([word]) => word).filter((word) => NAMED.has(word.toLowerCase())),
  );
}

// Blanks /* ... */ comments in CSS but keeps their newlines, so reported line numbers stay right.
function stripCssComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
}

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next") continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (EXTENSIONS.test(entry)) yield path;
  }
}

const errors = [];
for (const dir of SCANNED) {
  const abs = join(root, dir);
  if (!existsSync(abs)) continue;
  for (const file of walk(abs)) {
    const rel = relative(root, file).split("\\").join("/");
    if (rel === TOKENS) continue;
    const isCss = file.endsWith(".css");
    const source = readFileSync(file, "utf8");
    (isCss ? stripCssComments(source) : source).split("\n").forEach((line, i) => {
      for (const { name, pattern } of RULES) {
        for (const match of line.matchAll(pattern)) {
          errors.push(`${rel}:${i + 1}: ${name} "${match[0]}"`);
        }
      }
      for (const word of namedColours(line, isCss)) {
        errors.push(`${rel}:${i + 1}: named colour "${word}"`);
      }
    });
  }
}

if (errors.length > 0) {
  console.error(`Raw colour values found; use a design token from ${TOKENS} instead:`);
  for (const error of errors) console.error(`  ${error}`);
  process.exit(1);
}
console.log("check:colors: no raw colour values");

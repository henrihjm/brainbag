# brainbag brand kit

One source of truth for brainbag's identity: tokens, logo, terminal banner, and
a slide template. Every surface imports the same files — retheme the kit, and
every surface follows.

```
brand/
├── tokens.css            CSS custom properties, light + dark in one file
├── tokens.json            same values + terminal block, for the CLI and tooling
├── banner.txt             terminal banner (pyfiglet "small" + tagline)
├── logo/
│   ├── mark.svg           the mark — blue tile, white "b-as-bag" glyph + white/navy variants
│   ├── wordmark.svg       "brainbag" lowercase, Geist Sans SemiBold
│   ├── lockup.svg         mark + wordmark
│   └── icon-source.png    1024px source; all consumer icons are generated from this
├── slide-template/
│   └── index.html         self-contained 16:9 deck template (zero dependencies)
└── README.md              this guide
```

## Wiring a surface

Every web surface imports the same `tokens.css`. The import line is relative —
adjust the number of `../` to your file's depth, nothing else.

| Surface | File | Import line |
| --- | --- | --- |
| Dashboard (`apps/web`) | `apps/web/app/globals.css` | `@import "../../../brand/tokens.css";` |
| Hosted service | `server/src/app/globals.css` | `@import "../../../brand/tokens.css";` |
| Desktop app (Vite) | `src/main.tsx` | `import '../brand/tokens.css'` |

Any other Next.js app in the repo copies the dashboard's two lines. If a
bundler refuses files outside its app directory, the fallback is a one-file
sync script in `scripts/` that copies tokens into each app at dev time.

The future CLI reads `brand/tokens.json` (its `terminal` block maps truecolor +
256-color escapes) and `brand/banner.txt`. brainbag.dev, when it exists,
consumes this kit as-is — nothing here is repo-specific.

## Token discipline

- **Prefix.** Every token is `--bb-*` — deliberately distinct from framework
  tokens and greppable repo-wide.
- **Blue is interactive-or-brand and nothing else.** Body text is always ink
  (`--bb-ink`, `--bb-ink-muted`, `--bb-ink-faint`). `--bb-blue-600` is the
  anchor: primary interactive elements and brand accents; `--bb-blue-500` is
  hover, `--bb-blue-700` is active/pressed.
- **The warm accent is sparse.** `--bb-amber-500` appears at most once per
  view — tag emphasis, "learning occurred" moments. Never interactive, never
  body text.
- **Charts** may use the blue ramp plus amber plus the semantic three
  (`--bb-ok`, `--bb-warn`, `--bb-bad`). Nothing else.
- **Dark mode ships by inversion** in `tokens.css` via `prefers-color-scheme`.
  It is never a second brand — don't add separate dark values in app code.
- **Navy is legacy-context only.** `--bb-navy-900` is the icon tile fill and
  dark-context surfaces — not a page background.
- **Name always lowercase:** "brainbag" never capitalizes, in UI, READMEs, or
  slides.

## Type

Two families, loaded per surface: **Geist Sans** for interface and prose,
**Geist Mono** for terminal-adjacent output, data tables, code, and the
banner's caption line.

Seven step tokens — use them as `font` shorthands:

```css
font: var(--bb-text-h1);      /* 600 32/38 — page headers        */
font: var(--bb-text-body);    /* 400 14/20 — default UI text     */
font: var(--bb-text-label);   /* 500 12/16 mono — eyebrows       */
font: var(--bb-text-data);    /* 400 13/20 mono — data and code  */
```

The label step pairs with two companion tokens the font shorthand cannot
carry: `letter-spacing: var(--bb-tracking-label)` (0.08em) and
`text-transform: var(--bb-transform-label)` (uppercase). The data step pairs
with `font-variant-numeric: var(--bb-numeric-data)` (tabular figures).

No surface may override the families with Arial or system-ui — that is the
exact bug this kit exists to retire.

## Mark and wordmark

- `logo/mark.svg` renders the primary mark (blue tile, white glyph) anywhere an
  SVG can. The **white** (blue glyph) and **navy** (white glyph) variants ship
  as `<symbol>`s in the same file:

  ```html
  <svg viewBox="0 0 512 512"><use href="/brand/logo/mark.svg#bb-mark-white"/></svg>
  ```

- `logo/wordmark.svg` and `logo/lockup.svg` carry the font **by reference**
  with a system fallback: surfaces that load Geist render true; GitHub README
  contexts render the fallback — acceptable. A path-outlined version is only
  worth cutting if README rendering proves unfaithful.
- All app icons — the `src-tauri/icons/` set, web favicons, and the root
  `app-icon.png` — are generated from `logo/icon-source.png`. Never export
  icons by hand from a design tool.
- Clearspace: keep at least 25% of the tile width free on all sides. Minimum
  size: 16px (the glyph stays legible — that is the acceptance bar). Never
  restyle, recolor, or re-letter the glyph.

## Terminal banner

`banner.txt` is the source of truth. `install.sh` is fetched standalone
(`curl | bash`) and **cannot read this directory** — it inlines the banner and
the color constants, with a header comment pointing here. Anything that can
read the repo (the CLI) loads `tokens.json` instead.

Color rules (also encoded in `tokens.json → terminal.rules`):

- No escape codes when output is piped or `NO_COLOR` is set.
- Blue for the banner and primary step markers; green/red only for
  success/failure verdicts; everything else stays the terminal default.
- Truecolor (`38;2;…`) with a 256-color fallback.

## Slide template

`slide-template/index.html` is self-contained — no build step, no
dependencies. Open it in a browser:

- **Navigate:** arrow keys, PageUp/PageDown, Home/End, space, or click.
- **Present:** it scales to any window.
- **Export:** print to PDF — one slide per page at exactly 1280×720.
- **Start a deck:** copy the file, keep the relative `../tokens.css` and
  `../logo/` links intact so the kit keeps driving the styling.

Three layouts are shipped as an example deck: `title` (lockup, tagline,
date), `statement` (one display-size sentence), and `content` (heading, body
column, right rail for mono-set data). The deck consumes tokens and the
lockup — it adds no new brand elements.

## Token parity

`tokens.css` and `tokens.json` carry identical values. When you change a
value, change both — spot-check a few (e.g. `--bb-blue-600` ↔
`color.light["blue-600"]`) after any edit. The JSON keys use the same
kebab-case suffixes as the CSS custom properties to make this mechanical.

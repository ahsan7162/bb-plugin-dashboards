# Themes and colours

A dashboard's look comes from three layers. By default it follows bb's own theme, in light and dark mode. The agent can give a dashboard its own theme when it saves it, such as "make it dark green", which becomes a new version. And whoever is looking at the dashboard can pick an accent, chart colours and a light or dark look with the Colours button in its header, which is kept in that browser only and costs no model call. Each layer sits on top of the one before. This page explains the three layers and how they combine.

<!-- SCREENSHOT colours-dark.png (the picture is ready at screenshots/colours-dark.png): a dashboard in bb's side panel, dark mode, with the Colours popover open from its header: the Teal accent picked and "Chart colours" on "From the accent", the charts behind it drawn from the teal accent. Rules for a replacement: about 1,580 px wide (at least 1,200), PNG under 2 MiB, stock bb theme, invented data only, no thread list or project name. To show it, add this line here: ![The Colours popover in dark mode with the Teal accent and chart colours from the accent](screenshots/colours-dark.png) and, if you want it, this caption on its own line: *The Colours popover in dark mode: Teal accent, chart colours from the accent.* -->

<!-- SCREENSHOT colours-light.png (the picture is ready at screenshots/colours-light.png): the same dashboard and popover as colours-dark.png in light mode, Teal accent and "From the accent" chart colours. Same rules. To show it, add this line here: ![The Colours popover in light mode with the Teal accent and chart colours from the accent](screenshots/colours-light.png) and, if you want it, this caption on its own line: *The same choices in light mode.* -->

## Under every layer: the plugin's skin

Every dashboard starts from a few token values of the plugin's own (`SKIN` in `shared.ts`), under bb's mapping, a preset, the theme and the viewer's colours, so any of them can change these: `barInk` and `areaDot` are 0, so bars and area fills have no dots (donut, treemap and segment slices keep the library's texture, which tells neighbouring colours apart for colour-blind viewers); `areaWash` is 0.22 in light mode and 0.32 in dark, a clear gradient under an area line; `shadow` sets cards off the page. Its CSS (`ui/components/styles.css`) makes a section's title a heading with a short tick in the first two chart colours, in place of the library's grey band, and lights each card from the top; a card look replaces that light.

## Layer 1: bb's theme (the default)

Without a theme of its own, a dashboard takes bb's colours. The plugin points OpenUI's dashboard tokens at bb's CSS variables, so the dashboard follows bb when it switches between light and dark mode.

| Dashboard token | bb variable |
| --- | --- |
| `page` | `--background` |
| `surface` | `--card` |
| `surfaceSubtle` | `--muted` |
| `border`, `grid` | `--border` |
| `borderStrong` | `--input` |
| `ink` | `--foreground` |
| `inkSecondary` | `--muted-foreground` |
| `inkMuted` | `--subtle-foreground` |
| `accent` | `--primary` |
| `accentInk` | `--primary-foreground` |
| `good` | `--success` |
| `bad` | `--destructive-text` |
| `warning` | `--warning-text` |
| `radius` | `--radius` |

bb has no chart palette of its own, so the plugin builds the first chart colours from bb's theme colours. Which ones depends on whether bb's main colour (`--primary`) is a colour or a grey:

| Chart colour | bb's main colour is a colour | bb's main colour is grey (bb's stock theme) |
| --- | --- | --- |
| `series1` | `--primary` | `--timeline-accent` (bb's blue accent) |
| `series2` | `--timeline-accent` | `--pr-merged` |
| `series3` | `--pr-merged` | `--attention` |
| `series4` | `--attention` | the library's own |
| `series5` to `series8` | the library's own | the library's own |

- "Grey" means the main colour, as the browser resolves it, has an OKLCH chroma below 0.04 (`NEUTRAL_CHROMA` in `ui/colours.tsx`). bb's stock main colour has a chroma of 0, so its charts start from the blue accent instead of a grey line.
- If the main colour cannot be resolved, the first column applies. If the theme has no `--timeline-accent`, the first chart colour is the library's own.
- The panel checks again whenever bb switches mode or palette. Only the colours change; the dashboard is not redrawn from scratch.
- The `accent` token (focus rings, selections) is bb's main colour in both cases.

The sequential and diverging ramps keep the library's own colours. The font is bb's own sans-serif font. The mapping is `BB_THEME` in `ui/panel.tsx` and `bbSeries` in `ui/colours.tsx`. A dashboard's own theme and the viewer's Colours choices both sit on top of it and win.

## Layer 2: the dashboard's own theme

The agent can save a theme with the dashboard (`dashboard_save`'s `theme`):

```text
{light: {accent: "#1f6f43", series1: "#2a9d8f", radius: "6px"}, dark: {accent: "#5fd39a"}, font: "serif"}
```

- Every part is optional. `light` applies to both modes when `dark` is left out.
- Keys must be OpenUI dashboard token names. There are 88: colours, chart palettes, sequential and diverging ramps, status colours, radii, spacing and shadows. Most looks need only `accent`, `series1` to `series8`, `page`, `surface`, `ink` and `radius`. A name that is not a token is refused.
- A value is a CSS colour, length or shadow of at most 120 characters, made only of letters, digits, spaces and `#%(),./-`, with no `url(`. So a theme cannot load anything.
- `font` is one of ten. Four are system families: `sans` (`system-ui, sans-serif`), `serif` (`ui-serif, serif`), `mono` (`ui-monospace, monospace`) and `rounded` (`ui-rounded`). `inter` is bb's own Inter. Five are open-licence typefaces bundled with the plugin, Latin characters only: `archivo` (a grotesque with a width axis, so `font-stretch` up to 125% gives a wide display face), `bricolage` (Bricolage Grotesque), `fraunces` (a soft display serif), `grotesk` (Space Grotesk) and `jetbrains-mono`. A bundled typeface ships inside the plugin as a data: URL in a chunk of its own (`ui/fonts/`, written by `npm run fonts`) and loads the first time a dashboard names it, so the browser still never fetches a font from outside. Their licences are in `ui/fonts/LICENSES.md`. A Frame gets the dashboard's bundled fonts too (its policy lets in `data:` fonts only); text in an exported snapshot uses the system font, because the snapshot blocks fonts. Left out, bb's own font.
- `preset` restyles the whole dashboard in one word. The theme's own `light`, `dark`, `font` and `look` go over the preset's:
  - `control-room`: dark navy with neon series colours and glowing cards, in light and dark mode alike;
  - `pastel`: soft colours, round corners and tinted cards, with a light and a dark set;
  - `editorial`: paper and ink, a serif font, square corners and cards with an accent edge, with a light and a dark set;
  - `terminal`: green on black in a monospace font, square corners, in both modes.
  - `aurora`: deep violet with vivid chart colours and gradient cards, round corners, in light and dark mode alike;
  - `sunset`: warm cream and orange with gradient cards, with a light and a dark set;
  - `mono`: black and white with one signal red as the accent, square corners and cards with an accent edge, with a light and a dark set.
- The agent's themes topic gives each preset with what it suits (operations, shops, finance, engineering, product launches, food and travel, executive summaries), and the guide asks it to pick a theme that fits the subject.
- `mode` is `"light"` or `"dark"`: the dashboard keeps that mode whatever bb's, with the library's colours for it under the theme's own. The viewer's Colours choice still goes over it.
- A dashboard with a look of its own (a `mode`, a `preset`, its own `page` colour, or a light or dark look picked in the Colours control) fills the whole view with its page, header included. The header's title and controls take the dashboard's colours; what opens over it (popups, lists, tips, the script dialog), notes and the "Runs a script" button keep bb's.
- `density` is `compact`, `comfortable` (the library's spacing) or `spacious`: it sets the six spacing tokens (`spaceXs` to `space2xl`), which a theme's own tokens still go over.
- `display` styles section and card titles, the Hero title and big numbers (Kpi values, Stat-card numbers, Tiles, Countdown): `font` (any of the ten), `weight` (100 to 900, in hundreds), `width` (`condensed` 75%, `normal`, `wide` 115%, `extra-wide` 125%, as `font-stretch`, which only fonts with a width axis follow: `archivo`, `bricolage` and the macOS system sans), `case` (`upper` for titles) and `tracking` (`tight`, `normal`, `wide`). A property left out keeps each element's own.
- `css` is the dashboard's own CSS, up to 20,000 characters, for anything the tokens cannot do. It applies only inside the dashboard's content, never its header, the plugin's controls or bb. See [security-and-privacy.md](security-and-privacy.md#a-dashboards-own-css) for how it is kept there.
- `look` gives every card one of `glass`, `gradient`, `tint`, `edge` or `glow`. A Card's own `look` argument goes over it (see [components.md](components.md#layout-bento-card-looks-and-presets)).
- `parts` holds the sizes and text styles you set by hand in [Edit mode](editing.md#changing-it-yourself), by statement, class or both. They go over `css`, and stay when a later save leaves them out.
- Left out of a later save, the current theme is kept. `null` returns the dashboard to bb's theme.
- A theme change is saved as a new version, like any other change. The agent's guide for this is the `themes` topic (see [agents.md](agents.md)).

The 88 tokens: `sheenPeak`, `skelLineTone`, `skelBlockTone`, `page`, `surface`, `surfaceSubtle`, `border`, `borderStrong`, `ink`, `inkSecondary`, `inkMuted`, `grid`, `accent`, `accentInk`, `series1` to `series8`, `mutedMark`, `seq1` to `seq9`, `seqInk1` to `seqInk9`, `areaWash`, `areaDot`, `areaStackTop`, `areaStackBottom`, `areaStackTex`, `texTint`, `texInk`, `barInk`, `div1` to `div9`, `divInk1` to `divInk9`, `good`, `goodMark`, `bad`, `badMark`, `warning`, `warningSoft`, `warningMark`, `info`, `neutralSoft`, `mapLand`, `radius`, `radiusMd`, `radiusSm`, `spaceXs`, `spaceSm`, `spaceMd`, `spaceLg`, `spaceXl`, `space2xl`, `shadow`, `shadowPop`.

## Layer 3: the viewer's Colours control

Every dashboard's header has a Colours button. Its choices apply at once, to that dashboard only:

- Accent: eight swatches (Blue, Teal, Green, Amber, Orange, Red, Pink, Purple) or a custom colour picker.
- Chart colours: "From the accent" (the default), or one of two fixed palettes chosen to stay distinguishable for common kinds of colour blindness: Okabe–Ito (with grey in place of its black, which would vanish on a dark surface) and Tol bright (with a darker grey as its eighth colour).
- Look of this dashboard: "Follow bb", "Light" or "Dark".
- Reset forgets every choice for that dashboard.

What the choices change:

- The accent, adjusted only as far as needed to keep a 3:1 contrast against the card surface, and the text drawn on it (black or white, whichever contrasts more).
- Chart colours 1 to 8: from a fixed palette, or from the accent (the accent itself, then seven hues spread around the colour wheel from it). "From the accent" leaves the dashboard's own chart colours in place until you pick an accent. A fixed palette keeps its published colours unless one would nearly vanish into the surface (below 2:1 contrast), in which case it is darkened or lightened just enough.
- The sequential ramp (nine steps from near the surface to the accent and a little past it), used by heatmaps and treemaps, when an accent is picked.
- A look that differs from bb's current mode uses the library's own colours for that mode, with bb's corner radius, because bb's variables hold bb's current mode.

Not changed, on purpose or because the library draws them itself: the good, bad and warning colours, the diverging ramp, map land and a few fixed textures inside the charts. The contrast adjustments assume a white card in light mode and a dark grey card (#1e1e1e) in dark mode, not the real card colour.

The choices are stored in the browser's local storage on that device, one entry per dashboard. They create no version, make no model call, and do not reload the dashboard or fetch its data again. Removing the dashboard for good on the Dashboards page removes the entry in that browser.

## How the layers combine

```mermaid
flowchart LR
  A["bb's theme<br/>(CSS variables)"] --> B["Dashboard theme<br/>(saved with the version)"]
  B --> C["Viewer's Colours<br/>(this browser only)"]
  C --> D["What the panel draws"]
```

For each mode, the panel starts from bb's mapping, lays the theme's preset over it, then the dashboard's own theme (its `dark` part, or its `light` part when there is no `dark`), then lays the viewer's choices over that. A later layer wins token by token: a dashboard theme that sets only `radius` still follows bb's colours, and a viewer accent changes only the tokens listed above.

A Frame's own HTML gets the result as `var(--ink)`, `var(--muted)`, `var(--accent)`, `var(--border)` and `var(--surface)`. When the colours or the mode change, the new values are sent into the frame without reloading it.

## Related pages

- [components.md](components.md): the components these colours apply to.
- [editing.md](editing.md): changing the dashboard's own theme by asking.
- [limits.md](limits.md#colours-and-themes): colour limits in one list.

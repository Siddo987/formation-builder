---
name: RWKREATOR
description: Formation choreography editor — on desktop stage in the middle, Bilder left, properties right, playback and timeline below; on the phone stage on top and the Ablauf as a vertical score beneath.
colors:
  canvas-grey: "#f5f5f5"
  panel-white: "#ffffff"
  field-grey: "#f5f5f5"
  hover-grey: "#ebebeb"
  hairline: "#e6e6e6"
  hairline-strong: "#d4d4d4"
  ink: "#1e1e1e"
  ink-secondary: "#4d4d4d"
  ink-muted: "#6e6e6e"
  selection-blue: "#0d99ff"
  link-blue: "#0b6fcb"
  primary: "#0b6fcb"
  primary-hover: "#095fae"
  pair-green: "#0a7f63"
  split-amber: "#b45309"
  danger-red: "#d92d20"
  warn-cream: "#fff4cc"
  warn-ink: "#5c4700"
  floor-white: "#ffffff"
  grid-line: "#efefef"
  grid-zero: "#cfcfcf"
  stage-edge: "#dadada"
  ghost-grey: "#8c8c8c"
  dancer-saffron: "#e0a336"
  dancer-teal: "#4fa3a0"
  dancer-lavender: "#8d79d1"
  dancer-rose: "#d1637d"
  dancer-steel: "#5b93c4"
  dancer-moss: "#8fae4f"
  dancer-rust: "#c96b3f"
  dancer-lilac: "#a688c9"
typography:
  page-switch:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.3
  phone-row:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.3
  headline:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.4
    fontFeature: "'tnum'"
  title:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
  control:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.4
  label:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.45
  micro:
    fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "10px"
    fontWeight: 600
    lineHeight: 1.4
rounded:
  xs: "3px"
  sm: "4px"
  md: "5px"
  lg: "8px"
  sheet: "12px"
  full: "50%"
spacing:
  "2": "2px"
  "4": "4px"
  "6": "6px"
  "8": "8px"
  "10": "10px"
  "12": "12px"
  "16": "16px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.panel-white}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "28px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-ghost:
    backgroundColor: "{colors.panel-white}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "28px"
  button-ghost-hover:
    backgroundColor: "{colors.field-grey}"
  button-icon:
    backgroundColor: "transparent"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.md}"
    size: "28px"
  button-icon-hover:
    backgroundColor: "{colors.hover-grey}"
    textColor: "{colors.ink}"
  button-play:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.panel-white}"
    rounded: "{rounded.full}"
    size: "32px"
  button-play-dock-phone:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.panel-white}"
    rounded: "{rounded.full}"
    size: "48px"
  input-field:
    backgroundColor: "{colors.field-grey}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    padding: "0 8px"
    height: "28px"
  tab-workspace:
    textColor: "{colors.ink-muted}"
    typography: "{typography.body}"
    padding: "0 10px"
    height: "44px"
  tab-workspace-active:
    textColor: "{colors.ink}"
  tool-chip:
    backgroundColor: "{colors.panel-white}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "28px"
  tool-chip-phone:
    backgroundColor: "{colors.panel-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 11px"
    height: "34px"
  page-switch:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.page-switch}"
    rounded: "{rounded.md}"
    padding: "0 4px"
    height: "28px"
  menu-row-phone:
    backgroundColor: "transparent"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "44px"
  menu-row-phone-current:
    backgroundColor: "{colors.field-grey}"
    textColor: "{colors.ink}"
  tempo-chip:
    backgroundColor: "{colors.panel-white}"
    textColor: "{colors.ink}"
    typography: "{typography.headline}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "40px"
  ablauf-section:
    backgroundColor: "{colors.panel-white}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.title}"
    padding: "6px 16px"
  ablauf-now-line:
    backgroundColor: "{colors.selection-blue}"
    height: "2px"
  view-card:
    backgroundColor: "{colors.panel-white}"
    rounded: "{rounded.lg}"
    padding: "16px"
  bottom-sheet:
    backgroundColor: "{colors.panel-white}"
    rounded: "{rounded.sheet}"
  dancer-dot:
    rounded: "{rounded.full}"
    textColor: "{colors.panel-white}"
    size: "18px-28px"
---

# Design System: RWKREATOR

## Overview

**Creative North Star: "The Precise Editor"**

RWKREATOR looks like the editor its users already know: a canvas in the middle, a list of layers on the left, properties on the right, a timeline underneath. The familiarity is deliberate; the quality bar is precision rather than novelty. Every surface is a flat white panel on a light grey canvas, divided by single hairlines, set in Inter at 11 to 13 pixels on desktop, with one blue for whatever is selected, playing or focused.

Density is high and calm. Controls are 28px tall on desktop, labels sit at 11px, and nothing is decorated. Colour is spent almost entirely on the work: the dancers on the floor carry the only saturated colours, and two semantic hues (green for couples and moves, amber for split couples) mark formation structure. The stage is the work piece; the chrome around it recedes. Light comes first, the dark theme mirrors it value for value, and a device-following mode sits between them.

On the phone the same world becomes a vertical score. The desktop parts are not shrunk side by side; they are reordered around time: a one-row header with the choreo name and a Werkzeuge button, the stage sized to what is left, and beneath it the Ablauf, where the Bilder list is the timeline, one row per bar, read top to bottom. A fixed blue Jetzt line marks what is heard; scrolling the list is scrubbing. A one-thumb dock with a slim scrub strip sits above a bottom tab bar for the four pages.

**Key Characteristics:**
- Flat white panels on a #f5f5f5 canvas, 1px hairlines, no decorative shadows.
- Inter only, 10 to 17px, weights 400 to 600, sentence case.
- One blue for selection, playhead, Jetzt line and focus; a deeper blue for filled buttons and the play button.
- Dancer colours are the only saturated data colours.
- Borderless grey-filled inputs, underline tabs on desktop, 5px corners.
- On the phone, time runs downward: the Bilder list is the timeline, the Jetzt line stays put and the list moves.
- State changes in 150ms ease-out and nothing else.

## Colors

A neutral grey shell with one working blue, two structural hues and a palette of saturated dancer colours that belong to the floor, not the chrome.

### Primary
- **Selection Blue** (`selection-blue`): the system's one live colour. Selected dancers' rings, the playhead and its cap, the phone's Jetzt line and its pointer, the focus ring, the rubber-band selection, the active Bild's wash, checked tool chips, checkbox and slider accents, alignment guides in the video layout editor. Identical in both themes.
- **Fill Blue** (`primary`, hover `primary-hover`): the deeper blue that sits behind white text, because Selection Blue is too light to carry white type. Primary buttons, the play button (32px on desktop, 48px in the phone dock), the active Bild flag on the timeline, the current step badge on the Musik page. Identical in both themes so white text stays at 5:1.
- **Link Blue** (`link-blue`): blue text on light ground (active Bild index and mark, the now bar's number, a checked tool chip's label and icon, the open tempo chip, links). Lifts to #5cb8ff in dark.
- **Selection Wash** (rgba(13,153,255,.12); .2 in dark): background of selected rows, the active Bild row, pressed toggles and checked tool chips, the open tempo chip, the played part of the timeline, the demo banner.
- **Now-Row Tint** (Selection Blue at 7% via color-mix): the faint band behind the bar that sits on the Jetzt line in the phone Ablauf. Lighter than the Selection Wash on purpose: it says "heard now", not "selected".

### Secondary
- **Pair Green** (`pair-green`; #34c79e in dark): couples and the moves between Bilder. Pair-selection ring, couple group borders, Zwischenposition chips and named moves in the Ablauf, speed-curve line, completed steps. Wash at 10% (14% dark).
- **Split Amber** (`split-amber`; #f2a65a in dark): a couple split into Lead and Follow for one Bild. Role badge, dashed split rows, the Split toggle when active. Wash at 11% (15% dark).

### Tertiary
- **Danger Red** (`danger-red`; #ff6b61 in dark): delete, clash warnings, out-of-order marks, save errors, and the 6px dot on the phone's Musik tab when that page has a warning. Wash at 9% (15% dark).
- **Warn Cream / Warn Ink** (`warn-cream` on `warn-ink`; #3b3212 / #ffe28a in dark): read-only banner and Bild-lock notices only.

### Neutral
- **Canvas Grey** (`canvas-grey`; #1e1e1e dark): the workspace behind the stage and behind the Musik, Teilen and Einstellungen pages.
- **Panel White** (`panel-white`; #2c2c2c dark): header, side list, inspector, dock, cards, menus, dialogs, sheets, sticky Abschnitt headers.
- **Field Grey** (`field-grey`; #383838 dark): the fill of every input, select and segmented control track; the pill behind the current page's icon in the phone tab bar.
- **Hover Grey** (`hover-grey`; #444444 dark): hover behind icon buttons; the pressed state of phone menu rows.
- **Hairline / Strong Hairline** (`hairline`, `hairline-strong`; #3d3d3d / #525252 dark): panel dividers, card borders and the line under each Abschnitt header; the strong one for hovered fields, dashed add buttons, timeline flags and the sheet grab handle.
- **Ink / Secondary / Muted** (`ink`, `ink-secondary`, `ink-muted`; #f5f5f5 / #c7c7c7 / #a3a3a3 dark): primary text, values and icons, captions and labels. On the phone the rhythm column sits in Muted Ink.
- **Floor** (`floor-white`; #262626 dark) with **Grid** (`grid-line`, `grid-zero`), **Stage Edge** and **Ghost Grey**: the stage surface, its metre grid, the centre axes, and onion-skin and template dots.

### Dancer palette
Eight saturated mid-tones (`dancer-saffron` through `dancer-lilac`), assigned in order to dancers. White initials and a 1.5px white rim sit on them, which is why they stay mid-value in both themes. They appear on the stage and in the Bild previews, nowhere else.

### Named Rules
**The One Blue Rule.** Blue means "this is selected, playing, now or focused" (Selection Blue) or "this is the action" (Fill Blue). No other UI element is blue, and no other hue signals selection.

**The Floor Owns the Colour Rule.** Saturated colour belongs to the dancers. Chrome stays neutral; green, amber and red appear only when they mark couple structure, a split or a danger.

**The Panel-Ink Rule.** Text and icons on a saturated semantic fill (pair, split, danger) use the panel colour, not white, so they read in both themes: white on the light-theme fills, near-black on the brighter dark-theme fills. White text is reserved for Fill Blue, which keeps one value in both themes.

## Typography

**Body Font:** Inter (with system-ui, -apple-system, Segoe UI)
**Display Font:** none; the same Inter carries every role.
**Label/Mono Font:** none in the UI. Manrope and JetBrains Mono stay loaded only because the video export draws onto its canvas with them.

**Character:** a single quiet sans at small sizes, the way pro editors set their chrome. Hierarchy comes from weight (500 to 600) and ink level, not size jumps. The phone steps every role up by two to four pixels so thumbs and eyes meet it at arm's length, never by adding a new face.

### Hierarchy
- **Phone Row** (400, 16px): figure names and Zwischenposition names in the phone Ablauf, the dock play time, every focused phone input (16px so iOS does not zoom).
- **Headline** (600, 15px, tabular): the running play time on desktop; the tempo chip and phone menu rows (500) at the same size.
- **Title** (600, 13px, 1.3): project name, dialog and sheet titles, the live Bild name, song name, the selection label, the sticky Abschnitt headers in the phone Ablauf. Tool chips and the rhythm column use 13px at 500 / 400.
- **Body** (400 to 500, 13px, 1.4): the base size on `body`, menu items, workspace and Musik sub-tabs.
- **Control** (500, 12px): buttons, inputs, selects, list rows, Bild names, dancer names, hints in views; on the phone the "Takt n Figur" line in the dock. The phone header's choreo name is 16px semibold.
- **Label** (600, 11px): section heads in the inspector and in views ("Auswahl", "Bild", "Bühne"), sentence case. Regular-weight 11px in Muted Ink for field labels, captions and counts.
- **Micro** (600, 10px): timeline Bild flags, chip numbers, step badges, stage room labels on the phone. Grid labels drop to 9px.

### Named Rules
**The Tabular-Where-Numbers-Run Rule.** Tabular numerals only on elements that hold changing or stacked numbers: play time, coordinates, timeline flags, bar numbers and the rhythm column, marks, inspector values, counts, the tempo chip, the bar count in Abschnitt headers. Never on the body: Inter's tabular feature widens the hyphen in running German text.

**The Sentence-Case Rule.** No uppercase, no letter-spaced labels in the UI. Section heads are 11px semibold in normal case; Abschnitt headers are 13px semibold in normal case.

## Layout

The desktop shell is a fixed grid: a 44px header, then the Choreo workspace as three columns (Bilder/Tänzer list 256px, stage flexible, inspector 296px) over a full-width dock. Under 1200px the side columns narrow to 224 / 264px; on short landscape windows (max-height 560px) to 184 / 232px with a 40px header and a one-row dock. On small laptops (561 to 760px tall) the tool chips move into a 10.5rem column left of the stage so the floor gets the height; under 700px tall the dock timeline tightens too. The page never scrolls; only lists, the inspector and the Musik, Teilen and Einstellungen pages do.

The stage is sized from its container (`container-type:size`) at the floor's real aspect ratio, inside a 3×3 frame whose outer cells carry the editable room labels, so labels never sit on the dance floor.

Musik is a single centred column (max 1040px, the step views 820px). Teilen & Export is an auto-fit grid of 340 to 520px cards, centred, 16px gaps; the video layout editor spans the full row up to 1240px.

Spacing runs on a 2px base with 4, 6, 8, 10, 12 and 16 as the common steps: 8px gaps between controls, 12 to 16px panel padding, 16px around and between cards.

### Phone
Applies at max-width 899.98px in portrait, or anything under 600px. Touch targets are 44px. The column, top to bottom:

1. **Header** (52px plus the top safe area, one row; 48px on phones under 700px tall): the choreo name (16px, 600), Rückgängig, Wiederholen and one "Werkzeuge" button that counts the tools switched on. It opens a bottom sheet: tiles for Tänzer, Wege, Abstände prüfen, Weg zeichnen, Notiz, Videos, Vorlage and Bedienung (toggles stay open and show their state), then rows for Verlauf and Konto.
2. **Context row**: only while it has something to say (Vorlage rotation, Weg zeichnen mode, a locked Bild); otherwise gone.
3. **Stage**: whatever the column leaves after the fixed chrome and at least 190px of Ablauf (200px on short phones), capped at min(48dvh, 100vw).
4. **Selection bar** (52px, only while something is selected): the label, the turn field and a "⋯" button that opens all selection actions as a sheet. It never scrolls sideways.
5. **Ablauf**: fills the rest and is the only thing that scrolls. Bilder are rows with a 48px preview and 8px padding; under each, one row per bar (min 32px, 34px for named moves) with the bar number in a fixed 24px column on the left and the rhythm column right-aligned. The Jetzt line sits fixed 92px below the list top (84px on short phones); the list is padded so the first bar and, through a 60dvh tail, the last bar can both reach it.
6. **Dock**: a 30px scrub strip (Abschnitte as grey segments, Bild ticks beneath, the played part in Selection Blue with a 14px knob; tap jumps, a swipe scrubs), then the 56px row: previous, play, next; the play time and "Takt n Figur" stacked; the tempo chip at the right. The desktop scrubber, metronome and zoom are hidden.
7. **Tab bar** (56px plus the bottom safe area, fixed): Choreo, Musik, Teilen, Einstellungen as icon over label; the current page's icon sits on a Field Grey pill.

The dancer list becomes a bottom sheet (12px top corners, grab handle, scrim, max 78dvh); dialogs dock to the bottom the same way at max 92dvh. Choreo-wide settings live on the Einstellungen page, reached through the tab bar. Inputs move to 16px text so iOS does not zoom.

**Dancer view** on the phone keeps the stage on top and puts the chosen dancer's panel first; with nobody chosen it shows the same Ablauf read-only (no add, move or remove controls, figure names not editable).

**Pages on the phone**: Musik views run full width minus 16px; Teilen and Einstellungen pad 8px. Timeline flags on the Musik page stagger into two heights by collision (rows at 0 and 26px), and a flag with no room keeps only its tick. Export formats on Teilen become one grouped list with hairline separators instead of cards inside a card.

**Touch** (hover:none or pointer:coarse): nothing depends on hover; remove buttons stay visible and invisible hit areas grow around dancers and small buttons.

### Named Rules
**The No-Page-Scroll Rule.** The editor is a fixed frame. Lists, the inspector and the Ablauf scroll inside it; the stage never moves.

**The One-Layer Rule.** Musik and Teilen & Export are pages, not dialogs. A real dialog is only for a short question and never opens over another dialog.

**The Fixed-Now Rule.** On the phone the Jetzt line does not move; time moves under it. Playing rolls the Ablauf beneath the line bar by bar, and when paused, scrolling the Ablauf scrubs the stage, settling the bar under the line onto it when the finger lets go. Row height is duration: a Bild with more bars is taller.

**The Quiet-List Rule.** In the phone Ablauf, editing controls appear only where the user is: speed and remove on the active Bild's move, "Zwischenposition hier" only on the now bar and the one after it. Every other row shows content only.

## Elevation & Depth

Flat by default. Panels, cards, list rows and the stage separate by tone (white panel on grey canvas) and 1px hairlines. Shadows appear only on things that float above the frame: menus, popovers, the floating selection bar, dialogs and bottom sheets. The stage carries a 1px edge ring with a faint 1-3px drop so the floor reads as an object on the canvas. The sticky Abschnitt header in the phone Ablauf separates by a Panel White fill and a hairline below, not by a shadow.

### Shadow Vocabulary
- **Float** (`0 10px 30px -8px var(--shadow), 0 0 0 .5px var(--shadow)`): desktop project menu, popovers, the floating selection bar.
- **Phone Menu** (`0 12px 32px -8px var(--shadow)` over a 1px Hairline border): the tempo popover.
- **Dialog** (`0 20px 50px -12px var(--shadow), 0 0 0 .5px var(--shadow)`): modal dialogs.
- **Sheet** (`0 -10px 40px -10px var(--shadow)`): phone bottom sheets.
- **Stage** (`0 0 0 1px var(--stage-edge), 0 1px 3px rgba(0,0,0,.06)`): the dance floor.
- **Selection ring** (`0 0 0 2px var(--floor), 0 0 0 4px <ring colour>`): a selected dancer, a gap of floor colour then a 2px ring in Selection Blue or Pair Green.

`--shadow` is rgba(0,0,0,.14) in light and .5 in dark; the scrim is .32 / .5.

### Named Rules
**The Float-Only Rule.** A shadow means "this sits above the editor and will go away". Nothing that is part of the frame casts one.

## Shapes

Small, consistent corners: 5px on controls, chips, rows and inputs; 8px on cards, menus, popovers, the tempo popover, dialogs and couple groups; 3 to 4px on chips, badges, Bild previews and inner fields; 12px on the top corners of phone sheets and docked dialogs, with a 36×4px grab handle (2px corners). The stage itself is nearly square-cornered (2px). Dancers, swatches, onion dots and the play button are circles.

Borders are 1px solid hairlines. Dashed borders carry meaning: the add buttons (dashed Strong Hairline, Selection Blue on hover), a Follow dancer and split couple rows (dashed amber), spread Bild flags on the timeline, and template ghost dots.

The Jetzt line is a 2px full-width rule in Selection Blue with a small right-pointing pointer (7×10px) at its left end; it is the only triangle in the interface.

Icons are inline SVG line icons, 2px stroke, round caps and joins, 13 to 16px, in currentColor. On the phone the Werkzeuge tiles and the tab bar carry a 22px icon above their label.

## Components

Restrained, exact and quiet: controls look like the ones in a professional design tool, and every state change is a 150ms ease-out shift of background, border or colour.

### Buttons
- **Shape:** gently rounded (5px), 28px tall on desktop, 34 to 40px on phone.
- **Primary:** Fill Blue with white 12px semibold text, 12px side padding; hover deepens to Primary Hover. Disabled turns Field Grey with Muted Ink, never a faded blue: blue means something can happen.
- **Ghost (default):** Panel White, 1px Hairline border, Ink 12px medium text; hover moves to Field Grey and Strong Hairline. Danger variant uses red text and a red-wash hover.
- **Icon:** 28px square, transparent, Secondary Ink; hover Hover Grey with full Ink. 40px on phone and touch.
- **Play:** a circle in Fill Blue with a white glyph (hover Fill Blue Hover): 32px on desktop, 44px on touch, 48px in the phone dock, where it is the main action.
- **Add:** full-width, dashed Strong Hairline, Muted Ink; hover shifts border and text to blue over the Selection Wash.
- **Toggle:** a ghost button whose pressed state is the Selection Wash with a blue border and Link Blue text.

### Chips
- **Tool chips** above the stage: ghost buttons and toggles (Panel White, Hairline, 5px, 28px). Checked: Selection Wash, Selection Blue border, Link Blue text and icon. On the phone they become tiles in the Werkzeuge sheet.
- **Tempo chip** (dock, every screen): a ghost button with the tabular value ("1,00×"), 13px semibold and 28px tall on desktop, 44px tall, 64px wide and 15px on the phone; while its popover is open it takes the Selection Wash, blue border and Link Blue text. The popover rises above the dock at the right edge: − and + steps around the value (44px on the phone), the slider after them on desktop, 8px corners, Phone Menu shadow. Escape or an outside click closes it.
- **Move chips** between Bilder (phone Ablauf): 20px squares, 4px corners, Pair Green border and wash; solid green with panel-coloured text when active. The add chip is dashed. Tempo has no chip of its own any more: „Übergang ›“ heads the move and opens the Übergang dialog.
- **Timeline flags:** small white tags with a hairline and a tick; the current Bild fills with Fill Blue and white text. On the phone Musik page: 20px tall, 12px text, two staggered heights by collision, tick only when there is no room.

### Inputs / Fields
- **Style:** borderless fills: Field Grey, a transparent 1px border, 5px corners, 28px tall (24px for coordinate fields), 12px text. On the phone 38px in pages and dialogs with 16px text.
- **Hover:** the border appears in Strong Hairline.
- **Focus:** a 2px Selection Blue outline inset by 2px and the fill turns Panel White.
- **Inline-editable text** (project name, Bild names, figure names, dancer names, room labels): transparent until hover, then a hairline; on focus the same blue outline. On the phone, the choreo name grows to 16px Ink while focused.

### Navigation
- **Workspace tabs** (desktop: Choreo · Musik · Teilen & Export) sit in the header: 13px medium Muted Ink, the current tab in Ink semibold with a 2px Ink underline at the header's bottom edge. Musik sub-tabs follow the same pattern, with numbered circle badges; on the phone the three share the width in equal columns and wrap their text instead of scrolling.
- **Tab bar** (phone): the four pages fixed at the bottom, 12px labels in Muted Ink under 22px icons; the current page in Ink semibold with its icon on a Field Grey pill. A Musik warning adds the 6px Danger Red dot to its icon.
- **Werkzeuge sheet** (phone): a bottom sheet with four columns of 76px tiles (icon over label, Hairline, 8px corners; switched-on tools in Selection Wash with a Selection Blue border), then 56px rows with a caption for Verlauf and Konto. Escape, the close button and the scrim close it and focus returns to the Werkzeuge button.
- **Phone menus:** at least 15rem wide, 4px padding, Panel White, 1px Hairline, 8px corners, Phone Menu shadow; rows 44px, 15px medium Secondary Ink, left-aligned; pressed or focused rows turn Hover Grey with Ink. Opening one closes the others; Escape and an outside tap close it.
- **Segmented control** (desktop Bilder | Tänzer): a Field Grey track with 2px padding; the selected segment becomes a white chip with a hairline ring. Hidden on the phone, where the Tänzer tile opens the dancer sheet.
- **Project menu** (desktop): a floating 248px panel of 32px rows with muted icons and hairline separators.
- **Konto** (desktop: the person icon in the header; phone: Werkzeuge › Konto): the one place for choreos. Signed in it offers to take the demo over (one primary button), then „Meine Choreos“ with Neue Choreo (empty), Kopie dieser Choreo and Aus Datei as ghost buttons above the list; choreos that live only in this browser follow under „Nur auf diesem Gerät“ with „Ins Konto übernehmen“ and a delete square. There is no folder icon any more.
- **Demo banner** (no link, no share): a full-width strip above the header in Selection Wash with Ink text, 12px medium, at least 30px tall, and a 22px Fill Blue button („Anmelden“, signed in „Übernehmen …“) that opens Konto; on the phone the text stays on one line and truncates. Calm on purpose: trying the app out is not a warning.

### Cards / Containers
- **View cards** on the Musik and Teilen & Export pages: Panel White, 1px Hairline, 8px corners, 44px header, 16px body padding (12px on phone), no shadow.
- **Grouped list** (phone Teilen export formats): one 5px-cornered Hairline frame, rows separated by hairlines, 15px titles over 13px descriptions; never cards inside a card.
- **Inspector sections:** stacked blocks with 12px / 16px padding and a hairline below, each headed by an 11px semibold label.
- **Dialogs:** 460px wide (380 narrow, 680 wide), 8px corners, Dialog shadow over the scrim; bottom sheets on phone.
- **Bottom sheets:** Panel White, Strong Hairline top border, 12px top corners, grab handle, Sheet shadow, scrim behind, sliding up in 200ms.

### Bilder list (signature)
On the desktop the list is a **rail** (#2272): the song's bars run down one continuous vertical line.
- **Columns:** a 34px number column (bar numbers in 10.5px tabular Muted Ink; at a Bild its bar line, "8|9", in Secondary Ink, Link Blue when current), the rail at 43px, then the content.
- **Bild row:** min 44px. The Bild is an 18px numbered pill on the rail (Secondary Ink fill with panel text; Fill Blue when current), then a 32px floor preview and the name in 12.5px semibold. A „…“ ghost button sits over the end of the name, so the name keeps the full width. It shows on hover or keyboard focus, and under touch on the current row. It holds Umbenennen, Abschnitt (only without music), Zwischenposition einfügen, Übergang, Duplizieren and, after a hairline, Bild löschen in Danger Red with a confirmation.
- **Bar row:** 22px, the figure name in 12px aligned with the previews.
- **Zwischenposition:** a 12px green diamond on the rail (filled when posed) with its name in Pair Green.
- **Rail:** 2px Strong Hairline; a leg with its own tempo widens it to 4px Pair Green, which is the only hint of a set tempo in the list. Folded runs ("13–16 · 4 Takte ohne Figur") and the bars before the first or after the last Bild show it dashed.
- **Abschnitt heading:** sticky over its first Bild, 30px, 12.5px semibold Ink, hairline below.
- **Hover and current:** a Bild row hovers Field Grey and the current one is the Selection Wash. The stretch between two Bilder (number column and rail) is the button to the Übergang: hover washes the move Field Grey, and while the Übergang is open the move takes the Selection Wash with a Fill Blue rail.
- **Dragging:** the dot, the diamond, or with a mouse the whole row, can be dragged onto a bar line. A 2px Fill Blue line with a pill ("nach Takt 6") marks the target, and a small panel chip follows the pointer. Folds open when held over, and the list scrolls at its ends. Each drop is one Rückgängig step.
- **Neues Bild:** a solid hairline button at the bottom.

On the phone the same rows keep the layer look of the Ablauf (below): a 48px preview, the running number and section above the name, and the mark at the right.

### Übergang dialog
A 520px dialog, a bottom sheet on the phone, opened from the rail, from the „…“ menu, from a Drehung badge or from „Übergang ›“ in the Ablauf. From top to bottom:
- **Route:** both Bilder with their numbers, then "n Takte · Takt a bis b".
- **Tempo:** a segmented choice of the leg ("bis [1]", "[1] – [2]", "ab [2]"), then a ruler of exactly the move's bars. The bars are an alternating Field Grey strip with numbers under it, and the speed curve is drawn over the whole stretch, one segment per leg. The current leg is solid, with 4.5px handles; the others are dimmed. Pair Green means a leg's own curve, a dashed Muted Ink line means the standard. Zwischenpositionen are green-bordered number boxes on the strip. They drag, or step with ←/→, to another free bar line, with a green "nach Takt n" tip above.
- **Presets:** five 52px tiles with a mini curve over the label (three columns on narrow phones). The pressed one is Pair Green, or Field Grey for Standard.
- **Drehungen:** listed per kind, with the clockwise legend.
- **Behaviour:** Escape, the close button and the scrim close it, the focus stays inside, and it returns to the move on the rail.

### Ablauf (signature, phone)
The Bilder list under the stage, read as a vertical score.
- **Jetzt line:** 2px Selection Blue across the full width, fixed at 92px from the top (84px on short phones), with the 7×10px pointer at the left. Never moves, never takes taps.
- **Bar rows:** min 32px; bar number 13px Muted Ink in a 24px column; figure name 16px in a 30px inline field; rhythm column right-aligned, 13px tabular Muted Ink, at least 3.6em wide.
- **Now bar:** the row on the line gets the Now-Row Tint with 5px corners, its number turns Link Blue semibold and its rhythm Secondary Ink.
- **Abschnitt header:** sticky at the top of the list while its bars pass; Panel White, hairline below, 6px / 16px padding, 13px semibold Secondary Ink name followed by the bar count in regular tabular Muted Ink.
- **Collapsed gaps** ("5 Takte ohne Figur"): disclosure rows in 13px Muted Ink.

### Dock and timeline
- **Desktop:** a white bar under the stage: transport, play time, the live Bild name and bar, the "Bild auf Takt" action and the tempo chip, above a timeline that shows song sections, bars and waveform with the Bilder as numbered flags. The playhead is a 2px Selection Blue line with a small cap; the played part is the Selection Wash.
- **Phone:** one 56px row: previous and next as icon buttons around the 48px play button; the play time in 16px semibold tabular Ink over "Takt n Figur" in 12px Muted Ink (without a song, the live Bild name in 14px instead); the tempo chip at the right. No timeline in the dock; the Ablauf above is the timeline.

### Dancer dot (signature)
A circle 18 to 28px (scaled with the stage), filled with the dancer's colour, 1.5px white rim, white 8px initials, a soft 1-3px drop, a white facing notch. Selection adds the floor-gap ring in blue; couple selection in green. A split Lead or Follow shrinks to 12 to 18px, gets an amber ring and a corner role badge; the Follow's rim is dashed. The name label appears on hover in a dark tooltip.

### Armed delete
A delete button first arms: it fills red with panel-coloured icon and pulses a red wash ring (1.1s), then deletes on the second press. This pulse, the 200ms sheet slide and the 150ms chevron turn are the only motions beyond 150ms state transitions; the Ablauf's roll under the Jetzt line follows the playback, not an animation curve.

## Do's and Don'ts

### Do:
- **Do** use Selection Blue for selection, playhead, the Jetzt line and focus, and Fill Blue for any blue fill that carries white text, including the play button.
- **Do** put panel-coloured text (var(--panel)) on pair, split and danger fills so it reads in both themes.
- **Do** keep controls at 28px with 12px text on desktop and grow them to 34 to 48px with 16px input text on the phone and on touch.
- **Do** separate surfaces by tone and 1px hairlines; reserve shadows for menus, popovers, dialogs and sheets.
- **Do** animate state changes as 150ms ease-out on background, border, colour or opacity, and honour prefers-reduced-motion.
- **Do** set tabular numerals on each numeric element individually.
- **Do** define every colour as a token with a light value and a dark mirror under both the prefers-color-scheme guard and data-theme="dark".
- **Do** give every function a visible control; context menus and shortcuts are extra paths. On the phone, tools and project actions live in the Werkzeuge sheet, pages in the tab bar.
- **Do** keep the phone stage at its fixed height and let only the Ablauf scroll beneath it.
- **Do** show phone editing controls only on the active Bild and the now bar; leave every other Ablauf row quiet.
- **Do** fade the trailing 28px of a sideways-scrolling row so it reads as continuing.

### Don't:
- **Don't** introduce a second accent hue or use blue for anything that is not selection, focus, playback, now or the primary action.
- **Don't** use saturated colour in the chrome; it belongs to the dancers.
- **Don't** put white text on Selection Blue or on the semantic fills.
- **Don't** set tabular numerals on body text.
- **Don't** use uppercase or letter-spaced labels, kickers or eyebrows in the UI.
- **Don't** use Manrope or JetBrains Mono in the interface; they exist for the video export only.
- **Don't** open a dialog on top of another dialog, or turn a workspace page back into a dialog.
- **Don't** add decorative motion, gradients or shadows on frame elements.
- **Don't** bring the desktop arrangement to the phone in miniature: no tab row, no horizontal Bilder strip, no horizontal timeline in the dock.
- **Don't** move the Jetzt line or let the stage resize with the list.
- **Don't** nest cards inside cards on the phone; group them into one hairline-separated list.

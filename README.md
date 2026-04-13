# UT Vet Ophtho ezyVet Utilities

A Chrome Extension (Manifest V3) providing internal utility tools for ezyVet ophthalmology workflows at UT Vet.

Built with **Vue 3 · Vite · TailwindCSS · DaisyUI · pdf-lib**.

---

## Features

### Ophtho Sheet Collator

Opens in the Chrome Side Panel. Scans the current ezyVet page for Ophtho Sheet PDF links, lets you select which files to include, extracts the relevant pages, and merges them into a single downloadable PDF.

---

## Project Setup

### Prerequisites

- Node.js 18+
- npm 9+

### Install & Build

```bash
npm install
npm run build
```

This will:
1. Generate placeholder icons (`public/icons/`)
2. Compile the extension into the `dist/` directory

### Watch Mode (Development)

```bash
npm run setup    # generate icons once
npm run dev      # rebuilds on file changes
```

---

## Loading the Extension in Chrome

1. Open Chrome and navigate to `chrome://extensions`
2. Enable **Developer mode** (toggle in the top-right corner)
3. Click **Load unpacked**
4. Select the `dist/` directory inside this project folder
5. The extension icon will appear in the Chrome toolbar

To open the side panel, click the extension icon.

---

## Privacy Policy URL

A publishable privacy policy page is included at:

`docs/privacy-policy.html`

If you enable GitHub Pages for this repository and set the source to:

- Branch: `main`
- Folder: `/docs`

the public URL will be:

`https://tcdvm.github.io/utophthoezyvet/privacy-policy.html`

You can also use:

`https://tcdvm.github.io/utophthoezyvet/`

---

## Project Structure

```
src/
├── background/
│   └── service-worker.js       # MV3 service worker — scan, PDF merge, download
│
├── sidepanel/
│   ├── index.html              # Side panel entry point
│   ├── main.js                 # Vue app bootstrap
│   ├── App.vue                 # App shell with header + router slot
│   └── style.css               # Tailwind directives
│
├── features/
│   └── ophtho-sheet-collator/
│       ├── CollatorView.vue    # Main feature UI (Vue 3 Composition API)
│       ├── extractor.js        # DOM extraction — runs in page context via executeScript
│       ├── matcher.js          # ← EDIT THIS to change matching rules
│       ├── models.js           # JSDoc type definitions
│       └── pdf-processor.js    # PDF fetch, page extraction, merge via pdf-lib
│
├── shared/
│   └── messaging.js            # Message type constants (SW ↔ side panel)
│
scripts/
└── generate-icons.mjs          # Generates PNG icons using pure Node.js (no extra deps)

manifest.json
vite.config.js
tailwind.config.js
postcss.config.js
```

---

## Changing the Ophtho Sheet Matching Rules

All matching logic lives in one place:

**`src/features/ophtho-sheet-collator/matcher.js`**

At the top of that file you'll find clearly labelled configuration constants:

| Constant           | What it controls                                            |
|--------------------|-------------------------------------------------------------|
| `REQUIRED_PHRASES` | Text that must appear for an item to match (case-insensitive) |
| `EXCLUDED_PHRASES` | If any of these appear, the item is excluded               |
| `REQUIRE_DATE`     | When `true`, a recognisable date must also be present      |
| `DATE_PATTERNS`    | Array of regex patterns used to detect dates               |

Example — to also match "Ophtho Report":
```js
const REQUIRED_PHRASES = ['ophtho sheet', 'ophtho report']
```

---

## Adding Future Utilities

1. Create a new folder under `src/features/your-feature-name/`
2. Add a `YourFeatureView.vue` component
3. Import and render it in `src/sidepanel/App.vue` (e.g., as a tab or route)
4. If your feature needs background work, add a handler in `src/background/service-worker.js`
5. Add any new message types to `src/shared/messaging.js`

The extension shell, permissions, and build pipeline are already in place — you only need to add feature code.

---

## Tech Stack

| Tool | Purpose |
|---|---|
| Vue 3 (Composition API) | Side panel UI |
| Vite + vite-plugin-web-extension | Build & extension bundling |
| TailwindCSS + DaisyUI | Styling |
| pdf-lib | PDF page extraction and merging |
| Chrome Scripting API | In-page DOM extraction and same-origin PDF fetch |
| Chrome Downloads API | Saving the merged PDF |

---

## Permissions Used

| Permission | Why |
|---|---|
| `activeTab` | Read the active tab's URL and inject scripts |
| `scripting` | Execute the DOM extractor and PDF fetcher in the page context |
| `downloads` | Trigger the merged PDF download |
| `sidePanel` | Register and open the side panel UI |

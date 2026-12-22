# Font Fu website: build plan

The plan for the site repository (`font-fu-site`). The site is built directly from this plan, without go-harness: the harness works in the app repository only. What the app repository does for the site is epic E64 there.

Decided 10 and 11 Dec 2026: plain HTML and CSS with no framework; hosted on Cloudflare as static files; installers are downloaded from GitHub; the site is not published before the first signed release; the repository is public.

Added 17 Dec 2026, the day of the first release: the macOS build is not signed yet (the Apple enrolment is open), so macOS is marked `coming_soon` in `src/site.json`: its button is not a link and none of its files is listed. The mark is removed when a release carries a signed and notarised macOS build.

Added 17 Dec 2026: visits are counted without cookies by Cloudflare Web Analytics (one script from Cloudflare, which Cloudflare adds to the pages by itself; `src/site.json` records that it is on), and downloads by system are read from GitHub's own counts (`tools/downloads.mjs`). Google Analytics and Tag Manager were considered and left out: they need cookies and a consent banner. This is the one exception to S2's 'no request to any other host'; the Privacy page says so, and a test keeps it the only one.

Design: the canvas 'Font Fu — website' (home page and share image).

## How the site stays current

1. A release is published in the app repository. It carries the installers under fixed names, `fontfu-demo.zip`, `fontfu-docs.zip` and `fontfu-licenses.json`.
2. The release sends a `release` signal to this repository.
3. The one workflow here runs `build.mjs`, which reads the latest release, builds `dist/` and deploys it.
4. A change to the site's own words is a commit to `main` and runs the same workflow.

Neither the demo nor the docs are ever committed here.

## What the owner sets up once

- `fontfu.app` registered, with its DNS at Cloudflare.
- A Cloudflare API token that may deploy the site, as a secret of this repository.
- In the app repository: a token that may send the `release` signal here (E64.7).
- After the launch: add the site to Google Search Console and Bing Webmaster Tools and give them the sitemap.

## Steps

### S1. The skeleton, the build script and the deploy to Cloudflare

Needs: nothing from the app repository to start; a release with the three zips to finish (until then, build with `--offline` from sample files).

- [x] the repository holds `src/` (pages, one stylesheet, one script, images, fonts), `build.mjs` and one workflow; it has no framework and no runtime dependency: `node build.mjs` needs Node and nothing installed
- [x] build.mjs asks GitHub for the latest release of the app (version, date, the assets), downloads `fontfu-demo.zip`, `fontfu-docs.zip` and `fontfu-licenses.json`, checks them against SHA256SUMS, and writes `dist/`: the pages with the version and date filled in, `/demo/`, `/docs/`, the licences page. With `--offline <folder>` it builds from files on disk, and the tests use that
- [x] when there is no release yet, or an asset is missing, the build fails with one sentence that says what is missing; it never deploys a site without a demo or with an empty version
- [ ] the workflow runs on a push to main, on the `release` signal of the app's E64.7 and by hand; it deploys `dist/` to Cloudflare as static assets (a `wrangler.jsonc` with a name and the assets folder, no server code) and serves fontfu.app; `www` redirects to the bare name
- [x] every file of `dist/` is under Cloudflare's limit for one file; the build says which file is over
- [x] the README says, in a page: how to change a word, how to run it locally, what a release changes by itself, and what to do when a deploy fails

### S2. The home page of the design, with the visitor's system highlighted

Needs: S1; the fixed download addresses (E64.2).

- [x] index.html is the home page of the canvas 'Font Fu — website': the sections in its order, its words, white ground, the logotype from docs/brand of the app repository. The mock-ups of the sections are built in HTML and CSS as the canvas draws them
- [x] the three download buttons are links to the fixed addresses of the app's E64.2. A script of a few lines reads the visitor's system and makes that button the solid one and first, the other two outlined; a phone or an unknown system shows the three alike. Without scripts the page shows the three alike and every link works
- [x] 'All downloads' leads to a page that lists every file of the latest release by system, with its size and the SHA-256, the Flatpak and the .msi among them, and links 'older versions' to GitHub. Beside the list it says in one line that Font Fu collects no data, with a link to /privacy/.
- [x] the footer of every page has a 'Privacy' link to /privacy/
- [x] the version and the date under the buttons are written by build.mjs, never by a script in the browser
- [x] the fonts of the page are served by the site itself (Inter, Space Grotesk, Newsreader and the specimen faces, each with its licence in the repository): the page makes no request to any other host, so 'no tracking' is true of the site too
- [x] works from 360 px to 1920 px: the mock-up's sidebar folds away, the grids go to one column, nothing scrolls sideways; text contrast 4.5:1; every control reachable by keyboard with a visible focus; reduced motion respected
- [x] Lighthouse on the built page, phone profile, without the demo started: performance, accessibility, best practices and SEO each 95 or more; the page without the demo weighs under 600 KB

### S3. The live demo in the hero

Needs: S2; the demo zip (E64.5).

- [x] the hero shows a still picture of the app in a frame with the label 'Live demo' and one button. A click opens a window over the page, as large as the browser allows, and loads `/demo/` there in an iframe of the same origin; nothing of the demo is requested before the click (22 Dec 2026: it first opened inside the picture's frame, where the app was too small and showed scrollbars of its own)
- [x] the picture keeps the app's shape (16:10) and the page does not move or scroll while the demo's window is open; 'Reset', 'Open in a new tab' and 'Close' are in the window's bar. Closing the window stops the demo
- [x] under 900 px of width, and on a touch device, the frame shows the picture and a short loop or nothing more: the app is a desktop app and is not offered on a phone
- [ ] keyboard shortcuts of the demo work only while the focus is inside the frame; Esc at the demo's top level gives the focus back to the page
- [x] `/demo/` carries `noindex` and is left out of the sitemap; the picture is made from the demo itself by a script, so that it is never older than the demo (17 Dec 2026: `tools/poster.mjs`, run by the deploy for each release; it replaced the hand-built picture, which only resembled the app)

The keyboard item, what is done and what waits (15 Dec 2026). The site's side is done: keys pressed in the frame stay in the frame and the page passes none on; 'Close' in the bar of the demo's window takes the focus; and the page listens for the message below. The item stays open until the demo does its side, because only the demo knows when nothing in it is open. In the app repository, in the demo build only (E64.5), the demo must do this:

1. Listen for `keydown` on its own `window`, in the bubble phase, so that every panel, menu, dialog and field sees the key first.
2. Act only when all of this is true: the key is `Escape` with no modifier; `event.defaultPrevented` is false; `event.isComposing` is false; no dialog, sheet, menu, panel, page over the list or drag was open when the key went down; the focus is not in a text field. An Esc that closes or empties something does only that; the next Esc leaves.
3. Then call `window.parent.postMessage({ type: 'fontfu-demo:leave' }, window.location.origin)`, once for each key press (not when `event.repeat` is true).
4. Do nothing of this when `window.parent === window`, that is, when the demo is open in its own tab.
5. Add its shortcut listeners to its own `window` or `document` only, never to `window.parent` or `window.top`, and not take the focus by itself after it has sent the message.
6. Let Tab go out of the frame after its last control and Shift+Tab before its first one, when no dialog is open.

The page answers the message by putting the focus on 'Close' in the window's bar, from where Esc closes the window. It takes the message only from the demo's own frame and its own address. When a release has this demo: check it in a browser, add 'Esc twice closes the demo' to the window's bar, and tick the item.

### S4. Docs, Licences, Privacy and the page for a missing address

Needs: S1; the docs zip and the licences file (E64.6).

- [x] `/docs/`: the pages of `fontfu-docs.zip` in the site's shell, with the list of pages at the side from `docs.json`, 'on this page' from the headings, previous and next, and a line that says which version they describe. Each page has its own address, title and description
- [x] `/licence/` in three parts: Font Fu's own licence (MIT or Apache-2.0, both texts); the libraries in the app from `fontfu-licenses.json`, with a field that filters them by name; the fonts of the demo from the demo's `licenses.json`, each with its licence text
- [x] /privacy/ in two parts, one page, plain words, a date. The site's part is written here: what the site collects (nothing by itself; the host's request logs) and that downloads come from GitHub. The app's part is not written a second time: build.mjs takes PRIVACY.md from the app repository at the tag of the release it builds from and shows its text, with the version it belongs to and a link to the file on GitHub (https://github.com/goranocokoljic/font-fu/blob/main/PRIVACY.md). With --offline the file comes from the folder; a missing PRIVACY.md fails the build like a missing asset.
- [x] a 404 page in the site's shell with a way home; old addresses are not needed, the site is new
- [x] every page works without scripts and has the same header and footer as the home page

### S5. Found and shared well (SEO, share images, icons)

Needs: S2 and S4.

- [x] every page has a title and a description of its own, written by hand in one file, a canonical address, `lang`, and one h1; the home page's are 'Font Fu: a free, open-source font manager for Windows, macOS and Linux' and a description of at most 155 characters
- [x] the words people search for are on the page as text, not only in pictures: font manager, Windows, macOS, Linux, free, open source, activate fonts, duplicates, Google Fonts, language support, variable fonts, command line, and 'MCP server (Model Context Protocol)' in the section for AI assistants
- [x] Open Graph and Twitter card tags on every page with the share image of the canvas (1200 × 630, PNG under 300 KB, made by a script from one HTML file so that it can be made again); the docs pages share one image with the page's title on it
- [x] structured data on the home page: `SoftwareApplication` with the name, the three systems, the category, price 0, the version and the release date written by build.mjs, the download address and the licence; it is valid JSON and a test checks these fields. Google's rich results test is not a condition: for an app it asks for user ratings, which Font Fu does not have and does not invent
- [x] the icons from docs/brand: favicon.svg, a 32 px .ico, the 180 px touch icon and a web manifest with 192 and 512 px; the small sizes use the heavier ff
- [x] `sitemap.xml` with every page and the date of its last change, `robots.txt` that allows everything but `/demo/` and names the sitemap; both are written by build.mjs
- [x] the build fails on a page without a title, a description, a canonical address or a share image, and on a link inside the site that leads nowhere
- [x] the README lists what the owner does once by hand: add the site to Google Search Console and Bing Webmaster Tools and give them the sitemap

## Done when

- The owner pushes a tag in the app repository, types the phone code, and within ten minutes the site shows the new version, three working download links, the demo, the docs and the licences, with no other hand work.
- A shared link shows the title, the description and the image in a chat app and on a social network.

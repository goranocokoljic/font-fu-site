# Font Fu website

The site at https://fontfu.app. Plain HTML and CSS, one small script, no framework.
`build.mjs` needs Node 22 and nothing installed.

The plan this follows is in [PLAN.md](PLAN.md).

## How it stays current

1. The app repository publishes a release. The release carries the installers under
   fixed names, `fontfu-demo.zip`, `fontfu-docs.zip` and `fontfu-licenses.json`.
2. The release sends a `release` signal here.
3. The `deploy` workflow runs `node build.mjs`, which reads the latest release, writes
   `dist/` and deploys it to Cloudflare.
4. A change to the site's own files is a push to `main` and runs the same workflow.

The app's part of the privacy page is `PRIVACY.md` of the app repository, at the tag of
that release. To change it, change that file there; it shows here with the next release.

The demo and the docs are never committed here. Until the app has a release with those
three files, the build stops and says what is missing: that is on purpose.

## Change a word

Edit the page in `src/` and push. The pages:

| File | Address |
|------|---------|
| `src/index.html` | `/` |
| `src/downloads.html` | `/downloads/` |
| `src/licence.html` | `/licence/` |
| `src/privacy.html` | `/privacy/` (the website's part only) |
| `src/404.html` | any address that does not exist |
| (from the release) | `/docs/` and `/docs/<page>/`, `/demo/` |

Each page file holds only what is between the header and the footer; those are in
`src/_layout.html`. Titles and descriptions for search engines and shared links are in
`src/site.json`, with the name of the app repository and the names of the three
download files. Styles are in `src/css/site.css`.

Values the build fills in: `{{version}}`, `{{date}}`, `{{downloads}}` (the three
buttons), `{{repo_url}}`, `{{release_url}}`.

## Visits and downloads

**Visits** are counted by Cloudflare Web Analytics, which uses no cookies, so the site needs
no consent banner. `src/site.json` says how it is switched on, and the Privacy page follows:

```
"visit_counter": { "cloudflare": "automatic" }
```

- `"cloudflare": "automatic"` (as now): Cloudflare adds its script to every page by itself.
  That is its own setting for the domain (dashboard → Web Analytics → `fontfu.app` → Manage
  site); the build adds nothing. Requests to `/cdn-cgi/rum` in the domain's traffic are that
  script reporting.
- `"cloudflare_token": "…32 characters…"`: the build adds the script itself. Use this only
  after choosing "Enable with JS Snippet installation" in Manage site, or every visit is
  counted twice. The build refuses to have both.
- `{}`: the site counts nothing. Switch it off in Manage site too.

The numbers are in the Cloudflare dashboard under Web Analytics. The domain's own Analytics
page is something else: it counts every request at Cloudflare's servers, bots included.

**Downloads by system** are not measured on the site at all. GitHub counts every download
of every file of a release:

```
node tools/downloads.mjs
```

"From the site's buttons" is the count of the three files with fixed names, which only
this site links to: the clicks on a download button that led to a download. It needs no
token for a few runs an hour; set `GITHUB_TOKEN` to run it more often.

## A system that is not ready yet

A download that should not be offered yet is marked in `src/site.json`:

```
"macos": { "label": "macOS", "file": "FontFu-macos.dmg", "coming_soon": true }
```

Its button then says "coming soon" and is not a link, a line under the buttons says why,
the downloads page lists none of its files, and the release need not carry the file.
Remove `"coming_soon": true` and push when the signed build is in a release.

## Run it on your computer

```
node build.mjs --offline sample-release   # build from the stand-in files in sample-release/
node tools/serve.mjs                      # then open http://localhost:4173
node --test                               # the tests
node build.mjs                            # build from the real latest release (needs one)
```

## Work on the docs

The docs are written in the app repository, in `docs/user/*.md` (the same pages feed the
Help menu of the app). To see them on the site before a release, with the app repository
beside this one:

```
node ../font-fu/scripts/docs/build-web.mjs --out .docs
node build.mjs --offline sample-release --docs .docs
node tools/serve.mjs
```

'On this page' lists the `headings` of `docs.json`; for a page without them it lists the h2
headings found in the page.

`--docs <folder>` takes the docs from that folder in place of the release's zip. Pictures
in its `img/` folder are served from `/docs/img/`. The
groups and their order are `WEB_GROUPS` in `scripts/docs/build-web.mjs` of the app
repository. `.docs/` is not committed.

## Dates in the sitemap

`sitemap.xml` gives each page the day of its last commit, or the day of the release when
that is later. The build asks git. Without git, or in a clone without its history, the
pages of `src/` have no date there; nothing else changes.

## What the build checks

It stops, with one sentence, when: the release has no version, a download file the
buttons point at is missing, the app has no `PRIVACY.md` at the tag of the release or it
uses Markdown that the build does not read, a zip does not match its SHA-256, a page has no title or
description, a link inside the site leads nowhere, the share image of a page is missing, or a file
is over 25 MB (the host's limit for one file).

## What a release must contain

| File | What the site does with it |
|------|----------------------------|
| `FontFu-windows-x64.exe`, `FontFu-macos.dmg`, `FontFu-linux-x86_64.AppImage` | the three buttons link to `…/releases/latest/download/<name>` |
| `fontfu-demo.zip` | unpacked to `/demo/`; needs `index.html`; `licenses.json` (`family`, `licence`, `text`) feeds the licence page |
| `fontfu-docs.zip` | what `build-web.mjs` writes: `docs.json` (`groups`: `title`, `pages`; `pages`: `slug`, `title`, `description`, `file`, `headings`) and one HTML fragment per page |
| `fontfu-licenses.json` | a list of `name`, `version`, `license`, `text` |
| `SHA256SUMS` | every file above is checked against it |

The tag of the release must hold `PRIVACY.md` in the top folder of the app repository.

Every other installer of the release is listed on `/downloads/` by itself.

## Set up once

- Cloudflare: the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in this
  repository, and the domain attached to the `fontfu-site` worker.
- App repository: a token that may send the `release` signal here.
- After the launch: add the site to Google Search Console and Bing Webmaster Tools and
  give them `https://fontfu.app/sitemap.xml`.

## When a deploy fails

Open the failed run. "Not built. …" names what is missing in the release; fix it there
and run the workflow again by hand (Actions → deploy → Run workflow). A failure in the
Cloudflare step is about the token or the account, not the site.

## Pictures and fonts

- The logo and icons come from `docs/brand/` of the app repository.
- The picture in the hero, `src/img/demo-poster.webp`, is a screenshot of the live demo at
  its start, at the size of the frame (1112 × 695, twice over). The deploy makes it again
  from the demo of each release (`tools/poster.mjs --dist`); the file kept here is what is
  shown when that step fails. To make it by hand: `node build.mjs`, then
  `node tools/poster.mjs <path of chrome>`.
- The share image `src/img/share.png` is made from `tools/share.html`; the command is
  at the top of that file.
- The share images of the docs pages are made by the build (`share.mjs`): one picture with
  the title of the page written on it. The picture and the letters are in `src/share/`; after
  a change to `tools/share-docs.html`, make them again with
  `node tools/share-docs.mjs <path of chrome>`. The letters are those of English and western
  European titles; the build stops at a title with any other.
- The fonts in `src/fonts/` are subsets (only the characters the site uses) of Inter,
  Space Grotesk, Newsreader, Fraunces, Cormorant, Bricolage Grotesque and JetBrains Mono,
  all under the SIL Open Font License; the licence texts are in `src/fonts/licenses/`.
  The site loads nothing from another host.

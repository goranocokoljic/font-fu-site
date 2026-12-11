# Font Fu website

The site at https://fontfu.app. Plain HTML and CSS, one small script, no framework.
`build.mjs` needs Node 22 and nothing installed.

The plan this follows is in [fontfu-site-plan.md](fontfu-site-plan.md).

## How it stays current

1. The app repository publishes a release. The release carries the installers under
   fixed names, `fontfu-demo.zip`, `fontfu-docs.zip` and `fontfu-licenses.json`.
2. The release sends a `release` signal here.
3. The `deploy` workflow runs `node build.mjs`, which reads the latest release, writes
   `dist/` and deploys it to Cloudflare.
4. A change to the site's own files is a push to `main` and runs the same workflow.

The demo and the docs are never committed here. Until the app has a release with those
three files, the build stops and says what is missing: that is on purpose.

## Change a word

Edit the page in `src/` and push. The pages:

| File | Address |
|------|---------|
| `src/index.html` | `/` |
| `src/downloads.html` | `/downloads/` |
| `src/licence.html` | `/licence/` |
| `src/privacy.html` | `/privacy/` |
| `src/404.html` | any address that does not exist |
| (from the release) | `/docs/…`, `/demo/` |

Each page file holds only what is between the header and the footer; those are in
`src/_layout.html`. Titles and descriptions for search engines and shared links are in
`src/site.json`, with the name of the app repository and the names of the three
download files. Styles are in `src/css/site.css`.

Values the build fills in: `{{version}}`, `{{date}}`, `{{downloads}}` (the three
buttons), `{{repo_url}}`, `{{release_url}}`.

## Run it on your computer

```
node build.mjs --offline sample-release   # build from the stand-in files in sample-release/
node tools/serve.mjs                      # then open http://localhost:4173
node --test                               # the tests
node build.mjs                            # build from the real latest release (needs one)
```

## What the build checks

It stops, with one sentence, when: the release has no version, a download file the
buttons point at is missing, a zip does not match its SHA-256, a page has no title or
description, a link inside the site leads nowhere, the share image is missing, or a file
is over 25 MB (the host's limit for one file).

## What a release must contain

| File | What the site does with it |
|------|----------------------------|
| `FontFu-windows-x64.exe`, `FontFu-macos.dmg`, `FontFu-linux-x86_64.AppImage` | the three buttons link to `…/releases/latest/download/<name>` |
| `fontfu-demo.zip` | unpacked to `/demo/`; needs `index.html`; `licenses.json` (`family`, `licence`, `text`) feeds the licence page |
| `fontfu-docs.zip` | `docs.json` (`pages`: `slug`, `title`, `file`, optional `description`) and one HTML fragment per page |
| `fontfu-licenses.json` | a list of `name`, `version`, `license`, `text` |
| `SHA256SUMS` | every file above is checked against it |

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
- The share image `src/img/share.png` is made from `tools/share.html`; the command is
  at the top of that file.
- The fonts in `src/fonts/` are subsets (only the characters the site uses) of Inter,
  Space Grotesk, Newsreader, Fraunces, Cormorant, Bricolage Grotesque and JetBrains Mono,
  all under the SIL Open Font License; the licence texts are in `src/fonts/licenses/`.
  The site loads nothing from another host.

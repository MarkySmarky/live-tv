# platforms/: one folder per TV brand

Everything that differs between TV makers lives here. The shared app in `app/` never mentions a
brand. `scripts/build.mjs <brand>` makes `dist/<brand>/` from `app/` plus this folder, and
`npm run tv` installs it. `test/platforms.test.mjs` checks every folder against the contract below,
automatically: a new folder is tested without editing any test.

```
platforms/<brand>/
  AGENTS.md          installing on this brand, for coding agents (CLAUDE.md beside it: `@AGENTS.md`)
  brand.json         what the brand is and how well it's supported
  platform.js        the in-app adapter (ES2016 classic script): sets App.Platform
  files/             copied into the package root: the TV's app manifest
  installer.mjs      find, check and install this brand's TVs (Node ES module)
  *.test.mjs         the brand's own tests (picked up by npm test)
  fixtures/          real answers recorded from a TV, for those tests
```

## brand.json

| Field | Type | Meaning |
|---|---|---|
| `name` | string | Shown in the README's table, e.g. `"Samsung"`. |
| `os` | string | e.g. `"Tizen"`. |
| `minVersion` | string | Oldest OS version it should work on. |
| `testedModels` | string[] | Real TVs it was tested on, e.g. `["2018 model (Tizen 4.0)"]`. |
| `status` | string | `supported`, `experimental` or `dev` (below). |
| `engine`, `package` | string | Optional notes: browser engine, package format. |

- **supported**: tested on a real TV, `testedModels` not empty, has `installer.mjs` and `files/`,
  listed in the README's table of TVs and in AGENTS.md (a test checks).
- **experimental**: has `installer.mjs` and `files/`; may not be tested on a real TV yet.
- **dev**: not a TV (`browser`, used by `npm run serve`, Playwright and CI). No installer.

## The adapter: `App.Platform` (platform.js)

Runs on the TV, so: ES2016, a classic script (no modules), no network, no inline code.

| Member | Type | Meaning |
|---|---|---|
| `id` | string | The folder name. |
| `keys` | `{ keyCode: action }` | The brand's remote codes. Actions: `back`, `chup`, `chdown`, `fav` (all four required), `red`, `green`, `blue`. Arrows (37–40) and OK (13) are shared; don't map them. |
| `registerKeys(win)` | function | Ask the TV for buttons it only sends on request (Samsung). Must not throw on any `win`. |
| `exit(win)` | function | Leave the app. |
| `onResume(win, fn)` | function | Call `fn` when the TV brings the running app back to the front (LG `webOSRelaunch`). May do nothing. |
| `startBehind` | number, optional | Start a live channel that comes in pieces of 2 s or less this many seconds behind live. For a TV that otherwise waits long for its first picture (Samsung: 10 s became 2.5). Left out, the TV chooses: on an LG the jump makes the start slower. |

## The installer (installer.mjs)

Runs on the computer. Every side effect goes through `ctx.run` and `ctx.net`, so tests pass fakes and
nothing touches a real TV.

| Export | Signature | Meaning |
|---|---|---|
| `detect` | `(ip, net) → Promise<{ brand, ip, model, name, notes } \| null>` | Is there a TV of this brand at `ip`? |
| `checks` | `(ctx) → Promise<Check[]>` | Prerequisites in order; stop after the first failure that blocks the rest. |
| `install` | `(ctx) → Promise<void>` | Package, sign if needed, install **over** the existing app (never uninstall: that wipes favorites), launch. |
| `remote` | `(ctx, keys) → Promise<void>` | Optional: press remote buttons over the network. |
| `inspect` | `(ctx, port) → Promise<{ base, match, stop() }>` | Optional, for `tv speed`: the TV browser's DevTools on this computer's `port`, without opening or closing the app. `base` is its address, `match` a part of the app page's address. |
| `safety` | `{ shared, after }` | Optional texts, in plain words. `shared`: what the person should know before installing on a TV in an office or another shared place. `after`: what to close on the TV after an install, or what to leave as it is. |
| `apk` | `true` | Optional: the package is an APK, so `--apk` (install a ready one) and `--package-only` (only build it) work. |
| `reopen` | `(ctx) → Promise<void>` | Optional, for `tv speed`: close the app and open it again. |

- `ctx = { tv, distDir, stateDir, run, net, log, opts }`. `stateDir` is `~/.livetv/<brand>/` for
  certificates, keys and tokens (files mode 600). `opts` holds flags such as `passphrase`.
- `run(cmd, args, { env, input })` → `{ code, stdout, stderr }`. `net`: `http(url)`, `ssdp()`,
  `tcpOpen(ip, port)`, `localAddressFor(ip)`, and optionally `download(url, file)` (follows redirects,
  throws unless 200).
- `inspect` also gets `ctx.start(cmd, args)` → `{ stop() }`, for a program that keeps running.
- A **Check** is `{ id, ok, detail, fix, who }`. `who` is `"agent"` when the agent can run `fix`
  itself, `"human"` when the person at the TV must do it (write `fix` so it can be read out).
- What a TV says about itself (name, model) goes through `plain()` from `scripts/plain.mjs`: any device on the network can claim any
  name, and a coding agent reads it.
- Secrets (passwords, passphrases, tokens) never go in `log`, in a returned value, or in the repo.
- Throw an `Error` with `e.who = 'human'` when the person must act (the CLI exits 2).

## Growing the contract

Both contracts are closed: the contract test fails on any member or export not listed here. If your
TV needs more (a playback workaround, a different video API), first send a small pull request that
adds an **optional** hook: documented in this file, given a do-nothing default in the shared code,
with its own test. Then your brand's pull request uses it.

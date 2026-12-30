# Speed readout

Shows on the TV how fast Live TV really is there. The speed checks (`npm run perf`) run in a computer's browser, so they
catch the app getting slower but can't say how a TV feels.

It is **not part of the app people install**: only a build made with `--speed` has it. That build is Live TV itself, with the
same id, so it replaces the app on the TV and favorites stay. Put the normal app back the same way, without `--speed`.

```sh
npm run tv -- install <lg|samsung|android> --tv <ip> --speed
```

`--speed` needs a build from this folder, so it can't be used with Android's `--apk`. An Android device that has the
ready-made APK won't take a build from this computer (another signing key): don't remove the app for it, or its favorites go too.

## By itself (LG)

```sh
npm run tv -- speed lg --tv <ip> --baseline origin/main
```

Measures two versions on the TV, one after the other: that git version, and this folder (only this folder without
`--baseline`). For each it installs a build with the readout, times the start after installing and three reopened ones, then
presses the same buttons: Home, the menu, countries, a long list, the radio dial and channels in full screen. The presses
are silent; an app set to open on the last channel can be heard while it starts. It takes about 3 minutes for each version. The
numbers are printed side by side and saved in `~/.livetv/lg/speed/`. Favorites, settings and the presses' history are put back.

### Trying ideas on the TV

```sh
npm run tv -- speed lg --tv <ip> --try ideas.json --part list
```

Installs one build and presses the same buttons again for each idea, without a build in between. The first row is the app as it
is. It also prints what the TV's browser worked on in each round (decoding pictures, drawing, scripts).

```json
[{ "name": "no logos", "css": ".tile img { display: none }" },
 { "name": "still", "js": "App.ctx.store.setChoice('homePicture', 'still')" }]
```

- `--part` is one of `home`, `live` (Home, waiting for a picture before each press), `menu`, `countries`, `list`, `dial`, `player`.
- `--baseline <ref>` tries the ideas on that version instead of this folder.
- An idea may change a setting: what the person saved is put back after each. A screen that is already open doesn't notice a
  changed setting by itself.
- `--anyway` starts even when Live TV is closed. Only when the person said that the TV is free.

At the end the app **built from this folder**, without the readout, is on the TV. It refuses to start while Live TV plays a
channel or a station, but can't see that somebody watches something else on the TV: ask first.

These are presses made inside the app: the remote's own delay isn't in them. How to go from the numbers to a faster app is in
[the tv-speed skill](../../.claude/skills/tv-speed/SKILL.md). A brand can be measured this way once its installer has
`inspect` and `reopen` ([contract](../../platforms/README.md)).

`node tools/speed/trace.mjs [git ref] [--css '<rules>']` looks for the cause on the computer: layouts, paints and pieces drawn
for each action, in that version and in this folder. It covers the start, Home, the menu, a list, full screen and the radio dial, not Countries.

## By hand, on any TV

1. Open the app and move around Home: along a row, up and down, then hold a button.
2. Open a country and hold Down in its list.
3. Play a channel and press CH+ a few times.
4. Take a photo of the black box at the top.

## What it says

| Line | Meaning |
|---|---|
| Start | From opening the page to the first screen. The TV's own time to open the app isn't in it. |
| `home`, `menu`, `player`… | For each screen, and the side menu: from a press to the next picture (usual and slowest of the last 200), how many frames a second were drawn while things moved, and the longest time without a new frame. |
| Channels | From starting a channel to its picture, previews included. Mostly the station and the network. |

A press under 100 ms feels instant. 60 frames a second is as smooth as a TV gets. The box is drawn only when the remote has
been quiet for a moment, so it doesn't slow down what it measures. Nothing is sent anywhere.

To see it on a computer: `node scripts/build.mjs browser --speed && node scripts/serve.mjs 8080 dist/browser`.

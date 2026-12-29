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

## What to do on the TV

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

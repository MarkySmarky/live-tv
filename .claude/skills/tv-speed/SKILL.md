---
name: tv-speed
description: Use when Live TV feels slow, freezes, stutters or starts slowly on a TV, when someone asks to make the app faster or smoother, or to check whether a change made it faster or slower on a real TV.
---

# Making Live TV faster

Measure on the TV, find the cause on the computer, fix one thing, measure again. **The TV decides, not the computer:** a
computer hides most of what makes a TV slow, and a guess about the cause is usually wrong.

One command does the measuring. It installs a version, times its starts, presses the same buttons every time, reads the
numbers, and does the same for this folder. Then it prints both side by side:

```sh
npm run tv -- speed <brand> --tv <ip> --baseline origin/main --json
```

- About 3 minutes for each version. Give it 15 minutes before a timeout, or run it in the background.
- At the end the app **built from this folder** is on the TV, without the speed readout. If the run was killed, or you undo a
  change later, run `npm run tv -- install <brand> --tv <ip>` from the folder with the version that should stay.
- Exit `2`: a person has to do something (`checks` with a `fix`, or `error`: somebody is watching). Tell them, and wait.
  Exit `1`: read `error`. "Can't be measured by itself": that brand needs a person and a photo, see
  [tools/speed/README.md](../../../tools/speed/README.md).

## Before the first run

1. **Ask the person once, before they go away:** "May I install test versions on <TV> while I work on speed? The app restarts
   and takes over the screen for a few minutes each time, so nobody can watch then." Only the TV they named. While you wait,
   do the computer part (steps 3 to 5). Without a yes, nothing goes on the TV.
2. `git fetch origin`, then work in your own git worktree, from the version the person uses. Run `npm install` in it.
3. Get the TV ready as in [AGENTS.md](../../../AGENTS.md): `find`, then `doctor`.
4. If the box with numbers is on the TV and you need them, ask for a photo first: every install and restart erases them.

## The loop

1. **Measure before you change anything**, with the command above. In an unchanged folder both columns are the same version,
   so the difference between them is what chance does.
2. **Start with what the person complained about.** Otherwise the worst number they would notice: start, slowest press,
   longest stop, frames a second.
3. **Find the cause** on the computer: `node tools/speed/trace.mjs` counts layouts, paints and pieces drawn for each action,
   for `origin/main` and this folder. Try a CSS idea before you write it: `--css '.menu { transition: none }'` (not for the
   start). Trust the counts; its times are the computer's. For a slow start, time the steps (read, parse, draw) apart.
   When the counts don't explain it, let the TV say: `npm run tv -- speed <brand> --tv <ip> --try ideas.json --part list` tries
   CSS and JavaScript ideas there without a build for each. Hide one thing at a time ([how](../../../tools/speed/README.md)).
4. **Write the failing check first**, in `e2e/performance.spec.mjs`: a count (layouts for each press) is steadier than a time.
5. **Fix that one thing.** Then the checks in AGENTS.md under "Before you say it's done", e2e and perf one after the other.
6. **Measure again.** Better by more than chance: commit. The same or worse: undo it, and go back to step 3.
7. **Stop when** every usual press is under 100 ms, no stop is over 100 ms, and movement is near 60 frames a second. Also stop
   when three fixes in a row changed nothing on the TV: report that, with what you ruled out. "Channels" is mostly the
   station and the network.

The app is at its size limit, so a fix usually has to remove code: look for the animation, copy or special case that made it
slow. If it can't fit, ask the person.

## What usually helps

| Slow | Look for |
|---|---|
| Start | Reading and parsing the whole channel list before the first screen; opening animations; waiting for pictures |
| A press | Layout read after a write (`getBoundingClientRect`, `offsetWidth` in a loop); rebuilding a list where moving the focus is enough |
| Frames a second | Anything that animates other than `transform` and `opacity`; large shadows; many layers; something that never stops moving |
| A long stop | One long piece of work: split it, or do it after the picture; a huge logo being decoded; work on every press that could wait until the focus rests |

## Never

- Uninstall the app from a TV: favorites go with it. Installing over it keeps them.
- Raise a speed or size limit, or undo a row of "Decisions that stay", without asking the person.
- Compare a first start after installing with a reopened one, or two sessions in which a person pressed different buttons.
- Put a TV's address, serial, passphrase or channel names in the repo, a pull request or a report.

## Report

Lead with what the person will feel, then a small table: before, after, on which TV. Then which version is on the TV now, what
is still slow, and what you did not measure. Say it when a number got worse.

# Samsung (Tizen)

The steps for every TV are in the root [AGENTS.md](../../AGENTS.md); this is what differs here.

## Installing

- Samsung's tools run in a container, so you need Docker or Colima (doctor gives the command).
- The person turns on Developer Mode with **Apps → 1 2 3 4 5**. If their remote has no number buttons, you can press them:
  `npm run tv -- remote samsung --tv <ip> KEY_1 KEY_2 KEY_3 KEY_4 KEY_5` (the TV asks once to allow "Live TV").
- The **Host PC IP** they enter must be this computer's address (doctor says which). With Hebrew or Arabic menus the boxes may
  count from the right: on a 2021 TV, 192.0.2.70 had to read **70 · 2 · 0 · 192** from left to right. The arrows weren't swapped.
- You can type the address too: one box per `remote` call, and ask what the box shows before the next one. A box doesn't pass on
  to the next by itself (`KEY_RIGHT` does), and a full box ignores more digits until you leave it and come back.
- The TV keeps the address only after OK **and** a full restart: hold Power until it turns off and on (a short press is standby).
  Until then `doctor` shows the old one. Don't send the person through the boxes again before that.
- Keep the signing certificate in `~/.livetv/samsung/`: Samsung only accepts updates signed by the same one.

## If there is no signing certificate

Samsung's developer authority in the tools image ended on 1 January 2027, so a **first** install can't make a certificate: `doctor` stops at `certificate`. Updates
with a certificate that is already in `~/.livetv/samsung/` don't go through that step.

- A certificate made before that day can still work: a 2021 TV (Tizen 6.0) took one that had ended. Ask the person whether they have
  one, for instance in Tizen Studio.
- Samsung's newer authority is in a current Tizen Studio, but [some TVs refuse it](https://github.com/Samsung/Tizen.Issues/issues/126).
- Never uninstall Live TV to get past a certificate the TV refuses: favorites go with it. Ask the person.

## Looking for what is slow

`tv speed` doesn't work here yet. With Live TV closed (`sdb shell 0 was_kill LiveTVapp1.LiveTV`; plain `kill` hangs the connection),
`sdb shell 0 debug LiveTVapp1.LiveTV` opens it and prints a port. After `sdb forward tcp:<port> tcp:<port>` the TV's DevTools are on
that port of this computer, for `scripts/devtools.mjs`. It restarts the app: ask the person first. Screenshots don't work.

App id, never to change: `LiveTVapp1.LiveTV`.

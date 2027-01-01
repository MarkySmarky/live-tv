# Changelog

What changed for the people who watch, and for those who build the app. Versions are `major.minor.patch`: **major** when
updating needs something from you, **minor** for something new, **patch** for fixes. How to update:
[docs/adapting.md](docs/adapting.md#keep-your-changes-and-still-get-updates).

## Unreleased

**Safer on shared networks**
- The app only contacts addresses on the internet, never ones on the network the TV is on. A channel from a server in your own
  home no longer plays.
- Installing asks once whether the TV is at home or shared, such as in an office, and says at the end what to close on the TV:
  `npm run tv -- install` takes `--place home` or `--place shared`, and `--tv` takes only an IP address.
- A guide for [offices and other shared places](docs/offices.md): which TV, rules for the network and for coding agents.
- `npm run serve` answers only the computer it runs on.
- The Samsung network remote sends its saved permission only to the TV that gave it, not to another device that got the TV's
  address. After this update the TV asks to allow "Live TV" once more.

**On the TV**
- A new Home, like TV: the channel you're on plays across the whole screen, silent, with its name and programme, your
  channels below and the next row peeking in. Left opens the menu and the green button turns the sound on. In Settings: the
  picture moving or still, its sound, the size of the name, the programme, the radio player, the menu always shown, or the
  Home with rows as before. A TV that gets slow with the picture moving gets a still one by itself.
  While a channel loads, light runs through its name.
- Samsung: channels that come in 2-second pieces start in about 3 seconds, not 10. They play about 16 seconds behind live.
- A channel that is slow to start is no longer called off air too early: when its server is alive and it has no other address,
  it gets 10 more seconds. On a 2021 Samsung some channels need 12 seconds for their first picture.
- On Home the show that is on is the headline, with the channel above it and what is next below. Rows move by whole cards.
- The channel list over a full-screen channel looks like Home: its cards, with the name above them. The programmes before and
  after show as picture cards by themselves, and the picture stays visible behind.
- The channels of a country or a category, and Favorites, stand over the whole screen too: the channel you're on plays behind
  them, each has its logo and what is on now, and the name and the programme are low on the right.
- Every shape of screen: on one wider or taller than a TV (a car's, a projector), Home's picture fills it, the app stands in the
  middle, and the menu and the hints go on to the edges.
- A new top on Home: the greeting, the weather, the time and the date in one size, instead of a huge clock. Settings chooses
  the weather's town, Celsius or Fahrenheit, and only now or the next days too.
- Settings has a group for the clock and the weather: 12 or 24 hours, with the date, only the time, or no clock.
- Moving through Home, channel lists and Countries is lighter work for the TV, most of all on older ones.
- Holding Down in a long channel list no longer freezes, and the picture follows when you stop on a channel.
- Opening the menu on Home and turning the radio dial no longer freeze TVs that are slow to draw.
- On newer Samsung TVs the app's icon shows its picture again, and the channel list is prepared in the background, as on other TVs.
- Home's picture keeps filling the screen when the screen's shape changes while it plays, as when a car's Android hides its bars.
- A channel list that arrives while you are in another app no longer starts a picture behind it.
- A channel that only didn't answer loses its "May be off-air" mark after half an hour, not three days.
- A radio station that leads to an address on the TV's own network is refused, as a channel is.

**For people who build it**
- The package a TV gets has no comment lines or indents, so there is less to read at every start. The size limit went down with it.
- `npm run tv -- speed lg --tv <ip> --try <ideas.json>` tries CSS and JavaScript ideas on the TV without a build for each.
- `npm run tv` refuses an option it doesn't know, and `--apk` and `--package-only` for a TV that isn't Android.
  `--package-only` no longer says that the app is on the TV.
- Samsung: `doctor` says at once when the signing certificate is missing, which Samsung's tools can't make since 1 January 2027.
  The network remote no longer hangs when the TV doesn't answer.

## 1.1.0

**On the TV**
- Faster: Home shows before the full channel list is read, the opening screen holds still, the side menu opens at once, and
  moving around Home draws much less.
- Search finds a channel by its other names too, when the channel list has them.
- Search finds shows on now or in the next hours, on the Israeli channels that have a TV guide.
- Home and Radio: the title and the button hints start on the same line as the cards, as the clock ends where they end.
- Flags fill their circles and cards again, on Home, Radio, Countries and in search. They stood too far to the right.
- Radio: bars dance on the dial's scale whenever a station is heard, and the player on Home has bigger ones too.
- Android: the big play sign behind the screens, and in the preview before a channel plays, is gone.
- LG: a ready-made package, `LiveTV.ipk`, to install with an app instead of commands: [how](docs/install.md#with-an-app-no-commands).
- LG TVs from 2018 and 2019 (webOS 4) can try the app. Experimental: it isn't tested on a real one yet.

**For people who build it**
- `npm run tv -- install <brand> --tv <ip> --speed` shows on the TV how fast the app is there: [how](tools/speed/README.md).
- `npm run tv -- speed lg --tv <ip>` measures the app on an LG by itself and compares two versions. The
  [tv-speed skill](.claude/skills/tv-speed/SKILL.md) tells an agent how to make the app faster with it.
- Every version is now a [release](https://github.com/MarkySmarky/live-tv/releases) with its notes, `LiveTV.apk` and
  `LiveTV.ipk`. `--apk latest` installs the newest release, no longer the last merge, and Android shows its version.
- The speed checks also cover moving around Home and changing channels in full screen.

## 1.0.0

The first numbered version.

**On the TV**
- About 10,000 live channels by country and category, with search, favorites, previews and other sources when one fails.
- Radio: a country's stations on a dial, and a station that plays on while you browse.
- Seven themes, a Home you arrange yourself, and settings for how the app starts, looks and plays.
- LG (webOS 5+) and Samsung (Tizen 4.0+). Android TV, Google TV, Fire TV and Android car head units are experimental.

**For people who build it**
- `npm run tv` finds the TV, says what is missing and who fixes it, and installs or updates the app.
- **LG, if you installed before this version:** LG's own tools are no longer part of `npm install`. The next install stops
  once and shows the command that fetches them. The TV's registration and key stay.
- Node.js 22 or newer.
- The README starts with the one sentence to give your agent. Installing by hand has [its own page](docs/install.md).
- Guides for coding agents in each folder, and [how to make the app yours](docs/adapting.md).

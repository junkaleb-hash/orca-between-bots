// The same made-up team at work in English. No real bot, letter or path belongs here.
import { CHATS, JUNIPER, OLD_CHAT, type Telling } from './telling.ts'

const PLANTS = ['Monstera', 'Fiddle-leaf fig', 'Snake plant', 'Pothos', 'Mint', 'Rubber plant', 'Asparagus fern', 'Silver queen']

const LONG_LETTER = `The migration plan is done, please update the “Data and backups” chapter to match. Short version first, details below.

## Short version

- People **don’t have to do anything**. The new version moves everything in the background.
- They can keep logging while it runs. Nothing gets lost.
- The only thing they’ll notice: the first launch takes *1 to 3 seconds* longer.

## Why bother

Right now every plant is its own file, so somebody with 200 plants waits for 200 reads on the home screen. With one database it’s a single read:

| Plants | Today | After |
| --- | --- | --- |
| 20 | 0.3 s | 0.2 s |
| 200 | 2.8 s | 0.2 s |
| 1000 | 14 s | 0.4 s |

## Three steps

1. On first launch, open the old files **read-only** and copy them into \`garden.db\` one plant at a time.
2. Compare the number of entries and the last watering for each plant. If anything is off, stop and keep the old files.
3. Once everything checks out, rename the old files to \`*.bak\` and keep them for 30 days.

> If step 2 stops, people still see their old data and the app works as before. It simply tries again next time.

\`\`\`ts
for (const plant of await legacy.plants()) {
  const copied = await garden.import(plant)
  if (copied.records !== plant.records) throw new Mismatch(plant.id)
}
\`\`\`

## What changes in the help center

- [x] “Where are my backups?”: new path
- [ ] “Moving to a new phone”: one step less, new screenshots
- [ ] “Can I get a deleted plant back?”: 30 days instead of 7

The design doc is at https://example.com/garden/migration and wins if the two disagree.

## Every plant I checked

${Array.from({ length: 96 }, (_, index) => {
  const count = 12 + ((index * 37) % 180)
  return `${index + 1}. **${PLANTS[index % PLANTS.length]}**: ${count} entries before, ${count} after, last watered March ${1 + (index % 17)}, same time in both. Spot-checked the ${index % 3 === 0 ? 'photos and notes' : 'reminder rules'}, no difference. Read in ${8 + (index % 9)} ms.`
}).join('\n')}

I kept the script and its raw output, just ask if you want them.`

export const en: Telling = {
  bots: {
    qinghe: 'Clover',
    shiliu: 'Pomelo',
    yunque: 'Wren',
    modou: 'Inkwell',
    [JUNIPER]: 'Juniper',
    haita: 'Otter',
    captain: 'Weekly Release Captain',
    yantai: 'Slate',
    lead: 'Garden Lead',
    moss: 'Moss Keeper',
    fern: 'Dr. Fern',
    huanpen: 'Spring Repotting Campaign Helpdesk Assistant',
    xiaoman1: 'Poppy (Support)',
    xiaoman2: 'Poppy (Data)',
    dengta: 'Beacon',
    xinge: 'Pigeon',
    longest: 'Donaudampfschifffahrtskapitaen',
    xinmiao: 'Sprout',
    dukou: 'Ferry',
    fengling: 'Chime'
  },
  cards: {
    startup: 'Pick one of three launch screens',
    release: '3.9 freeze: loose ends, release notes, on-call',
    soil: 'Backfill soil moisture for existing users',
    push: '8 am watering reminders show up at 10 wherever clocks just changed. Find out why and fix it',
    database: 'Move from one file per plant to a single database: the steps, how to roll back, whether old versions still open, which help pages change and which screenshots need a retake',
    cert: 'Renew the certificate for the image domain',
    probe: 'Run the monthly export at night, watch API latency',
    disk: 'Free up disk space on the image server',
    thumbs: 'Generate thumbnails on demand',
    skipped: 'Agree on what “skipped” counts as',
    letters: 'Sort this week’s user mail',
    icon: 'Spring version of the app icon',
    extreme: 'Replace “bright indirect light” with something people understand, everywhere at once: plant guide, reminders, repotting calendar, home screen widget and share cards, then retake the screenshots'
  },
  standing: {
    startup: { note: null, questions: [] },
    release: { note: 'Two loose ends left: the reminder fix lands tonight and the dark launch screen moves to 3.10. Release notes are final by Thursday noon.', questions: [] },
    push: { note: 'The fix is merged and all tests pass. Only the note to users is open.', questions: ['Should we send the 214 affected users a short note?'] },
    database: { note: 'The migration is merged, behind a switch that is off.', questions: ['Do the 30 days start when the move finishes, or when the new version is first opened?', 'Turn it on the day of the freeze, or after three quiet days in production?'] },
    extreme: { note: 'The guide is done, reminders and calendar have two spots left each, the widget waits for new art, and all screenshots get retaken on Thursday.', questions: ['Do we go with “bright, but out of the sun” or “within three feet of a window”? And does the store page change too?'] },
    icon: { note: 'Both versions are drawn, each with its own store screenshots.', questions: ['Should the spring icon run for April only and switch back by itself in May, or stay from 3.9 until the summer one is ready?'] },
    cert: { note: 'The rerun worked. The new certificate is good until June 25.', questions: ['Revoke the old certificate now, or let it expire?'] },
    probe: { note: 'Two quiet nights. Latency is back to normal.', questions: [] },
    disk: { note: 'Done, the disk is back to 61%.', questions: ['Is three months the rule from now on, or should I ask each time?'] },
    thumbs: { note: 'A week of testing uses 40% less disk.', questions: ['Delete the old thumbnails as well and let them come back on demand?'] },
    skipped: { note: 'The two reports are 6% apart.', questions: ['Does a skipped watering count as done or not?'] }
  },
  answered: 'Got the answer, going with that.',
  routine: {
    parts: ['reminders', 'the photo album', 'soil moisture', 'the repotting calendar', 'the widget', 'offline logging', 'the plant guide', 'share cards', 'weather sync', 'family sharing', 'backup export', 'dark mode'],
    exchanges: [
      [(part) => `Did we settle on the empty state for ${part}?`, 'Yes, the short one: “Nothing here yet. Water something!”\n\nThe long one got cut off halfway.'],
      [(part) => `Get ${part} to open in under a second`, 'Down to 0.7 s, mostly from reading one file less.\n\nOn old phones it’s 0.9 s, so still under a second.'],
      [(part) => `Does ${part} fit on a 320 px screen?`, 'No, the second line drops out. Fixing it tonight.'],
      [(part) => `Is ${part} going out with 3.9?`, 'No, it still needs a round on real phones. Let’s do 3.9.1, a week later.'],
      [(part) => `Add a regression test for ${part} so this doesn’t bite us again`, 'Added two, one online and one offline. Both run in CI.'],
      [(part) => `Is the feedback on ${part} sorted yet?`, 'Sorted. 21 of 37 say the same thing: they can’t find it.'],
      [(part) => `Are we missing two fields in the events for ${part}?`, 'We were: `source` and `plant_count`. Both are in, tomorrow’s data will have them.'],
      [(part) => `Is there a typo in the German text for ${part}?`, 'There was, “Giesen” instead of “Gießen”. Fixed, ships with the next version.'],
      [(part) => `Keep ${part} switched off until we’ve seen the beta numbers`, 'It’s off. The 5% in the beta still have it, numbers on Thursday.'],
      [(part) => `Are this week’s numbers for ${part} in?`, 'They are. 12% more people used it than last week, next-day return is flat.']
    ],
    context: 'You have the background from last time, I only need a yes or no here.',
    icon: 'Do we switch the app icon to the spring version?'
  },
  crowd: {
    ask: ['Any “bright indirect light” left on your side? Can it all be gone today?', 'Ping me when it’s done.'],
    done: 'All gone, 14 places in total. Screenshots still need a retake.',
    promise: 'On it. I’ll be done today and will post here.'
  },
  incoming: [
    'Close it and open a new one. The note can wait, and nobody looks at old items.',
    ['Should the leaf on the launch screen point left or right?', 'Right covers the date, so I’d go left.'],
    ['New item is up, the note waits for a yes', 'The old one is closed.']
  ],
  stories: {
    main: [
      'Went back to last month’s thread. We’ve seen the Thursday numbers since, so it can go to everyone.',
      ['#205: Find out why reminders arrive late, before the freeze', 'Three people got their 8 am watering reminder at 10. All of them live where the clocks just changed. Please find the cause and fix it, ideally merged by tomorrow.'],
      'On it. I’ll reproduce it first and tell you tonight.',
      'Found it: reminders are stored in UTC and converted with the offset from **the day you signed up**.\n\nWhen the clocks change you’re an hour off, and the push queue adds another one.',
      ['Can we backfill soil moisture from old entries?', 'The new home screen shows soil moisture for each plant, but entries from before February don’t have it.\n\nTwo questions:\n\n1. Can we estimate it from **days between waterings plus the weather**?\n2. How far off would we be? Above 15% I’d rather not show it.'],
      ['Widget icon disappears on light wallpapers. Add an outline?', 'On a light wallpaper you can barely see the drop. Two ways out:\n\n- **Outline**: a dark 1 px line, one small change\n- **Backdrop**: a dark see-through tile, which hides the wallpaper\n\nI’d go with the first. You?'],
      'We can, and we’d be about 9% off, so let’s show it.\n\nI tried it on 60 plants with a full history:\n\n| Plants | Count | Average error |\n| --- | --- | --- |\n| Pothos, monstera | 28 | 6% |\n| Mint, asparagus fern | 19 | 9% |\n| Succulents, cacti | 13 | 14% |\n\nSucculents are close to your limit, so I’d label those “estimated”. The script is /home/garden/projects/leaf/scripts/backfill-soil.ts and takes about 4 minutes.',
      'Outline, but not pure black.\n\nTake the blue of the drop, darken it to `35%`, 1 px wide, and only on light wallpapers.',
      ['#31 3.9 freezes Friday at 8 pm, please wrap up', 'We freeze on Friday the 20th at 8 pm. Drop me a line with:\n\n- what you still have open\n- what won’t make it and moves to 3.10\n\nAfter that only fixes for **crashes and data loss** go in.'],
      'Only the reminder fix is open and it lands tonight. The dark launch screen won’t make it, so 3.10 for that.',
      ['Work is done but one question is still open. Close the item?', 'The reminder fix is merged and all tests pass.\n\nOne thing left: do we send the 214 affected users a note? That’s not ours to decide. Do I keep the item open for it, or close it and start a new one?']
    ],
    sketch: [
      ['Three ideas for the launch screen, which one first?', 'A watering can, a window sill, a single new leaf. There’s a sketch of each.'],
      'Looked at all three: the leaf. The can looks like a tool, and the sill turns to mush on small screens.',
      ['Should the leaf have a drop on it? item:67 doesn’t say', `With a drop it feels freshly watered, but it gets close to the widget icon.\n\nBoth sketches are in chat:${CHATS.yunque}.`]
    ],
    watch: [['Can you watch the servers on freeze night? Wake Inkwell if anything breaks', 'Friday 8 pm to Saturday noon.'], 'Sure, the rota is updated.'],
    wording: [
      ['Is “Your garden packs its own bags” too cute for the first line?', 'I’m worried nobody will know what actually changed.'],
      ['Do we use the same first line on the store page?', 'People might take it for an ad there.'],
      'Not too cute, but follow it with “and opens faster”. Benefit first, reason second.'
    ],
    store: [['Release notes for 3.9: who signs off?', 'I need one name by Thursday noon.'], 'I will. You’ll have them before Thursday noon.'],
    support: [['What are the top three questions this week?', 'I want them at the top of the new help center.'], 'Late reminders, missing history after switching phones, and how often to water a succulent.'],
    library: [
      ['When do we flip the switch for the new database?', 'The code is merged, the switch is off.'],
      'After three days of 3.9 without a new crash.',
      ['Could we flip it on freeze day instead?', 'We’ve run it ourselves for two weeks and haven’t lost a single entry. If it goes on early, we have real numbers by the weekend.']
    ],
    server: [['[#31] Does the server freeze at 8 pm too?', 'The app freezes on Friday at 8 pm. Are you in or out?']],
    migration: [
      ['Is there a plainer way to say “bright indirect light”?', 'The guide says it in more than 40 places, and support tells me people don’t get it.\n\nAnything that needs no explaining?'],
      'Say “bright, but out of the sun”. A bit longer, and nobody has to ask.',
      ['Move from one file per plant to a single database: the steps, how to roll back, whether old versions still open, which help pages change and which screenshots need a retake. It’s all in here, please update “Data and backups” from it', LONG_LETTER],
      `Done, all three pages are updated. Screenshots after the freeze.\n\nOne thing to confirm: do the 30 days start **when the move finishes** or **when the new version is first opened**? I went with the first for now.\n\n- We talked it through in chat:${CHATS.modou}\n- Last year’s draft is in orca_session_id:${OLD_CHAT}\n- For reference: https://example.com/help/2026/backup/reference-pages?view=grid&sort=updated&page=8841207\n\nThe changes are tracked in item:849 and bot:${JUNIPER} knows.`,
      ['What if an old version opens the new database? Worth a line in the help center?', 'It can’t, it says “Please update first”. The old files are still there, so nothing is lost.\n\nShould the help center mention it?'],
      'Yes, as the first question: “Old phone won’t open the app after the update? Update the app there too.”'
    ],
    crash: [
      ['Cut 3.8.2 and submit to both stores before noon', 'Build 4127 is green. Please submit it to both stores and paste the review links here.'],
      'Submitted, both are in review. The App Store says about a day, the other one should answer today.',
      ['iOS 3.8.2 crash-free is down to 99.1%. Pause the rollout?', 'We’re at **20%**. Crash-free sessions went from 99.8% to 99.1%, nearly all of it on iPads opening the album in landscape.\n\n- Go on: 50% by tonight\n- Pause: nothing changes for those who have it\n\nI need a yes or no.']
    ],
    moss: [
      ['How far along are the 3.9 release notes?', 'They have to be final by Thursday noon, long and short version.'],
      `The draft is in /home/garden/projects/leaf/release/notes-3.9.md and the long version is done.\n\nThe short one still lacks the bit about the database. I’m waiting for the wording in chat:${OLD_CHAT}.`,
      [`Finish the short version with the wording from ${OLD_CHAT}`, 'We settled on “Your garden packs its own bags.” Don’t mention a database.'],
      'Finished. Both are ready to go.',
      ['Should “What’s new” on the store page say the same?', 'It still has the text for 3.8. If we change it, it goes in before the freeze on Friday.']
    ],
    fern: [['Four reasons for yellow leaves. Can each get its own drawing?', 'Too much water, too little, too much sun, not enough food.'], 'Sure, by Friday. I’ll draw the same leaf four times so you can compare.'],
    cert: [
      ['Is the API back to normal now that the export runs at 4 am?', 'The monthly export moved to 4 am last night. Could you check whether latency around 10 pm has recovered?'],
      'It has. P95 at 10 pm is 176 ms.\n\nThe peak at 4 am was 310 ms, no alerts.',
      ['The image domain’s certificate runs out in 9 days. How do we renew it?', '`img.example.com` expires on March 27, and the automatic renewal failed last week. Do I run it again, or do you swap it by hand?'],
      'Just run it again. Last time the DNS check timed out, and that record is fixed now.',
      ['Tighten the alerts from Friday 7 pm and keep an eye on them until Saturday noon', 'We freeze 3.9. Nothing changes on the server, but please go one step tighter until Saturday noon.'],
      'Set. Tighter from Friday 7 pm, back to normal Saturday noon.\n\nIt only wakes somebody if errors go above 0.5%.'
    ],
    refund: [
      ['“Within 7 days” in the refund policy: counted from when?', 'Somebody paid on the 11th and asked on the 18th. The policy doesn’t say which day counts as the first.'],
      'The **day after payment** is day one, so the 18th is still in time. Refund it.\n\nI’ll change the policy to “within 7 days, starting the day after payment”.'
    ],
    letters: [['Sort this week’s 42 letters, starting with the overwatered ones', 'Group them by problem and answer the overwatered ones first. Leave the tricky ones to me.'], 'Sorted into 6 groups.'],
    names: [['Does “skipped” count as done? Our numbers don’t match', 'I count it as done, your report doesn’t, and we’re 6% apart. Which one is it?'], 'Not done. They chose to skip, they didn’t water. I’ll recalculate the old numbers tonight.'],
    icons: [['Can succulents and cacti share an icon?', ''], 'Better not. A cactus gets water once a month, a succulent every two weeks, and people go by the icon.'],
    repot: [['When does the campaign page go live on Monday, and when do you need our replies?', 'We have 12 of them. The one on when to water after repotting is still missing.'], 'Monday 10 am. Replies by 6 pm the day before is fine.'],
    retention: [['February retention: three waterings in week one doubles your odds', 'The full table is on page two of the dashboard. I’d point onboarding at one thing only: three waterings in the first week.'], 'Agreed. Onboarding goes from 5 steps to 3, and all of them lead to the first watering.'],
    leaf: [['People say leaves look grey in dark mode. On purpose?', 'Fourth one this week, all with screenshots.'], 'No, we took too much colour out of the green. Next version puts it back.'],
    disk: [['Image server is down to 18% free, please clear thumbnails older than three months', 'They can be made again any time, so go ahead.'], 'Done, the disk is back to 61%.', ['Could we make thumbnails only when somebody needs them?', 'Then we’d never have to clean up again.'], 'We could. Let me try it for a week.'],
    three: [
      'The spring repotting campaign goes live on Monday. Please split up page, copy and numbers between the three of you.',
      'I’ll coordinate. Pomelo builds the page, Wren does the header and two how-to drawings. Thursday is fine.',
      'Got it, header first. I’m using this year’s green from the widget, not last year’s.',
      'First version of the page on Wednesday. Do we want a countdown?\n\nIt’s half a day more, and last year it brought less than 2% of the clicks.',
      'No countdown.',
      'Great, then you’ll have it by Wednesday noon.',
      'The header is in the library, all three sizes.',
      'How-to drawings come tomorrow morning. “Loosen the soil” and “One size up” are done.',
      'Love the header, let’s use it. Can the pots be terracotta, like in the store screenshots?'
    ],
    five: [
      '3.9 is settled: widget, reminder fix, new database. Everything else is 3.10.',
      'The database stays switched off, so it won’t hold up the freeze.',
      'Release notes by Thursday noon, long and short.',
      'I’ve got the reminder fix.',
      'Widget icons are in.',
      [`Who reviews the database notes? There’s a draft in chat:${CHATS.yunque}`, 'It’s one page, ten minutes at most.']
    ]
  }
}

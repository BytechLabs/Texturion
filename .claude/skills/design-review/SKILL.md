---
name: design-review
description: Check a screen for clutter before it ships. Use for every change people can see on the website, Android or iPhone, when designing a screen, taking pull request pictures, or before merging.
---

# Design review

Somebody who didn't build the screen looks at pictures of it and answers ten
questions. The rules behind them are in docs/DESIGN.md, G1.1, and in the deslop-ui skill.

## 1. Before building

Read `.claude/skills/deslop-ui/SKILL.md`. When it isn't there, run
`node scripts/fetch-deslop-ui.mjs` first. Where it differs from docs/DESIGN.md or
docs/DECISIONS.md, ours win. Its step about drawing options and waiting for a choice
doesn't apply here: choose, and carry on.

Open the screen as it is today, with full data. Write down its one main action and
what you will remove, fold or replace to make room. If there is nothing to take
away, put the new thing behind a tap.

## 2. Take the pictures

- **Whole screens**, from the top bar to the bottom. A part cut out of its screen
  can't be judged. Join long screens, and keep each picture readable.
- **Full, ordinary data**: a crew of four, six or more rows in every list, long
  names, several photos, a thing that was changed three times. Not one row.
- **The whole flow**: where somebody starts, each press, and the result. If the
  feature needs something set up first, picture that too.
- **Each state** the change adds or touches, next to the state it could be mistaken
  for. After an action that lasts (blocked, away, paid), picture the page and the
  list with it on.
- **Website, Android and iPhone.** iPhone pictures come from the pull request's run,
  in the `ios-dashboard-screenshots` artifact, and `manifest.json` in it has each
  picture's name. Download and look at them. A link to
  them is not a review.
- Before and after, dark, French, and a small screen, as docs/DESIGN.md asks.

Sample data only. The repository is public.

## 3. Have it reviewed

Start one new agent for the change. Use a general one that has not seen the code or
this conversation; not a fork. Give it only:

1. the paths of `reviewer.md` in this folder and of the deslop-ui `SKILL.md`,
2. the paths of the pictures, each with its app and what was pressed,
3. one sentence on what people can now do. Leave out how it was built, why it looks
   the way it does, and what you are unsure of.

If you can't start an agent, look at the pictures yourself after everything else is
done, follow `reviewer.md` in its order, and say in the pull request that you did.

## 4. Fix every "no"

First look for what the answers have in common. A screen that keeps collecting buttons,
sections or lines needs a better way to work, not a tidier version of the same thing:
say what people are really doing there, and change the design that causes it.

Then remove or fold first, and move second. Don't answer a "no" by adding a label, a
heading or a hint. Then take new pictures and have them reviewed by another new
agent. When the reviewer is wrong about a fact, say why in the pull request. Taste
is not a fact.

A "can't tell" means a picture is missing. Take it.

What the reviewer lists under "Smaller things" doesn't hold up this change. Fix what
is quick, and write the rest down where the next piece of work is chosen.

If the same screen gets a "no" three times, the layout is wrong. Start it again from
its main action.

## 5. Write it down

Put the last answers in the pull request, one line each:

```
## Design review

1. Yes. "Book a task" is the only filled button.
2. Yes.
...
9. Yes. The three sharing buttons became one.
10. Yes.
```

Each line starts with "Yes" or "Doesn't apply". When screen files changed and nobody
can see a difference, write `No visible change: ` and the reason instead. A check on
the pull request reads this section. After editing it, rerun the failed job.

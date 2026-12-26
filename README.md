# Sports Vote

A web app that gives six cards to six groups through a game: 3 volleyball, 1 football and 2 football (keeper). The two groups with a keeper card each bring a goalkeeper.

| Page | Who it is for |
| --- | --- |
| `/` | The team lead (admin) and the group leads, to log in |
| `/screen` | Everyone, to watch the game on a big screen |
| `/history` | Everyone, to see past match days and their replays |

The big screen and the history need no login. Anyone who knows the address can open them.

## Put it online with Vercel

The app only needs Vercel. There is no storage to create and nothing to set up.

Only the owner of the GitHub repository can do this, because Vercel doesn't let collaborators import a personal repository.

1. Log in at [vercel.com/new](https://vercel.com/new) with the GitHub account that owns the repository, import it and click **Deploy**. If it isn't in the list, click **Adjust GitHub App Permissions** and add it.
2. Open the address under **Settings → Domains** and log in as the admin, with the login ID `Gabriel` and the password you were given.
3. The group leads choose their group on the login page. They need no password, so anyone who knows the address can play for a group.

From then on, every push to GitHub updates the app.

**The data is not kept for certain.** It is in Vercel's Runtime Cache, which survives a new deployment but may drop data that nobody used for a while. The app then starts again from zero: the history is empty, the groups have their first names and login IDs again, and the admin has the first password again.

## Try it on a PC

You need [Node.js](https://nodejs.org) 24. There is nothing else to install.

```
npm start
```

Then open http://localhost:3000 and log in as the admin. This copy has its own data in the `data` folder, separate from the one online. Only this PC can open it. To let other PCs in your network try it, start it with `HOST=0.0.0.0 npm start`.

## A match day

1. The team lead creates a game in the admin panel and gives it a name. Nothing else has to be set.
2. The group leads log in. The admin panel shows who is ready. Then the team lead presses **Start**, and every page counts down from 5. If a group takes too long, the app moves for it.
3. The result is stored as a history card with a replay. The tickets stay on every screen for 12 hours.

## Games

- **Mystery Packs:** open a pack, then keep the card or swap it with a group that opened earlier. Keeper cards can't be swapped.
- **Penalty Shootout:** the three best groups choose their card. The others get the cards that are left. Tied groups take one extra shot.
- **Transfer Deadline Day:** groups secretly bid coins on a card. The three highest bids get their card and pay, and the other cards are dealt. Coins have to last a month.

A wheel picks one of the three, but never the last one played. Each move has a time limit of one minute.

**Switch card:** a group that had the same sport twice in a row may switch to the other one before the next game. It then sits out that game.

## If the admin password is lost

The app has to start again from zero, which also deletes the history and the logins of the groups. After that, the first admin password works again.

- **Online:** change the name `sports-vote-1` in `api/index.js` to `sports-vote-2` and push it to GitHub.
- **On a PC:** stop the app, delete the `data` folder and start it again.

## Code

- `src/rules.js` has the six cards and how they are dealt, `src/games/` the rules of each game, and `src/match.js` a match day from start to finish.
- `src/app.js` is the API. It checks every move, so the pages can't be used to cheat. On Vercel, `api/index.js` runs it. On a PC, `scripts/start.js` does.
- `src/store.js` keeps the data. Its files are in Vercel's Runtime Cache (`src/cache-files.js`) or in a folder on a PC (`src/disk-files.js`).
- `public/` has the pages. `stage.js` draws a match day, `countdown-scene.js` the 3D countdown, and each game has a file of its own.
- `public/three/three.js` is [three.js](https://threejs.org) 0.188.0, bundled with esbuild so that it only has the parts that `countdown-scene.js` imports. For more parts or a newer version, bundle it again.

Nothing runs between requests. The pages ask for news about once a second during a game, and the moves of late groups are made when the next page asks. Vercel can run several servers at the same time. They share the data through the Runtime Cache, and a server that still knows the data puts it back if the cache has dropped it.

To add a game, write its rules in `src/games/` and its page in `public/`, then add it to `src/games/index.js` and to `gameViews` in `public/stage.js`. The tests in `test/games.test.js` check every game against the shared rules. They need a random move for the new game.

To run the tests, use `npm install` once and then `npm test`.

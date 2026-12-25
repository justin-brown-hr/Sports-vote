# Sports Vote

A web app that gives six cards to six groups through a game: 3 volleyball, 1 football and 2 football (keeper). The two groups with a keeper card each bring a goalkeeper.

| Page | Who it is for |
| --- | --- |
| `/` | The team lead (admin) and the group leads, to log in |
| `/screen` | Everyone, to watch the game on a big screen |
| `/history` | Everyone, to see past match days and their replays |

The big screen and the history need no login. Anyone who knows the address can open them.

## Put it online with Vercel

The app runs on Vercel, which also takes care of HTTPS. The data is in an Upstash Redis database, because Vercel doesn't keep files. The free plans of both are enough for a few match days a week.

1. Push this project to a GitHub repository. In Vercel, choose **Add New → Project** and import it. The settings come from `vercel.json`, so just press **Deploy**.
2. In the project, open **Storage**, add **Upstash for Redis** from the Marketplace and connect it to the project. Keep the names of the environment variables as they are. If you can choose a region, take the one where your Vercel functions run (Washington, D.C. unless you changed it).
3. Open **Settings → Environment Variables** and add `SETUP_CODE` with a secret text of at least 12 characters. Whoever knows it can become the admin, so don't share it.
4. Open **Deployments** and choose **Redeploy** for the newest one, so that it gets the new variables.
5. Open `https://your-project.vercel.app/setup`, enter the setup code and create the admin account.
6. Set a password for each group lead under **Groups and logins**.

From then on, every push to GitHub updates the app. The data stays.

If a page says that no database is connected, repeat steps 2 and 4.

## Try it on a PC

You need [Node.js](https://nodejs.org) 24. There is nothing else to install.

```
npm start
```

The window shows a link to create the admin account. This copy has its own data in the `data` folder, separate from the one online. Only this PC can open it. To let other PCs in your network try it, start it with `HOST=0.0.0.0 npm start`.

## A match day

1. The team lead sets up the next match day in the admin panel. This works at any time, also during a game.
2. The team lead presses **Start the game**, and the group leads play from their own PCs. If a group takes too long, the app moves for it.
3. The result is stored as a history card with a replay. The tickets stay on every screen for 12 hours.

## Games

- **Mystery Packs:** open a pack, then keep the card or swap it with a group that opened earlier. Keeper cards can't be swapped.
- **Penalty Shootout:** the three best groups choose their card. The others get the cards that are left. Tied groups take one extra shot.
- **Transfer Deadline Day:** groups secretly bid coins on a card. The three highest bids get their card and pay, and the other cards are dealt. Coins have to last a month.
- **Surprise wheel:** picks one of the three, but never the last one played.

**Switch card:** a group that had the same sport twice in a row may switch to the other one before the next game. It then sits out that game.

## If the admin password is lost

Open `/setup`, enter the setup code and set a new password. All other data stays.

- **Online,** the code is `SETUP_CODE` in the Vercel settings. If you removed it, add it again and redeploy.
- **On a PC,** `npm start` shows a link that already has the code.

## Code

- `src/rules.js` has the six cards and how they are dealt, `src/games/` the rules of each game, and `src/match.js` a match day from start to finish.
- `src/app.js` is the API. It checks every move, so the pages can't be used to cheat. On Vercel, `api/index.js` runs it. On a PC, `scripts/start.js` does.
- `src/redis-store.js` keeps the data online, `src/store.js` in files.
- `public/` has the pages. `stage.js` draws a match day, and each game has a file of its own.

Nothing runs between requests. The pages ask for news about once a second during a game, and the moves of late groups are made when the next page asks.

To add a game, write its rules in `src/games/` and its page in `public/`, then add it to `src/games/index.js` and to `gameViews` in `public/stage.js`. The tests in `test/games.test.js` check every game against the shared rules. They need a random move for the new game.

Run the tests with `npm test`.

# Sports Vote

A web app that gives six cards to six groups through a game: 3 volleyball, 1 football and 2 football (keeper). The two groups with a keeper card each bring a goalkeeper.

| Page | Who it is for |
| --- | --- |
| `/` | The team lead (admin) and the group leads, to log in |
| `/screen` | Everyone, to watch the game on a big screen |
| `/history` | Everyone, to see past match days and their replays |

The big screen and the history need no login. Anyone who knows the address can open them.

## Put it online with Vercel

The app only needs Vercel. It keeps its data as JSON files in a Blob store, which is Vercel's own file storage. The free plan is enough.

Only the owner of the GitHub repository can do this, because Vercel doesn't let collaborators import a personal repository.

1. Log in at [vercel.com/new](https://vercel.com/new) with the GitHub account that owns the repository, import it and click **Deploy**. If it isn't in the list, click **Adjust GitHub App Permissions** and add it.
2. In the new project, open **Storage**, click **Create Storage** and choose **Blob**. Set the access to **Private**, because the app doesn't work with a public store.
3. Open **Deployments**, click **…** next to the newest one and choose **Redeploy**, so that the app gets the store.
4. Open the address under **Settings → Domains** right away. The first person who opens the app creates the admin account. Then set a password for each group lead under **Groups and logins**.

From then on, every push to GitHub updates the app. The data stays.

If a page says that the app has no storage yet, repeat steps 2 and 3.

The free plan allows 10,000 reads and 2,000 saves in the Blob store each month. Two match days a week need less than a third of that. Looking through the store on Vercel counts too, and if the limit is reached, Vercel locks the store for 30 days.

## Try it on a PC

You need [Node.js](https://nodejs.org) 24. There is nothing else to install.

```
npm start
```

Then open http://localhost:3000 and create the admin account. This copy has its own data in the `data` folder, separate from the one online. Only this PC can open it. To let other PCs in your network try it, start it with `HOST=0.0.0.0 npm start`.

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

1. Delete the file `admin-lock.json`. Online, it is in the Blob store under **Storage** on Vercel. On a PC, it is in the `data` folder.
2. Open `/setup` and create a new admin account. All other data stays.

## Code

- `src/rules.js` has the six cards and how they are dealt, `src/games/` the rules of each game, and `src/match.js` a match day from start to finish.
- `src/app.js` is the API. It checks every move, so the pages can't be used to cheat. On Vercel, `api/index.js` runs it. On a PC, `scripts/start.js` does.
- `src/store.js` keeps the data. Its files are in Vercel Blob (`src/blob-files.js`) or in a folder on a PC (`src/disk-files.js`).
- `public/` has the pages. `stage.js` draws a match day, and each game has a file of its own.

Nothing runs between requests. The pages ask for news about once a second during a game, and the moves of late groups are made when the next page asks. Vercel can run several servers at the same time. They tell each other the news through Vercel's Runtime Cache, so they rarely have to read the files.

To add a game, write its rules in `src/games/` and its page in `public/`, then add it to `src/games/index.js` and to `gameViews` in `public/stage.js`. The tests in `test/games.test.js` check every game against the shared rules. They need a random move for the new game.

To run the tests, use `npm install` once and then `npm test`.

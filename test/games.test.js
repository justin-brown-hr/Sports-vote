// What has to be true for every game: all six cards are given out, group 4 is never a keeper,
// and neither the screens nor the replay show that some groups have other choices.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { games } from '../src/games/index.js';
import {
  openSwitchCards,
  play,
  startMatch,
  timeOut,
  useSwitchCard,
  viewMatch,
} from '../src/match.js';
import { KEEPER, pick, possibleDeals } from '../src/rules.js';
import { dayWithCards, groupIds, makeDb, seededRandom, sixCards } from './support.js';

/** One random move that the rules allow, for each game. */
const randomMoves = {
  packs({ game }, random) {
    const closed = game.packs.flatMap((pack, index) => (pack.holder ? [] : [index]));
    if (game.step === 'open') return { type: 'open', pack: pick(closed, random) };
    const other = pick([...game.swapTargets, null], random);
    return other ? { type: 'swap', with: other } : { type: 'keep' };
  },
  shootout({ game }, random) {
    if (game.step === 'choose') return { type: 'choose', card: pick(game.choices, random) };
    const power = pick(['placed', 'firm', 'hard'], random);
    return { type: 'shoot', x: random(700) / 100 - 3.5, y: random(240) / 100, power };
  },
  deadline({ game }, random, group) {
    const coins = random(game.purses[group] + 1);
    return { type: 'bid', card: pick(game.choices, random), coins };
  },
};

/** Plays a whole match day with random history, switch cards, moves and time-outs. */
function playMatchDay(gameId, random) {
  const deals = possibleDeals(groupIds);
  const history = [1, 2].map(() => dayWithCards(pick(deals, random)));
  const db = makeDb({ history, settings: { game: gameId } });
  for (const id of Object.keys(openSwitchCards(db))) {
    if (random(2) === 0) useSwitchCard(db, id);
  }

  let replay = startMatch(db, random);
  for (let moves = 0; !replay; moves++) {
    assert.ok(moves < 40, 'the game comes to an end');
    if (random(8) === 0) {
      replay = timeOut(db, random);
    } else {
      const group = pick(games[gameId].active(db.match), random);
      const move = randomMoves[gameId](viewMatch(db, group), random, group);
      replay = play(db, group, move, random);
    }
  }
  return { cards: db.history.at(-1).cards, replay };
}

for (const [gameId, game] of Object.entries(games)) {
  test(`${game.name} always gives out the six cards`, () => {
    const random = seededRandom(7);
    for (let round = 0; round < 400; round++) {
      const { cards, replay } = playMatchDay(gameId, random);
      assert.deepEqual(Object.values(cards).sort(), sixCards);
      assert.notEqual(cards.g4, KEEPER);
      assert.deepEqual(replay.frames.at(-1).tickets, cards);
      for (const { game: state } of replay.frames) assert.equal(state?.choices?.length ?? 0, 0);
    }
  });
}

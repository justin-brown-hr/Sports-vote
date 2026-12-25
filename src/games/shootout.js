// Penalty Shootout: every group takes a few penalties. The best groups choose their card, and
// the others get the cards that are left.

import {
  RuleError,
  choicesFor,
  freePicks,
  pick,
  playersOf,
  possibleDeals,
  shuffle,
} from '../rules.js';

// The goal in meters, as the shooter sees it: x is 0 in the middle, y is 0 on the ground.
export const POST = 3.66;
export const BAR = 2.44;

const points = { corner: 5, side: 3, middle: 1 };

// A harder shot is tougher to save, but lands further from where the shooter aimed.
const powers = {
  placed: { scatter: 0.4, saved: { corner: 0.5, side: 0.7, middle: 0.6 } },
  firm: { scatter: 0.6, saved: { corner: 0.35, side: 0.5, middle: 0.45 } },
  hard: { scatter: 0.85, saved: { corner: 0.15, side: 0.3, middle: 0.3 } },
};

export const shootout = {
  name: 'Penalty Shootout',

  start(match, random) {
    const order = shuffle(playersOf(match), random);
    return {
      step: 'shoot', // then 'choose'
      order,
      queue: Array(match.settings.shots).fill(order).flat(), // who shoots next, round by round
      extra: false, // true while tied groups take their extra shot
      shots: [],
      ranking: [], // best group first, once the shooting is over
      choosers: [], // the groups at the top that may choose their card
      picks: {}, // group id -> card
    };
  },

  active({ game }) {
    const next =
      game.step === 'shoot' ? game.queue[0] : game.choosers.find((id) => !game.picks[id]);
    return next ? [next] : [];
  },

  isDone({ game }) {
    return game.step === 'choose' && game.ranking.every((id) => game.picks[id]);
  },

  tickets({ game, given }) {
    return { ...given, ...game.picks };
  },

  act(match, groupId, action, random) {
    if (!shootout.active(match).includes(groupId)) throw new RuleError("It isn't your turn.");
    if (match.game.step === 'shoot') shoot(match, groupId, action, random);
    else choose(match, groupId, action, random);
  },

  autoAct(match, random) {
    const [groupId] = shootout.active(match);
    if (match.game.step === 'shoot') {
      const x = (fraction(random) * 2 - 1) * 3;
      const y = 0.3 + fraction(random) * 1.7;
      shoot(match, groupId, { type: 'shoot', x, y, power: 'firm' }, random);
    } else {
      const card = pick(choicesFor(groupId, shootout.tickets(match)), random);
      choose(match, groupId, { type: 'choose', card }, random);
    }
  },

  /** Choices can differ between groups, so only the group itself gets to see them. */
  view(match, account) {
    const { game } = match;
    const isChoosing = game.step === 'choose' && shootout.active(match)[0] === account;
    return { ...game, choices: isChoosing ? choicesFor(account, shootout.tickets(match)) : [] };
  },
};

/** Points from the normal shots, or from the extra shot of tied groups. */
export function score({ shots }, groupId, extra = false) {
  return shots
    .filter((shot) => shot.group === groupId && shot.extra === extra)
    .reduce((sum, shot) => sum + shot.points, 0);
}

function shoot(match, group, { type, x, y, power }, random) {
  const { game, log } = match;
  const inGoal = Math.abs(x) <= POST && y >= 0 && y <= BAR; // Also false for anything but numbers.
  if (type !== 'shoot' || !inGoal || !Object.hasOwn(powers, power)) {
    throw new RuleError('Choose your power, then aim inside the goal.');
  }

  const { saved, scatter } = powers[power];
  const landsAt = {
    x: Number((x + scatter * bellCurve(random)).toFixed(2)),
    y: Number(Math.max(0, y + scatter * bellCurve(random)).toFixed(2)),
  };
  const zone = zoneOf(landsAt);
  let outcome = 'missed';
  if (zone) outcome = fraction(random) < saved[zone] ? 'saved' : 'goal';

  // Without a save, the keeper went the wrong way.
  const side = sideOf(landsAt.x);
  const otherSides = ['left', 'middle', 'right'].filter((one) => one !== side);
  const dive = outcome === 'saved' ? side : pick(otherSides, random);

  const shot = {
    group,
    power,
    ...landsAt,
    outcome,
    points: outcome === 'goal' ? points[zone] : 0,
    dive,
    extra: game.extra,
  };
  game.shots.push(shot);
  log.push({ type: 'shoot', ...shot });
  game.queue.shift();
  if (game.queue.length === 0) endShooting(match, random);
}

/** Lets tied groups take one extra shot. After that, the ranking is final. */
function endShooting(match, random) {
  const { game } = match;
  const isTied = (id) =>
    game.order.some((other) => other !== id && score(game, other) === score(game, id));
  const tied = game.order.filter(isTied);
  if (!game.extra && tied.length > 0) {
    game.extra = true;
    game.queue = tied;
    return;
  }

  // Shuffling first means that groups that are still level are ordered by lot.
  game.ranking = shuffle(game.order, random).sort(
    (a, b) => score(game, b) - score(game, a) || score(game, b, true) - score(game, a, true),
  );
  game.choosers = game.ranking.slice(0, freePicks(match.groupIds, match.given));
  game.step = 'choose';
}

function choose(match, groupId, { card, type }, random) {
  const { game, groupIds, log } = match;
  if (type !== 'choose' || !choicesFor(groupId, shootout.tickets(match)).includes(card)) {
    throw new RuleError('Choose one of the cards that are left.');
  }
  game.picks[groupId] = card;
  log.push({ type: 'choose', group: groupId, card });

  if (shootout.active(match).length === 0) {
    const deal = pick(possibleDeals(groupIds, shootout.tickets(match)), random);
    for (const id of game.ranking) game.picks[id] = deal[id];
  }
}

function zoneOf({ x, y }) {
  if (Math.abs(x) > POST || y > BAR) return null; // off target
  if (Math.abs(x) < 2.44) return 'middle';
  return y > 1.3 ? 'corner' : 'side';
}

function sideOf(x) {
  if (Math.abs(x) <= 1.22) return 'middle';
  return x < 0 ? 'left' : 'right';
}

const fraction = (random) => random(1_000_000) / 1_000_000;

/** A random number around 0. Two out of three are between -1 and 1. */
function bellCurve(random) {
  return Math.sqrt(-2 * Math.log(1 - fraction(random))) * Math.cos(2 * Math.PI * fraction(random));
}

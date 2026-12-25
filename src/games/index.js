import { deadline } from './deadline.js';
import { packs } from './packs.js';
import { shootout } from './shootout.js';

/**
 * Every game the admin can choose, by id. A game keeps its own state in match.game and has
 * these parts:
 *
 *   name                                what people see
 *   together                            true if all groups move at once, on one clock
 *   start(match, random, history)       returns the first state
 *   active(match)                       ids of the groups that can move now
 *   act(match, groupId, action, random) makes a move, or throws a RuleError
 *   autoAct(match, random)              moves for groups that ran out of time
 *   isDone(match)                       true once every group has its card
 *   tickets(match)                      cards so far, as group id -> card
 *   view(match, account)                the state that this account may see
 */
export const games = { packs, shootout, deadline };

/** The names of the games, for the pages. */
export const gameList = Object.entries(games).map(([id, { name }]) => ({ id, name }));

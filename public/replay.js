// Plays a stored match day again, move by move, just as spectators saw it.

import { get, showTitle, wait } from './base.js';
import { createStage } from './stage.js';

const find = (selector) => document.querySelector(selector);
const progress = find('#progress');

let paused = false;
let run = 0; // goes up with every jump, which ends the older run

try {
  const day = new URLSearchParams(location.search).get('day') ?? '';
  start(await get(`replay/${encodeURIComponent(day)}`));
} catch (error) {
  progress.textContent = error.message;
}

/** Frame 0 is the moment before the game, frame 1 the start, and then one for every move. */
function start({ frames, games, groups }) {
  const stage = createStage(find('#stage'));
  const last = frames.length - 1;

  function show(index) {
    const moves = Math.max(0, index - 1);
    progress.textContent = `Move ${moves} of ${last - 1}`;
    return stage.update({ now: Date.now(), account: null, games, groups, match: frames[index] });
  }

  async function playFromStart() {
    run += 1;
    const thisRun = run;
    setPaused(false);
    for (let index = 0; index <= last; index++) {
      await show(index);
      await wait(900);
      while (paused && run === thisRun) await wait(150);
      if (run !== thisRun) return;
    }
  }

  function setPaused(value) {
    paused = value;
    find('#pause').textContent = paused ? 'Continue' : 'Pause';
  }

  find('#pause').addEventListener('click', () => setPaused(!paused));
  find('#again').addEventListener('click', playFromStart);
  find('#result').addEventListener('click', () => {
    run += 1;
    show(last);
  });

  showTitle(frames[last]);
  find('#controls').hidden = false;
  playFromStart();
}

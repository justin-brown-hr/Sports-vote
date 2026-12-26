// The countdown at the start of a match day: 5, 4, 3, 2, 1, GO! Every page counts to the same moment
// on the server's clock. The 3D animation is in countdown-scene.js. Without it, plain numbers show.

import { calm, h, wait } from './base.js';

const GO_TIME = 1400; // how long GO! stays

let running = null; // { id, stop } of the countdown on this page

const loadScene = () => import('./countdown-scene.js');

/** three.js is a big file, so pages load it while they wait for the start. */
export function prepareCountdown() {
  if (!calm.matches) loadScene().catch(console.error);
}

/** Ends a countdown at once if its game was stopped. */
export function stopOldCountdown(match) {
  if (running && running.id !== match.id) running.stop();
}

/**
 * Counts down to the start of the game, if that is still to come. The clock offset is the server's
 * time minus this PC's time. Returns true if the page has seen the countdown to its end.
 */
export async function countDown(match, clockOffset) {
  const left = () => match.startsAt - clockOffset - Date.now();
  if (!match.startsAt || left() <= 0 || document.hidden || running) return false;

  const number = h('p', { class: 'countdown-number', role: 'status' });
  const overlay = h('div', { class: 'countdown' }, number);
  document.body.append(overlay);
  const { promise: stopped, resolve } = Promise.withResolvers();
  running = { id: match.id, stop: () => resolve('stopped') };

  const showNumber = () => {
    const text = textAt(left());
    if (number.textContent !== text) number.textContent = text;
  };
  showNumber();
  const timer = setInterval(showNumber, 50);

  let scene = null;
  let isOver = false;
  if (!calm.matches) {
    loadScene()
      .then(async ({ openScene }) => {
        const opened = await openScene(overlay, left);
        if (isOver) opened.close();
        else {
          scene = opened;
          overlay.classList.add('in-3d');
        }
      })
      .catch(console.error); // This PC can't show 3D, so the plain numbers stay.
  }

  const end = await Promise.race([stopped, wait(left() + GO_TIME)]);
  isOver = true;
  clearInterval(timer);
  scene?.close();
  overlay.remove();
  running = null;
  return end !== 'stopped';
}

function textAt(left) {
  if (left > 5000) return 'Get ready';
  return left > 0 ? String(Math.ceil(left / 1000)) : 'GO!';
}

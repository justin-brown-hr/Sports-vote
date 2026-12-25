// The surprise wheel, which picks the game at the start of a match day.

import { calm, h, svg, wait } from './base.js';

const colors = { packs: '#c3ccd2', shootout: '#2f7d46', deadline: '#ffd60a' };
const textColors = { shootout: '#ffffff' };

/** Spins a wheel with the games that can be picked and stops at the chosen one. */
export async function spinWheel(root, games, gameId) {
  const slices = [...games, ...games]; // Every game twice looks more like a wheel.
  const size = 360 / slices.length;
  const wheel = svg(
    'svg',
    { class: 'wheel', viewBox: '-105 -105 210 210', 'aria-hidden': 'true' },
    slices.map(({ id, name }, index) => slice(id, name, index * size, size)),
    svg('circle', { r: 13, fill: '#17211c', stroke: '#fff', 'stroke-width': 4 }),
  );
  const { name } = games.find(({ id }) => id === gameId);
  const result = h('p', { class: 'wheel-result', role: 'status' });
  const overlay = h(
    'div',
    { class: 'wheel-overlay' },
    h('div', { class: 'wheel-frame' }, wheel),
    result,
  );
  root.append(overlay);

  const middle = (slices.findIndex(({ id }) => id === gameId) + 0.5) * size;
  const offset = (Math.random() - 0.5) * size * 0.6; // Don't always stop at the exact middle.
  await wheel.animate(
    { rotate: `${5 * 360 - middle + offset}deg` },
    {
      duration: calm.matches ? 1 : 3400,
      easing: 'cubic-bezier(0.15, 0.7, 0.15, 1)',
      fill: 'forwards',
    },
  ).finished;
  result.textContent = name;
  await wait(1600);
  overlay.remove();
}

/** One slice, starting at an angle that counts clockwise from the top. */
function slice(id, name, from, size) {
  const point = (angle, radius) => {
    const radians = ((angle - 90) * Math.PI) / 180;
    return `${radius * Math.cos(radians)} ${radius * Math.sin(radians)}`;
  };
  const [first, ...rest] = name.split(' ');
  return svg(
    'g',
    {},
    svg('path', {
      d: `M0 0L${point(from, 100)}A100 100 0 0 1 ${point(from + size, 100)}Z`,
      fill: colors[id],
      stroke: '#17211c',
      'stroke-width': 2,
    }),
    svg(
      'g',
      { transform: `rotate(${from + size / 2})`, fill: textColors[id] ?? '#17211c' },
      svg('text', { y: -72 }, first),
      svg('text', { y: -57 }, rest.join(' ')),
    ),
  );
}

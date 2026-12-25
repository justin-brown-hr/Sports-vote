// Penalty Shootout on the page. The server decides where each ball lands.

import { bib, calm, cardNames, gloves, h, holdersOf, player, svg, wait } from './base.js';

// The goal in meters, as the shooter sees it. The drawing uses 100 units for a meter.
const POST = 3.66;
const BAR = 2.44;

const powers = {
  placed: { name: 'Placed', hint: 'Accurate, easier to save', spread: 40, flight: 800 },
  firm: { name: 'Firm', hint: 'A bit of both', spread: 60, flight: 620 },
  hard: { name: 'Hard', hint: 'Tough to save, less accurate', spread: 85, flight: 460 },
};

let power = 'firm'; // stays chosen for the next shot
let ring = null; // shows how far from the aim the ball may land
let scene = null; // kept until the next shot, so the aim doesn't jump
let sceneKey = null;

export const shootout = {
  summary: 'Score penalties. The best groups choose their card.',
  rules: () => [
    'Every group takes penalties, with a different person each time.',
    'Top corners give 5 points, the sides 3 and the middle 1.',
    'The three best groups choose their card. The others get the cards that are left.',
  ],

  slots: ({ tickets }, sport) => holdersOf(tickets, sport),

  message({ active, match, mine }) {
    if (match.game.step === 'choose') {
      return mine ? `${active.name}, choose your card` : `${active.name} is choosing a card`;
    }
    const extra = match.game.extra ? ' in the extra round' : '';
    return mine ? `${active.name}, aim and click to shoot` : `${active.name} is shooting${extra}`;
  },

  actions({ match, mine, move }) {
    if (!mine) return [];
    if (match.game.step === 'choose') {
      return match.game.choices.map((card) =>
        h(
          'button',
          { class: 'button', 'data-key': card, onclick: () => move({ type: 'choose', card }) },
          card === 'keeper' && gloves(),
          cardNames[card],
        ),
      );
    }
    return [
      h(
        'div',
        { class: 'segments powers', role: 'radiogroup', 'aria-label': 'Power' },
        Object.entries(powers).map(([id, { hint, name }]) =>
          h(
            'label',
            {},
            h('input', {
              type: 'radio',
              name: 'power',
              checked: id === power,
              'data-key': `power-${id}`,
              onchange: () => {
                power = id;
                ring.setAttribute('r', powers[id].spread);
              },
            }),
            h('strong', {}, name),
            h('small', {}, hint),
          ),
        ),
      ),
    ];
  },

  /** The goal takes the place of the two fields while groups are shooting. */
  scene({ active, match, mine, move }) {
    if (match.game.step !== 'shoot') return null;
    const key = `${match.id} ${active.id} ${match.game.shots.length}`;
    if (key !== sceneKey) {
      scene = drawScene(mine, move);
      sceneKey = key;
    }
    return scene;
  },

  bench({ active, group, match }) {
    const { order, ranking, shots, step } = match.game;
    return [
      h(
        'ol',
        { class: 'lineup' },
        (step === 'shoot' ? order : ranking).map((id) => {
          const own = shots.filter((shot) => shot.group === id);
          const normal = own.filter((shot) => !shot.extra);
          const extra = own.filter((shot) => shot.extra);
          const open = Array(match.shots - normal.length).fill(null);
          const total = normal.reduce((sum, { points }) => sum + points, 0);
          return h(
            'li',
            { class: id === active?.id ? 'active' : null },
            match.tickets[id] ? bib(group(id)) : player(group(id)),
            h('span', { class: 'name' }, group(id).name),
            h(
              'span',
              { class: 'score' },
              h('strong', {}, total),
              [...normal, ...open].map(shotMark),
              extra.length > 0 && ['+', ...extra.map(shotMark)],
            ),
          );
        }),
      ),
    ];
  },

  async beforeMove({ root }, move) {
    if (move.type === 'shoot') await playShot(root.querySelector('.scene'), move);
  },
};

function shotMark(shot) {
  if (!shot) return h('span', { class: 'shot-mark' });
  const { outcome, points } = shot;
  return points > 0
    ? h('span', { class: 'shot-mark goal', title: 'Goal' }, points)
    : h('span', { class: 'shot-mark', title: outcome === 'saved' ? 'Saved' : 'Missed' }, '×');
}

function drawScene(mine, move) {
  const aim = { x: 0, y: 1.2 };
  let sent = false;

  ring = svg('circle', { r: powers[power].spread, class: 'ring' });
  const crosshair = svg(
    'g',
    { class: 'crosshair' },
    ring,
    svg('path', { d: 'M-22 0H-7M7 0H22M0-22V-7M0 7V22' }),
  );
  const target = svg('rect', { class: 'target', x: -366, y: -244, width: 732, height: 244 });

  const picture = svg(
    'svg',
    { class: 'scene', viewBox: '-620 -345 1240 520' },
    svg(
      'defs',
      {},
      svg(
        'pattern',
        { id: 'net', width: 18, height: 18, patternUnits: 'userSpaceOnUse' },
        svg('path', { d: 'M0 0H18M0 0V18', stroke: '#fff', 'stroke-opacity': 0.4 }),
      ),
      svg(
        'pattern',
        { id: 'crowd', width: 84, height: 56, patternUnits: 'userSpaceOnUse' },
        svg('path', {
          fill: '#2c4236',
          d: 'M4 24a8 8 0 0 1 16 0v10H4zM46 24a8 8 0 0 1 16 0v10H46zM25 52a8 8 0 0 1 16 0v10H25z',
        }),
        svg('path', {
          fill: '#385244',
          d: 'M25 24a8 8 0 0 1 16 0v10H25zM67 24a8 8 0 0 1 16 0v10H67zM4 52a8 8 0 0 1 16 0v10H4zM46 52a8 8 0 0 1 16 0v10H46zM67 52a8 8 0 0 1 16 0v10H67z',
        }),
      ),
    ),
    // Wider than the view, so the stadium fills any window shape.
    svg('rect', { x: -3000, y: -3000, width: 6000, height: 3000, fill: '#1c2e25' }),
    svg('rect', { x: -3000, y: -3000, width: 6000, height: 2960, fill: 'url(#crowd)' }),
    svg('rect', { x: -3000, y: -62, width: 6000, height: 62, fill: '#13201a' }),
    svg('rect', { x: -3000, y: 0, width: 6000, height: 3000, fill: '#2f7d46' }),
    svg('path', { d: 'M-3000 22H3000V58H-3000ZM-3000 106H3000V166H-3000Z', fill: '#297140' }),
    svg('path', {
      d: 'M-3000 0H3000M-560 0L-720 78H720L560 0',
      fill: 'none',
      stroke: '#fff',
      'stroke-width': 4,
      'stroke-opacity': 0.8,
    }),
    svg('rect', { x: -366, y: -244, width: 732, height: 244, fill: '#0d1612' }),
    svg('rect', { x: -366, y: -244, width: 732, height: 244, fill: 'url(#net)' }),
    svg('path', { class: 'zones', d: 'M-244-244V0M244-244V0M-366-130H-244M244-130H366' }),
    [
      [-305, -166, 5],
      [305, -166, 5],
      [-305, -44, 3],
      [305, -44, 3],
      [-150, -100, 1],
      [150, -100, 1],
    ].map(([x, y, points]) => svg('text', { class: 'zone-points', x, y }, points)),
    svg('path', { class: 'frame', d: 'M-366 0V-244H366V0' }),
    keeper(),
    mine && [crosshair, target],
    football(),
    svg('text', { class: 'verdict', x: 0, y: -272 }),
  );
  if (!mine) return picture;

  const showAim = () =>
    crosshair.setAttribute('transform', `translate(${aim.x * 100} ${aim.y * -100})`);
  const setAim = (x, y) => {
    aim.x = Math.min(POST, Math.max(-POST, x));
    aim.y = Math.min(BAR, Math.max(0, y));
    showAim();
  };
  const follow = ({ clientX, clientY }) => {
    const toDrawing = picture.getScreenCTM().inverse();
    const { x, y } = new DOMPoint(clientX, clientY).matrixTransform(toDrawing);
    setAim(x / 100, y / -100);
  };
  const shoot = async () => {
    if (sent) return;
    sent = true;
    sent = await move({ type: 'shoot', ...aim, power }); // If it was refused, try again.
  };

  target.addEventListener('pointermove', follow);
  target.addEventListener('click', (event) => {
    follow(event);
    shoot();
  });

  // Aiming also works with the arrow keys and Enter.
  picture.setAttribute('tabindex', 0);
  picture.setAttribute('role', 'application');
  picture.setAttribute('aria-label', 'Goal. Aim with the arrow keys and shoot with Enter.');
  const steps = {
    ArrowLeft: [-0.1, 0],
    ArrowRight: [0.1, 0],
    ArrowUp: [0, 0.1],
    ArrowDown: [0, -0.1],
  };
  picture.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') shoot();
    else if (steps[event.key]) setAim(aim.x + steps[event.key][0], aim.y + steps[event.key][1]);
    else return;
    event.preventDefault();
  });

  showAim();
  return picture;
}

/** Drawn around its feet, with both hands up. */
function keeper() {
  return svg(
    'g',
    { class: 'keeper' },
    svg('path', { class: 'limb legs', d: 'M-13-84L-24-6M13-84L24-6' }),
    svg('path', { class: 'limb arms', d: 'M-24-142L-40-190M24-142L40-190' }),
    svg('rect', { x: -31, y: -154, width: 62, height: 66, rx: 14, fill: '#ffd60a' }),
    svg('rect', { x: -29, y: -100, width: 58, height: 32, rx: 7, fill: '#17211c' }),
    svg('circle', { cx: 0, cy: -174, r: 17, fill: '#c68b5e' }),
    svg('path', { d: 'M-17-176a17 17 0 0 1 34 0q-17-9-34 0Z', fill: '#17211c' }),
    svg('text', { x: 0, y: -110, 'font-size': 38, fill: '#17211c' }, '1'),
    svg('circle', { class: 'glove', cx: -42, cy: -198, r: 14 }),
    svg('circle', { class: 'glove', cx: 42, cy: -198, r: 14 }),
  );
}

function football() {
  return svg(
    'g',
    { class: 'ball' },
    svg('circle', { r: 21, fill: '#fff', stroke: '#17211c', 'stroke-width': 2 }),
    svg('path', { d: 'M0-9L8.600-2.800 5.300 7.300H-5.300L-8.600-2.800Z', fill: '#17211c' }),
    svg('path', {
      d: 'M0-9V-20M8.600-2.800L19-6M5.300 7.300L11.500 16.500M-5.300 7.300L-11.500 16.500M-8.600-2.800L-19-6',
      stroke: '#17211c',
      'stroke-width': 2.5,
    }),
  );
}

async function playShot(picture, { dive, outcome, points, power: strength, x, y }) {
  const ball = picture.querySelector('.ball');
  const verdict = picture.querySelector('.verdict');
  const flight = calm.matches ? 1 : powers[strength].flight;
  const end = { x: x * 100, y: y * -100 };
  const keep = (duration, more) => ({ duration, fill: 'forwards', ...more });
  picture.classList.add('shot');

  ball.animate(
    { transform: `translate(${end.x}px, ${end.y}px) scale(0.6) rotate(300deg)` },
    keep(flight, { easing: 'cubic-bezier(0.3, 0.6, 0.6, 1)' }),
  );
  picture
    .querySelector('.keeper')
    .animate(
      { transform: divePose(dive, outcome === 'saved' ? end : null) },
      keep(flight * 0.7, { delay: flight * 0.3, easing: 'ease-out' }),
    );
  await wait(flight);

  if (outcome === 'goal') {
    const ground = `translate(${end.x}px, -12px) scale(0.6) rotate(340deg)`;
    ball.animate({ transform: ground }, keep(calm.matches ? 1 : 450, { easing: 'ease-in' }));
  }
  const texts = { goal: `Goal! +${points}`, saved: 'Saved!', missed: 'Missed!' };
  verdict.textContent = texts[outcome];
  verdict.classList.add('shown', outcome);
  await wait(1500);
}

/** Moves the keeper so that the gloves meet the ball, or to the wrong side of the goal. */
function divePose(dive, ball) {
  if (dive === 'middle') {
    return ball
      ? `translate(${ball.x}px, ${Math.min(0, ball.y + 198)}px)`
      : 'translate(0px, -20px)';
  }
  const side = dive === 'left' ? -1 : 1;
  const hands = ball ?? { x: side * 270, y: -120 };
  // Tilted by 70 degrees, the gloves are 97 to the side and 130 above the feet.
  const x = hands.x - side * 97;
  const y = Math.min(70, hands.y + 130);
  return `translate(${x}px, ${y}px) rotate(${side * 70}deg)`;
}

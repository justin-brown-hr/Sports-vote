// The page of a group lead: the game, plus the switch card between games.

import { act, connect, h, showTitle } from './base.js';
import { createStage } from './stage.js';

const panel = document.querySelector('#panel');
const stage = createStage(document.querySelector('#stage'), {
  onShown({ account, match, switchCard }) {
    const myTurn = match.active.includes(account);
    document.title = myTurn ? 'Your turn! · Sports Vote' : 'Sports Vote';
    showSwitchCard(switchCard);
  },
});

connect((state) => {
  if (!state.account) location.replace('/');
  else if (state.account === 'admin') location.replace('/admin');
  else {
    const { name } = state.groups.find(({ id }) => id === state.account);
    document.querySelector('#who').textContent = name;
    showTitle(state.match);
    stage.update(state);
  }
});

let shownCard = 'none';

function showSwitchCard(card) {
  const key = JSON.stringify(card);
  if (key === shownCard) return;
  shownCard = key;
  panel.hidden = !card;
  if (!card) return;

  const { sport, used } = card;
  const other = sport === 'football' ? 'volleyball' : 'football';
  const [text, button] = used
    ? [
        `Your group switches to ${sport} on the next match day.`,
        h('button', { class: 'button', onclick: () => act('takeBackSwitchCard') }, 'Take it back'),
      ]
    : [
        `Your group had ${other} twice in a row, so you have a switch card for the next match day.`,
        h(
          'button',
          { class: 'button main', onclick: () => act('useSwitchCard') },
          `Switch to ${sport}`,
        ),
      ];
  panel.replaceChildren(h('p', {}, text), button);
}

// The big screen: everyone can watch, nobody can play from here.

import { connect, showTitle } from './base.js';
import { createStage } from './stage.js';

const stage = createStage(document.querySelector('#stage'));

connect((state) => {
  showTitle(state.match);
  // A lead who opens this page just watches as well.
  stage.update({ ...state, account: null });
});

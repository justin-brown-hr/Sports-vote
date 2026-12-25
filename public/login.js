import { get, post } from './base.js';

const form = document.querySelector('form');
const error = document.querySelector('.form-error');
const goHome = (account) => location.replace(account === 'admin' ? '/admin' : '/play');

try {
  const { account, isNew } = await get('state');
  if (account) goHome(account);
  else if (isNew) location.replace('/setup');
} catch (reason) {
  error.textContent = reason.message;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  error.textContent = '';
  try {
    const { account } = await post('login', Object.fromEntries(new FormData(form)));
    goHome(account);
  } catch (reason) {
    error.textContent = reason.message;
  }
});

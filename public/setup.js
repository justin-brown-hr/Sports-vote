import { get, post } from './base.js';

const form = document.querySelector('form');
const error = document.querySelector('.form-error');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { again, ...account } = Object.fromEntries(new FormData(form));
  if (account.password !== again) {
    error.textContent = 'The two passwords are different.';
    return;
  }
  try {
    await post('setup', account);
    location.replace('/admin');
  } catch (reason) {
    error.textContent = reason.message;
  }
});

try {
  const { isNew } = await get('state');
  document.querySelector('#exists').hidden = isNew;
} catch (reason) {
  error.textContent = reason.message;
}

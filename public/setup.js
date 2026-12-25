import { post } from './base.js';

const form = document.querySelector('form');
const error = document.querySelector('.form-error');

// On a PC, npm start shows a link that already has the code.
form.elements.code.value = decodeURIComponent(location.hash.slice(1));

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

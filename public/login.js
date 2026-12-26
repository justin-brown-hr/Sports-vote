import { get, h, post } from './base.js';

const form = document.querySelector('form');
const error = document.querySelector('.form-error');
const { loginId, password } = form.elements;
const goHome = (account) => location.replace(account === 'admin' ? '/admin' : '/play');

try {
  const { account, adminId, groups } = await get('state');
  if (account) goHome(account);
  loginId.append(
    ...groups.map((group) => h('option', { value: group.loginId }, `${group.loginId} · ${group.name}`)),
    h('option', { value: adminId, 'data-admin': true }, `${adminId} (admin)`),
  );
  showPassword(); // The browser may have kept the choice from before.
} catch (reason) {
  error.textContent = reason.message;
}

/** Only the admin needs a password. */
function showPassword() {
  const isAdmin = 'admin' in (loginId.selectedOptions[0]?.dataset ?? {});
  document.querySelector('#password').hidden = !isAdmin;
  password.disabled = !isAdmin; // so that the form can be sent without it
  if (isAdmin) password.focus();
  else password.value = '';
}

loginId.addEventListener('change', showPassword);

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

'use strict';

const form = document.getElementById('forget');
const done = document.getElementById('done');
const button = form.querySelector('button');
form.addEventListener('input', () => { done.hidden = true; });
form.addEventListener('submit', async event => {
  event.preventDefault();
  const email = form.elements.email.value.trim();
  done.hidden = true;
  button.disabled = form.elements.email.disabled = true;
  button.textContent = 'Removing…';
  done.className = 'error';
  try {
    const res = await fetch('/api/forget', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email })
    });
    if (res.ok) {
      done.textContent = 'We’ve removed any saved details associated with that email address.';
      done.className = 'success';
      form.reset();
    } else {
      done.textContent = 'We couldn’t process your request. Please try again in a few minutes.';
    }
  } catch {
    done.textContent = 'We couldn’t connect. Check your connection and try again.';
  } finally {
    done.hidden = false;
    button.disabled = form.elements.email.disabled = false;
    button.textContent = 'Delete my details';
  }
});
button.disabled = false;

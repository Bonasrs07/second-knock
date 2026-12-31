import '@fontsource-variable/red-hat-text/index.css';
import './page.css';

let queue = Promise.resolve();

/**
 * The page works without this script: every button is an ordinary form.
 * With it, the answer replaces the old content in place, so the page does not jump to the top.
 * Quick presses wait for each other, so none is lost.
 */
document.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target as HTMLFormElement;
  const button = event.submitter as HTMLButtonElement | null;
  const fields = new URLSearchParams();
  if (button?.name) fields.set(button.name, button.value);
  queue = queue.then(() => send(form.action, fields, button?.id ?? ''));
});

async function send(address: string, fields: URLSearchParams, pressed: string): Promise<void> {
  document.body.ariaBusy = 'true';
  try {
    const response = await fetch(address, { method: 'POST', body: fields });
    const next = new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('main');
    if (!next) throw new Error('No content');
    document.querySelector('main')!.replaceWith(next);
    (document.getElementById(pressed) ?? next.querySelector('button'))?.focus({ preventScroll: true });
    // On a phone the results are below the buttons, so bring them into view.
    const results = next.querySelector('.compare');
    if (results && results.getBoundingClientRect().bottom > innerHeight) {
      results.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }
  } catch {
    document.querySelector('[role=status]')?.replaceChildren('The demo cannot be reached. Check your connection and try again.');
  } finally {
    document.body.ariaBusy = 'false';
  }
}

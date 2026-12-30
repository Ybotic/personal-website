// The "Try out my team" button. The game itself (js/battle/, and the battle
// engine in its own worker) loads only when it is opened.

const button = document.getElementById('fight');
let loading = null;
let open = false;

const load = () => (loading ??= import('./battle/app.js').catch((err) => { loading = null; throw err; }));

// Hovering or focusing is a good hint that a click is coming
const warm = () => { load().then((m) => m.prepare()).catch(() => {}); };
button.addEventListener('pointerenter', warm, { once: true });
button.addEventListener('focus', warm, { once: true });

button.addEventListener('click', async () => {
  if (open) return;
  open = true;
  button.setAttribute('aria-busy', 'true');
  try {
    const { launch } = await load();
    await launch(button);
  } catch (err) {
    console.error('The battle could not start:', err);
  } finally {
    open = false;
    button.removeAttribute('aria-busy');
  }
});

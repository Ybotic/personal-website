// The "Domain Expansion: Infinity" button. Everything heavy (three.js, the
// shaders, the sound) lives in js/domain/ and loads only when it is needed.

const button = document.getElementById('domain');
let loading = null;
let open = false;

const load = () => (loading ??= import('./domain/expansion.js').catch((err) => { loading = null; throw err; }));

if (window.WebGL2RenderingContext) button.hidden = false;

// Hovering or focusing is a good hint that a click is coming
const warm = () => { load().then((m) => m.prepare()).catch(() => {}); };
button.addEventListener('pointerenter', warm, { once: true });
button.addEventListener('focus', warm, { once: true });

button.addEventListener('click', async () => {
  if (open) return;
  open = true;
  button.classList.add('casting');
  button.setAttribute('aria-busy', 'true');
  try {
    const { expand } = await load();
    await expand(button);
  } catch (err) {
    console.error('Domain Expansion failed:', err);
  } finally {
    open = false;
    button.classList.remove('casting');
    button.removeAttribute('aria-busy');
  }
});

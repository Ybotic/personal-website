import { fetchGif } from './gif.js';

onmessage = async ({ data: { id, urls } }) => {
  try {
    const art = await fetchGif(urls);
    postMessage({ id, art }, art.frames.map((f) => f.data.buffer));
  } catch (err) {
    postMessage({ id, failure: err.message });
  }
};

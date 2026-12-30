# personal-website

[ybot.wf](https://www.ybot.wf) runs on Cloudflare Workers. Pushing to `main` deploys it.

- `site/` is the website, served as it is
- `worker/index.mjs` handles redirects, `/api/now-playing` and `/trials`
- `npm run dev` runs it locally, and `npm run deploy` deploys it by hand

Vercel also deploys every push, as a backup: [ybotic.vercel.app](https://ybotic.vercel.app)

# Put the site on Vercel

The website is the `site/` folder. It is plain files, so Vercel has nothing to build. `vercel.json` already tells it which folder to serve, the clean addresses (`/how`, `/risks`, `/progress`, `/vault`), the 404 page, caching and the security headers.

## The simple way: from GitHub
1. Put this whole folder in a GitHub repository.
2. On vercel.com choose Add New, Project, then import the repository.
3. Leave every setting as it is. Framework Preset should say Other. Do not set a Root Directory.
4. Press Deploy. You get a `something.vercel.app` address.
5. For your own domain: Project, Settings, Domains, add it, then copy the records Vercel shows into Namecheap under Advanced DNS.

## Or from a terminal
```bash
npx vercel          # a private preview
npx vercel --prod   # the public address
```

## After the first deploy
1. Tell the pages their address, so shared links show the picture and search engines get the right link:
   ```bash
   python3 scripts/build-site.py --origin https://your-domain.xyz
   ```
   Commit and push. Vercel redeploys by itself.
2. Open every page on your phone.
3. When a testnet vault is live, set `PINNED_VAULT` in `site/js/config.js` and run the `build-site.py` command above again: the buttons, the "not live" lines and the page descriptions change by themselves. Update the Progress page text too. Before mainnet, rewrite the "test money" lines. Until then the Vault page shows labelled demo data. Never share a link with `?vault=` in it.
4. If you change the network address in `config.js`, add the same address to `connect-src` in `vercel.json`, or the browser will block it.

## Check it on your own computer first
```bash
python3 scripts/serve.py      # http://127.0.0.1:8090, with the same rules as Vercel
```

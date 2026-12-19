# Verification

Run against isolated local PostgreSQL and Redis instances. Never run integration tests against public data.

1. Install Node 24, Python 3.13 or 3.14 and Chrome. Use `npm ci --ignore-scripts`, `npm run generate` and `python -m pip install -r media/requirements.txt`. Set local service URLs and keys in .env. Set SITE_URL=http://127.0.0.1:3200 and MEDIA_HOSTS=interactive-examples.mdn.mozilla.net for the external sample test.
2. Run `npx prisma migrate deploy` and `npx prisma migrate status`. Run `npm test` for provider checks and `python tests/media_test.py` for generated media. This creates test-only files under .local. The test decodes audio and video outputs, checks images, timing data and captions, and submits invalid media.
3. Run `npm run build`. Start the Python process with MEDIA_SECRET loaded from the environment, using `python media/service.py`. Start `npm run worker` and `npm run start -- -H 127.0.0.1 -p 3200` in separate terminals.
4. Run `npm run integration` to exercise staff and member authorization, failure handling, deletion and SEO. Run `npm run e2e` for Chrome desktop and mobile, external sample retrieval, guest isolation, audio conversion, ZIP selection, login and Hindi rendering. Network availability of the sample host is required. Test-generated jobs expire normally. Allow the login rate limit to reset between repeated tests.
5. Before a release, check all locales, keyboard navigation and phone downloads on physical devices. Test object expiry with a short retention window, proxy limits, database recovery, concurrency and Redis failure. Measure Core Web Vitals on the target deployment. A successful local build cannot establish production latency.

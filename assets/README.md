# BioMedScholar AI — Biomedical Media Assets

Ready to upload to GitHub with `telegram_media.py`.

## Google integration
- `/image [topic]` uses Google Images through Serper (`POST https://google.serper.dev/images`) when `SERPER_API_KEY` is set in the Hugging Face Space secrets. Aliases: `GOOGLE_SERPER_API_KEY`, `SERPER_KEY`.
- `/video [topic]` uses Google Videos through Serper (`POST https://google.serper.dev/videos`).
- Queries are biomedical and prefer Wikimedia Commons / NIH / DNA Learning Center sources for licensing safety.
- No key, API error, or unusable result → licensed catalog fallback in `media_catalog.json` (embedded in `telegram_media.py` for single-file HF deploy).
- Google video results that are not direct MP4 are shown as thumbnail + watch link; direct MP4 results use Telegram `sendVideo`.

## Catalog topics
Diabetes, cancer, heart, brain, DNA, lab — see `media_catalog.json` for source page, author, license and attribution for every image. Videos: CSHL DNA Learning Center narrated MP4s (DNA replication; Sanger sequencing), linked not copied — check provider terms before redistributing copies.

## Rules
- Remote URLs only; no copyrighted downloads in this folder.
- Keep attribution in captions/README when reusing CC images.
- Verify URLs still return 200 before viva/demo.

## Upload
GitHub/HF root: `telegram_media.py`. Optional repo folder: `assets/media_catalog.json`, `assets/README.md`.

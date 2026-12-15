<p align="center">
  <img src="chromium/images/icon128.png" alt="LocalModeration for Lemmy Icon" width="128">
</p>

<h1 align="center">LocalModeration for Lemmy</h1>

A local-first moderation workspace and persistent keyword ruleset manager for Lemmy moderators across Chrome/Chromium and Firefox. Manage unresolved reports, scan posts and comments against local keyword rulesets, review community modlogs, and export moderation records without relying on any developer backend.

## Install

- [Chrome Web Store](https://chromewebstore.google.com/detail/kbfjonhhbdipehfdcfnmolbgiklehnib)
- [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/aoedcdkdkgejeldnppmlpndonghggapl)
- [Firefox Add-on](https://addons.mozilla.org/en-US/firefox/addon/localmoderation-for-lemmy/)

## Features

- **Unified Moderation Queue:** Hybrid Mod Queue workspace combining unresolved reports and active ruleset matches (`All`), dedicated `Reports`, `Rule Matches`, `Content`, and managed-community `Modlog` views with range pagination, score/comment counts, clickable federated user/community links (`@user@instance`, `c/community@instance`), detailed modlog metadata, and one-click actions (`Approve`, `Lock`, `Remove`, `Copy link`).
- **Optional Media Previews & Lightbox:** Off by default; enable `Show media previews in queue` in `Settings` to render square media thumbnails and open full-size images/videos in an in-page lightbox.
- **API v3 & v4 Auto-Detection:** Supports legacy Lemmy v3 and v4 account/cursor routes automatically.
- **Persistent Local Keyword Rulesets:** Create, scope (global or per-instance), enable/disable, and import/export JSON rulesets without logging in.
- **Auto-Load Toggle:** Optionally disable automatic queue API fetching on startup in `Settings` for manual refresh control.
- **Local Moderation History:** Tracks removals, locks, and report resolutions in `storage.local` with period filtering, pagination, and export.
- **Pre-Authorized & Custom Instances:** Includes `host_permissions` for 79 curated public Lemmy instances for prompt-free access, plus saved custom instance presets (`https://` or `http://`) reachable via optional per-instance permission grants (`optional_host_permissions`).
- **Meshranium Integration:** Opt-in export of moderation reports and logs to **SolidWriting** (`export_moderation_report`) and **SolidSheets** (`import_moderation_log`) from the Integrations panel via Desktop Native Messaging or Android `meshranium://` deep links.
- **Multi-language:** Supports Arabic (`ar`), German (`de`), English (`en`), Spanish (`es`), French (`fr`), Japanese (`ja`), Korean (`ko`), Portuguese (`pt_BR`), Russian (`ru`), Turkish (`tr`), and Chinese Simplified (`zh_CN`), including right-to-left (RTL) layout for Arabic.
- **Local & Private:** No developer servers, no tracking, and no analytics; Lemmy CAPTCHA is rendered inline and Anubis/Cloudflare interstitials open in a normal browser tab for manual verification.

## Local Development

### Chromium

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the [`chromium/`](chromium/) directory.

### Firefox

1. Open `about:debugging#/runtime/this-firefox` (Firefox 140+).
2. Click **Load Temporary Add-on** and select [`firefox/manifest.json`](firefox/manifest.json).

### Tests

```powershell
node --test --test-concurrency=1 .github/*.test.mjs
```

## Disclaimer

This extension is not affiliated with or endorsed by Lemmy or any specific Fediverse instance.

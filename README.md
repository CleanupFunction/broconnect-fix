# BroConnect Fix

A lightweight browser extension for Chrome, Brave, Edge, and Arc that fixes video layout, pinning, and active speaker visibility on `connect.brototype.com` meetings.

## What It Fixes

- **No More Overlapping Tiles:** Dynamically sizes and packs every participant tile to fit your screen cleanly without scrolling or clipped names/avatars.
- **Smooth Grid Transitions:** Tiles glide smoothly into place when people join, leave, or when you open/close the Chat or People sidebar.
- **Uncropped Pinned Spotlight:** Pinning someone keeps their full `16:9` frame visible without stretching or cutting off half their display.
- **Clean Side Strip (`+N more`):** Automatically expands the side strip to 2 columns when space allows, groups extra participants under a `+N more` tile (click to expand/collapse), and highlights who is speaking inside the overflow.
- **Active Speaker Highlight:** Adds a Google Meet-style border ring, animated 3-bar audio indicator, and pulsing avatar halo around whoever is speaking.

---

## How to Install

### Option 1: Download ZIP (Easiest)
1. Click the green **`<> Code`** button at the top of this page and select **Download ZIP**.
2. Unzip the downloaded file (`broconnect-fix-main.zip`) somewhere permanent (for example, your `Documents` folder) so you don't accidentally delete it later.
3. Open your browser's extensions page:
   - **Chrome:** `chrome://extensions`
   - **Brave:** `brave://extensions`
   - **Edge:** `edge://extensions`
4. Turn on **Developer mode** (toggle in the top-right corner).
5. Click **Load unpacked** (top-left) and select the unzipped `broconnect-fix-main` folder.

### Option 2: Git Clone
```bash
git clone https://github.com/z6nlabs/broconnect-fix.git
```
Then follow steps 3–5 above and select the cloned `broconnect-fix` folder.

> **Updating later:** If you downloaded the ZIP, replace the folder with the new version and click the **Reload** icon on the extension card in `chrome://extensions`. If you used `git clone`, run `git pull` and click **Reload**.

---

## How to Use

1. Join any meeting at `connect.brototype.com/j/<meeting-id>`. The extension activates automatically once you're inside the meeting room.
2. Click the **BroConnect Fix** extension icon in your browser toolbar to customize:
   - **Enable Optimizer:** Turn layout optimization on or off.
   - **Highlight Active Speaker:** Toggle the speaking border, audio bars, and avatar halo.
   - **Tile Aspect Ratio:** `16:9` (Widescreen), `4:3` (Compact), or `1:1` (Square).
   - **Tile Gap:** Tight (`6px`), Balanced (`10px`), or Spacious (`14px`).
   - **Max Columns Cap:** Auto (recommended) or cap at 3–6 columns.

---

## Privacy

- Runs **only** on `connect.brototype.com/j/*`.
- No analytics, no tracking, and no external network requests.
- Your preferences are saved locally using browser storage (`chrome.storage.sync`).

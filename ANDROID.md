# Android app (Trusted Web Activity)

The Android app is a Trusted Web Activity (TWA) built with Bubblewrap. It opens the live site,
`https://junekingsbury.github.io/Riftbreakers/`, full screen in Chrome. So **most game updates
need no Android work at all**: push to `main` and the app shows the new version.

| What | Where |
|---|---|
| Web manifest (name, icon, colors, orientation) | `manifest.webmanifest`, linked from `index.html` |
| App icons | `icons/icon-256.png`, `icons/icon-512.png` (2x nearest-neighbor of the rune) |
| Android project (Bubblewrap) | `~/Desktop/riftbreakers-android/`, outside this repo |
| Signing key | `~/Desktop/riftbreakers-android/android.keystore` (back it up; passwords in a password manager) |
| Digital Asset Links (hides the URL bar) | `https://junekingsbury.github.io/.well-known/assetlinks.json`, served from the `JuneKingsbury.github.io` repo |
| Package ID (permanent) | `io.github.junekingsbury.riftbreakers` |

**Never commit `android.keystore` or its passwords** to this repo or the `JuneKingsbury.github.io`
repo. Both are public.

## Running Bubblewrap

Bubblewrap 1.28 crashes on Node 26 (`ERR_USE_AFTER_CLOSE: readline was closed`), so run it with
Node 22. Every `bubblewrap` command below has this form. Run it from the Android project folder:

```bash
cd ~/Desktop/riftbreakers-android
/opt/homebrew/opt/node@22/bin/node /opt/homebrew/lib/node_modules/@bubblewrap/cli/bin/bubblewrap.js <command>
```

The JDK is Homebrew's `openjdk@17`. Its path (`/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk`)
is saved in `~/.bubblewrap/config.json`.

## 1. Updating the game (web code, content, art, audio)

1. Commit and push to `main`.
2. Wait for GitHub Pages to deploy (a minute or two).
3. That's it. The app loads the new version the next time it opens. GitHub Pages lets browsers
   cache files for about 10 minutes, so a phone may show the old version briefly.

**No rebuild or store upload is needed**, unless you changed something in section 2.

## 2. Rebuilding the app

Rebuild when you change anything the Android app copies from the manifest at build time:
- the name, icon, colors or orientation in `manifest.webmanifest`
- the start URL or the site's address
- or when the Play Store requires a newer target Android version (see section 5).

1. Edit `manifest.webmanifest` and the icons, then commit and push. Wait for Pages to deploy, since
   Bubblewrap reads the *live* manifest.
2. Pull the changes into the Android project. This also bumps the version code, which Play
   requires on every upload:
   ```bash
   cd ~/Desktop/riftbreakers-android
   /opt/homebrew/opt/node@22/bin/node /opt/homebrew/lib/node_modules/@bubblewrap/cli/bin/bubblewrap.js merge
   ```
   If only Bubblewrap itself changed (no manifest edits), run `update` instead of `merge`.
   Add `--appVersionName 1.1` (or similar) to either command to set the version number players see.
3. Build. It asks for the keystore and key passwords:
   ```bash
   /opt/homebrew/opt/node@22/bin/node /opt/homebrew/lib/node_modules/@bubblewrap/cli/bin/bubblewrap.js build
   ```
   To skip the password prompts, set them in the current terminal only (not in `~/.bash_profile`):
   ```bash
   export BUBBLEWRAP_KEYSTORE_PASSWORD='...'
   export BUBBLEWRAP_KEY_PASSWORD='...'
   ```
4. Test on a phone with USB debugging on:
   ```bash
   /opt/homebrew/opt/node@22/bin/node /opt/homebrew/lib/node_modules/@bubblewrap/cli/bin/bubblewrap.js install
   ```
   If that fails, use adb directly:
   ```bash
   ~/.bubblewrap/android_sdk/platform-tools/adb install -r ~/Desktop/riftbreakers-android/app-release-signed.apk
   ```
5. If the app is on the Play Store, upload the new `app-release-bundle.aab` (section 4).

Rebuilding with the same keystore doesn't change the fingerprint, so `assetlinks.json` stays as is.

## 3. First Play Store release

1. **Developer account.** Sign up at <https://play.google.com/console> (one-time fee). New
   personal accounts must run a **closed test with at least 12 testers for 14 days** before
   production access opens `[VERIFY: current Play policy]`. Plan for that.
2. **Create the app** in Play Console. Use the package ID above, which is fixed once uploaded.
3. **Upload `app-release-bundle.aab`** to a testing track (Internal testing first). Accept **Play
   App Signing** when asked. Google then signs the released app with its own key, and your
   keystore becomes the *upload key*.
4. **Add Google's signing key to Digital Asset Links.** Without this step, store installs show the
   URL bar.
   1. Play Console, then **Test and release → App integrity → App signing**. Copy the
      **App signing key certificate SHA-256 fingerprint**.
   2. Add it to the Android project and regenerate the file:
      ```bash
      cd ~/Desktop/riftbreakers-android
      /opt/homebrew/opt/node@22/bin/node /opt/homebrew/lib/node_modules/@bubblewrap/cli/bin/bubblewrap.js fingerprint add <PLAY_SHA256>
      /opt/homebrew/opt/node@22/bin/node /opt/homebrew/lib/node_modules/@bubblewrap/cli/bin/bubblewrap.js fingerprint generateAssetLinks
      ```
      The new `assetlinks.json` lists both fingerprints: your upload key (for sideloaded and
      `install` builds) and Google's (for store installs). Keep both.
   3. Publish it:
      ```bash
      cp ~/Desktop/riftbreakers-android/assetlinks.json ~/Desktop/JuneKingsbury.github.io/.well-known/
      git -C ~/Desktop/JuneKingsbury.github.io commit -am "Add Play signing key to asset links"
      git -C ~/Desktop/JuneKingsbury.github.io push
      ```
   4. Check it (section 6).
5. **Store listing and policy forms** (Play Console → Grow / Policy and programs):
   - App icon 512×512: `~/Desktop/riftbreakers-android/store_icon.png` or `icons/icon-512.png`
   - Feature graphic 1024×500 (not made yet)
   - At least 2 phone screenshots, in portrait
   - Short and full description
   - Privacy policy URL: `https://junekingsbury.github.io/Riftbreakers/privacy.html`
   - **Data safety** form: declare what leaves the device. That's Google Drive cloud saves
     (`js/core/gdrive.js`) and anything sent to the Cloudflare worker
     (`riftbreak-api.jurbanics.workers.dev`), such as the online leaderboard.
   - Content rating questionnaire, target audience, ads declaration (no ads)
6. Install from the testing track on a phone. Confirm there's no URL bar and that Google Drive
   sign-in works.
7. Once the closed-test requirement is met, promote the release to Production.

## 4. Later Play Store updates

You only need these when section 2 applies. Web-only changes (section 1) reach store users with
no upload.

1. Rebuild with `merge` or `update`, then `build` (section 2). Each version code must be higher
   than the last upload. `merge`/`update` handle that unless you pass `--skipVersionUpgrade`.
2. In Play Console, create a new release on the track you want and upload the new
   `app-release-bundle.aab`.
3. Roll it out.

## 5. Yearly maintenance

Every year, Google Play raises the minimum **target Android version** (target SDK) for app
updates. When Play Console warns about it:

```bash
npm i -g @bubblewrap/cli@latest
cd ~/Desktop/riftbreakers-android
/opt/homebrew/opt/node@22/bin/node /opt/homebrew/lib/node_modules/@bubblewrap/cli/bin/bubblewrap.js update
/opt/homebrew/opt/node@22/bin/node /opt/homebrew/lib/node_modules/@bubblewrap/cli/bin/bubblewrap.js build
```

Then upload the new `.aab` (section 4). A newer Bubblewrap may support Node 26 or need a newer
JDK. If so, `bubblewrap doctor` reports it.

## 6. Checks and troubleshooting

**Is Digital Asset Links working?**
```bash
curl -s https://junekingsbury.github.io/.well-known/assetlinks.json
curl -s "https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://junekingsbury.github.io&relation=delegate_permission/common.handle_all_urls"
```
The second command should list `io.github.junekingsbury.riftbreakers`.

**Which key signed an APK?** No password needed:
```bash
JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home \
  ~/.bubblewrap/android_sdk/build-tools/36.1.0/apksigner verify --print-certs \
  ~/Desktop/riftbreakers-android/app-release-signed.apk
```
The build-tools version folder may change after `update`. Check with
`ls ~/.bubblewrap/android_sdk/build-tools`.

| Problem | Cause and fix |
|---|---|
| URL bar shows at the top of the app | The APK's signing key isn't in `assetlinks.json`. Compare the fingerprint `apksigner` prints with the live file. Store installs need Google's key (section 3, step 4). After fixing, uninstall and reinstall the app so Android checks again. |
| `build` doesn't create `assetlinks.json` | `twa-manifest.json` has no `fingerprints`. Run `fingerprint add <SHA256>`, then `fingerprint generateAssetLinks`. |
| Bubblewrap exits without a message, or `ERR_USE_AFTER_CLOSE` | It's running on Node 26. Use the Node 22 form above. |
| Bubblewrap wants to reinstall the JDK | `~/.bubblewrap/config.json` lost `jdkPath`. Run `updateConfig --jdkPath /opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk`. Don't let Bubblewrap download its own JDK: on this Mac it fetched JDK source code instead of a JDK. |
| Play rejects the upload: version code already used | Run `update` (it bumps the code), then `build` again. |
| Lost keystore or passwords | Sideloaded installs can't be updated, so uninstall and reinstall with a new key. On Play, request an upload key reset in App integrity, then add the new key's fingerprint to `assetlinks.json`. |

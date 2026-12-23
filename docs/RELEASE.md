# Android Release Pipeline (F12 — $0 GitHub Releases)

Pushing a tag such as `v3.1.0` triggers `.github/workflows/android-release.yml`, which builds
a signed APK and AAB, runs JUnit tests, and attaches the binaries to a GitHub Release.
Sideloading via GitHub Releases is **$0 forever** (no Google Play Console fee required).

## One-time signing setup

1. Generate your release keystore locally:
   ```bash
   keytool -genkeypair -v -keystore lifeback-release.jks \
     -alias lifeback -keyalg RSA -keysize 4096 -validity 10000
   ```
2. **Back it up in two safe places.** Losing the keystore means you cannot ship an upgrade
   over an existing install without uninstalling first.
3. Base64-encode it and add these **GitHub Repository Secrets**:
   - `ANDROID_KEYSTORE_B64` (single-line base64 of `lifeback-release.jks`)
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS` (`lifeback`)
   - `ANDROID_KEY_PASSWORD`
4. Optional (after creating a release): bump `APP_LATEST_VERSION_CODE` on Render to
   `GITHUB_RUN_NUMBER + 100` so the in-app update banner notifies installed APKs.

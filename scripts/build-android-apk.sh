#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
client_dir="$repo_dir/apps/client"
android_dir="$client_dir/android"
sdk_dir="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-/home/ubuntu/android-sdk-official}}"

export EXPO_PUBLIC_POLO_API_URL="${EXPO_PUBLIC_POLO_API_URL:-https://polo.taylorarchibald.com}"
export EXPO_PUBLIC_DEFAULT_IMMICH_URL="${EXPO_PUBLIC_DEFAULT_IMMICH_URL:-http://127.0.0.1:2283}"
export ANDROID_HOME="$sdk_dir"
export ANDROID_SDK_ROOT="$sdk_dir"

if [[ ! -d "$sdk_dir" ]]; then
  echo "Android SDK not found at $sdk_dir" >&2
  exit 1
fi

version_name="$(node -e "const a = require('$client_dir/app.json'); console.log(a.expo.version);")"
version_code="$(node -e "const a = require('$client_dir/app.json'); console.log(a.expo.android.versionCode);")"
app_id="$(node -e "const a = require('$client_dir/app.json'); console.log(a.expo.android.package);")"

echo "Preparing Immich Polo Android build v${version_name} (build ${version_code}) -> ${EXPO_PUBLIC_POLO_API_URL}"

if [[ ! -d "$android_dir" || "${CLEAN_PREBUILD:-0}" == "1" ]]; then
  (cd "$client_dir" && npx expo prebuild --platform android --no-install)
fi

# Always sync versionCode / versionName from app.json into android/app/build.gradle for incremental builds
sed -i -E "s/versionCode [0-9]+/versionCode ${version_code}/" "$android_dir/app/build.gradle"
sed -i -E "s/versionName \"[^\"]+\"/versionName \"${version_name}\"/" "$android_dir/app/build.gradle"

printf 'sdk.dir=%s\n' "$sdk_dir" > "$android_dir/local.properties"

gradle_args=()
if [[ "$(uname -m)" == "aarch64" || "$(uname -m)" == "arm64" ]]; then
  aapt2_binary="$sdk_dir/build-tools/35.0.1/aapt2"
  qemu_binary="/usr/bin/qemu-x86_64-static"
  qemu_sysroot="/home/ubuntu/.x86_64-sysroot"
  if [[ ! -x "$aapt2_binary" || ! -x "$qemu_binary" || ! -d "$qemu_sysroot" ]]; then
    echo "ARM64 Android builds require Build Tools 35.0.1 and QEMU x86_64 sysroot." >&2
    exit 1
  fi
  wrapper_dir="$android_dir/.gradle/aapt2-override"
  mkdir -p "$wrapper_dir"
  aapt2_override="$wrapper_dir/aapt2"
  cat > "$aapt2_override" <<EOF
#!/bin/sh
exec "$qemu_binary" -L "$qemu_sysroot" "$aapt2_binary" "\$@"
EOF
  chmod 700 "$aapt2_override"
  gradle_args+=("-Pandroid.aapt2FromMavenOverride=$aapt2_override")
  export QEMU_LD_PREFIX="$qemu_sysroot"
  # React Native's Gradle plugin does not auto-detect %OS-BIN% on aarch64 Linux; point directly to linux64-bin (run via QEMU).
  sed -i 's|%OS-BIN%|linux64-bin|g' "$android_dir/app/build.gradle"
fi

# Default to arm64-v8a for fast local builds and lean APKs (override with REACT_NATIVE_ARCHS=armeabi-v7a,arm64-v8a,x86,x86_64 for universal)
react_native_archs="${REACT_NATIVE_ARCHS:-arm64-v8a}"
gradle_args+=("-PreactNativeArchitectures=${react_native_archs}")

# Build standalone APK with embedded JS bundle (release build signed with debug keystore by Expo template)
"$android_dir/gradlew" -p "$android_dir" "${gradle_args[@]}" assembleRelease

apk_source="$android_dir/app/build/outputs/apk/release/app-release.apk"
if [[ ! -f "$apk_source" ]]; then
  echo "Expected APK not found at $apk_source" >&2
  exit 1
fi

slug="immich-polo"
versioned_name="${slug}-${version_name}.apk"
latest_name="${slug}-latest.apk"

artifacts_dir="$repo_dir/artifacts"
mkdir -p "$artifacts_dir"
cp "$apk_source" "$artifacts_dir/$versioned_name"
cp "$apk_source" "$artifacts_dir/$latest_name"

sha256="$(sha256sum "$artifacts_dir/$versioned_name" | awk '{print $1}')"
size_bytes="$(stat -c %s "$artifacts_dir/$versioned_name")"
download_url="https://data.taylorarchibald.com/6524483ea6dcbf7a346ee6f1bb94f500dc59769e20392e7f/immich_polo/${latest_name}"

cat > "$artifacts_dir/APK_CHECKSUMS.txt" <<EOF
${sha256}  ${versioned_name}
${sha256}  ${latest_name}
EOF

cat > "$artifacts_dir/release.json" <<EOF
{
  "appId": "${app_id}",
  "name": "Immich Polo",
  "description": "Private Marco-Polo-style asynchronous video and photo conversations powered by your Immich library.",
  "versionCode": ${version_code},
  "versionName": "${version_name}",
  "sha256": "${sha256}",
  "sizeBytes": ${size_bytes},
  "downloadUrl": "${download_url}",
  "archiveName": "${versioned_name}",
  "notes": "v${version_name}: Hosted media setup, searchable inbox, group creation, featured Polo and horizontal history, automatic playback and speeds up to 3x. Live recording and pre-upload deduplication are not included in this candidate."
}
EOF

if [[ "${PUBLISH_APK:-0}" == "1" ]]; then
  for target_dir in \
    "/home/ubuntu/phone_share/apks/immich_polo" \
    "/srv/opaque-shares/6524483ea6dcbf7a346ee6f1bb94f500dc59769e20392e7f/immich_polo"; do
    mkdir -p "$target_dir"
    cp "$artifacts_dir/$versioned_name" "$target_dir/$versioned_name"
    cp "$artifacts_dir/$latest_name" "$target_dir/$latest_name"
    cp "$artifacts_dir/APK_CHECKSUMS.txt" "$target_dir/APK_CHECKSUMS.txt"
    cp "$artifacts_dir/release.json" "$target_dir/release.json"
    cp "$client_dir/assets/icon.png" "$target_dir/icon.png"
    echo "Published APK bundle to $target_dir"
  done
fi

echo "Done! APK: $artifacts_dir/$versioned_name (sha256: $sha256, size: $size_bytes bytes)"

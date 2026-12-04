import { Linking, Platform } from "react-native";
import { APP_VERSION_CODE, APP_VERSION_NAME } from "./theme";

export const RELEASE_MANIFEST_URL =
  process.env.EXPO_PUBLIC_RELEASE_MANIFEST_URL ||
  "https://data.taylorarchibald.com/6524483ea6dcbf7a346ee6f1bb94f500dc59769e20392e7f/immich_polo/release.json";

export interface ReleaseManifest {
  appId?: string;
  name?: string;
  versionCode: number;
  versionName: string;
  sha256?: string;
  downloadUrl: string;
  notes?: string;
}

export type UpdateCheckResult =
  | { status: "available"; release: ReleaseManifest }
  | { status: "up_to_date"; latestVersion: string }
  | { status: "error"; message: string };

function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  try {
    const response = await fetch(`${RELEASE_MANIFEST_URL}?t=${Date.now()}`, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      return { status: "error", message: `Update server returned HTTP ${response.status}.` };
    }
    const data = (await response.json()) as Partial<ReleaseManifest>;
    if (
      typeof data.versionCode !== "number" ||
      typeof data.versionName !== "string" ||
      typeof data.downloadUrl !== "string"
    ) {
      return { status: "error", message: "Update manifest is incomplete." };
    }
    const isNewer =
      data.versionCode > APP_VERSION_CODE ||
      (data.versionCode === APP_VERSION_CODE && compareSemver(data.versionName, APP_VERSION_NAME) > 0);
    if (isNewer) {
      return {
        status: "available",
        release: {
          appId: data.appId,
          name: data.name,
          versionCode: data.versionCode,
          versionName: data.versionName,
          sha256: data.sha256,
          downloadUrl: data.downloadUrl,
          notes: data.notes,
        },
      };
    }
    return { status: "up_to_date", latestVersion: `v${data.versionName} (build ${data.versionCode})` };
  } catch {
    return { status: "error", message: "Could not reach the update server." };
  }
}

export function isAndroidNative(): boolean {
  return Platform.OS === "android";
}

export async function openUpdateDownload(release: ReleaseManifest): Promise<void> {
  await Linking.openURL(release.downloadUrl);
}

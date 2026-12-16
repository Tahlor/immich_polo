import type { PostSummary, ThreadSummary } from "./api";
import { PoloApiError } from "./api";

export const APP_VERSION_NAME = "0.4.0";
export const APP_VERSION_CODE = 4;
export const APP_VERSION_LABEL = `v${APP_VERSION_NAME} (build ${APP_VERSION_CODE})`;

export const colors = {
  bg: "#0B1120",
  surface: "#131C31",
  elevated: "#1E293B",
  card: "#1E293B",
  cardMine: "#1A2942",
  border: "#2A3950",
  borderSubtle: "#1E293B",
  text: "#F8FAFC",
  muted: "#94A3B8",
  subtle: "#64748B",
  coral: "#FF3B5C",
  coralPressed: "#E11D48",
  immichBlue: "#38BDF8",
  immichBlueBg: "rgba(56, 189, 248, 0.14)",
  emerald: "#22C55E",
  emeraldBg: "rgba(34, 197, 94, 0.16)",
  amber: "#F59E0B",
  amberBg: "rgba(245, 158, 11, 0.16)",
  danger: "#EF4444",
  dangerBg: "rgba(239, 68, 68, 0.16)",
  white: "#FFFFFF",
  black: "#000000",
  overlay: "rgba(5, 8, 18, 0.92)",
  scrim: "rgba(0, 0, 0, 0.55)",
} as const;

export const AVATAR_PALETTE = [
  "#FF3B5C",
  "#38BDF8",
  "#22C55E",
  "#F59E0B",
  "#A855F7",
  "#EC4899",
  "#14B8A6",
  "#6366F1",
] as const;

export function avatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

export function avatarInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function firstName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "Friend";
  return trimmed.split(/\s+/)[0];
}

export function formatRelativeTime(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return "";
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return "";
  const diffSec = Math.round((nowMs - time) / 1000);
  if (diffSec < 45) return "Just now";
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.round(diffHr / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatScheduledTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "Scheduled";
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow = date.toDateString() === tomorrow.toDateString();
  const timeStr = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (isToday) return `Today ${timeStr}`;
  if (isTomorrow) return `Tomorrow ${timeStr}`;
  return `${date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} ${timeStr}`;
}

export function formatDuration(durationMs: number | null | undefined): string {
  if (durationMs === null || durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) {
    return "";
  }
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const secStr = seconds.toString().padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${secStr}`;
  }
  return `${minutes}:${secStr}`;
}

const FRIENDLY_ERROR_MAP: Record<string, string> = {
  invalid_credentials: "Incorrect username or password.",
  username_taken: "That username is already taken.",
  invalid_registration_secret: "Incorrect household invite secret.",
  invalid_invite_code: "That invite code is invalid, expired, or already used.",
  invalid_request: "Please check your inputs and try again.",
  unauthorized: "Your session has expired. Please log in again.",
  forbidden: "You don't have permission to do that.",
  not_thread_member: "You're not a member of this conversation.",
  post_not_found: "This Polo could not be found.",
  not_post_author: "Only the sender can modify this Polo.",
  post_not_scheduled: "This Polo has already been published.",
  visible_at_must_be_future: "Scheduled time must be in the future.",
  invalid_visible_at: "Please choose a valid future time.",
  immich_base_url_not_allowed: "That Immich server URL isn't allowed on this instance.",
  immich_connection_failed: "Media storage is temporarily unavailable. Please try again or contact your host.",
  immich_integration_unverified: "Media storage is temporarily unavailable. Please contact your host.",
  send_in_progress: "This Polo is still sending. Wait a moment and try again.",
  send_cancelled: "This draft was already cancelled.",
  send_post_deleted: "This Polo was already deleted.",
  send_identity_conflict: "This draft changed while sending. Please start a fresh draft.",
  http_401: "Your session has expired. Please log in again.",
  http_403: "You don't have permission to do that.",
  http_404: "We couldn't find what you were looking for.",
  http_502: "Couldn't reach media storage right now. Try again shortly.",
  http_503: "Service is temporarily unavailable. Try again in a moment.",
};

export function formatFriendlyError(error: unknown): string {
  if (error instanceof PoloApiError) {
    if (FRIENDLY_ERROR_MAP[error.code]) return FRIENDLY_ERROR_MAP[error.code];
    if (error.status >= 500) return "Something went wrong on the server. Please try again.";
    const cleaned = error.code.replaceAll("_", " ").trim();
    return cleaned ? `${cleaned[0].toUpperCase()}${cleaned.slice(1)}.` : "Something went wrong.";
  }
  if (error instanceof Error) {
    if (FRIENDLY_ERROR_MAP[error.message]) return FRIENDLY_ERROR_MAP[error.message];
    if (error.message.includes("_") && !error.message.includes(" ")) {
      const cleaned = error.message.replaceAll("_", " ").trim();
      return cleaned ? `${cleaned[0].toUpperCase()}${cleaned.slice(1)}.` : "Something went wrong.";
    }
    if (error.message === "Failed to fetch" || error.message === "Network request failed") {
      return "Can't reach the server. Check your connection and try again.";
    }
    return error.message;
  }
  return "Something went wrong. Please try again.";
}

export function threadDisplayName(thread: ThreadSummary, myUserId: string): string {
  if (thread.title?.trim()) return thread.title.trim();
  const others = thread.members.filter((m) => m.id !== myUserId).map((m) => m.displayName);
  return others.length > 0 ? others.join(", ") : "Just me";
}

export function isPostUnwatched(post: PostSummary, myUserId: string): boolean {
  return post.status === "published" && post.authorId !== myUserId && !post.myView?.watchedAt;
}

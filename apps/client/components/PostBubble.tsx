import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import type { PostSummary } from "../lib/api";
import {
  colors,
  formatDuration,
  formatRelativeTime,
  formatScheduledTime,
  isPostUnwatched,
} from "../lib/theme";
import { AuthorizedImage } from "./AuthorizedImage";
import { Avatar } from "./Avatar";

interface PostBubbleProps {
  post: PostSummary;
  myUserId: string;
  token: string;
  onPress: () => void;
  onReschedulePlusOneHour: (post: PostSummary) => Promise<void>;
  onDeleteScheduled: (post: PostSummary) => Promise<void>;
}

export function PostBubble({
  post,
  myUserId,
  token,
  onPress,
  onReschedulePlusOneHour,
  onDeleteScheduled,
}: PostBubbleProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const isMine = post.authorId === myUserId;
  const isScheduled = post.status === "scheduled";
  const unwatched = isPostUnwatched(post, myUserId);
  const asset = post.assets[0] ?? null;
  const isVideo = asset?.mediaType === "video";
  const durationLabel = isVideo ? formatDuration(asset.durationMs) : "";

  const handleReschedule = async () => {
    setActionBusy(true);
    try {
      await onReschedulePlusOneHour(post);
    } finally {
      setActionBusy(false);
    }
  };

  const handleDelete = async () => {
    setActionBusy(true);
    try {
      await onDeleteScheduled(post);
      setConfirmingDelete(false);
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <View style={[styles.row, isMine ? styles.rowMine : styles.rowTheirs]}>
      {!isMine && (
        <View style={styles.avatarWrap}>
          <Avatar name={post.authorDisplayName} seed={post.authorId} size={32} unread={unwatched} />
        </View>
      )}

      <View
        style={[
          styles.card,
          isMine ? styles.cardMine : styles.cardTheirs,
          isScheduled && styles.cardScheduled,
          unwatched && styles.cardUnwatched,
        ]}
      >
        {/* Header row */}
        <View style={styles.cardHeader}>
          <Text style={styles.authorName} numberOfLines={1}>
            {isMine ? "You" : post.authorDisplayName}
          </Text>
          {unwatched && (
            <View style={styles.newPill}>
              <View style={styles.newDot} />
              <Text style={styles.newText}>New</Text>
            </View>
          )}
          {isScheduled && (
            <View style={styles.scheduledPill}>
              <Text style={styles.scheduledPillText}>
                Scheduled · {formatScheduledTime(post.visibleAt)}
              </Text>
            </View>
          )}
        </View>

        {/* Thumbnail pressable */}
        <Pressable
          accessibilityLabel={isVideo ? `Play video from ${post.authorDisplayName}` : `View photo from ${post.authorDisplayName}`}
          onPress={onPress}
          style={styles.thumbPressable}
        >
          {asset ? (
            <View style={styles.thumbWrap}>
              <AuthorizedImage
                token={token}
                postId={post.id}
                postAssetId={asset.id}
                variant="thumbnail"
                resizeMode="cover"
                style={styles.thumb}
              />
              {isVideo && (
                <>
                  <View style={styles.playOverlay} pointerEvents="none">
                    <View style={styles.playCircle}>
                      <Text style={styles.playIcon}>▶</Text>
                    </View>
                  </View>
                  {durationLabel ? (
                    <View style={styles.durationBadge} pointerEvents="none">
                      <Text style={styles.durationText}>{durationLabel}</Text>
                    </View>
                  ) : null}
                </>
              )}
            </View>
          ) : (
            <View style={styles.missingMedia}>
              <Text style={styles.missingText}>Media unavailable</Text>
            </View>
          )}
        </Pressable>

        {post.caption ? <Text style={styles.caption}>{post.caption}</Text> : null}

        {!isScheduled && (
          <Text style={styles.timestamp}>
            {formatRelativeTime(post.publishedAt ?? post.createdAt)}
          </Text>
        )}

        {/* Scheduled post controls for author */}
        {isScheduled && isMine && (
          <View style={styles.scheduledControls}>
            {confirmingDelete ? (
              <View style={styles.confirmRow}>
                <Text style={styles.confirmText}>Delete? The original media stays safe.</Text>
                <View style={styles.confirmButtons}>
                  <Pressable
                    disabled={actionBusy}
                    onPress={() => setConfirmingDelete(false)}
                    style={styles.smallNeutralButton}
                  >
                    <Text style={styles.smallNeutralText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    disabled={actionBusy}
                    onPress={() => void handleDelete()}
                    style={styles.smallDangerButton}
                  >
                    {actionBusy ? (
                      <ActivityIndicator size="small" color={colors.white} />
                    ) : (
                      <Text style={styles.smallDangerText}>Delete</Text>
                    )}
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={styles.scheduledButtonRow}>
                <Pressable
                  disabled={actionBusy}
                  onPress={() => void handleReschedule()}
                  style={[styles.smallAmberButton, actionBusy && styles.disabled]}
                >
                  <Text style={styles.smallAmberText}>+1h</Text>
                </Pressable>
                <Pressable
                  disabled={actionBusy}
                  onPress={() => setConfirmingDelete(true)}
                  style={[styles.smallDangerOutline, actionBusy && styles.disabled]}
                >
                  <Text style={styles.smallDangerOutlineText}>Delete</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    marginBottom: 14,
  },
  rowMine: {
    justifyContent: "flex-end",
  },
  rowTheirs: {
    justifyContent: "flex-start",
  },
  avatarWrap: {
    paddingBottom: 4,
  },
  card: {
    width: "82%",
    maxWidth: 360,
    borderRadius: 18,
    padding: 10,
    gap: 8,
    borderWidth: 1,
  },
  cardMine: {
    backgroundColor: colors.cardMine,
    borderColor: "#263B5E",
    borderBottomRightRadius: 6,
  },
  cardTheirs: {
    backgroundColor: colors.card,
    borderColor: colors.borderSubtle,
    borderBottomLeftRadius: 6,
  },
  cardScheduled: {
    borderColor: colors.amber,
  },
  cardUnwatched: {
    borderColor: colors.emerald,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 6,
    paddingHorizontal: 2,
  },
  authorName: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  newPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: colors.emeraldBg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  newDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.emerald,
  },
  newText: {
    color: colors.emerald,
    fontSize: 11,
    fontWeight: "800",
  },
  scheduledPill: {
    backgroundColor: colors.amberBg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  scheduledPillText: {
    color: colors.amber,
    fontSize: 11,
    fontWeight: "700",
  },
  thumbPressable: {
    width: "100%",
  },
  thumbWrap: {
    position: "relative",
    width: "100%",
    aspectRatio: 4 / 3,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: colors.surface,
  },
  thumb: {
    width: "100%",
    height: "100%",
    aspectRatio: undefined,
    borderRadius: 12,
  },
  playOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.22)",
  },
  playCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(11, 17, 32, 0.78)",
    borderWidth: 2,
    borderColor: "rgba(255, 255, 255, 0.88)",
    alignItems: "center",
    justifyContent: "center",
    paddingLeft: 3,
  },
  playIcon: {
    color: colors.white,
    fontSize: 20,
  },
  durationBadge: {
    position: "absolute",
    right: 8,
    bottom: 8,
    backgroundColor: "rgba(0, 0, 0, 0.76)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  durationText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: "700",
  },
  missingMedia: {
    height: 110,
    borderRadius: 12,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  missingText: {
    color: colors.muted,
    fontSize: 13,
  },
  caption: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 21,
    paddingHorizontal: 2,
  },
  timestamp: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "500",
    paddingHorizontal: 2,
  },
  scheduledControls: {
    paddingTop: 2,
  },
  scheduledButtonRow: {
    flexDirection: "row",
    gap: 8,
  },
  smallAmberButton: {
    backgroundColor: colors.amberBg,
    borderWidth: 1,
    borderColor: colors.amber,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  smallAmberText: {
    color: colors.amber,
    fontSize: 12,
    fontWeight: "800",
  },
  smallDangerOutline: {
    backgroundColor: colors.dangerBg,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  smallDangerOutlineText: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: "700",
  },
  confirmRow: {
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: 10,
    padding: 8,
  },
  confirmText: {
    color: colors.text,
    fontSize: 12,
  },
  confirmButtons: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
  },
  smallNeutralButton: {
    backgroundColor: colors.elevated,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  smallNeutralText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: "600",
  },
  smallDangerButton: {
    backgroundColor: colors.danger,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    minWidth: 58,
    alignItems: "center",
  },
  smallDangerText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: "700",
  },
  disabled: {
    opacity: 0.45,
  },
});

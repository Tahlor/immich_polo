import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { PostSummary, PostViewSummary } from "../lib/api";
import { colors, formatRelativeTime, formatScheduledTime, isPostUnwatched } from "../lib/theme";
import { AuthorizedImage } from "./AuthorizedImage";
import { AuthorizedVideo } from "./AuthorizedVideo";
import { Avatar } from "./Avatar";

const SPEED_OPTIONS = [1, 1.25, 1.5, 2, 2.5, 3] as const;

interface MediaPlayerModalProps {
  visible: boolean;
  posts: PostSummary[];
  activeIndex: number;
  myUserId: string;
  token: string;
  onChangeIndex: (index: number) => void;
  onClose: () => void;
  onDeletePost: (post: PostSummary) => Promise<void>;
  onViewUpdated: (postId: string, view: PostViewSummary) => void;
}

export function MediaPlayerModal({
  visible,
  posts,
  activeIndex,
  myUserId,
  token,
  onChangeIndex,
  onClose,
  onDeletePost,
  onViewUpdated,
}: MediaPlayerModalProps) {
  const insets = useSafeAreaInsets();
  const [speedIndex, setSpeedIndex] = useState(0);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const post = posts[activeIndex] ?? null;
  const asset = post?.assets[0] ?? null;
  const isAuthor = post?.authorId === myUserId;
  const playbackRate = SPEED_OPTIONS[speedIndex];

  useEffect(() => {
    setConfirmingDelete(false);
  }, [activeIndex, visible]);

  if (!visible || !post) return null;

  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex < posts.length - 1;
  const nextPost = hasNext ? posts[activeIndex + 1] : null;
  const nextIsUnwatched = nextPost ? isPostUnwatched(nextPost, myUserId) : false;

  const cycleSpeed = () => {
    setSpeedIndex((current) => (current + 1) % SPEED_OPTIONS.length);
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDeletePost(post);
      setConfirmingDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  const timeLabel =
    post.status === "scheduled"
      ? `Scheduled · ${formatScheduledTime(post.visibleAt)}`
      : formatRelativeTime(post.publishedAt ?? post.createdAt);

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View
        style={[
          styles.root,
          {
            paddingTop: Math.max(insets.top, 16),
            paddingBottom: Math.max(insets.bottom, 16),
          },
        ]}
      >
        {/* Top bar */}
        <View style={styles.topBar}>
          <View style={styles.authorRow}>
            <Avatar name={post.authorDisplayName} seed={post.authorId} size={38} />
            <View style={styles.authorMeta}>
              <Text style={styles.authorName} numberOfLines={1}>
                {post.authorDisplayName}
              </Text>
              <Text style={[styles.timestamp, post.status === "scheduled" && styles.scheduledText]}>
                {timeLabel} · {activeIndex + 1} of {posts.length}
              </Text>
            </View>
          </View>

          <View style={styles.topActions}>
            {isAuthor && !confirmingDelete && (
              <Pressable
                accessibilityLabel="Delete Polo"
                onPress={() => setConfirmingDelete(true)}
                style={styles.iconButton}
              >
                <Text style={styles.deleteIconText}>Delete</Text>
              </Pressable>
            )}
            <Pressable accessibilityLabel="Close player" onPress={onClose} style={styles.closeButton}>
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>
        </View>

        {/* Inline delete confirmation */}
        {confirmingDelete && (
          <View style={styles.confirmBar}>
            <Text style={styles.confirmText}>
              Delete this Polo? The original media stays safe.
            </Text>
            <View style={styles.confirmActions}>
              <Pressable
                disabled={deleting}
                onPress={() => setConfirmingDelete(false)}
                style={styles.confirmCancel}
              >
                <Text style={styles.confirmCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={deleting}
                onPress={() => void handleConfirmDelete()}
                style={styles.confirmDelete}
              >
                {deleting ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <Text style={styles.confirmDeleteText}>Delete</Text>
                )}
              </Pressable>
            </View>
          </View>
        )}

        {/* Active media stage */}
        <View style={styles.stage}>
          {asset?.mediaType === "video" ? (
            <AuthorizedVideo
              key={post.id}
              token={token}
              postId={post.id}
              postAssetId={asset.id}
              initialPositionMs={post.myView?.playbackPositionMs ?? null}
              playbackRate={playbackRate}
              style={styles.videoStage}
              onWatched={(view) => onViewUpdated(post.id, view)}
              onEnded={() => {
                const next = posts.findIndex((candidate, index) => index > activeIndex && isPostUnwatched(candidate, myUserId));
                if (next >= 0) onChangeIndex(next);
              }}
            />
          ) : asset?.mediaType === "image" ? (
            <AuthorizedImage
              key={post.id}
              token={token}
              postId={post.id}
              postAssetId={asset.id}
              variant="media"
              markSeenOnLoad={post.status === "published"}
              resizeMode="contain"
              style={styles.imageStage}
              onSeen={(view) => onViewUpdated(post.id, view)}
            />
          ) : (
            <View style={styles.unavailable}>
              <Text style={styles.unavailableText}>Media unavailable</Text>
            </View>
          )}
        </View>

        {/* Caption */}
        {post.caption ? (
          <ScrollView style={styles.captionScroll} contentContainerStyle={styles.captionContent}>
            <Text style={styles.caption}>{post.caption}</Text>
          </ScrollView>
        ) : null}

        {/* Bottom navigation & speed controls */}
        <View style={styles.controlsRow}>
          <Pressable
            disabled={!hasPrev}
            onPress={() => onChangeIndex(activeIndex - 1)}
            style={[styles.navButton, !hasPrev && styles.navButtonDisabled]}
          >
            <Text style={[styles.navButtonText, !hasPrev && styles.navButtonTextDisabled]}>
              ← Prev
            </Text>
          </Pressable>

          {asset?.mediaType === "video" ? (
            <Pressable
              accessibilityLabel={`Playback speed ${playbackRate}x`}
              onPress={cycleSpeed}
              style={styles.speedPill}
            >
              <Text style={styles.speedText}>{playbackRate}x</Text>
            </Pressable>
          ) : (
            <View style={styles.spacer} />
          )}

          <Pressable
            disabled={!hasNext}
            onPress={() => onChangeIndex(activeIndex + 1)}
            style={[
              styles.navButton,
              nextIsUnwatched && styles.nextUnwatchedButton,
              !hasNext && styles.navButtonDisabled,
            ]}
          >
            <Text
              style={[
                styles.navButtonText,
                nextIsUnwatched && styles.nextUnwatchedText,
                !hasNext && styles.navButtonTextDisabled,
              ]}
            >
              {nextIsUnwatched ? "Next Unwatched →" : "Next →"}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.black,
    paddingHorizontal: 16,
    gap: 12,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  authorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  authorMeta: {
    flex: 1,
    gap: 2,
  },
  authorName: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "700",
  },
  timestamp: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "500",
  },
  scheduledText: {
    color: colors.amber,
  },
  topActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.dangerBg,
  },
  deleteIconText: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: "700",
  },
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.elevated,
    alignItems: "center",
    justifyContent: "center",
  },
  closeText: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "700",
  },
  confirmBar: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  confirmText: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
  },
  confirmActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
  },
  confirmCancel: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: colors.elevated,
  },
  confirmCancelText: {
    color: colors.text,
    fontWeight: "600",
    fontSize: 13,
  },
  confirmDelete: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: colors.danger,
    minWidth: 74,
    alignItems: "center",
  },
  confirmDeleteText: {
    color: colors.white,
    fontWeight: "700",
    fontSize: 13,
  },
  stage: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    width: "100%",
  },
  videoStage: {
    width: "100%",
    height: "100%",
    aspectRatio: undefined,
    borderRadius: 16,
  },
  imageStage: {
    width: "100%",
    height: "100%",
    aspectRatio: undefined,
    borderRadius: 16,
    backgroundColor: colors.black,
  },
  unavailable: {
    padding: 24,
    borderRadius: 16,
    backgroundColor: colors.surface,
  },
  unavailableText: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: "600",
  },
  captionScroll: {
    maxHeight: 96,
  },
  captionContent: {
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  caption: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingTop: 4,
  },
  navButton: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: colors.elevated,
    minWidth: 94,
    alignItems: "center",
  },
  navButtonDisabled: {
    opacity: 0.35,
  },
  navButtonText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "700",
  },
  navButtonTextDisabled: {
    color: colors.muted,
  },
  nextUnwatchedButton: {
    backgroundColor: colors.emerald,
  },
  nextUnwatchedText: {
    color: colors.bg,
    fontWeight: "800",
  },
  speedPill: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  speedText: {
    color: colors.immichBlue,
    fontSize: 14,
    fontWeight: "800",
  },
  spacer: {
    width: 16,
  },
});

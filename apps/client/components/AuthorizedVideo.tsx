import { useEffect, useRef } from "react";
import { ActivityIndicator, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { VideoView, useVideoPlayer } from "expo-video";
import { postMediaUrl, updatePostView, type PostViewSummary } from "../lib/api";
import { useAuthorizedMediaUri } from "../lib/media-auth";
import { colors } from "../lib/theme";

interface Props {
  token: string;
  postId: string;
  postAssetId: string;
  initialPositionMs?: number | null;
  playbackRate?: number;
  style?: StyleProp<ViewStyle>;
  onProgress?: (ms: number) => void;
  onEnded?: () => void;
  onWatched?: (view: PostViewSummary) => void;
}

interface InnerProps {
  uri: string;
  headers: Record<string, string> | undefined;
  token: string;
  postId: string;
  initialPositionMs?: number | null;
  playbackRate: number;
  onProgress?: (ms: number) => void;
  onEnded?: () => void;
  onWatched?: (view: PostViewSummary) => void;
}

function AuthorizedVideoPlayer({
  uri,
  headers,
  token,
  postId,
  initialPositionMs,
  playbackRate,
  onProgress,
  onEnded,
  onWatched,
}: InnerProps) {
  const restoredRef = useRef(false);
  const watchedNotifiedRef = useRef(false);
  const source = headers ? { uri, headers } : uri;

  const player = useVideoPlayer(source, (instance) => {
    instance.timeUpdateEventInterval = 2;
    instance.playbackRate = playbackRate;
    instance.play();
    if (initialPositionMs && initialPositionMs > 0) {
      instance.currentTime = initialPositionMs / 1000;
      restoredRef.current = true;
    }
  });

  useEffect(() => {
    player.playbackRate = playbackRate;
  }, [player, playbackRate]);

  useEffect(() => {
    const statusSub = player.addListener("statusChange", ({ status }) => {
      if (status === "readyToPlay" && !restoredRef.current && initialPositionMs && initialPositionMs > 0) {
        restoredRef.current = true;
        player.currentTime = initialPositionMs / 1000;
      }
    });

    const timeSub = player.addListener("timeUpdate", ({ currentTime }) => {
      const ms = Math.max(0, Math.round(currentTime * 1000));
      onProgress?.(ms);
      void updatePostView(token, postId, ms)
        .then((view) => {
          if (view.watchedAt && !watchedNotifiedRef.current) {
            watchedNotifiedRef.current = true;
            onWatched?.(view);
          }
        })
        .catch(() => undefined);
    });

    const endSub = player.addListener("playToEnd", () => {
      const durationMs = Number.isFinite(player.duration) && player.duration > 0
        ? Math.round(player.duration * 1000)
        : Math.max(0, Math.round(player.currentTime * 1000));
      onProgress?.(durationMs);
      void updatePostView(token, postId, durationMs)
        .then((view) => {
          if (view.watchedAt && !watchedNotifiedRef.current) {
            watchedNotifiedRef.current = true;
            onWatched?.(view);
          }
        })
        .catch(() => undefined);
      onEnded?.();
    });

    return () => {
      statusSub.remove();
      timeSub.remove();
      endSub.remove();
    };
  }, [initialPositionMs, onEnded, onProgress, onWatched, player, postId, token]);

  return <VideoView player={player} style={styles.video} nativeControls contentFit="contain" />;
}

export function AuthorizedVideo({
  token,
  postId,
  postAssetId,
  initialPositionMs,
  playbackRate = 1,
  style,
  onProgress,
  onEnded,
  onWatched,
}: Props) {
  const url = postMediaUrl(postId, postAssetId);
  const { uri, headers, loading, error } = useAuthorizedMediaUri(url, token);

  return (
    <View style={[styles.frame, style]}>
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.text} />
          <Text style={styles.statusText}>Loading video…</Text>
        </View>
      ) : error || !uri ? (
        <View style={styles.center}>
          <Text style={styles.statusText}>Video unavailable</Text>
        </View>
      ) : (
        <AuthorizedVideoPlayer
          key={uri}
          uri={uri}
          headers={headers}
          token={token}
          postId={postId}
          initialPositionMs={initialPositionMs}
          playbackRate={playbackRate}
          onProgress={onProgress}
          onEnded={onEnded}
          onWatched={onWatched}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: colors.black,
  },
  video: {
    width: "100%",
    height: "100%",
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: colors.surface,
  },
  statusText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "600",
  },
});

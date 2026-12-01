import { ActivityIndicator, Image, StyleSheet, Text, View } from "react-native";
import { VideoView, useVideoPlayer } from "expo-video";
import { pickerThumbnailUrl } from "../lib/api";
import type { DraftMedia } from "../lib/compose";
import { useAuthorizedMediaUri } from "../lib/media-auth";
import { colors, formatDuration } from "../lib/theme";

function LocalVideo({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  return <VideoView player={player} nativeControls contentFit="contain" style={styles.media} />;
}

function ImmichDraftThumb({ connectionId, assetId, token }: { connectionId: string; assetId: string; token: string }) {
  const { uri, headers, loading, error } = useAuthorizedMediaUri(pickerThumbnailUrl(connectionId, assetId), token);
  if (loading) {
    return (
      <View style={[styles.media, styles.center]}>
        <ActivityIndicator color={colors.muted} />
      </View>
    );
  }
  if (error || !uri) {
    return (
      <View style={[styles.media, styles.center]}>
        <Text style={styles.metaText}>Preview unavailable</Text>
      </View>
    );
  }
  return <Image source={headers ? { uri, headers } : { uri }} resizeMode="contain" style={styles.media} />;
}

export function DraftPreview({ media, token, connectionId }: { media: DraftMedia; token: string; connectionId: string }) {
  return (
    <View style={styles.frame}>
      {media.source === "immich" ? (
        <>
          <ImmichDraftThumb connectionId={connectionId} assetId={media.asset.id} token={token} />
          <View style={styles.metaRow}>
            <Text style={styles.badge}>Immich</Text>
            <Text style={styles.metaText}>
              {media.asset.type === "video" ? "Video" : "Photo"}
              {media.asset.durationMs ? ` · ${formatDuration(media.asset.durationMs)}` : ""}
              {media.asset.capturedAt ? ` · ${new Date(media.asset.capturedAt).toLocaleDateString()}` : ""}
            </Text>
          </View>
        </>
      ) : (
        <>
          {media.mediaType === "video" ? (
            <LocalVideo uri={media.file.uri} />
          ) : (
            <Image source={{ uri: media.file.uri }} resizeMode="contain" style={styles.media} />
          )}
          <View style={styles.metaRow}>
            <Text style={styles.badge}>{media.source === "camera" ? "Camera" : "Phone"}</Text>
            <Text style={styles.metaText} numberOfLines={1}>
              {media.file.filename}
            </Text>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    gap: 10,
  },
  media: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: 14,
    backgroundColor: colors.black,
    overflow: "hidden",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  badge: {
    backgroundColor: colors.immichBlueBg,
    color: colors.immichBlue,
    fontSize: 12,
    fontWeight: "700",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: "hidden",
  },
  metaText: {
    color: colors.muted,
    fontSize: 13,
    flex: 1,
  },
});

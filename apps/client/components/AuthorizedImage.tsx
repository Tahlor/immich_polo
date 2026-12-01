import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  View,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { postMediaUrl, postThumbnailUrl, updatePostView, type PostViewSummary } from "../lib/api";
import { useAuthorizedMediaUri } from "../lib/media-auth";
import { colors } from "../lib/theme";

interface Props {
  token: string;
  postId: string;
  postAssetId: string;
  variant?: "media" | "thumbnail";
  markSeenOnLoad?: boolean;
  resizeMode?: "contain" | "cover";
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
  onSeen?: (view: PostViewSummary) => void;
}

export function AuthorizedImage({
  token,
  postId,
  postAssetId,
  variant = "media",
  markSeenOnLoad = false,
  resizeMode = "contain",
  style,
  imageStyle,
  onSeen,
}: Props) {
  const url = variant === "thumbnail" ? postThumbnailUrl(postId, postAssetId) : postMediaUrl(postId, postAssetId);
  const { uri, headers, loading, error } = useAuthorizedMediaUri(url, token);
  const [imgError, setImgError] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const seenSentFor = useRef<string | null>(null);

  useEffect(() => {
    setImgError(false);
    setImgLoaded(false);
  }, [url, uri]);

  const handleLoad = () => {
    setImgLoaded(true);
    if (!markSeenOnLoad || variant === "thumbnail") return;
    if (seenSentFor.current === postId) return;
    seenSentFor.current = postId;
    void updatePostView(token, postId)
      .then((view) => onSeen?.(view))
      .catch(() => undefined);
  };

  const hasFailed = Boolean(error) || imgError;

  return (
    <View style={[styles.container, style]}>
      {uri && !hasFailed ? (
        <Image
          source={headers ? { uri, headers } : { uri }}
          resizeMode={resizeMode}
          style={[styles.image, imageStyle]}
          onLoad={handleLoad}
          onError={() => setImgError(true)}
        />
      ) : null}

      {(loading || (!imgLoaded && !hasFailed && Boolean(uri))) && (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator color={colors.muted} size="small" />
        </View>
      )}

      {hasFailed && (
        <View style={styles.overlay}>
          <Text style={styles.errorText}>Photo unavailable</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    aspectRatio: 4 / 3,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: colors.surface,
    position: "relative",
  },
  image: {
    width: "100%",
    height: "100%",
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  errorText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "600",
  },
});

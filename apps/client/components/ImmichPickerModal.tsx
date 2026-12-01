import { ActivityIndicator, FlatList, Image, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { pickerThumbnailUrl, type ImmichAsset } from "../lib/api";
import { useAuthorizedMediaUri } from "../lib/media-auth";
import { colors, formatDuration } from "../lib/theme";

export type ImmichFilter = "all" | "video" | "image";

interface ImmichPickerModalProps {
  visible: boolean;
  connectionId: string;
  token: string;
  assets: ImmichAsset[];
  filter: ImmichFilter;
  loading: boolean;
  nextCursor: string | null;
  error: string | null;
  onChangeFilter: (filter: ImmichFilter) => void;
  onLoadMore: () => void;
  onSelect: (asset: ImmichAsset) => void;
  onClose: () => void;
}

function PickerThumbTile({
  asset,
  connectionId,
  token,
  onSelect,
}: {
  asset: ImmichAsset;
  connectionId: string;
  token: string;
  onSelect: (asset: ImmichAsset) => void;
}) {
  const { uri, headers, loading } = useAuthorizedMediaUri(
    pickerThumbnailUrl(connectionId, asset.id),
    token,
  );
  const durationLabel = asset.type === "video" ? formatDuration(asset.durationMs) : "";
  const dateLabel = asset.capturedAt
    ? new Date(asset.capturedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })
    : "";

  return (
    <Pressable onPress={() => onSelect(asset)} style={styles.tile}>
      <View style={styles.thumbBox}>
        {uri ? (
          <Image
            source={headers ? { uri, headers } : { uri }}
            resizeMode="cover"
            style={styles.thumbImage}
          />
        ) : (
          <View style={styles.thumbPlaceholder}>
            {loading ? <ActivityIndicator size="small" color={colors.muted} /> : null}
          </View>
        )}

        {asset.type === "video" && (
          <View style={styles.durationBadge}>
            <Text style={styles.durationText}>{durationLabel ? `▶ ${durationLabel}` : "▶ Video"}</Text>
          </View>
        )}
      </View>

      {dateLabel ? (
        <Text style={styles.dateText} numberOfLines={1}>
          {dateLabel}
        </Text>
      ) : null}
    </Pressable>
  );
}

const FILTER_ITEMS: Array<{ key: ImmichFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "video", label: "Videos" },
  { key: "image", label: "Photos" },
];

export function ImmichPickerModal({
  visible,
  connectionId,
  token,
  assets,
  filter,
  loading,
  nextCursor,
  error,
  onChangeFilter,
  onLoadMore,
  onSelect,
  onClose,
}: ImmichPickerModalProps) {
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View
        style={[
          styles.root,
          {
            paddingTop: Math.max(insets.top, 16),
            paddingBottom: Math.max(insets.bottom, 16),
          },
        ]}
      >
        <View style={styles.header}>
          <Text style={styles.title}>Immich Library</Text>
          <Pressable accessibilityLabel="Close Immich library" onPress={onClose} style={styles.closeButton}>
            <Text style={styles.closeText}>Done</Text>
          </Pressable>
        </View>

        <View style={styles.filterRow}>
          {FILTER_ITEMS.map((item) => {
            const active = filter === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => onChangeFilter(item.key)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <FlatList
          data={assets}
          keyExtractor={(item) => item.id}
          numColumns={3}
          columnWrapperStyle={styles.gridRow}
          contentContainerStyle={styles.gridContent}
          renderItem={({ item }) => (
            <PickerThumbTile
              asset={item}
              connectionId={connectionId}
              token={token}
              onSelect={onSelect}
            />
          )}
          ListEmptyComponent={
            loading ? (
              <View style={styles.emptyBox}>
                <ActivityIndicator color={colors.immichBlue} />
                <Text style={styles.emptyText}>Loading your library…</Text>
              </View>
            ) : (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>No matching photos or videos found.</Text>
              </View>
            )
          }
          ListFooterComponent={
            nextCursor ? (
              <Pressable
                disabled={loading}
                onPress={onLoadMore}
                style={[styles.loadMoreButton, loading && styles.disabled]}
              >
                {loading ? (
                  <ActivityIndicator size="small" color={colors.text} />
                ) : (
                  <Text style={styles.loadMoreText}>Load more</Text>
                )}
              </Pressable>
            ) : null
          }
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: 16,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "800",
  },
  closeButton: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.elevated,
  },
  closeText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "700",
  },
  filterRow: {
    flexDirection: "row",
    gap: 8,
  },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.immichBlueBg,
    borderColor: colors.immichBlue,
  },
  chipText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "700",
  },
  chipTextActive: {
    color: colors.immichBlue,
  },
  error: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: "600",
  },
  gridContent: {
    gap: 8,
    paddingBottom: 24,
  },
  gridRow: {
    gap: 8,
  },
  tile: {
    flex: 1,
    maxWidth: "33.3%",
    gap: 4,
  },
  thumbBox: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: colors.surface,
    position: "relative",
  },
  thumbImage: {
    width: "100%",
    height: "100%",
  },
  thumbPlaceholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  durationBadge: {
    position: "absolute",
    right: 6,
    bottom: 6,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  durationText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: "700",
  },
  dateText: {
    color: colors.muted,
    fontSize: 11,
    paddingHorizontal: 2,
  },
  emptyBox: {
    paddingVertical: 48,
    alignItems: "center",
    gap: 10,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 15,
  },
  loadMoreButton: {
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: colors.elevated,
    alignItems: "center",
  },
  loadMoreText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "700",
  },
  disabled: {
    opacity: 0.5,
  },
});

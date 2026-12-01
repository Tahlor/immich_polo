import { useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduledInstant, type ComposeState } from "../lib/compose";
import { colors, formatFriendlyError, formatScheduledTime } from "../lib/theme";
import { DraftPreview } from "./DraftPreview";

interface ComposeModalProps {
  visible: boolean;
  compose: ComposeState;
  token: string;
  sending: boolean;
  canChangeDraft: boolean;
  uploadProgress: number | null;
  onEditCaption: (caption: string) => void;
  onEditScheduleMinutes: (minutes: string) => void;
  onConfirmSend: () => void;
  onDiscardFailed: () => void;
  onCancelDraft: () => void;
  onClose: () => void;
}

function minutesUntilTomorrow9am(): string {
  const now = new Date();
  const target = new Date(now);
  target.setDate(now.getDate() + 1);
  target.setHours(9, 0, 0, 0);
  const diffMins = Math.max(1, Math.round((target.getTime() - now.getTime()) / 60_000));
  return String(diffMins);
}

type PresetKey = "now" | "1h" | "3h" | "tomorrow" | "custom";

export function ComposeModal({
  visible,
  compose,
  token,
  sending,
  canChangeDraft,
  uploadProgress,
  onEditCaption,
  onEditScheduleMinutes,
  onConfirmSend,
  onDiscardFailed,
  onCancelDraft,
  onClose,
}: ComposeModalProps) {
  const insets = useSafeAreaInsets();
  const [showCustomInput, setShowCustomInput] = useState(false);

  const draft = compose.draft;
  if (!visible || !draft) return null;

  const scheduleVal = draft.scheduleMinutes.trim();
  const activePreset: PresetKey = showCustomInput
    ? "custom"
    : !scheduleVal
      ? "now"
      : scheduleVal === "60"
        ? "1h"
        : scheduleVal === "180"
          ? "3h"
          : "custom";

  let schedulePreview: string | null = null;
  let scheduleInvalid = false;
  if (scheduleVal) {
    try {
      const iso = compose.attempt?.visibleAt ?? scheduledInstant(scheduleVal)!;
      schedulePreview = formatScheduledTime(iso);
    } catch {
      scheduleInvalid = true;
      schedulePreview = "Enter a valid number of minutes";
    }
  }

  const selectPreset = (preset: PresetKey) => {
    if (!canChangeDraft) return;
    if (preset === "now") {
      setShowCustomInput(false);
      onEditScheduleMinutes("");
    } else if (preset === "1h") {
      setShowCustomInput(false);
      onEditScheduleMinutes("60");
    } else if (preset === "3h") {
      setShowCustomInput(false);
      onEditScheduleMinutes("180");
    } else if (preset === "tomorrow") {
      setShowCustomInput(false);
      onEditScheduleMinutes(minutesUntilTomorrow9am());
    } else {
      setShowCustomInput(true);
    }
  };

  const isScheduled = Boolean(scheduleVal);
  const progressPct = uploadProgress !== null ? Math.round(uploadProgress * 100) : null;
  const statusLabel =
    compose.phase === "checking"
      ? "Checking send…"
      : compose.phase === "uploading"
        ? `Uploading${progressPct === null ? "…" : ` ${progressPct}%`}`
        : compose.phase === "preparing"
          ? "Finishing up…"
          : null;

  const primaryLabel = compose.attempt
    ? "Retry Send"
    : isScheduled
      ? "Schedule Polo"
      : "Send Polo";

  const handleRequestClose = () => {
    if (sending) return;
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleRequestClose}>
      <View
        style={[
          styles.root,
          {
            paddingTop: Math.max(insets.top, 16),
            paddingBottom: Math.max(insets.bottom, 16),
          },
        ]}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>New Polo</Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              To {draft.destination}
            </Text>
          </View>
          <Pressable
            disabled={sending}
            onPress={compose.attempt ? onClose : onCancelDraft}
            style={[styles.closeButton, sending && styles.disabled]}
          >
            <Text style={styles.closeText}>{compose.attempt ? "Hide" : "Cancel"}</Text>
          </Pressable>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {draft.media ? (
            <DraftPreview media={draft.media} token={token} connectionId={draft.connectionId} />
          ) : null}

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Caption</Text>
            <TextInput
              editable={canChangeDraft}
              value={draft.caption}
              onChangeText={onEditCaption}
              maxLength={2000}
              placeholder="Add a note (optional)"
              placeholderTextColor={colors.subtle}
              multiline
              style={styles.captionInput}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Delivery</Text>
            <View style={styles.presetRow}>
              {(
                [
                  { key: "now", label: "Now" },
                  { key: "1h", label: "+1 hr" },
                  { key: "3h", label: "+3 hrs" },
                  { key: "tomorrow", label: "Tomorrow 9am" },
                  { key: "custom", label: "Custom" },
                ] as const
              ).map((preset) => {
                const active = activePreset === preset.key;
                return (
                  <Pressable
                    key={preset.key}
                    disabled={!canChangeDraft}
                    onPress={() => selectPreset(preset.key)}
                    style={[
                      styles.presetChip,
                      active && (preset.key === "now" ? styles.presetNowActive : styles.presetScheduleActive),
                      !canChangeDraft && styles.disabled,
                    ]}
                  >
                    <Text
                      style={[
                        styles.presetText,
                        active && (preset.key === "now" ? styles.presetNowText : styles.presetScheduleText),
                      ]}
                    >
                      {preset.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {showCustomInput && (
              <TextInput
                editable={canChangeDraft}
                value={draft.scheduleMinutes}
                onChangeText={onEditScheduleMinutes}
                placeholder="Delay in minutes (e.g. 30)"
                placeholderTextColor={colors.subtle}
                keyboardType="numeric"
                style={styles.customInput}
              />
            )}

            {schedulePreview ? (
              <Text style={[styles.schedulePreview, scheduleInvalid && styles.errorText]}>
                {scheduleInvalid ? schedulePreview : `Publishes ${schedulePreview}`}
              </Text>
            ) : null}
          </View>

          {/* Upload / send progress */}
          {statusLabel ? (
            <View style={styles.progressBox} accessibilityLiveRegion="polite">
              <View style={styles.progressHeader}>
                <ActivityIndicator size="small" color={colors.immichBlue} />
                <Text style={styles.progressText}>{statusLabel}</Text>
              </View>
              {compose.phase === "uploading" && progressPct !== null ? (
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
                </View>
              ) : null}
            </View>
          ) : null}

          {compose.error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{formatFriendlyError(new Error(compose.error))}</Text>
            </View>
          ) : null}
        </ScrollView>

        {/* Bottom action area */}
        <View style={styles.footer}>
          <Pressable
            disabled={sending || !draft.media || scheduleInvalid}
            onPress={onConfirmSend}
            style={[
              styles.sendButton,
              isScheduled && styles.scheduleButton,
              (sending || !draft.media || scheduleInvalid) && styles.disabled,
            ]}
          >
            <Text style={styles.sendButtonText}>{sending ? "Sending…" : primaryLabel}</Text>
          </Pressable>

          {compose.attempt ? (
            <Pressable
              disabled={sending}
              onPress={onDiscardFailed}
              style={[styles.discardButton, sending && styles.disabled]}
            >
              <Text style={styles.discardText}>Discard draft</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: 18,
    gap: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "800",
  },
  subtitle: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "500",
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
  scroll: {
    flex: 1,
  },
  scrollContent: {
    gap: 18,
    paddingBottom: 16,
  },
  fieldGroup: {
    gap: 8,
  },
  label: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  captionInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.text,
    fontSize: 16,
    minHeight: 72,
    textAlignVertical: "top",
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  presetNowActive: {
    backgroundColor: colors.emeraldBg,
    borderColor: colors.emerald,
  },
  presetScheduleActive: {
    backgroundColor: colors.amberBg,
    borderColor: colors.amber,
  },
  presetText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "700",
  },
  presetNowText: {
    color: colors.emerald,
  },
  presetScheduleText: {
    color: colors.amber,
  },
  customInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: colors.text,
    fontSize: 15,
  },
  schedulePreview: {
    color: colors.amber,
    fontSize: 13,
    fontWeight: "600",
  },
  progressBox: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  progressHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  progressText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "600",
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.elevated,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: colors.immichBlue,
    borderRadius: 3,
  },
  errorBox: {
    backgroundColor: colors.dangerBg,
    borderRadius: 12,
    padding: 12,
  },
  errorText: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: "600",
  },
  footer: {
    gap: 10,
    paddingTop: 4,
  },
  sendButton: {
    backgroundColor: colors.coral,
    borderRadius: 16,
    paddingVertical: 15,
    alignItems: "center",
  },
  scheduleButton: {
    backgroundColor: colors.amber,
  },
  sendButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: "800",
  },
  discardButton: {
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: colors.elevated,
    alignItems: "center",
  },
  discardText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "700",
  },
  disabled: {
    opacity: 0.45,
  },
});

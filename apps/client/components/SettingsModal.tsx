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
import { POLO_API_URL, type ImmichConnection, type PublicUser } from "../lib/api";
import { APP_VERSION_LABEL, colors } from "../lib/theme";
import { Avatar } from "./Avatar";

interface SettingsModalProps {
  visible: boolean;
  user: PublicUser;
  connection: ImmichConnection | null;
  defaultImmichUrl: string;
  busy: boolean;
  error: string | null;
  onConnectImmich: (url: string, apiKey: string) => Promise<boolean>;
  onSignOut: () => void;
  onClose: () => void;
}

export function SettingsModal({
  visible,
  user,
  connection,
  defaultImmichUrl,
  busy,
  error,
  onConnectImmich,
  onSignOut,
  onClose,
}: SettingsModalProps) {
  const insets = useSafeAreaInsets();
  const [immichUrl, setImmichUrl] = useState(defaultImmichUrl);
  const [immichApiKey, setImmichApiKey] = useState("");

  const handleConnect = async () => {
    const ok = await onConnectImmich(immichUrl.trim(), immichApiKey.trim());
    if (ok) {
      setImmichApiKey("");
    }
  };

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
          <Text style={styles.title}>Settings</Text>
          <Pressable accessibilityLabel="Close settings" onPress={onClose} style={styles.closeButton}>
            <Text style={styles.closeText}>Done</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {/* Profile card */}
          <View style={styles.profileCard}>
            <Avatar name={user.displayName} seed={user.id} size={56} />
            <View style={styles.profileInfo}>
              <Text style={styles.profileName}>{user.displayName}</Text>
              <Text style={styles.profileUsername}>@{user.username}</Text>
            </View>
          </View>

          {/* Immich Library section */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Immich Library</Text>
            {connection ? (
              <View style={styles.card}>
                <View style={styles.statusRow}>
                  <View style={styles.connectedPill}>
                    <View style={styles.greenDot} />
                    <Text style={styles.connectedText}>Connected</Text>
                  </View>
                  <Text style={styles.versionBadge}>v{connection.serverVersion}</Text>
                </View>
                <Text style={styles.mutedText}>{connection.baseUrl}</Text>
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Connect your Immich library</Text>
                <Text style={styles.mutedText}>
                  Link your Immich account to send photos and videos.
                </Text>
                <TextInput
                  value={immichUrl}
                  onChangeText={setImmichUrl}
                  placeholder="Immich server URL"
                  placeholderTextColor={colors.subtle}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.input}
                />
                <TextInput
                  value={immichApiKey}
                  onChangeText={setImmichApiKey}
                  placeholder="Immich API key"
                  placeholderTextColor={colors.subtle}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.input}
                />
                {error ? <Text style={styles.errorText}>{error}</Text> : null}
                <Pressable
                  disabled={busy || !immichUrl.trim() || !immichApiKey.trim()}
                  onPress={() => void handleConnect()}
                  style={[
                    styles.primaryButton,
                    (busy || !immichUrl.trim() || !immichApiKey.trim()) && styles.disabled,
                  ]}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color={colors.bg} />
                  ) : (
                    <Text style={styles.primaryButtonText}>Verify & Connect</Text>
                  )}
                </Pressable>
              </View>
            )}
          </View>

          {/* About section */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>About</Text>
            <View style={styles.card}>
              <View style={styles.infoRow}>
                <Text style={styles.infoKey}>App Version</Text>
                <Text style={styles.infoValue}>{APP_VERSION_LABEL}</Text>
              </View>
              <View style={styles.divider} />
              <View style={styles.infoRow}>
                <Text style={styles.infoKey}>Server</Text>
                <Text style={styles.infoValue} numberOfLines={1}>
                  {POLO_API_URL}
                </Text>
              </View>
            </View>
          </View>

          {/* Log out */}
          <Pressable onPress={onSignOut} style={styles.logoutButton}>
            <Text style={styles.logoutText}>Log out</Text>
          </Pressable>
        </ScrollView>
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
  content: {
    gap: 20,
    paddingBottom: 24,
  },
  profileCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  profileInfo: {
    flex: 1,
    gap: 2,
  },
  profileName: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "800",
  },
  profileUsername: {
    color: colors.muted,
    fontSize: 14,
  },
  section: {
    gap: 8,
  },
  sectionLabel: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.9,
    paddingHorizontal: 4,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "700",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  connectedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.emeraldBg,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  greenDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.emerald,
  },
  connectedText: {
    color: colors.emerald,
    fontSize: 13,
    fontWeight: "700",
  },
  versionBadge: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "600",
  },
  mutedText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.text,
    fontSize: 15,
  },
  errorText: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: "600",
  },
  primaryButton: {
    backgroundColor: colors.immichBlue,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: "center",
  },
  primaryButtonText: {
    color: colors.bg,
    fontSize: 15,
    fontWeight: "800",
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  infoKey: {
    color: colors.muted,
    fontSize: 14,
  },
  infoValue: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "600",
    flexShrink: 1,
    textAlign: "right",
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
  },
  logoutButton: {
    backgroundColor: colors.dangerBg,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
  logoutText: {
    color: colors.danger,
    fontSize: 15,
    fontWeight: "800",
  },
  disabled: {
    opacity: 0.45,
  },
});

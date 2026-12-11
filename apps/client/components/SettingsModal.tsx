import { useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  POLO_API_URL,
  type ImmichConnection,
  type InviteSummary,
  type PublicUser,
} from "../lib/api";
import { APP_VERSION_LABEL, colors } from "../lib/theme";
import {
  checkForAppUpdate,
  openUpdateDownload,
  type ReleaseManifest,
  type UpdateCheckResult,
} from "../lib/updates";
import { Avatar } from "./Avatar";

interface SettingsModalProps {
  visible: boolean;
  user: PublicUser;
  connection: ImmichConnection | null;
  defaultImmichUrl: string;
  busy: boolean;
  error: string | null;
  onConnectImmich: (url: string, apiKey: string) => Promise<boolean>;
  onUpdateImmichKey: (connectionId: string, url: string, apiKey: string) => Promise<boolean>;
  onCreateInvite: () => Promise<InviteSummary | null>;
  onToggleNotifications: (enabled: boolean) => Promise<void>;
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
  onUpdateImmichKey,
  onCreateInvite,
  onToggleNotifications,
  onSignOut,
  onClose,
}: SettingsModalProps) {
  const insets = useSafeAreaInsets();
  const [immichUrl, setImmichUrl] = useState(defaultImmichUrl);
  const [immichApiKey, setImmichApiKey] = useState("");
  const [rotatingKey, setRotatingKey] = useState(false);
  const [rotateUrl, setRotateUrl] = useState(connection?.baseUrl ?? defaultImmichUrl);
  const [rotateKey, setRotateKey] = useState("");
  const [invite, setInvite] = useState<InviteSummary | null>(null);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const result = await checkForAppUpdate();
      setUpdateResult(result);
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDownloadUpdate = (release: ReleaseManifest) => {
    void openUpdateDownload(release);
  };

  const handleConnect = async () => {
    const ok = await onConnectImmich(immichUrl.trim(), immichApiKey.trim());
    if (ok) {
      setImmichApiKey("");
    }
  };

  const handleRotateKey = async () => {
    if (!connection) return;
    const ok = await onUpdateImmichKey(connection.id, rotateUrl.trim(), rotateKey.trim());
    if (ok) {
      setRotateKey("");
      setRotatingKey(false);
    }
  };

  const handleCreateInvite = async () => {
    setCreatingInvite(true);
    setCopiedInvite(false);
    try {
      const created = await onCreateInvite();
      if (created) setInvite(created);
    } finally {
      setCreatingInvite(false);
    }
  };

  const inviteLink = invite ? `${POLO_API_URL}/?invite=${encodeURIComponent(invite.code)}` : null;

  const handleShareInvite = async () => {
    if (!inviteLink) return;
    if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(inviteLink);
      setCopiedInvite(true);
      return;
    }
    await Share.share({
      message: `Join me on Immich Polo: ${inviteLink}`,
      url: inviteLink,
    });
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
                {rotatingKey ? (
                  <View style={{ gap: 10, marginTop: 6 }}>
                    <TextInput
                      value={rotateUrl}
                      onChangeText={setRotateUrl}
                      placeholder="Immich server URL"
                      placeholderTextColor={colors.subtle}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={styles.input}
                    />
                    <TextInput
                      value={rotateKey}
                      onChangeText={setRotateKey}
                      placeholder="New Immich API key"
                      placeholderTextColor={colors.subtle}
                      secureTextEntry
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={styles.input}
                    />
                    {error ? <Text style={styles.errorText}>{error}</Text> : null}
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <Pressable
                        onPress={() => {
                          setRotatingKey(false);
                          setRotateKey("");
                        }}
                        style={[styles.secondaryButton, { flex: 1 }]}
                      >
                        <Text style={styles.secondaryButtonText}>Cancel</Text>
                      </Pressable>
                      <Pressable
                        disabled={busy || !rotateKey.trim()}
                        onPress={() => void handleRotateKey()}
                        style={[
                          styles.primaryButton,
                          { flex: 1 },
                          (busy || !rotateKey.trim()) && styles.disabled,
                        ]}
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color={colors.bg} />
                        ) : (
                          <Text style={styles.primaryButtonText}>Save New Key</Text>
                        )}
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <Pressable
                    onPress={() => {
                      setRotateUrl(connection.baseUrl);
                      setRotatingKey(true);
                    }}
                    style={[styles.secondaryButton, { marginTop: 4 }]}
                  >
                    <Text style={styles.secondaryButtonText}>Update API Key</Text>
                  </Pressable>
                )}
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

          {/* Invite Someone section */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Invite Someone</Text>
            <View style={styles.card}>
              <Text style={styles.mutedText}>
                Create a single-use invite link valid for 7 days.
              </Text>
              {invite && inviteLink ? (
                <View style={{ gap: 8 }}>
                  <Text style={styles.infoValue} selectable>
                    {inviteLink}
                  </Text>
                  <Pressable onPress={() => void handleShareInvite()} style={styles.primaryButton}>
                    <Text style={styles.primaryButtonText}>
                      {copiedInvite ? "Copied!" : Platform.OS === "web" ? "Copy Invite Link" : "Share Invite Link"}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
              <Pressable
                disabled={creatingInvite}
                onPress={() => void handleCreateInvite()}
                style={[styles.secondaryButton, creatingInvite && styles.disabled]}
              >
                {creatingInvite ? (
                  <ActivityIndicator size="small" color={colors.immichBlue} />
                ) : (
                  <Text style={styles.secondaryButtonText}>
                    {invite ? "Generate Another Link" : "Create Invite Link"}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>

          {/* Preferences section */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Preferences</Text>
            <View style={styles.card}>
              <View style={styles.infoRow}>
                <Text style={styles.infoKey}>Push Notifications</Text>
                <Switch
                  value={user.notificationEnabled ?? true}
                  onValueChange={(value) => void onToggleNotifications(value)}
                  trackColor={{ false: colors.border, true: colors.emerald }}
                  thumbColor={colors.white}
                />
              </View>
            </View>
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
              <View style={styles.divider} />
              <View style={{ gap: 8 }}>
                <Pressable
                  disabled={checkingUpdate}
                  onPress={() => void handleCheckUpdate()}
                  style={[styles.secondaryButton, checkingUpdate && styles.disabled]}
                >
                  {checkingUpdate ? (
                    <ActivityIndicator size="small" color={colors.immichBlue} />
                  ) : (
                    <Text style={styles.secondaryButtonText}>Check for Updates</Text>
                  )}
                </Pressable>
                {updateResult?.status === "up_to_date" ? (
                  <Text style={styles.mutedText}>Up to date ({updateResult.latestVersion}).</Text>
                ) : null}
                {updateResult?.status === "error" ? (
                  <Text style={styles.errorText}>{updateResult.message}</Text>
                ) : null}
                {updateResult?.status === "available" ? (
                  <View style={{ gap: 6 }}>
                    <Text style={styles.connectedText}>
                      Update available: v{updateResult.release.versionName} (build{" "}
                      {updateResult.release.versionCode})
                    </Text>
                    <Pressable
                      onPress={() => handleDownloadUpdate(updateResult.release)}
                      style={styles.primaryButton}
                    >
                      <Text style={styles.primaryButtonText}>Download & Install Update</Text>
                    </Pressable>
                  </View>
                ) : null}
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
  secondaryButton: {
    backgroundColor: colors.immichBlueBg,
    borderWidth: 1,
    borderColor: colors.immichBlue,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonText: {
    color: colors.immichBlue,
    fontSize: 14,
    fontWeight: "700",
  },
});

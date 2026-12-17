import { randomUUID } from "expo-crypto";
import * as ImagePicker from "expo-image-picker";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  FlatList,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "../components/Avatar";
import { AuthorizedImage } from "../components/AuthorizedImage";
import { ComposeModal } from "../components/ComposeModal";
import { ImmichPickerModal, type ImmichFilter } from "../components/ImmichPickerModal";
import { MediaPlayerModal } from "../components/MediaPlayerModal";
import { PostBubble } from "../components/PostBubble";
import { SettingsModal } from "../components/SettingsModal";
import {
  cancelSend,
  createInvite,
  createPostFromImmich,
  createThread,
  deletePost,
  exchangeSsoCode,
  getMe,
  getSendStatus,
  listImmichAssets,
  listImmichConnections,
  listPosts,
  listThreads,
  listUsers,
  login,
  loginWithSso,
  logout,
  POLO_API_URL,
  PoloApiError,
  register,
  reschedulePost,
  updateMe,
  uploadLocalPost,
  type ImmichAsset,
  type ImmichConnection,
  type InviteSummary,
  type LocalUploadFile,
  type PostSummary,
  type PostViewSummary,
  type PublicUser,
  type ThreadSummary,
} from "../lib/api";
import { ComposeController, safeCapturedAt, type ComposeState, type DraftMedia, type SendTransport } from "../lib/compose";
import { clearSessionToken, loadSessionToken, saveSessionToken } from "../lib/session";
import {
  checkForAppUpdate,
  isAndroidNative,
  openUpdateDownload,
  type ReleaseManifest,
} from "../lib/updates";
import {
  colors,
  firstName,
  formatFriendlyError,
  formatDuration,
  formatRelativeTime,
  isPostUnwatched,
  threadDisplayName,
} from "../lib/theme";

type AppSession = { token: string; user: PublicUser };
type AuthMode = "login" | "register";

const AUTO_REFRESH_MS = 15_000;

function filenameFor(asset: ImagePicker.ImagePickerAsset): string {
  if (asset.fileName) return asset.fileName;
  const extension = asset.type === "video" ? "mp4" : "jpg";
  return `polo-${Date.now()}.${extension}`;
}

function contentTypeFor(asset: ImagePicker.ImagePickerAsset): string {
  return asset.mimeType ?? (asset.type === "video" ? "video/mp4" : "image/jpeg");
}

function toLocalUploadFile(asset: ImagePicker.ImagePickerAsset): LocalUploadFile {
  return {
    uri: asset.uri,
    filename: filenameFor(asset),
    contentType: contentTypeFor(asset),
    ...(asset.file ? { webFile: asset.file } : {}),
  };
}

function lastPostPreview(thread: ThreadSummary): string {
  const last = thread.lastPost;
  if (!last) return "No Polos yet";
  const time = formatRelativeTime(last.publishedAt);
  if (last.caption?.trim()) {
    return `${last.caption.trim()}${time ? ` · ${time}` : ""}`;
  }
  const mediaLabel =
    last.mediaType === "video" ? "🎥 Video" : last.mediaType === "image" ? "📷 Photo" : "Polo";
  return time ? `${mediaLabel} · ${time}` : mediaLabel;
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();

  const [booting, setBooting] = useState(true);
  const [offlineError, setOfflineError] = useState<string | null>(null);
  const [session, setSession] = useState<AppSession | null>(null);

  // Auth form
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [registerKind, setRegisterKind] = useState<"invite" | "secret">("invite");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [registrationSecret, setRegistrationSecret] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [pendingThreadId, setPendingThreadId] = useState<string | null>(null);
  const [pendingSsoCode, setPendingSsoCode] = useState<string | null>(null);

  // Shared state
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [inboxSearch, setInboxSearch] = useState("");
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [showFullHistory, setShowFullHistory] = useState(false);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [connections, setConnections] = useState<ImmichConnection[]>([]);
  const [selectedThread, setSelectedThread] = useState<ThreadSummary | null>(null);
  const [posts, setPosts] = useState<PostSummary[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);

  // Modals
  const [showSettings, setShowSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [showImmichPicker, setShowImmichPicker] = useState(false);
  const [immichFilter, setImmichFilter] = useState<ImmichFilter>("all");
  const [immichAssets, setImmichAssets] = useState<ImmichAsset[]>([]);
  const [immichNextCursor, setImmichNextCursor] = useState<string | null>(null);
  const [immichLoading, setImmichLoading] = useState(false);
  const [immichError, setImmichError] = useState<string | null>(null);
  const [playerIndex, setPlayerIndex] = useState<number | null>(null);
  const [composeModalVisible, setComposeModalVisible] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<ReleaseManifest | null>(null);

  useEffect(() => {
    const applyDeepLink = (rawUrl: string | null) => {
      if (!rawUrl) return;
      try {
        const queryStart = rawUrl.indexOf("?");
        if (queryStart === -1) return;
        const params = new URLSearchParams(rawUrl.slice(queryStart + 1));
        const invite = params.get("invite")?.trim();
        if (invite) {
          setInviteCode(invite);
          setRegisterKind("invite");
          setAuthMode("register");
        }
        const threadId = params.get("thread")?.trim();
        if (threadId) {
          setPendingThreadId(threadId);
        }
        const ssoCode = params.get("sso_code")?.trim();
        if (ssoCode) {
          setPendingSsoCode(ssoCode);
        }
      } catch {
        // Ignore malformed deep links
      }
    };

    if (Platform.OS === "web" && typeof window !== "undefined") {
      applyDeepLink(window.location.href);
      return;
    }

    void Linking.getInitialURL().then(applyDeepLink);
    const sub = Linking.addEventListener("url", (event) => applyDeepLink(event.url));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!isAndroidNative()) return;
    let active = true;
    void checkForAppUpdate().then((result) => {
      if (active && result.status === "available") {
        setAvailableUpdate(result.release);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Composer
  const [compose, setCompose] = useState<ComposeState>({
    draft: null,
    attempt: null,
    phase: "review",
    error: null,
  });
  const [composer] = useState(() => new ComposeController(randomUUID, setCompose));
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  // Refs for race-safe async updates
  const selectedThreadIdRef = useRef<string | null>(null);
  const sessionTokenRef = useRef<string | null>(null);
  const threadRequestGenRef = useRef(0);
  sessionTokenRef.current = session?.token ?? null;

  const sending = composer.sending;
  const reviewingHere = compose.draft?.threadId === selectedThread?.id;
  const canChangeDraft = !sending && !compose.attempt;
  const primaryConnection = connections[0] ?? null;

  const otherUsers = useMemo(
    () => users.filter((u) => u.id !== session?.user.id),
    [users, session?.user.id],
  );

  const unwatchedPosts = useMemo(() => {
    if (!session) return [];
    return posts.filter((p) => isPostUnwatched(p, session.user.id));
  }, [posts, session]);

  const refreshHome = useCallback(async (current: AppSession) => {
    const [nextThreads, nextUsers, nextConnections] = await Promise.all([
      listThreads(current.token),
      listUsers(current.token),
      listImmichConnections(current.token).catch(() => []),
    ]);
    if (sessionTokenRef.current !== current.token && sessionTokenRef.current !== null) return;
    setThreads(nextThreads);
    setUsers(nextUsers);
    setConnections(nextConnections);
  }, []);

  const refreshPosts = useCallback(async (current: AppSession, threadId: string) => {
    const gen = ++threadRequestGenRef.current;
    const next = await listPosts(current.token, threadId);
    if (
      threadRequestGenRef.current === gen &&
      selectedThreadIdRef.current === threadId &&
      sessionTokenRef.current === current.token
    ) {
      setPosts(next);
    }
  }, []);

  // Resilient session startup: only clear token on 401
  const bootstrapSession = useCallback(async () => {
    setBooting(true);
    setOfflineError(null);
    const token = await loadSessionToken();
    if (!token) {
      if (Platform.OS === "web") {
        try {
          const sso = await loginWithSso();
          await saveSessionToken(sso.token);
          const current = { token: sso.token, user: sso.user };
          sessionTokenRef.current = sso.token;
          await refreshHome(current);
          setSession(current);
        } catch {
          // Not signed into Universal SSO yet — show normal login screen.
        }
      }
      setBooting(false);
      return;
    }
    try {
      const user = await getMe(token);
      const current = { token, user };
      sessionTokenRef.current = token;
      await refreshHome(current);
      setSession(current);
    } catch (err) {
      if (err instanceof PoloApiError && err.status === 401) {
        await clearSessionToken();
        setSession(null);
      } else {
        setOfflineError(formatFriendlyError(err));
      }
    } finally {
      setBooting(false);
    }
  }, [refreshHome]);

  useEffect(() => {
    void bootstrapSession();
  }, [bootstrapSession]);

  // Foreground auto-refresh (AppState / visibilitychange + 15s interval)
  useEffect(() => {
    if (!session) return;

    const refreshActiveView = () => {
      const activeThreadId = selectedThreadIdRef.current;
      if (activeThreadId) {
        void refreshPosts(session, activeThreadId).catch(() => undefined);
      } else {
        void refreshHome(session).catch(() => undefined);
      }
    };

    const interval = setInterval(refreshActiveView, AUTO_REFRESH_MS);

    const appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshActiveView();
    });

    const handleVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        refreshActiveView();
      }
    };
    if (Platform.OS === "web" && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility);
    }

    return () => {
      clearInterval(interval);
      appStateSub.remove();
      if (Platform.OS === "web" && typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
    };
  }, [refreshHome, refreshPosts, session]);

  // Android hardware back button handling
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (playerIndex !== null) {
        setPlayerIndex(null);
        return true;
      }
      if (composeModalVisible) {
        if (!sending) setComposeModalVisible(false);
        return true;
      }
      if (showImmichPicker) {
        setShowImmichPicker(false);
        return true;
      }
      if (showSettings) {
        setShowSettings(false);
        return true;
      }
      if (selectedThread) {
        selectedThreadIdRef.current = null;
        threadRequestGenRef.current++;
        setSelectedThread(null);
        setPosts([]);
        if (session) void refreshHome(session).catch(() => undefined);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [
    composeModalVisible,
    playerIndex,
    refreshHome,
    selectedThread,
    sending,
    session,
    showImmichPicker,
    showSettings,
  ]);

  useEffect(() => {
    if (!pendingSsoCode) return;
    const code = pendingSsoCode;
    setPendingSsoCode(null);
    setBusy(true);
    setError(null);
    void exchangeSsoCode(code)
      .then(async (result) => {
        await saveSessionToken(result.token);
        const current = { token: result.token, user: result.user };
        sessionTokenRef.current = result.token;
        await refreshHome(current);
        setSession(current);
      })
      .catch((err) => {
        setError(formatFriendlyError(err));
      })
      .finally(() => {
        setBusy(false);
      });
  }, [pendingSsoCode, refreshHome]);

  const startSsoLogin = async () => {
    setBusy(true);
    setError(null);
    try {
      if (Platform.OS === "web" && typeof window !== "undefined") {
        try {
          const result = await loginWithSso();
          await saveSessionToken(result.token);
          const current = { token: result.token, user: result.user };
          sessionTokenRef.current = result.token;
          await refreshHome(current);
          setSession(current);
          return;
        } catch {
          const nextUrl = encodeURIComponent(window.location.href);
          window.location.href = `https://taylorarchibald.com/sso/login?next=${nextUrl}`;
          return;
        }
      }
      await Linking.openURL(`${POLO_API_URL}/auth/sso/mobile-callback`);
    } catch (err) {
      setError(formatFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const submitAuth = async () => {
    setBusy(true);
    setError(null);
    try {
      const result =
        authMode === "login"
          ? await login(username.trim(), password)
          : await register({
              username: username.trim(),
              password,
              displayName: displayName.trim(),
              ...(registerKind === "invite"
                ? { inviteCode: inviteCode.trim() }
                : { registrationSecret: registrationSecret.trim() }),
            });
      await saveSessionToken(result.token);
      const current = { token: result.token, user: result.user };
      sessionTokenRef.current = result.token;
      await refreshHome(current);
      setSession(current);
      setPassword("");
      setRegistrationSecret("");
      setInviteCode("");
    } catch (err) {
      setError(formatFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    const current = session;
    composer.reset();
    selectedThreadIdRef.current = null;
    threadRequestGenRef.current++;
    setShowSettings(false);
    setShowImmichPicker(false);
    setComposeModalVisible(false);
    setPlayerIndex(null);
    setSession(null);
    setOfflineError(null);
    setSelectedThread(null);
    setPosts([]);
    setThreads([]);
    setInboxSearch("");
    setCreatingGroup(false);
    setGroupMembers([]);
    setUsers([]);
    setConnections([]);
    setImmichAssets([]);
    await clearSessionToken();
    if (current) {
      try {
        await logout(current.token);
      } catch {
        // Local logout still clears this device.
      }
    }
  };

  const openThread = async (thread: ThreadSummary) => {
    if (!session) return;
    selectedThreadIdRef.current = thread.id;
    setPosts([]);
    setSelectedThread(thread);
    setShowFullHistory(false);
    setShowImmichPicker(false);
    setPlayerIndex(null);
    setLoadingPosts(true);
    setError(null);
    try {
      await refreshPosts(session, thread.id);
    } catch (err) {
      setError(formatFriendlyError(err));
    } finally {
      setLoadingPosts(false);
    }
  };

  const leaveThread = () => {
    selectedThreadIdRef.current = null;
    threadRequestGenRef.current++;
    setSelectedThread(null);
    setPosts([]);
    setPlayerIndex(null);
    setShowImmichPicker(false);
    setError(null);
    if (session) void refreshHome(session).catch(() => undefined);
  };

  useEffect(() => {
    if (!session || !pendingThreadId || threads.length === 0) return;
    const match = threads.find((t) => t.id === pendingThreadId);
    if (match) {
      setPendingThreadId(null);
      void openThread(match);
    }
  }, [pendingThreadId, session, threads]);

  const retryStorage = async (): Promise<void> => {
    if (!session || busy) return;
    setBusy(true);
    setSettingsError(null);
    setError(null);
    try {
      const next = await listImmichConnections(session.token);
      if (sessionTokenRef.current !== session.token) return;
      setConnections(next);
      if (!next.length) {
        const message = "No external library connected. Ordinary Polos still work.";
        setSettingsError(message);
        setError(message);
      }
    } catch (err) {
      const message = formatFriendlyError(err);
      setSettingsError(message);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateInvite = async (): Promise<InviteSummary | null> => {
    if (!session) return null;
    setSettingsError(null);
    try {
      return await createInvite(session.token);
    } catch (err) {
      setSettingsError(formatFriendlyError(err));
      return null;
    }
  };

  const handleToggleNotifications = async (enabled: boolean): Promise<void> => {
    if (!session) return;
    setSettingsError(null);
    try {
      const updatedUser = await updateMe(session.token, { notificationEnabled: enabled });
      setSession((prev) => (prev ? { ...prev, user: updatedUser } : prev));
    } catch (err) {
      setSettingsError(formatFriendlyError(err));
    }
  };

  const startOrOpenDirectThread = async (otherUser: PublicUser) => {
    if (!session || busy) return;
    // If an existing 1:1 thread with this person already exists, open it directly
    const existing = threads.find(
      (t) =>
        !t.title &&
        t.members.length === 2 &&
        t.members.some((m) => m.id === otherUser.id) &&
        t.members.some((m) => m.id === session.user.id),
    );
    if (existing) {
      await openThread(existing);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const thread = await createThread(session.token, [otherUser.id]);
      await refreshHome(session);
      await openThread(thread);
    } catch (err) {
      setError(formatFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const startGroup = async () => {
    if (!session || busy || groupMembers.length < 2 || groupMembers.length > 20) return;
    setBusy(true);
    setError(null);
    try {
      const thread = await createThread(session.token, groupMembers);
      setGroupMembers([]);
      setCreatingGroup(false);
      await refreshHome(session);
      await openThread(thread);
    } catch (err) {
      setError(formatFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const loadImmichPicker = async (filter: ImmichFilter = immichFilter, cursor?: string) => {
    if (!session) return;
    if (!primaryConnection) {
      await retryStorage();
      return;
    }
    const destinationId = selectedThreadIdRef.current;
    setShowImmichPicker(true);
    setImmichFilter(filter);
    setImmichLoading(true);
    setImmichError(null);
    if (!cursor) {
      setImmichAssets([]);
      setImmichNextCursor(null);
    }
    try {
      const page = await listImmichAssets(session.token, primaryConnection.id, {
        limit: 42,
        ...(filter !== "all" ? { type: filter } : {}),
        ...(cursor ? { cursor } : {}),
      });
      if (selectedThreadIdRef.current !== destinationId) return;
      setImmichAssets((current) => (cursor ? [...current, ...page.assets] : page.assets));
      setImmichNextCursor(page.nextCursor);
    } catch (err) {
      setImmichError(formatFriendlyError(err));
    } finally {
      setImmichLoading(false);
    }
  };

  const draftContext = (source: "local" | "immich" = "local") => {
    if (!session || !selectedThread) return null;
    if (source === "immich" && !primaryConnection) return null;
    if (compose.draft && !reviewingHere) {
      setError(`Finish or cancel your draft for ${compose.draft.destination} first.`);
      return null;
    }
    return {
      threadId: selectedThread.id,
      destination: threadDisplayName(selectedThread, session.user.id),
      connectionId: source === "immich" ? primaryConnection!.id : "local",
      caption: compose.draft?.caption ?? "",
      scheduleMinutes: compose.draft?.scheduleMinutes ?? "",
    };
  };

  const selectExisting = (asset: ImmichAsset) => {
    const context = draftContext("immich");
    if (!context) return;
    composer.select({ ...context, media: { source: "immich", asset } });
    setShowImmichPicker(false);
    setComposeModalVisible(true);
  };

  const selectLocal = async (source: "phone" | "camera") => {
    const context = draftContext();
    const token = session?.token;
    if (!context || !canChangeDraft || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          throw new Error("Camera permission is required to record a Polo.");
        }
      }
      const result =
        source === "camera"
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ["videos"],
              quality: 1,
              videoMaxDuration: 20 * 60,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ["images", "videos"],
              quality: 1,
              exif: true,
            });
      const asset = result.assets?.[0];
      if (!result.canceled && asset && sessionTokenRef.current === token) {
        const media: DraftMedia = {
          source,
          file: toLocalUploadFile(asset),
          fileId: randomUUID(),
          mediaType: asset.type === "video" ? "video" : "image",
          capturedAt: safeCapturedAt(asset.exif?.DateTimeOriginal),
        };
        composer.select({ ...context, media, ...(source === "camera" ? { caption: "", scheduleMinutes: "" } : {}) });
        setShowImmichPicker(false);
        if (source === "camera") {
          setComposeModalVisible(false);
          void confirmSend(false);
        } else {
          setComposeModalVisible(true);
        }
      }
    } catch (err) {
      setError(formatFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const sendTransport = (current: AppSession): SendTransport => ({
    status: (attempt) => getSendStatus(current.token, attempt.threadId, attempt.sendId),
    cancel: (attempt) => cancelSend(current.token, attempt.threadId, attempt.sendId),
    send: async (attempt, onPreparing, skipUpload) => {
      const options = {
        caption: attempt.caption,
        visibleAt: attempt.visibleAt,
        sendId: attempt.sendId,
      };
      if (attempt.media.source === "immich") {
        return createPostFromImmich(current.token, attempt.threadId, {
          ...options,
          connectionId: attempt.connectionId,
          assetId: attempt.media.asset.id,
        });
      }
      return (
        await uploadLocalPost(current.token, attempt.threadId, attempt.connectionId, attempt.media.file, {
          ...options,
          capturedAt: attempt.media.capturedAt,
          fileId: attempt.media.fileId,
          onPreparing,
          onProgress: setUploadProgress,
          skipUpload,
        })
      ).post;
    },
  });

  const confirmSend = async (discard = false) => {
    if (!session) return;
    const current = session;
    const destinationId = composer.state.draft?.threadId;
    setUploadProgress(null);
    const post = discard
      ? await composer.discardFailed(sendTransport(current))
      : await composer.confirm(sendTransport(current));
    if (!composer.state.draft) {
      setComposeModalVisible(false);
    }
    if (post && destinationId) {
      try {
        await refreshPosts(current, destinationId);
        void refreshHome(current).catch(() => undefined);
      } catch {
        setError("Sent! Pull down or wait a moment to see it.");
      }
    }
  };

  const handleViewUpdated = useCallback((postId: string, view: PostViewSummary) => {
    setPosts((current) =>
      current.map((p) => (p.id === postId ? { ...p, myView: view } : p)),
    );
  }, []);

  const handleReschedulePlusOneHour = async (post: PostSummary) => {
    if (!session || !selectedThread) return;
    setError(null);
    try {
      const baseMs = Math.max(Date.now(), new Date(post.visibleAt).getTime());
      const nextIso = new Date(baseMs + 60 * 60_000).toISOString();
      const updated = await reschedulePost(session.token, post.id, nextIso);
      setPosts((current) =>
        current.map((p) => (p.id === post.id ? { ...p, visibleAt: updated.visibleAt } : p)),
      );
    } catch (err) {
      setError(formatFriendlyError(err));
    }
  };

  const handleDeletePost = async (post: PostSummary) => {
    if (!session) return;
    setError(null);
    try {
      await deletePost(session.token, post.id);
      setPosts((current) => {
        const next = current.filter((p) => p.id !== post.id);
        setPlayerIndex((idx) => {
          if (idx === null) return null;
          if (next.length === 0) return null;
          return Math.min(idx, next.length - 1);
        });
        return next;
      });
      void refreshHome(session).catch(() => undefined);
    } catch (err) {
      setError(formatFriendlyError(err));
    }
  };

  const openFirstUnwatched = () => {
    if (!session) return;
    const firstIdx = posts.findIndex((p) => isPostUnwatched(p, session.user.id));
    if (firstIdx >= 0) setPlayerIndex(firstIdx);
  };

  // --- Booting ---
  if (booting) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ActivityIndicator size="large" color={colors.coral} />
        <Text style={styles.bootText}>Opening Polo…</Text>
      </View>
    );
  }

  // --- Offline / Retry (keeps session token intact!) ---
  if (!session && offlineError) {
    return (
      <View
        style={[
          styles.screen,
          styles.center,
          { paddingTop: Math.max(insets.top, 24), paddingBottom: Math.max(insets.bottom, 24), paddingHorizontal: 28 },
        ]}
      >
        <Text style={styles.offlineTitle}>Can&apos;t reach Polo</Text>
        <Text style={styles.offlineBody}>{offlineError}</Text>
        <Pressable onPress={() => void bootstrapSession()} style={styles.coralButton}>
          <Text style={styles.coralButtonText}>Try again</Text>
        </Pressable>
        <Pressable onPress={() => void signOut()} style={styles.ghostButton}>
          <Text style={styles.ghostButtonText}>Log out</Text>
        </Pressable>
      </View>
    );
  }

  // --- Auth Screen ---
  if (!session) {
    return (
      <View style={styles.screen}>
        <ScrollView
          contentContainerStyle={[
            styles.authContainer,
            {
              paddingTop: Math.max(insets.top, 32),
              paddingBottom: Math.max(insets.bottom, 32),
            },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brandBlock}>
            <View style={styles.logoCircle}>
              <Text style={styles.logoText}>P</Text>
            </View>
            <Text style={styles.authTitle}>Polo</Text>
            <Text style={styles.authSubtitle}>
              Share video and photo moments with your people.
            </Text>
          </View>

          <Pressable
            disabled={busy}
            onPress={() => void startSsoLogin()}
            style={[
              styles.coralButton,
              { backgroundColor: colors.immichBlue, marginBottom: 14 },
              busy && styles.disabled,
            ]}
          >
            <Text style={[styles.coralButtonText, { color: colors.bg }]}>
              Sign in with Universal SSO
            </Text>
          </Pressable>

          <View style={styles.segment}>
            {(["login", "register"] as const).map((mode) => {
              const active = authMode === mode;
              return (
                <Pressable
                  key={mode}
                  onPress={() => {
                    setAuthMode(mode);
                    setError(null);
                  }}
                  style={[styles.segmentButton, active && styles.segmentSelected]}
                >
                  <Text style={[styles.segmentText, active && styles.segmentTextSelected]}>
                    {mode === "login" ? "Log in" : "Create account"}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.authCard}>
            {authMode === "register" && (
              <TextInput
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="Display name"
                placeholderTextColor={colors.subtle}
                autoCapitalize="words"
                style={styles.input}
              />
            )}
            <TextInput
              value={username}
              onChangeText={setUsername}
              placeholder="Username"
              placeholderTextColor={colors.subtle}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
            />
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor={colors.subtle}
              secureTextEntry
              style={styles.input}
            />
            {authMode === "register" && (
              <View style={{ gap: 8 }}>
                {registerKind === "invite" ? (
                  <TextInput
                    value={inviteCode}
                    onChangeText={setInviteCode}
                    placeholder="Invite code"
                    placeholderTextColor={colors.subtle}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={styles.input}
                  />
                ) : (
                  <TextInput
                    value={registrationSecret}
                    onChangeText={setRegistrationSecret}
                    placeholder="Household invite code"
                    placeholderTextColor={colors.subtle}
                    secureTextEntry
                    style={styles.input}
                  />
                )}
                <Pressable
                  onPress={() => setRegisterKind((k) => (k === "invite" ? "secret" : "invite"))}
                >
                  <Text style={{ color: colors.immichBlue, fontSize: 13, fontWeight: "600", textAlign: "right" }}>
                    {registerKind === "invite" ? "Use household secret instead" : "Have an invite code?"}
                  </Text>
                </Pressable>
              </View>
            )}
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
            <Pressable
              disabled={busy}
              onPress={() => void submitAuth()}
              style={[styles.coralButton, busy && styles.disabled]}
            >
              {busy ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Text style={styles.coralButtonText}>
                  {authMode === "login" ? "Log in" : "Create account"}
                </Text>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </View>
    );
  }

  // --- Thread Screen ---
  if (selectedThread) {
    const title = threadDisplayName(selectedThread, session.user.id);
    const firstNew = posts.findIndex((p) => isPostUnwatched(p, session.user.id));
    const latest = posts.reduce((idx, p, i) => p.status === "published" ? i : idx, -1);
    const featuredIndex = firstNew >= 0 ? firstNew : latest;
    const featured = posts[featuredIndex];
    return (
      <View style={styles.screen}>
        {/* Sticky Thread Header */}
        <View style={[styles.threadHeader, { paddingTop: Math.max(insets.top, 12) }]}>
          <Pressable accessibilityLabel="Back to Inbox" onPress={leaveThread} style={styles.backButton}>
            <Text style={styles.backText}>‹</Text>
          </Pressable>
          <View style={styles.threadHeaderCenter}>
            <Text style={styles.threadTitle} numberOfLines={1}>
              {title}
            </Text>
          </View>
          {unwatchedPosts.length > 0 ? (
            <Pressable onPress={openFirstUnwatched} style={styles.watchUnwatchedPill}>
              <Text style={styles.watchUnwatchedText}>Watch Unwatched ({unwatchedPosts.length})</Text>
            </Pressable>
          ) : (
            <View style={styles.headerSpacer} />
          )}
        </View>

        {error ? (
          <View style={styles.inlineBannerError}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {showFullHistory ? (
        <FlatList
          data={posts}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.feedContent}
          renderItem={({ item, index }) => (
            <PostBubble
              post={item}
              myUserId={session.user.id}
              token={session.token}
              onPress={() => setPlayerIndex(index)}
              onReschedulePlusOneHour={handleReschedulePlusOneHour}
              onDeleteScheduled={handleDeletePost}
            />
          )}
          ListEmptyComponent={
            loadingPosts ? (
              <View style={styles.emptyFeed}>
                <ActivityIndicator color={colors.muted} />
              </View>
            ) : (
              <View style={styles.emptyFeed}>
                <Text style={styles.emptyTitle}>Say hello with a Polo</Text>
                <Text style={styles.emptySubtitle}>
                  Record a video or share a photo or video.
                </Text>
              </View>
            )
          }
        />
        ) : (
          <View style={styles.poloStage}>
            {loadingPosts ? <ActivityIndicator color={colors.muted} /> : featured?.assets[0] ? (
              <Pressable style={styles.featuredPost} onPress={() => setPlayerIndex(featuredIndex)} accessibilityLabel={firstNew >= 0 ? "Watch next new Polo" : "Watch latest Polo"}>
                <AuthorizedImage token={session.token} postId={featured.id} postAssetId={featured.assets[0].id} variant="thumbnail" resizeMode="contain" style={styles.featuredImage} />
                <View style={styles.featuredOverlay}>
                  <Text style={styles.featuredPlay}>▶</Text>
                  <Text style={styles.featuredText}>{firstNew >= 0 ? "Watch next Polo" : "Watch latest Polo"} · {featured.authorDisplayName}</Text>
                </View>
              </Pressable>
            ) : (
              <View style={styles.emptyFeed}>
                <Text style={styles.emptyTitle}>Say hello with a Polo</Text>
                <Text style={styles.emptySubtitle}>Tap Record to send your first video.</Text>
              </View>
            )}
          </View>
        )}
        <View style={styles.historyHeader}>
          <Text style={styles.sectionLabel}>Polos · {posts.length}</Text>
          <Pressable onPress={() => setShowFullHistory((value) => !value)} accessibilityLabel="Toggle conversation history">
            <Text style={styles.connectBannerText}>{showFullHistory ? "Filmstrip" : "All history"}</Text>
          </Pressable>
        </View>
        {!showFullHistory && posts.length > 0 && (
          <View style={styles.filmstripFrame}>
            <FlatList horizontal data={posts} keyExtractor={(item) => item.id} showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filmstrip}
              renderItem={({ item, index }) => {
                const asset = item.assets[0];
                const unread = isPostUnwatched(item, session.user.id);
                return (
                  <Pressable onPress={() => setPlayerIndex(index)} style={styles.filmTile} accessibilityLabel={`Watch Polo from ${item.authorDisplayName}`}>
                    <View style={[styles.filmThumb, unread && styles.filmUnread]}>
                      {asset && <AuthorizedImage token={session.token} postId={item.id} postAssetId={asset.id} variant="thumbnail" resizeMode="cover" style={styles.filmImage} />}
                      <Text style={styles.filmBadge}>{item.status === "scheduled" ? "Later" : asset?.mediaType === "video" ? formatDuration(asset.durationMs) || "▶" : "Photo"}</Text>
                    </View>
                    <Text style={styles.filmName} numberOfLines={1}>{item.authorId === session.user.id ? "You" : firstName(item.authorDisplayName)}</Text>
                  </Pressable>
                );
              }}
            />
          </View>
        )}

        {/* Saved Draft Resume Pill */}
        {compose.draft && reviewingHere && !composeModalVisible && (
          <Pressable onPress={() => setComposeModalVisible(true)} style={styles.resumeDraftBar}>
            <Text style={styles.resumeDraftText}>
              {sending ? "Sending Polo…" : compose.attempt ? "Send paused — tap to retry draft" : "Draft ready — tap to continue"}
            </Text>
          </Pressable>
        )}

        {/* Pinned Marco Polo Bottom Action Bar */}
        <View
          style={[
            styles.bottomBar,
            { paddingBottom: Math.max(insets.bottom, 12) },
          ]}
        >
          <Pressable
            disabled={busy || !canChangeDraft || !primaryConnection}
            onPress={() => void loadImmichPicker("all")}
            style={[styles.barSideButton, styles.immichButton, (busy || !canChangeDraft) && styles.disabled]}
          >
            <Text style={styles.immichButtonText}>Library</Text>
          </Pressable>

          <Pressable
            accessibilityLabel="Record Polo"
            disabled={busy || !canChangeDraft}
            onPress={() => void selectLocal("camera")}
            style={[styles.recordButton, (busy || !canChangeDraft) && styles.disabled]}
          >
            <View style={styles.recordDot} />
            <Text style={styles.recordButtonText}>Record</Text>
          </Pressable>

          <Pressable
            disabled={busy || !canChangeDraft}
            onPress={() => void selectLocal("phone")}
            style={[styles.barSideButton, styles.phoneButton, (busy || !canChangeDraft) && styles.disabled]}
          >
            <Text style={styles.phoneButtonText}>Gallery</Text>
          </Pressable>
        </View>

        {/* Modals */}
        <MediaPlayerModal
          visible={playerIndex !== null}
          posts={posts}
          activeIndex={playerIndex ?? 0}
          myUserId={session.user.id}
          token={session.token}
          onChangeIndex={(nextIdx) => setPlayerIndex(nextIdx)}
          onClose={() => setPlayerIndex(null)}
          onDeletePost={handleDeletePost}
          onViewUpdated={handleViewUpdated}
        />

        {primaryConnection && (
          <ImmichPickerModal
            visible={showImmichPicker}
            connectionId={primaryConnection.id}
            token={session.token}
            assets={immichAssets}
            filter={immichFilter}
            loading={immichLoading}
            nextCursor={immichNextCursor}
            error={immichError}
            onChangeFilter={(nextFilter) => void loadImmichPicker(nextFilter)}
            onLoadMore={() => {
              if (immichNextCursor) void loadImmichPicker(immichFilter, immichNextCursor);
            }}
            onSelect={selectExisting}
            onClose={() => setShowImmichPicker(false)}
          />
        )}

        <ComposeModal
          visible={composeModalVisible && Boolean(compose.draft)}
          compose={compose}
          token={session.token}
          sending={sending}
          canChangeDraft={canChangeDraft}
          uploadProgress={uploadProgress}
          onEditCaption={(caption) => composer.edit({ caption })}
          onEditScheduleMinutes={(scheduleMinutes) => composer.edit({ scheduleMinutes })}
          onConfirmSend={() => void confirmSend(false)}
          onDiscardFailed={() => void confirmSend(true)}
          onCancelDraft={() => {
            composer.cancel();
            setComposeModalVisible(false);
          }}
          onClose={() => setComposeModalVisible(false)}
        />

        <SettingsModal
          visible={showSettings}
          user={session.user}
          connection={primaryConnection}
          busy={busy}
          error={settingsError}

          onRetryStorage={retryStorage}
          onCreateInvite={handleCreateInvite}
          onToggleNotifications={handleToggleNotifications}
          onSignOut={() => void signOut()}
          onClose={() => {
            setShowSettings(false);
            setSettingsError(null);
          }}
        />
      </View>
    );
  }

  // --- Inbox Screen ---
  return (
    <View style={styles.screen}>
      {/* Header */}
      <View style={[styles.inboxHeader, { paddingTop: Math.max(insets.top, 14) }]}>
        <Text style={styles.inboxTitle}>Polo</Text>
        <Pressable
          accessibilityLabel="Open Settings"
          onPress={() => {
            setSettingsError(null);
            setShowSettings(true);
          }}
          style={styles.settingsButton}
        >
          <Avatar name={session.user.displayName} seed={session.user.id} size={36} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.inboxContent,
          { paddingBottom: Math.max(insets.bottom, 24) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {availableUpdate && (
          <Pressable
            onPress={() => void openUpdateDownload(availableUpdate)}
            style={styles.connectBanner}
          >
            <Text style={styles.connectBannerText}>
              Update available: v{availableUpdate.versionName} (build {availableUpdate.versionCode}) — Tap to install →
            </Text>
          </Pressable>
        )}

        {!primaryConnection && (
          <Pressable
            disabled={busy}
            onPress={() => void retryStorage()}
            style={styles.connectBanner}
          >
            <Text style={styles.connectBannerText}>
              {busy ? "Checking library…" : "Optional media library · Tap to refresh"}
            </Text>
          </Pressable>
        )}

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <TextInput value={inboxSearch} onChangeText={setInboxSearch} placeholder="Search conversations and people" placeholderTextColor={colors.muted} accessibilityLabel="Search conversations and people" style={styles.searchInput} />

        {/* People Strip */}
        {otherUsers.length > 0 && (
          <View style={styles.section}>
            <View style={styles.historyHeader}>
              <Text style={styles.sectionLabel}>{creatingGroup ? "Choose group members" : "People"}</Text>
              <Pressable onPress={() => { setCreatingGroup(!creatingGroup); setGroupMembers([]); }}>
                <Text style={styles.connectBannerText}>{creatingGroup ? "Cancel" : "+ New group"}</Text>
              </Pressable>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.peopleStrip}
            >
              {otherUsers.filter((person) => person.displayName.toLowerCase().includes(inboxSearch.trim().toLowerCase())).map((person) => (
                <Pressable
                  key={person.id}
                  disabled={busy}
                  onPress={() => creatingGroup ? setGroupMembers((members) => members.includes(person.id) ? members.filter((id) => id !== person.id) : [...members, person.id]) : void startOrOpenDirectThread(person)}
                  style={styles.personItem}
                >
                  <View style={groupMembers.includes(person.id) ? styles.selectedPerson : undefined}><Avatar name={person.displayName} seed={person.id} size={54} /></View>
                  <Text style={styles.personName} numberOfLines={1}>
                    {firstName(person.displayName)}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            {creatingGroup && (
              <Pressable disabled={busy || groupMembers.length < 2 || groupMembers.length > 20} onPress={() => void startGroup()} style={[styles.connectBanner, (busy || groupMembers.length < 2 || groupMembers.length > 20) && styles.disabled]}>
                <Text style={styles.connectBannerText}>Create group ({groupMembers.length} selected)</Text>
              </Pressable>
            )}
          </View>
        )}

        {/* Conversations List */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Conversations</Text>
          {threads.length === 0 ? (
            <View style={styles.emptyInboxCard}>
              <Text style={styles.emptyTitle}>No conversations yet</Text>
              <Text style={styles.emptySubtitle}>
                {otherUsers.length > 0
                  ? "Tap someone above to send your first Polo."
                  : "Invite someone to Polo to start chatting."}
              </Text>
            </View>
          ) : (
            <View style={styles.threadList}>
              {threads.filter((thread) => threadDisplayName(thread, session.user.id).toLowerCase().includes(inboxSearch.trim().toLowerCase())).map((thread) => {
                const name = threadDisplayName(thread, session.user.id);
                const unreadCount = thread.unreadCount ?? 0;
                const hasUnread = unreadCount > 0;
                return (
                  <Pressable
                    key={thread.id}
                    onPress={() => void openThread(thread)}
                    style={styles.threadRow}
                  >
                    <Avatar name={name} seed={thread.id} size={48} unread={hasUnread} />
                    <View style={styles.threadRowBody}>
                      <Text style={styles.threadRowName} numberOfLines={1}>
                        {name}
                      </Text>
                      <Text
                        style={[styles.threadRowPreview, hasUnread && styles.threadRowPreviewUnread]}
                        numberOfLines={1}
                      >
                        {lastPostPreview(thread)}
                      </Text>
                    </View>
                    {hasUnread && (
                      <View style={styles.unreadPill}>
                        <Text style={styles.unreadPillText}>{unreadCount}</Text>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>

      <SettingsModal
        visible={showSettings}
        user={session.user}
        connection={primaryConnection}
        busy={busy}
        error={settingsError}

          onRetryStorage={retryStorage}
        onCreateInvite={handleCreateInvite}
        onToggleNotifications={handleToggleNotifications}
        onSignOut={() => void signOut()}
        onClose={() => {
          setShowSettings(false);
          setSettingsError(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  searchInput: { backgroundColor: colors.surface, borderRadius: 18, padding: 14, color: colors.text, fontSize: 15 },
  selectedPerson: { borderColor: colors.emerald, borderWidth: 3, borderRadius: 32 },
  poloStage: { flex: 1, minHeight: 0, alignItems: "center", justifyContent: "center", backgroundColor: colors.black },
  featuredPost: { flex: 1, width: "100%", overflow: "hidden" },
  featuredImage: { width: "100%", height: "100%", aspectRatio: undefined, borderRadius: 0 },
  featuredOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 10, backgroundColor: "rgba(0,0,0,0.25)" },
  featuredPlay: { color: colors.white, fontSize: 36 },
  featuredText: { color: colors.white, fontSize: 16, fontWeight: "700", textAlign: "center" },
  historyHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, paddingVertical: 8 },
  filmstripFrame: { height: 118 },
  filmstrip: { gap: 8, paddingHorizontal: 12 },
  filmTile: { width: 74, gap: 4 },
  filmThumb: { height: 88, borderRadius: 10, overflow: "hidden", backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.border },
  filmUnread: { borderColor: colors.emerald },
  filmImage: { width: "100%", height: "100%", aspectRatio: undefined, borderRadius: 0 },
  filmBadge: { position: "absolute", bottom: 2, right: 2, color: colors.white, backgroundColor: colors.scrim, fontSize: 10, padding: 3, borderRadius: 4 },
  filmName: { color: colors.text, fontSize: 11, textAlign: "center" },
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
  },
  bootText: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: "600",
  },
  offlineTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "800",
    textAlign: "center",
  },
  offlineBody: {
    color: colors.muted,
    fontSize: 15,
    textAlign: "center",
    lineHeight: 22,
    maxWidth: 320,
  },
  authContainer: {
    flexGrow: 1,
    paddingHorizontal: 24,
    justifyContent: "center",
    gap: 20,
    maxWidth: 460,
    width: "100%",
    alignSelf: "center",
  },
  brandBlock: {
    alignItems: "center",
    gap: 10,
  },
  logoCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.coral,
    alignItems: "center",
    justifyContent: "center",
  },
  logoText: {
    color: colors.white,
    fontSize: 32,
    fontWeight: "900",
  },
  authTitle: {
    color: colors.text,
    fontSize: 32,
    fontWeight: "900",
    letterSpacing: -0.5,
  },
  authSubtitle: {
    color: colors.muted,
    fontSize: 16,
    textAlign: "center",
    lineHeight: 23,
  },
  segment: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  segmentButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: "center",
  },
  segmentSelected: {
    backgroundColor: colors.elevated,
  },
  segmentText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "700",
  },
  segmentTextSelected: {
    color: colors.text,
  },
  authCard: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 18,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    color: colors.text,
    fontSize: 16,
  },
  coralButton: {
    backgroundColor: colors.coral,
    borderRadius: 14,
    paddingVertical: 15,
    paddingHorizontal: 24,
    alignItems: "center",
    minWidth: 160,
  },
  coralButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: "800",
  },
  ghostButton: {
    paddingVertical: 10,
    paddingHorizontal: 18,
  },
  ghostButtonText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "700",
  },
  errorText: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: "600",
  },
  disabled: {
    opacity: 0.45,
  },

  // --- Inbox ---
  inboxHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingBottom: 12,
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  inboxTitle: {
    color: colors.text,
    fontSize: 28,
    fontWeight: "900",
    letterSpacing: -0.5,
  },
  settingsButton: {
    borderRadius: 999,
  },
  inboxContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 20,
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
  },
  connectBanner: {
    backgroundColor: colors.immichBlueBg,
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.35)",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  connectBannerText: {
    color: colors.immichBlue,
    fontSize: 13,
    fontWeight: "700",
  },
  section: {
    gap: 10,
  },
  sectionLabel: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.9,
    paddingHorizontal: 4,
  },
  peopleStrip: {
    gap: 14,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  personItem: {
    alignItems: "center",
    gap: 6,
    width: 64,
  },
  personName: {
    color: colors.text,
    fontSize: 12,
    fontWeight: "600",
    textAlign: "center",
  },
  threadList: {
    gap: 8,
  },
  threadRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  threadRowBody: {
    flex: 1,
    gap: 3,
  },
  threadRowName: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "700",
  },
  threadRowPreview: {
    color: colors.muted,
    fontSize: 14,
  },
  threadRowPreviewUnread: {
    color: colors.text,
    fontWeight: "600",
  },
  unreadPill: {
    backgroundColor: colors.emerald,
    minWidth: 26,
    height: 26,
    borderRadius: 13,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadPillText: {
    color: colors.bg,
    fontSize: 13,
    fontWeight: "900",
  },
  emptyInboxCard: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 24,
    alignItems: "center",
    gap: 6,
  },

  // --- Thread ---
  threadHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingBottom: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    gap: 8,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  backText: {
    color: colors.text,
    fontSize: 30,
    lineHeight: 32,
    fontWeight: "600",
  },
  threadHeaderCenter: {
    flex: 1,
  },
  threadTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "800",
  },
  headerSpacer: {
    width: 12,
  },
  watchUnwatchedPill: {
    backgroundColor: colors.emerald,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  watchUnwatchedText: {
    color: colors.bg,
    fontSize: 12,
    fontWeight: "900",
  },
  inlineBannerError: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: colors.dangerBg,
  },
  feedContent: {
    paddingHorizontal: 14,
    paddingTop: 16,
    paddingBottom: 16,
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
    flexGrow: 1,
  },
  emptyFeed: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 64,
    gap: 6,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "800",
  },
  emptySubtitle: {
    color: colors.muted,
    fontSize: 14,
    textAlign: "center",
    maxWidth: 280,
    lineHeight: 20,
  },
  resumeDraftBar: {
    backgroundColor: colors.amberBg,
    borderTopWidth: 1,
    borderTopColor: colors.amber,
    paddingVertical: 10,
    paddingHorizontal: 16,
    alignItems: "center",
  },
  resumeDraftText: {
    color: colors.amber,
    fontSize: 13,
    fontWeight: "700",
  },
  bottomBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 10,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  barSideButton: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  immichButton: {
    backgroundColor: colors.immichBlueBg,
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.35)",
  },
  immichButtonText: {
    color: colors.immichBlue,
    fontSize: 14,
    fontWeight: "800",
  },
  recordButton: {
    flex: 1.35,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.coral,
    paddingVertical: 14,
    borderRadius: 999,
  },
  recordDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.white,
  },
  recordButtonText: {
    color: colors.white,
    fontSize: 15,
    fontWeight: "900",
  },
  phoneButton: {
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  phoneButtonText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "700",
  },
});

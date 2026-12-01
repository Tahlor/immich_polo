import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { bearerHeaders } from "./api";

export interface AuthorizedMediaResult {
  uri: string | null;
  headers: Record<string, string> | undefined;
  loading: boolean;
  error: string | null;
}

/**
 * Resolves an authenticated Polo media URL across Native and Web.
 * - On Native, returns the direct URL with Bearer headers.
 * - On Web, fetches the resource with Bearer headers, creates a Blob object URL,
 *   and revokes it on cleanup so <img> and <video> work seamlessly in browsers.
 */
export function useAuthorizedMediaUri(url: string | null, token: string | null): AuthorizedMediaResult {
  const isWeb = Platform.OS === "web";
  const [blobUri, setBlobUri] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(isWeb && Boolean(url && token));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isWeb) return;
    if (!url || !token) {
      setBlobUri(null);
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);
    setBlobUri(null);

    void (async () => {
      try {
        const response = await fetch(url, {
          headers: bearerHeaders(token),
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Media unavailable (${response.status})`);
        }
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobUri(createdUrl);
        setLoading(false);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Could not load media");
        setLoading(false);
      }
    })();

    return () => {
      controller.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [isWeb, url, token]);

  if (!isWeb) {
    return {
      uri: url,
      headers: token ? bearerHeaders(token) : undefined,
      loading: false,
      error: null,
    };
  }

  return {
    uri: blobUri,
    headers: undefined,
    loading,
    error,
  };
}

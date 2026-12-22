"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { useRouter } from "@/i18n/navigation";
import {
  applyFavoriteStyleKeyState,
  buildBlindResultComparisonHref,
  createFavoriteStyleKeySet,
  resolveStyleFavoriteLabel,
} from "@/lib/blind-test/result-actions";
import type { BlindRevealedCombo } from "@/lib/blind-test/types";
import {
  deleteStyleFavorite,
  fetchStyleFavorites,
  upsertStyleFavorite,
  type StyleKey,
} from "@/lib/style-favorites";

export type BlindFavoritesLoadStatus =
  | "idle"
  | "loading"
  | "loaded"
  | "error";

/**
 * 盲测结果页收藏状态 hook。
 *
 * 收藏身份完全复用 style_key（`{collection_id}:{item_index}`）：同一 style_key
 * 在多个模型卡片下天然共享同一收藏态，绝不比较画师串或 label 文本。
 * 未登录时不发 GET，收藏态保持为空，所有写操作由调用方先引导登录。
 */
export function useBlindTestFavorites() {
  const t = useTranslations("blindTest");
  const router = useRouter();
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [favoriteKeys, setFavoriteKeys] = useState<ReadonlySet<StyleKey>>(
    () => new Set<StyleKey>(),
  );
  const favoriteKeysRef = useRef<ReadonlySet<StyleKey>>(new Set<StyleKey>());
  const [isLoading, setIsLoading] = useState(userId !== null);
  const [loadStatus, setLoadStatus] = useState<BlindFavoritesLoadStatus>(
    userId !== null ? "loading" : "idle",
  );
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<StyleKey>>(
    () => new Set<StyleKey>(),
  );
  const [comparingKeys, setComparingKeys] = useState<ReadonlySet<StyleKey>>(
    () => new Set<StyleKey>(),
  );

  const isMountedRef = useRef(true);
  const sessionGenRef = useRef(0);
  const loadGenRef = useRef<number | null>(null);
  const inFlightKeysRef = useRef<Set<StyleKey>>(new Set());
  // 初始 GET 返回前已完成的 mutation，避免更早发出的 GET 晚到覆盖本地写入。
  const mutatedDuringLoadRef = useRef<Set<StyleKey>>(new Set());

  const commitFavoriteKeys = useCallback(
    (nextKeys: ReadonlySet<StyleKey>) => {
      favoriteKeysRef.current = nextKeys;
      setFavoriteKeys(nextKeys);
    },
    [],
  );

  const addPendingKey = useCallback((styleKey: StyleKey) => {
    setPendingKeys((current) => {
      if (current.has(styleKey)) return current;
      const next = new Set(current);
      next.add(styleKey);
      return next;
    });
  }, []);

  const removePendingKey = useCallback((styleKey: StyleKey) => {
    setPendingKeys((current) => {
      if (!current.has(styleKey)) return current;
      const next = new Set(current);
      next.delete(styleKey);
      return next;
    });
  }, []);

  const addComparingKey = useCallback((styleKey: StyleKey) => {
    setComparingKeys((current) => {
      if (current.has(styleKey)) return current;
      const next = new Set(current);
      next.add(styleKey);
      return next;
    });
  }, []);

  const removeComparingKey = useCallback((styleKey: StyleKey) => {
    setComparingKeys((current) => {
      if (!current.has(styleKey)) return current;
      const next = new Set(current);
      next.delete(styleKey);
      return next;
    });
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      sessionGenRef.current += 1;
    };
  }, []);

  useEffect(() => {
    const gen = ++sessionGenRef.current;
    mutatedDuringLoadRef.current.clear();

    async function load() {
      if (!userId) {
        loadGenRef.current = null;
        inFlightKeysRef.current.clear();
        commitFavoriteKeys(new Set<StyleKey>());
        setPendingKeys(new Set<StyleKey>());
        setComparingKeys(new Set<StyleKey>());
        setIsLoading(false);
        setLoadStatus("idle");
        return;
      }

      // 切换用户时从干净基线重拉，避免短暂显示上一个用户的收藏态
      inFlightKeysRef.current.clear();
      commitFavoriteKeys(new Set<StyleKey>());
      setPendingKeys(new Set<StyleKey>());
      setComparingKeys(new Set<StyleKey>());
      setIsLoading(true);
      setLoadStatus("loading");
      loadGenRef.current = gen;

      // 失败时 fetchStyleFavorites 返回 null，保留当前本地状态静默降级
      const result = await fetchStyleFavorites();
      if (!isMountedRef.current || sessionGenRef.current !== gen) return;

      if (result !== null) {
        const nextKeys = createFavoriteStyleKeySet(result);
        for (const key of mutatedDuringLoadRef.current) {
          if (favoriteKeysRef.current.has(key)) {
            nextKeys.add(key);
          } else {
            nextKeys.delete(key);
          }
        }
        commitFavoriteKeys(nextKeys);
        setLoadStatus("loaded");
      } else {
        setLoadStatus("error");
      }

      if (loadGenRef.current === gen) {
        loadGenRef.current = null;
        mutatedDuringLoadRef.current.clear();
        setIsLoading(false);
      }
    }

    void load();

    return () => {
      sessionGenRef.current += 1;
      if (loadGenRef.current === gen) {
        loadGenRef.current = null;
      }
    };
  }, [commitFavoriteKeys, userId]);

  const markFavorited = useCallback(
    (styleKey: StyleKey) => {
      if (!userId || !isMountedRef.current) return;
      commitFavoriteKeys(
        applyFavoriteStyleKeyState(favoriteKeysRef.current, styleKey, true),
      );
      if (loadGenRef.current === sessionGenRef.current) {
        mutatedDuringLoadRef.current.add(styleKey);
      }
    },
    [commitFavoriteKeys, userId],
  );

  const toggleFavorite = useCallback(
    async (combo: BlindRevealedCombo): Promise<boolean> => {
      const styleKey = combo.style_key;
      if (
        !userId ||
        !isMountedRef.current ||
        inFlightKeysRef.current.has(styleKey)
      ) {
        return false;
      }

      const gen = sessionGenRef.current;
      const wasFavorited = favoriteKeysRef.current.has(styleKey);
      const label = resolveStyleFavoriteLabel(combo);

      inFlightKeysRef.current.add(styleKey);
      addPendingKey(styleKey);
      commitFavoriteKeys(
        applyFavoriteStyleKeyState(
          favoriteKeysRef.current,
          styleKey,
          !wasFavorited,
        ),
      );

      try {
        let ok = false;
        try {
          ok = wasFavorited
            ? await deleteStyleFavorite(styleKey)
            : await upsertStyleFavorite(styleKey, label);
        } catch {
          ok = false;
        }

        if (!isMountedRef.current || sessionGenRef.current !== gen) {
          return false;
        }

        if (ok) {
          if (loadGenRef.current === gen) {
            mutatedDuringLoadRef.current.add(styleKey);
          }
          toast.success(
            wasFavorited
              ? t("resultFavoriteRemovedToast")
              : t("resultFavoriteAddedToast"),
          );
          return true;
        }

        // 精确回滚该 style_key 到操作前状态，不影响其他 key
        commitFavoriteKeys(
          applyFavoriteStyleKeyState(
            favoriteKeysRef.current,
            styleKey,
            wasFavorited,
          ),
        );
        toast.error(t("resultFavoriteFailedToast"));
        return false;
      } finally {
        if (sessionGenRef.current === gen) {
          inFlightKeysRef.current.delete(styleKey);
          removePendingKey(styleKey);
        }
      }
    },
    [
      addPendingKey,
      commitFavoriteKeys,
      removePendingKey,
      t,
      userId,
    ],
  );

  const favoriteAndCompare = useCallback(
    async (combo: BlindRevealedCombo): Promise<boolean> => {
      const styleKey = combo.style_key;
      if (
        !userId ||
        !isMountedRef.current ||
        inFlightKeysRef.current.has(styleKey)
      ) {
        return false;
      }

      if (favoriteKeysRef.current.has(styleKey)) {
        router.push(buildBlindResultComparisonHref(styleKey));
        return true;
      }

      const gen = sessionGenRef.current;
      inFlightKeysRef.current.add(styleKey);
      addPendingKey(styleKey);
      addComparingKey(styleKey);

      try {
        let ok = false;
        try {
          ok = await upsertStyleFavorite(
            styleKey,
            resolveStyleFavoriteLabel(combo),
          );
        } catch {
          ok = false;
        }

        if (!isMountedRef.current || sessionGenRef.current !== gen) {
          return false;
        }

        if (ok) {
          commitFavoriteKeys(
            applyFavoriteStyleKeyState(
              favoriteKeysRef.current,
              styleKey,
              true,
            ),
          );
          if (loadGenRef.current === gen) {
            mutatedDuringLoadRef.current.add(styleKey);
          }
          toast.success(t("resultFavoriteAddedToast"));
          router.push(buildBlindResultComparisonHref(styleKey));
          return true;
        }

        // 收藏没落库就不进入对比页，避免后续对比接口 404
        toast.error(t("resultFavoriteAndCompareFailedToast"));
        return false;
      } finally {
        if (sessionGenRef.current === gen) {
          inFlightKeysRef.current.delete(styleKey);
          removePendingKey(styleKey);
          removeComparingKey(styleKey);
        }
      }
    },
    [
      addComparingKey,
      addPendingKey,
      commitFavoriteKeys,
      removeComparingKey,
      removePendingKey,
      router,
      t,
      userId,
    ],
  );

  return {
    favoriteKeys,
    isLoading,
    loadStatus,
    pendingKeys,
    comparingKeys,
    markFavorited,
    toggleFavorite,
    favoriteAndCompare,
  };
}

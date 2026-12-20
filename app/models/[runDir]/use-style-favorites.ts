"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import {
  deleteStyleFavorite,
  fetchStyleFavorites,
  upsertStyleFavorite,
  type StyleFavoriteEntry,
  type StyleKey,
} from "@/lib/style-favorites";

/**
 * 网格侧收藏状态 hook（模型详情页）。
 *
 * - 未登录：`favorites` 为空且不发 GET（星标点击弹登录框由消费侧处理）。
 * - 按 `user?.id` 重拉；消费侧以 `key={user?.id ?? "anonymous"}` 挂载，
 *   切换用户时整体重置（参考 user-preferences-provider 的重置模式）。
 * - 每个 styleKey 维护服务端确认基线（confirmed）与用户最新期望（desired），
 *   通过 per-key 串行队列追平，保证乐观更新、失败回滚与请求顺序一致。
 * - 组件卸载或会话切换后，迟到的 GET / mutation 结果直接丢弃，不提交状态也不弹 toast。
 */
export function useStyleFavorites() {
  const t = useTranslations("styleFavorites");
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [favorites, setFavorites] = useState<StyleFavoriteEntry[]>([]);
  const [isLoading, setIsLoading] = useState(userId !== null);
  const favoritesRef = useRef<StyleFavoriteEntry[]>([]);

  const isMountedRef = useRef(true);
  const sessionGenRef = useRef(0);
  // 服务端最后确认存在的收藏条目；未收藏的 key 不在 map 中。
  const confirmedMapRef = useRef<Map<StyleKey, StyleFavoriteEntry>>(new Map());
  // 用户对某 key 尚未追平的最新本地期望：entry = 期望收藏，null = 期望取消。
  const desiredMapRef = useRef<Map<StyleKey, StyleFavoriteEntry | null>>(
    new Map(),
  );
  const inFlightKeysRef = useRef<Set<StyleKey>>(new Set());
  // 初始 GET 返回前已经由 mutation 成功确认的 key，防止更早发出的 GET 晚到覆盖。
  const confirmedMutatedDuringLoadRef = useRef<Set<StyleKey>>(new Set());
  const loadGenRef = useRef<number | null>(null);

  const reconcileFavorites = useCallback(() => {
    const nextByKey = new Map<StyleKey, StyleFavoriteEntry>();
    for (const [key, entry] of confirmedMapRef.current) {
      nextByKey.set(key, entry);
    }
    for (const [key, desired] of desiredMapRef.current) {
      if (desired === null) {
        nextByKey.delete(key);
      } else {
        nextByKey.set(key, desired);
      }
    }
    const next = Array.from(nextByKey.values());
    favoritesRef.current = next;
    setFavorites(next);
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
    confirmedMutatedDuringLoadRef.current.clear();

    async function load() {
      if (!userId) {
        // 未登录 / 退出登录：清空收藏态，不发请求
        loadGenRef.current = null;
        confirmedMapRef.current.clear();
        desiredMapRef.current.clear();
        inFlightKeysRef.current.clear();
        reconcileFavorites();
        setIsLoading(false);
        return;
      }

      // 新用户会话从干净基线开始加载
      confirmedMapRef.current.clear();
      desiredMapRef.current.clear();
      inFlightKeysRef.current.clear();
      reconcileFavorites();
      setIsLoading(true);
      loadGenRef.current = gen;

      // 失败时 fetchStyleFavorites 返回 null，静默降级为空收藏态
      const result = await fetchStyleFavorites();
      if (!isMountedRef.current || sessionGenRef.current !== gen) return;

      if (result !== null) {
        const serverKeys = new Set<StyleKey>();
        for (const entry of result) {
          serverKeys.add(entry.style_key);
          if (!confirmedMutatedDuringLoadRef.current.has(entry.style_key)) {
            confirmedMapRef.current.set(entry.style_key, entry);
          }
        }
        for (const key of Array.from(confirmedMapRef.current.keys())) {
          if (confirmedMutatedDuringLoadRef.current.has(key)) continue;
          if (!serverKeys.has(key)) {
            confirmedMapRef.current.delete(key);
          }
        }
        reconcileFavorites();
        confirmedMutatedDuringLoadRef.current.clear();
      }
      if (loadGenRef.current === gen) {
        loadGenRef.current = null;
        confirmedMutatedDuringLoadRef.current.clear();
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
  }, [reconcileFavorites, userId]);

  const favoriteKeys = useMemo(
    () => new Set<StyleKey>(favorites.map((entry) => entry.style_key)),
    [favorites],
  );

  const toggle = useCallback(
    async (styleKey: StyleKey, label: string) => {
      if (!userId || !isMountedRef.current) return;
      const gen = sessionGenRef.current;

      const currentlyFavorited = favoritesRef.current.some(
        (entry) => entry.style_key === styleKey,
      );
      const nextDesired: StyleFavoriteEntry | null = currentlyFavorited
        ? null
        : {
            style_key: styleKey,
            label,
            created_at: new Date().toISOString(),
            runs: [],
          };
      desiredMapRef.current.set(styleKey, nextDesired);
      reconcileFavorites();

      // 该 key 已有串行 drain 循环：它会在当前请求结束后自动追平最新期望，
      // 避免并发 PUT/DELETE 乱序落库。
      if (inFlightKeysRef.current.has(styleKey)) {
        return;
      }
      inFlightKeysRef.current.add(styleKey);

      try {
        while (isMountedRef.current && sessionGenRef.current === gen) {
          const target = desiredMapRef.current.get(styleKey);
          if (target === undefined) break;
          const confirmed = confirmedMapRef.current.get(styleKey) ?? null;
          if ((target !== null) === (confirmed !== null)) {
            // 最新期望已与服务端权威基线一致，无需多余写请求。
            desiredMapRef.current.delete(styleKey);
            reconcileFavorites();
            break;
          }

          let ok = false;
          try {
            ok =
              target !== null
                ? await upsertStyleFavorite(styleKey, target.label)
                : await deleteStyleFavorite(styleKey);
          } catch {
            ok = false;
          }

          if (!isMountedRef.current || sessionGenRef.current !== gen) return;

          if (ok) {
            if (target !== null) {
              confirmedMapRef.current.set(styleKey, target);
            } else {
              confirmedMapRef.current.delete(styleKey);
            }
            if (loadGenRef.current === gen) {
              confirmedMutatedDuringLoadRef.current.add(styleKey);
            }
            if (desiredMapRef.current.get(styleKey) === target) {
              desiredMapRef.current.delete(styleKey);
              reconcileFavorites();
              break;
            }
          } else if (desiredMapRef.current.get(styleKey) === target) {
            // 期间没有新的点击：精确回滚到服务端权威基线。
            desiredMapRef.current.delete(styleKey);
            reconcileFavorites();
            toast.error(t("toggleFailed"));
            break;
          }
          // 期间用户又有新点击：不覆盖最新意图，交给下一轮循环追平；
          // 若新意图已等于 confirmed，循环顶部会立即收敛为权威态。
        }
      } finally {
        if (sessionGenRef.current === gen) {
          inFlightKeysRef.current.delete(styleKey);
        }
      }
    },
    [reconcileFavorites, t, userId],
  );

  return { favorites, favoriteKeys, isLoading, toggle };
}

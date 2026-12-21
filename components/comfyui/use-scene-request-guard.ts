"use client";

import { useRef } from "react";

export type SceneRequestToken = {
  epoch: number;
  xIndex: number;
  scopeKey: string;
};

export class SceneRequestGuard {
  private epoch = 0;
  private xIndex: number;
  private scopeKey: string;

  constructor(initialXIndex: number, initialScopeKey = "") {
    this.xIndex = initialXIndex;
    this.scopeKey = initialScopeKey;
  }

  getCurrentEpoch(): number {
    return this.epoch;
  }

  getCurrentXIndex(): number {
    return this.xIndex;
  }

  getCurrentScopeKey(): string {
    return this.scopeKey;
  }

  syncScene(xIndex: number, scopeKey?: string): number {
    const nextScopeKey = scopeKey ?? this.scopeKey;
    if (xIndex !== this.xIndex || nextScopeKey !== this.scopeKey) {
      this.xIndex = xIndex;
      this.scopeKey = nextScopeKey;
      this.epoch += 1;
    }
    return this.epoch;
  }

  createToken(xIndex = this.xIndex): SceneRequestToken {
    return {
      epoch: this.epoch,
      xIndex,
      scopeKey: this.scopeKey,
    };
  }

  isTokenCurrent(token: SceneRequestToken): boolean {
    return (
      token.epoch === this.epoch &&
      token.xIndex === this.xIndex &&
      token.scopeKey === this.scopeKey
    );
  }
}

export function useSceneRequestGuard(activeXIndex: number, scopeKey: string) {
  const epochRef = useRef(0);
  const sceneRef = useRef({ xIndex: activeXIndex, scopeKey });

  if (
    // eslint-disable-next-line react-hooks/refs -- 场景切换必须在 render 期间同步读取当前场景，避免 useEffect 造成一帧空窗期
    sceneRef.current.xIndex !== activeXIndex ||
    // eslint-disable-next-line react-hooks/refs -- 同上，同步读取当前 scope
    sceneRef.current.scopeKey !== scopeKey
  ) {
    // eslint-disable-next-line react-hooks/refs -- 同上，场景变化时同步重置场景 ref
    sceneRef.current = { xIndex: activeXIndex, scopeKey };
    // eslint-disable-next-line react-hooks/refs -- 同上，同步递增 epoch ref
    epochRef.current += 1;
  }

  // eslint-disable-next-line react-hooks/refs -- 读取 render 期刚推进的 epoch ref
  const sceneEpoch = epochRef.current;

  const isTokenCurrent = (token: SceneRequestToken): boolean =>
    token.epoch === sceneEpoch &&
    token.xIndex === activeXIndex &&
    token.scopeKey === scopeKey;

  const createToken = (xIndex = activeXIndex): SceneRequestToken => ({
    epoch: sceneEpoch,
    xIndex,
    scopeKey,
  });

  // eslint-disable-next-line react-hooks/refs -- render 期同步推进后的 epoch 需要立即返回给调用方
  return { sceneEpoch, isTokenCurrent, createToken } as const;
}

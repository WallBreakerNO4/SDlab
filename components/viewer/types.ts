import type { ReactNode } from "react";

export type ViewerSource =
  | "home"
  | "model-detail"
  | "favorites"
  | "blind-test"
  | "generic";

export type ViewerNavigationAxis = "scene" | "artist";

export type ViewerMediaState =
  | "ready"
  | "loading"
  | "locked"
  | "empty"
  | "pending"
  | "error";

export type ViewerZoomState = {
  scale: number;
  x: number;
  y: number;
};

export type ViewerCapabilities = {
  canNavigateItems: boolean;
  canSwitchAxis: boolean;
  canToggleChrome: boolean;
  canSwipeNavigate: boolean;
  canZoom: boolean;
  allowInfoPanel: boolean;
};

const DEFAULT_VIEWER_CAPABILITIES: Record<ViewerSource, ViewerCapabilities> = {
  home: {
    canNavigateItems: true,
    canSwitchAxis: false,
    canToggleChrome: true,
    canSwipeNavigate: true,
    canZoom: true,
    allowInfoPanel: false,
  },
  "model-detail": {
    canNavigateItems: true,
    canSwitchAxis: true,
    canToggleChrome: true,
    canSwipeNavigate: true,
    canZoom: true,
    allowInfoPanel: true,
  },
  favorites: {
    canNavigateItems: true,
    canSwitchAxis: false,
    canToggleChrome: true,
    canSwipeNavigate: true,
    canZoom: true,
    allowInfoPanel: true,
  },
  "blind-test": {
    canNavigateItems: true,
    canSwitchAxis: false,
    canToggleChrome: true,
    canSwipeNavigate: true,
    canZoom: true,
    allowInfoPanel: false,
  },
  generic: {
    canNavigateItems: true,
    canSwitchAxis: false,
    canToggleChrome: true,
    canSwipeNavigate: true,
    canZoom: true,
    allowInfoPanel: false,
  },
};

export function getDefaultViewerCapabilities(
  source: ViewerSource,
): ViewerCapabilities {
  return { ...DEFAULT_VIEWER_CAPABILITIES[source] };
}

export type ViewerMediaItem = {
  id: string;
  alt: string;
  /** 直接可用的公共图片 URL（如首页 homepage_cards）。 */
  directSrc?: string | null;
  /** 已加载的 thumb 占位 URL（模型详情等按需加载场景）。 */
  previewSrc?: string | null;
  /** 按需加载的 display URL。 */
  displaySrc?: string | null;
  showPreviewPlaceholder?: boolean;
  isDisplayLoaded?: boolean;
  onDisplayLoad?: () => void;
  blurhash?: string | null;
  width?: number | null;
  height?: number | null;
  state?: ViewerMediaState;
  statusMessage?: string | null;
  lockedActionLabel?: string;
  onRequestLogin?: () => void;
};

export type ViewerAxisNavigationConfig = {
  axis: ViewerNavigationAxis;
  onAxisChange: (axis: ViewerNavigationAxis) => void;
  sceneLabel: string;
  /** 0-based 场景索引。 */
  sceneIndex: number;
  sceneCount: number;
  canPrevScene: boolean;
  canNextScene: boolean;
  onPrevScene: () => void;
  onNextScene: () => void;
  artistLabel: string;
  /** 1-based 画师行号。 */
  artistLineNumber: number;
  artistCount: number;
  canPrevArtist: boolean;
  canNextArtist: boolean;
  onPrevArtist: () => void;
  onNextArtist: () => void;
  /** 同一格内的多 batch 切换（可选）。 */
  batchIndex?: number;
  batchCount?: number;
  canPrevBatch?: boolean;
  canNextBatch?: boolean;
  onPrevBatch?: () => void;
  onNextBatch?: () => void;
};

export type ViewerTestIds = {
  dialog?: string;
  closeButton?: string;
  prevButton?: string;
  nextButton?: string;
  indicator?: string;
  previewImage?: string;
  displayImage?: string;
};

export type ViewerViewportRenderContext = {
  item: ViewerMediaItem | null;
  chromeVisible: boolean;
  source: ViewerSource;
};

export type ViewerToolbarRenderContext = {
  item: ViewerMediaItem | null;
  chromeVisible: boolean;
  infoOpen: boolean;
  setInfoOpen: (open: boolean) => void;
  source: ViewerSource;
};

export type ViewerInfoRenderContext = {
  item: ViewerMediaItem | null;
  closeInfo: () => void;
  source: ViewerSource;
};

export type FullscreenImageViewerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: ViewerSource;
  capabilities?: Partial<ViewerCapabilities>;
  item: ViewerMediaItem | null;
  title: string;
  srDescription?: string;
  indicatorText?: string | null;
  showNavigationButtons?: boolean;
  canPrev?: boolean;
  canNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  axisNavigation?: ViewerAxisNavigationConfig | null;
  testIds?: ViewerTestIds;
  onCloseAutoFocus?: (event: Event) => void;
  canSwipe?: boolean | (() => boolean);
  imageViewportWrapper?: (
    children: ReactNode,
    ctx: ViewerViewportRenderContext,
  ) => ReactNode;
  extraToolbarActions?:
    | ReactNode
    | ((ctx: ViewerToolbarRenderContext) => ReactNode);
  infoDrawerSlot?: ReactNode | ((ctx: ViewerInfoRenderContext) => ReactNode);
  infoOpen?: boolean;
  defaultInfoOpen?: boolean;
  onInfoOpenChange?: (open: boolean) => void;
  footerExtraSlot?: ReactNode;
};

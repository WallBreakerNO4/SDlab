export type BlindTestShareResult =
  | { status: "shared"; method: "web-share"; url: string }
  | { status: "cancelled"; method: "web-share"; url: string }
  | { status: "copied"; method: "clipboard" | "exec-command"; url: string }
  | { status: "failed"; method: "none"; url: string };

export interface BlindTestShareNavigator {
  share?: (data: {
    title: string;
    text: string;
    url: string;
  }) => Promise<void>;
  clipboard?: {
    writeText?: (text: string) => Promise<void> | void;
  };
}

export interface BlindTestShareTextarea {
  value: string;
  style: Record<string, string>;
  setAttribute(name: string, value: string): void;
  focus?: () => void;
  select?: () => void;
  setSelectionRange?: (start: number, end: number) => void;
  remove?: () => void;
}

export interface BlindTestShareDocument {
  body?: {
    appendChild(node: unknown): unknown;
    removeChild(node: unknown): unknown;
  } | null;
  createElement: (tagName: string) => BlindTestShareTextarea;
  execCommand?: (command: string) => boolean;
}

export interface ShareBlindTestEntryParams {
  url: string;
  title: string;
  text: string;
  navigatorObj?: BlindTestShareNavigator;
  documentObj?: BlindTestShareDocument;
}

export function buildBlindTestEntryUrl(origin: string, locale: string): string {
  const normalizedOrigin = origin.replace(/\/+$/, "");
  const normalizedLocale = locale.replace(/^\/+|\/+$/g, "");
  return `${normalizedOrigin}/${normalizedLocale}/blind-test`;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

async function copyWithExecCommand(
  documentObj: BlindTestShareDocument | undefined,
  url: string,
): Promise<boolean> {
  if (
    !documentObj ||
    typeof documentObj.createElement !== "function" ||
    typeof documentObj.execCommand !== "function" ||
    !documentObj.body
  ) {
    return false;
  }

  let textarea: BlindTestShareTextarea;
  try {
    textarea = documentObj.createElement("textarea");
  } catch {
    return false;
  }
  textarea.value = url;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  textarea.style.top = "0";
  textarea.style.opacity = "0";

  try {
    documentObj.body.appendChild(textarea);
  } catch {
    return false;
  }

  let copied = false;
  try {
    textarea.focus?.();
    textarea.select?.();
    textarea.setSelectionRange?.(0, url.length);
    copied = documentObj.execCommand("copy") === true;
  } catch {
    copied = false;
  } finally {
    try {
      if (typeof textarea.remove === "function") {
        textarea.remove();
      } else {
        documentObj.body.removeChild(textarea);
      }
    } catch {
      // 清理失败不应改变复制结果
    }
  }

  return copied;
}

export async function shareBlindTestEntry({
  url,
  title,
  text,
  navigatorObj,
  documentObj,
}: ShareBlindTestEntryParams): Promise<BlindTestShareResult> {
  const nav =
    navigatorObj ??
    (typeof navigator !== "undefined"
      ? (navigator as unknown as BlindTestShareNavigator)
      : undefined);
  const doc =
    documentObj ??
    (typeof document !== "undefined"
      ? (document as unknown as BlindTestShareDocument)
      : undefined);

  if (typeof nav?.share === "function") {
    try {
      await nav.share({ title, text, url });
      return { status: "shared", method: "web-share", url };
    } catch (error) {
      if (isAbortError(error)) {
        return { status: "cancelled", method: "web-share", url };
      }
    }
  }

  const clipboard = nav?.clipboard;
  const writeText = clipboard?.writeText;
  if (typeof writeText === "function") {
    try {
      await writeText.call(clipboard, url);
      return { status: "copied", method: "clipboard", url };
    } catch {
      // 降级到 execCommand
    }
  }

  if (await copyWithExecCommand(doc, url)) {
    return { status: "copied", method: "exec-command", url };
  }

  return { status: "failed", method: "none", url };
}

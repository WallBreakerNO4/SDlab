import { isNsfwEnabled } from "./env/public";
import type { FileIndex, FileInfo } from "./prompt-types";

export function isNsfwPromptFile(
  file: Pick<FileInfo, "id" | "filename">,
): boolean {
  return file.id === "nsfw" || file.filename === "nsfw.json";
}

export function isNsfwPromptFileId(fileId: string): boolean {
  return fileId === "nsfw";
}

export function filterPromptIndexForNsfw(
  index: FileIndex,
  nsfwEnabled = isNsfwEnabled(),
): FileIndex {
  if (nsfwEnabled) return index;
  return {
    ...index,
    files: index.files.filter((file) => !isNsfwPromptFile(file)),
  };
}

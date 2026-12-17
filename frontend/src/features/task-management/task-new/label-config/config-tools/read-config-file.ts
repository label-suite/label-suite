/** Reading an uploaded config file in the browser (clarification Q15). */
import type { ConfigFormat } from "../config-document";

/** What an upload came to: the text in its format and the file's name, or why it was not read. */
export type UploadResult =
  { text: string; format: ConfigFormat; name: string } | { refused: "format" | "size" | "read" };

const FORMATS: Readonly<Record<string, ConfigFormat>> = {
  yaml: "yaml",
  yml: "yaml",
  json: "json",
};

/** The format a file name's extension stands for; null for any other. */
function formatOf(name: string): ConfigFormat | null {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return null;
  return FORMATS[name.slice(dot + 1).toLowerCase()] ?? null;
}

/**
 * Reads a chosen config file (clarification Q15): only `.yaml`, `.yml` and
 * `.json`, at most `maxBytes`; nothing is read otherwise.
 */
export async function readConfigFile(file: File, maxBytes: number): Promise<UploadResult> {
  const format = formatOf(file.name);
  if (format === null) return { refused: "format" };
  if (file.size > maxBytes) return { refused: "size" };
  try {
    return { text: await file.text(), format, name: file.name };
  } catch {
    return { refused: "read" };
  }
}

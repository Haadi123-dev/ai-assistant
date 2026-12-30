// What can be attached, shared by the composer (to refuse early) and the
// server (which decides).

export const MAX_FILES_PER_MESSAGE = 5;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_TEXT_BYTES = 1024 * 1024;
export const MAX_PROJECT_FILES = 20;

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "xml", "yaml", "yml",
  "toml", "ini", "log", "html", "css", "scss", "js", "mjs", "cjs", "jsx", "ts",
  "tsx", "py", "rb", "go", "rs", "java", "kt", "swift", "c", "h", "cpp", "hpp",
  "cs", "php", "sql", "sh", "bash", "zsh", "r", "lua", "dart", "scala", "vue",
  "svelte",
]);

type FileKind = "image" | "text";

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

/** The kind and stored content type of a file, or null when it isn't accepted. */
export function classifyFile(
  name: string,
): { kind: FileKind; contentType: string } | null {
  const extension = extensionOf(name);
  const image = IMAGE_TYPES[extension];
  if (image) return { kind: "image", contentType: image };
  if (TEXT_EXTENSIONS.has(extension)) {
    return { kind: "text", contentType: "text/plain; charset=utf-8" };
  }
  return null;
}

/** Why a file can't be attached, or null when it can. */
export function fileProblem(
  file: { name: string; size: number },
  options: { textOnly?: boolean } = {},
): string | null {
  const type = classifyFile(file.name);
  if (!type || (options.textOnly && type.kind !== "text")) {
    return `${file.name} isn't a supported file type.`;
  }
  const limit = type.kind === "image" ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES;
  if (file.size > limit) {
    return `${file.name} is larger than ${limit / 1024 / 1024} MB.`;
  }
  return null;
}

export const ACCEPT_ATTACHMENTS = [
  ...Object.keys(IMAGE_TYPES),
  ...TEXT_EXTENSIONS,
]
  .map((extension) => `.${extension}`)
  .join(",");

export const ACCEPT_PROJECT_FILES = [...TEXT_EXTENSIONS]
  .map((extension) => `.${extension}`)
  .join(",");

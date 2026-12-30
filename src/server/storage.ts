import { env } from "cloudflare:workers";

// Attachment bytes live in R2 (`resources.r2: ["files"]`), one object per
// attachment, keyed by its owner's id so a key never crosses members.

export function attachmentKey(userId: string, chatId: string, attachmentId: string): string {
  return `${userId}/${chatId}/${attachmentId}`;
}

export async function putFile(key: string, bytes: ArrayBuffer, contentType: string) {
  await env.files.put(key, bytes, { httpMetadata: { contentType } });
}

export function getFile(key: string) {
  return env.files.get(key);
}

export async function deleteFiles(keys: string[]) {
  for (let i = 0; i < keys.length; i += 1000) {
    await env.files.delete(keys.slice(i, i + 1000));
  }
}

/** The bytes as a data URL, for an image the model reads. */
export function dataUrl(bytes: ArrayBuffer, contentType: string): string {
  const view = new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < view.length; i += 0x8000) {
    binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
  }
  return `data:${contentType};base64,${btoa(binary)}`;
}

import { Directory, File, Paths } from "expo-file-system";

const PROOFS_DIR_NAME = "proofs";
const SUPPORTED_EXTS = ["jpg", "png", "webp"] as const;
const PROOF_FILENAME_RE = /^(.+)\.(jpg|png|webp)$/i;

let cachedProofUris: Map<string, string> | null = null;

function getProofsDir(): Directory {
  return new Directory(Paths.document, PROOFS_DIR_NAME);
}

function loadProofCache(): Map<string, string> {
  if (cachedProofUris) {
    return cachedProofUris;
  }
  const map = new Map<string, string>();
  try {
    const dir = getProofsDir();
    if (dir.exists) {
      // Single directory listing replaces 3×N synchronous stat() syscalls.
      for (const entry of dir.list()) {
        if (entry instanceof File) {
          const match = PROOF_FILENAME_RE.exec(entry.name);
          if (match) {
            map.set(match[1], entry.uri);
          }
        }
      }
    }
  } catch {
    // Return empty cache if filesystem listing is unavailable.
  }
  cachedProofUris = map;
  return map;
}

function extensionFromMime(mimeType?: string | null): "jpg" | "png" | "webp" {
  const normalized = mimeType?.toLowerCase() ?? "";
  if (normalized.includes("png")) {
    return "png";
  }
  if (normalized.includes("webp")) {
    return "webp";
  }
  return "jpg";
}

export function listAllLocalProofUris(): Record<string, string> {
  const cache = loadProofCache();
  const result: Record<string, string> = {};
  for (const [itemId, uri] of cache.entries()) {
    result[itemId] = uri;
  }
  return result;
}

export function saveLocalProof(
  itemId: string,
  sourceUri: string,
  mimeType?: string | null,
): string | null {
  try {
    const dir = getProofsDir();
    dir.create({ intermediates: true, idempotent: true });

    deleteLocalProof(itemId);
    const ext = extensionFromMime(mimeType);
    const source = new File(sourceUri);
    const dest = new File(dir, `${itemId}.${ext}`);
    source.copy(dest);
    loadProofCache().set(itemId, dest.uri);
    return dest.uri;
  } catch {
    return null;
  }
}

export function getLocalProofUri(itemId: string): string | null {
  return loadProofCache().get(itemId) ?? null;
}

export function deleteLocalProof(itemId: string): void {
  try {
    const dir = getProofsDir();
    for (const ext of SUPPORTED_EXTS) {
      const candidate = new File(dir, `${itemId}.${ext}`);
      if (candidate.exists) {
        candidate.delete();
      }
    }
  } catch {
    // Ignore local file deletion errors.
  } finally {
    if (cachedProofUris) {
      cachedProofUris.delete(itemId);
    }
  }
}

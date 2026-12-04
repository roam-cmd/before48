import { Directory, File, Paths } from "expo-file-system";

const PROOFS_DIR_NAME = "proofs";
const SUPPORTED_EXTS = ["jpg", "png", "webp"] as const;

function getProofsDir(): Directory {
  return new Directory(Paths.document, PROOFS_DIR_NAME);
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
    return dest.uri;
  } catch {
    return null;
  }
}

export function getLocalProofUri(itemId: string): string | null {
  try {
    const dir = getProofsDir();
    for (const ext of SUPPORTED_EXTS) {
      const candidate = new File(dir, `${itemId}.${ext}`);
      if (candidate.exists) {
        return candidate.uri;
      }
    }
    return null;
  } catch {
    return null;
  }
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
  }
}

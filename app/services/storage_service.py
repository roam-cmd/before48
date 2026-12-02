import hashlib
import uuid
from pathlib import Path


class InvalidImageError(Exception):
    """Raised when an uploaded file is empty or not a supported image format."""


class ImageTooLargeError(Exception):
    """Raised when an uploaded image exceeds MAX_UPLOAD_BYTES."""


_MIME_TO_EXT: dict[str, str] = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}


def detect_image_mime_type(data: bytes) -> str:
    """Sniff image MIME type from magic bytes regardless of declared Content-Type."""
    if len(data) >= 3 and data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if len(data) >= 8 and data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    raise InvalidImageError("Unsupported or corrupted image file. Expected JPEG, PNG, or WebP.")


class LocalImageStorageService:
    """Persists and resolves retained screenshot proof files on local disk/volume."""

    def __init__(self, uploads_dir: Path, max_upload_bytes: int) -> None:
        self.uploads_dir = uploads_dir.resolve()
        self.max_upload_bytes = max_upload_bytes

    def validate_upload(self, data: bytes) -> str:
        """Validate size and magic bytes, returning canonical MIME type."""
        if not data:
            raise InvalidImageError("Uploaded image file is empty.")
        if len(data) > self.max_upload_bytes:
            raise ImageTooLargeError(
                f"Image exceeds maximum allowed size of {self.max_upload_bytes} bytes."
            )
        return detect_image_mime_type(data)

    def save_image(self, device_id: str, data: bytes, mime_type: str) -> str:
        """Write validated image bytes to disk and return the relative storage path."""
        ext = _MIME_TO_EXT.get(mime_type)
        if ext is None:
            raise InvalidImageError(f"Unsupported image MIME type: {mime_type}")

        device_bucket = hashlib.sha256(device_id.encode("utf-8")).hexdigest()[:16]
        target_dir = self.uploads_dir / device_bucket
        target_dir.mkdir(parents=True, exist_ok=True)

        filename = f"{uuid.uuid4().hex}.{ext}"
        target_path = target_dir / filename
        target_path.write_bytes(data)
        return f"{device_bucket}/{filename}"

    def resolve_path(self, relative_path: str) -> Path:
        """Resolve a stored relative path safely inside uploads_dir."""
        candidate = (self.uploads_dir / relative_path).resolve()
        if not candidate.is_relative_to(self.uploads_dir):
            raise InvalidImageError("Invalid stored image path.")
        return candidate

    def delete_image(self, relative_path: str) -> None:
        """Delete a retained screenshot file if it exists."""
        try:
            path = self.resolve_path(relative_path)
        except InvalidImageError:
            return
        path.unlink(missing_ok=True)

class InvalidImageError(Exception):
    """Raised when an uploaded file is empty or not a supported image format."""


class ImageTooLargeError(Exception):
    """Raised when an uploaded image exceeds MAX_UPLOAD_BYTES."""


def detect_image_mime_type(data: bytes) -> str:
    """Sniff image MIME type from magic bytes regardless of declared Content-Type."""
    if len(data) >= 3 and data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if len(data) >= 8 and data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    raise InvalidImageError("Unsupported or corrupted image file. Expected JPEG, PNG, or WebP.")


class ImageValidationService:
    """Validates uploaded screenshot bytes in-memory without retaining files on disk."""

    def __init__(self, max_upload_bytes: int) -> None:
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

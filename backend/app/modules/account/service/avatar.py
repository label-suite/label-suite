"""Account-owned avatar references and bounded image container validation."""

import hashlib
import re
import struct
import zlib
from dataclasses import dataclass
from typing import BinaryIO
from uuid import UUID

from app.core.paths import API_V1_PREFIX
from app.core.upload_storage import StoredUpload, UploadPolicy, UploadScope

_CHUNK = 64 * 1024
_REFERENCE = re.compile(r"(jpeg|png|webp):([0-9a-f]{32}-[0-9a-f]{32})")


def avatar_scope(owner: UUID) -> UploadScope:
    """Return the private storage scope of the authorized account."""
    return UploadScope("profile-avatar", owner.hex)


@dataclass(frozen=True)
class AvatarReference:
    """Canonical database reference to one image validated by the avatar policy."""

    format: str
    object_key: str

    @classmethod
    def parse(cls, value: str | None) -> "AvatarReference | None":
        """Ignore absent or legacy references without consulting storage."""
        match = _REFERENCE.fullmatch(value or "")
        return cls(*match.groups()) if match else None

    @classmethod
    def from_upload(cls, upload: StoredUpload) -> "AvatarReference":
        """Build a reference from the storage layer's trusted type and key."""
        return cls(upload.media_type.removeprefix("image/"), upload.object_key)

    def encode(self) -> str:
        """Serialize the reference for the account's private database column."""
        return f"{self.format}:{self.object_key}"

    @property
    def media_type(self) -> str:
        """Return the validated image content type."""
        return f"image/{self.format}"

    def version(self, owner: UUID) -> str:
        """Return an opaque version bound to both the account and stored object."""
        return hashlib.sha256(f"{owner.hex}:{self.encode()}".encode()).hexdigest()

    def url(self, owner: UUID) -> str:
        """Project the reference as an authenticated API URL."""
        return f"{API_V1_PREFIX}/current-profile-avatar?v={self.version(owner)}"


def avatar_url(owner: UUID, value: str | None) -> str | None:
    """Return the current version URL, or None for missing or unknown representations."""
    reference = AvatarReference.parse(value)
    return reference.url(owner) if reference else None


def _png_header(data: bytes) -> bool:
    if len(data) != 13:
        return False
    width, height, depth, color, compression, filters, interlace = struct.unpack(">IIBBBBB", data)
    depths = {0: (1, 2, 4, 8, 16), 2: (8, 16), 3: (1, 2, 4, 8), 4: (8, 16), 6: (8, 16)}
    return bool(
        width
        and height
        and depth in depths.get(color, ())
        and not compression
        and not filters
        and interlace in {0, 1}
    )


class _PngData:
    def __init__(self) -> None:
        self.decoder = zlib.decompressobj()
        self.has_pixels = False

    def validate(self, part: bytes) -> bool:
        try:
            while part:
                self.has_pixels |= bool(self.decoder.decompress(part, _CHUNK))
                if self.decoder.unused_data:
                    return False
                part = self.decoder.unconsumed_tail
        except zlib.error:
            return False
        return True


def _png_chunk(stream: BinaryIO, kind: bytes, length: int, pixels: _PngData) -> bool:
    checksum = zlib.crc32(kind)
    while length:
        data = stream.read(min(length, _CHUNK))
        if not data or (kind == b"IDAT" and not pixels.validate(data)):
            return False
        length -= len(data)
        checksum = zlib.crc32(data, checksum)
    return stream.read(4) == struct.pack(">I", checksum)


def _png(stream: BinaryIO) -> bool:
    if stream.read(16) != b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR":
        return False
    header = stream.read(13)
    if not _png_header(header) or stream.read(4) != struct.pack(">I", zlib.crc32(b"IHDR" + header)):
        return False
    pixels = _PngData()
    while chunk := stream.read(8):
        if len(chunk) != 8:
            return False
        length, kind = struct.unpack(">I4s", chunk)
        if kind == b"IHDR" or not _png_chunk(stream, kind, length, pixels):
            return False
        if kind == b"IEND":
            return length == 0 and pixels.has_pixels and pixels.decoder.eof and not stream.read(1)
    return False


_JPEG_SCAN_END = re.compile(rb"\xff([^\xff\x00\xd0-\xd7])")


def _jpeg_scan_marker(stream: BinaryIO) -> bytes:
    """Read entropy data once, retaining a split marker prefix across chunk boundaries."""
    consumed = 0
    carry = b""
    while data := stream.read(_CHUNK):
        part = carry + data
        match = _JPEG_SCAN_END.search(part)
        if match:
            stream.seek(match.end() - len(part), 1)
            return match[1] if consumed + match.start() else b""
        carry = b"\xff" if part.endswith(b"\xff") else b""
        consumed += len(data)
    return b""


def _jpeg_marker(stream: BinaryIO) -> bytes:
    if stream.read(1) != b"\xff":
        return b""
    marker = stream.read(1)
    while marker == b"\xff":
        marker = stream.read(1)
    return marker


def _jpeg_segment(stream: BinaryIO) -> bytes | None:
    length = int.from_bytes(stream.read(2), "big")
    if length < 2:
        return None
    data = stream.read(length - 2)
    return data if len(data) == length - 2 else None


def _jpeg_frame(marker: bytes) -> bool:
    return 0xC0 <= marker[0] <= 0xCF and marker[0] not in (0xC4, 0xC8, 0xCC)


def _jpeg(stream: BinaryIO) -> bool:
    if stream.read(2) != b"\xff\xd8":
        return False
    seen_frame = seen_scan = False
    marker = _jpeg_marker(stream)
    while marker and marker != b"\xd9":
        if marker == b"\x00" or b"\xd0" <= marker <= b"\xd8":
            return False
        data = _jpeg_segment(stream)
        if data is None:
            return False
        if _jpeg_frame(marker):
            if len(data) < 6 or not data[5] or len(data) != 6 + 3 * data[5]:
                return False
            seen_frame = True
        if marker == b"\xda":
            if not seen_frame or not data or not data[0] or len(data) != 4 + 2 * data[0]:
                return False
            seen_scan = True
            marker = _jpeg_scan_marker(stream)
        else:
            marker = _jpeg_marker(stream)
    return seen_scan and marker == b"\xd9" and not stream.read(1)


def _webp_chunks(stream: BinaryIO, end: int, *, frame: bool = False) -> bool:
    image = False
    while stream.tell() + 8 <= end:
        kind, length = struct.unpack("<4sI", stream.read(8))
        start = stream.tell()
        after = start + length + (length % 2)
        if after > end:
            return False
        if kind == b"VP8L":
            prefix = stream.read(5)
            if length <= 5 or prefix[0] != 0x2F or prefix[4] & 0xE0:
                return False
            image = True
        elif kind == b"VP8 ":
            prefix = stream.read(10)
            if length <= 10 or prefix[0] & 1 or prefix[3:6] != b"\x9d\x01\x2a":
                return False
            image = True
        elif kind == b"ANMF":
            if frame or length <= 16:
                return False
            stream.seek(start + 16)
            if not _webp_chunks(stream, start + length, frame=True):
                return False
            image = True
        stream.seek(after)
    return image and stream.tell() == end


def _webp(stream: BinaryIO) -> bool:
    header = stream.read(12)
    if len(header) != 12 or header[:4] != b"RIFF" or header[8:] != b"WEBP":
        return False
    end = stream.seek(0, 2)
    if int.from_bytes(header[4:8], "little") + 8 != end:
        return False
    stream.seek(12)
    return _webp_chunks(stream, end)


def _validate(stream: BinaryIO, media_type: str) -> bool:
    validators = {"image/jpeg": _jpeg, "image/png": _png, "image/webp": _webp}
    return validators[media_type](stream)


AVATAR_POLICY = UploadPolicy(
    max_bytes=5 * 1024 * 1024,
    media_types_by_extension={
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
    },
    validate_content=_validate,
)

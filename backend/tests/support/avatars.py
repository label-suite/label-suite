"""Small real images and an exactly sized PNG for testing avatar storage."""

import base64
import struct
import zlib

JPEG = base64.b64decode(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIs"
    "IxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIy"
    "MjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAA"
    "AAT/xAAbEAEAAAcAAAAAAAAAAAAAAAAAAQIEBTVzsv/EABQBAQAAAAAAAAAAAAAAAAAAAAf/xAAcEQABAwUAAAAA"
    "AAAAAAAAAAAAAQIDBTI0crH/2gAMAwEAAhEDEQA/ALbdjKTTJzAAbvuULalmzbO6p//Z"
)
WEBP = base64.b64decode("UklGRh4AAABXRUJQVlA4TBEAAAAvAQAAAA+w//Mf8x8VMqL/AQA=")
# Encoded from synthetic one-pixel RGBA inputs with cwebp and img2webp.
EXTENDED_WEBP = base64.b64decode(
    "UklGRlQAAABXRUJQVlA4WAoAAAAQAAAAAAAAAAAAQUxQSAIAAAAAtFZQOCAsAAAA0AEAnQEqAQABAAIA"
    "NCWgAnS6AfgAA7AA/ufkv/n5nduL96X/hV8bkLCgAAA="
)
ANIMATED_WEBP = base64.b64decode(
    "UklGRtAAAABXRUJQVlA4WAoAAAASAAAAAAAAAAAAQU5JTQYAAAD/////AABBTk1GTgAAAAAAAAAAAAAAAAAA"
    "AGQAAAJBTFBIAgAAAAC0VlA4ICwAAADQAQCdASoBAAEAAgA0JaACdLoB+AADsAD+5+S/+fmd24v3pf+F"
    "XxuQsKAAAEFOTUZOAAAAAAAAAAAAAAAAAAAAZAAAAkFMUEgCAAAAAMhWUDggLAAAAJABAJ0BKgEAAQACADQl"
    "oAJ0ugADmAD+3tY/G7LOHB7/6aR/ycf/Jx/Q+AAA"
)


def png_chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def png(width: int = 1, size: int | None = None) -> bytes:
    """Encode one grayscale scanline and optionally pad it using a private ancillary chunk."""
    header = struct.pack(">IIBBBBB", width, 1, 8, 0, 0, 0, 0)
    start = b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", header)
    end = png_chunk(b"IDAT", zlib.compress(bytes(width + 1))) + png_chunk(b"IEND", b"")
    extra = b"" if size is None else png_chunk(b"paDd", bytes(size - len(start + end) - 12))
    return start + extra + end

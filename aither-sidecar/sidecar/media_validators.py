"""Strict media magic-byte, Pillow decode, and upload_guard validation."""

from __future__ import annotations

import io
import re
from dataclasses import dataclass
from pathlib import Path

from fastapi import HTTPException
from PIL import Image


CANONICAL_MIME_BY_EXT = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "gif": "image/gif",
    "mp3": "audio/mpeg",
    "wav": "audio/wav",
    "ogg": "audio/ogg",
    "mp4": "video/mp4",
    "webm": "video/webm",
}

_PILLOW_FORMAT_BY_EXT = {
    "png": "PNG",
    "jpg": "JPEG",
    "jpeg": "JPEG",
    "webp": "WEBP",
    "gif": "GIF",
}

_FORBIDDEN_LEADING_MARKERS = (
    b"<svg",
    b"<!doctype",
    b"<html",
    b"<script",
    b"<?xml",
    b"<?php",
)

_FORBIDDEN_ACTIVE_MARKUP_RE = re.compile(
    rb"<\s*/?\s*(?:script|svg|html|iframe|object|embed|img|details|body|style|math|link|meta|base|form|!doctype|\?php)\b"
    rb"|\bon[a-z]{2,24}\s*=|(?:javascript|vbscript)\s*:",
    re.IGNORECASE,
)


def _is_mpeg_frame_header(content: bytes, offset: int) -> bool:
    if offset < 0 or offset + 4 > len(content):
        return False
    b0, b1, b2 = content[offset], content[offset + 1], content[offset + 2]
    if b0 != 0xFF or (b1 & 0xE0) != 0xE0:
        return False
    if (b1 & 0x18) == 0x08:  # reserved MPEG version
        return False
    if (b1 & 0x06) == 0x00:  # reserved layer
        return False
    if (b2 & 0xF0) in (0x00, 0xF0):  # free or invalid bitrate index
        return False
    if (b2 & 0x0C) == 0x0C:  # reserved sampling rate index
        return False
    return True


def _is_valid_mp3(content: bytes) -> bool:
    if _is_mpeg_frame_header(content, 0):
        return True
    if (
        len(content) >= 14
        and content[:3] == b"ID3"
        and content[3] < 0xFF
        and content[4] < 0xFF
        and all(b < 0x80 for b in content[6:10])
    ):
        if content[10:14] == b"PK\x03\x04":
            return False
        tag_size = (
            ((content[6] & 0x7F) << 21)
            | ((content[7] & 0x7F) << 14)
            | ((content[8] & 0x7F) << 7)
            | (content[9] & 0x7F)
        )
        return _is_mpeg_frame_header(content, 10 + tag_size) or _is_mpeg_frame_header(content, 10)
    return False


@dataclass(frozen=True)
class ValidatedMedia:
    ext: str
    mime_type: str
    size_bytes: int
    width: int | None = None
    height: int | None = None


def _detect_magic(content: bytes, ext: str) -> str | None:
    if len(content) < 4:
        return None
    if ext == "png" and content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if ext in ("jpg", "jpeg") and content.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if ext == "webp" and len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return "image/webp"
    if ext == "gif" and content[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if ext == "mp3" and _is_valid_mp3(content):
        return "audio/mpeg"
    if ext == "wav" and len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WAVE":
        return "audio/wav"
    if ext == "ogg" and content.startswith(b"OggS"):
        return "audio/ogg"
    if ext == "mp4" and len(content) >= 12 and content[4:8] == b"ftyp":
        return "video/mp4"
    if ext == "webm" and content.startswith(b"\x1a\x45\xdf\xa3"):
        return "video/webm"
    return None


def validate_media_upload(content: bytes, filename: str, content_type: str = "") -> ValidatedMedia:
    """Validate media bytes via upload_guard, dangerous signature scan, magic bytes, and Pillow."""
    from lib.security.upload_guard import UploadRejected, validate_upload

    try:
        verdict = validate_upload(content, filename, content_type)
    except UploadRejected as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.reason) from exc

    ext = verdict.ext.lower()
    if ext not in CANONICAL_MIME_BY_EXT:
        raise HTTPException(status_code=415, detail=f"Unsupported media extension: .{ext or '?'}")

    if content.startswith((b"MZ", b"\x7fELF", b"#!")):
        raise HTTPException(status_code=415, detail="Executable payload rejected")

    head_lower = content[:512].lstrip().lower()
    for marker in _FORBIDDEN_LEADING_MARKERS:
        if marker in head_lower:
            raise HTTPException(status_code=415, detail="Markup/script payload rejected")

    if _FORBIDDEN_ACTIVE_MARKUP_RE.search(content):
        raise HTTPException(status_code=415, detail="Markup/script payload rejected")

    detected_mime = _detect_magic(content, ext)
    if detected_mime is None:
        raise HTTPException(
            status_code=415,
            detail=f"File content does not match declared extension .{ext}",
        )

    width: int | None = None
    height: int | None = None
    expected_pillow_fmt = _PILLOW_FORMAT_BY_EXT.get(ext)
    if expected_pillow_fmt is not None:
        try:
            with Image.open(io.BytesIO(content)) as img:
                if img.format != expected_pillow_fmt:
                    raise HTTPException(
                        status_code=415,
                        detail=f"Image format {img.format!r} does not match .{ext}",
                    )
                width, height = img.size
                img.verify()
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=415, detail=f"Invalid or corrupt image payload: {exc}") from exc

    canonical_ext = "jpg" if ext == "jpeg" else ext
    return ValidatedMedia(
        ext=canonical_ext,
        mime_type=detected_mime,
        size_bytes=len(content),
        width=width,
        height=height,
    )


def sanitize_original_filename(filename: str) -> str:
    base = Path(filename or "upload").name.replace("\x00", "").strip()
    return (base or "upload")[:160]

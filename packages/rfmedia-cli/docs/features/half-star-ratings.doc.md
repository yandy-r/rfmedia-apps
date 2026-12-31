# Half-Star Ratings Support

This document describes the half-star rating support feature, which enables precise rating-based filtering with 1.0-5.0 star range (including increments like 3.5 stars).

## Overview

The `--min-stars` option now accepts float values between 1.0 and 5.0, allowing half-star precision for rating-based filtering. It applies to `copy`, `verify`, `sync`, `delete` and the `plex` commands that filter by rating.

## User Interface

### Command Line Option

```bash
# Filter tracks rated 3.5+ stars
rfmedia copy "/music/Artist" /dest --min-stars=3.5

# Integer values still work (backward compatible)
rfmedia copy "/music/Artist" /dest --min-stars=4

# Available in all filtering commands
rfmedia verify "/music/Artist" /dest --min-stars=3.5
rfmedia sync --file=sources.txt /dest --min-stars=3.5
```

### Configuration File

```json
{
  "copy": {
    "minStars": 3.5
  }
}
```

### Shell Completions

All shells (bash, zsh, fish) provide half-star suggestions:

```
1 1.5 2 2.5 3 3.5 4 4.5 5
```

## Format-Specific Precision

Actual rating precision depends on the audio format's metadata storage:

| Format   | Metadata System    | Precision   | Notes                                                |
| -------- | ------------------ | ----------- | ---------------------------------------------------- |
| MP3      | POPM (0-255 scale) | ~0.02 stars | 255 discrete levels mapped to 5 stars                |
| FLAC     | Vorbis Comment     | Arbitrary   | Float values stored directly (0.0-1.0 or 0.0-5.0)    |
| OGG/Opus | Vorbis Comment     | Arbitrary   | Same as FLAC                                         |
| M4A      | iTunes rating      | Limited     | iTunes stores ratings in database, not file metadata |

### MP3 POPM Precision Example

MP3 files use the Popularimeter (POPM) frame with a 0-255 byte value:

- 255 / 5 = 51 levels per star
- Precision: 5 / 255 ≈ 0.02 stars
- A threshold of 3.5 stars translates to ~178/255

### FLAC/Vorbis Precision

FLAC and OGG files store ratings as text values in Vorbis Comments, supporting arbitrary precision. The format auto-detects the scale:

- `0.0-1.0` scale (normalized)
- `0-5` scale (stars)
- `0-100` scale (percentage)

## Usage Examples

### Basic Half-Star Filtering

```bash
# Copy tracks rated 3.5+ stars
rfmedia copy "/music/Artist" /dest --min-stars=3.5

# Verify tracks rated 2.5+ stars
rfmedia verify "/music/Artist" /dest --min-stars=2.5
```

### Combined with Other Options

```bash
# Half-star filter with album mode
rfmedia copy "/music/Artist" /dest --min-stars=3.5 --range=001-005

# Half-star filter with conversion
rfmedia copy "/music/Artist" /dest --min-stars=3.5 --convert=mp3

# Half-star filter with preserve structure
rfmedia copy "/music/Artist" /dest --min-stars=3.5 --preserve-structure
```

### Config File Usage

```json
{
  "copy": {
    "minStars": 3.5,
    "outputFolder": "half-star-test",
    "preserveStructure": true
  }
}
```

## Precision and Format Compatibility

When using half-star ratings with MP3 files (POPM format), be aware of quantization and format
differences:

- **MP3 (POPM)**: Reads POPM frames from ID3v2.3 and ID3v2.4 tags (Windows Media Player,
  MediaMonkey, MusicBee, etc.). Stores 0–255 (~0.02 star precision); `POPM=0` means unrated (not
  0 stars). A 3.5-star track stored as `178/255` reads back as `3.49` stars — for critical
  half-star filtering of MP3 files, consider a slightly lower threshold (e.g., `3.49`) or
  `--min-rating`.
- **FLAC / OGG / Opus (Vorbis comments)**: Reads the `RATING` field and auto-detects `0-1`, `0-5`,
  or `0-100` scales with arbitrary float precision.
- **M4A / AAC (iTunes)**: iTunes stores ratings in its database rather than file metadata, so files
  rated only in iTunes appear unrated; ratings written by third-party tools into MP4 atom metadata
  may be detected.

### Supported Audio Formats

`flac`, `wav`, `mp3`, `ogg`, `opus`, `m4a`, `aac`, `wma`, `aiff`, `ape`, `wv`, `alac`

## Related Documentation

- [Copy Command Reference](copy-command.md) - Filter mode options and half-star examples
- [CLAUDE.md](../../CLAUDE.md) - Technical details for rating detection
- [Audio Conversion](audio-conversion.doc.md) - Format handling details

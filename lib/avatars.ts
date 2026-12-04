import "server-only"

import sharp from "sharp"

import { AVATAR_MAX_BYTES, AVATAR_SIZE, AVATAR_SIZE_ERROR, AVATAR_TYPE_ERROR, AVATAR_TYPES } from "@/lib/avatar-rules"
import { detectMimeType } from "@/lib/sources"
import type { DbClient } from "@/lib/supabase/types"

export const AVATAR_BUCKET = "avatars"

/** Signed avatar links last an hour; pages that show them are rendered per request. */
const SIGNED_URL_SECONDS = 60 * 60

/** Refuse decoding anything larger than this many pixels (decompression bombs). */
const MAX_INPUT_PIXELS = 40_000_000
/** Refuse originals wider or taller than this. */
const MAX_INPUT_SIDE = 8000

export type ProcessedAvatar = { ok: true; data: Buffer } | { ok: false; error: string }

/**
 * Validates an uploaded picture by its content (size, real format from its first bytes,
 * dimensions) and re-encodes it: EXIF rotation applied, centre-cropped to a square of at
 * most 512×512 (never enlarged), saved as WebP. Re-encoding drops all metadata (EXIF,
 * GPS, ICC comments) and anything embedded in the original file.
 */
export async function processAvatar(bytes: Uint8Array): Promise<ProcessedAvatar> {
  if (bytes.byteLength === 0) return { ok: false, error: "Choose an image to upload." }
  if (bytes.byteLength > AVATAR_MAX_BYTES) return { ok: false, error: AVATAR_SIZE_ERROR }
  const type = detectMimeType(bytes.subarray(0, 16))
  if (!type || !(AVATAR_TYPES as readonly string[]).includes(type)) return { ok: false, error: AVATAR_TYPE_ERROR }

  try {
    const image = sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error", animated: false })
    const meta = await image.metadata()
    if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) return { ok: false, error: AVATAR_TYPE_ERROR }
    if (!meta.width || !meta.height || meta.width > MAX_INPUT_SIDE || meta.height > MAX_INPUT_SIDE) {
      return { ok: false, error: `Choose an image no larger than ${MAX_INPUT_SIDE}×${MAX_INPUT_SIDE} pixels.` }
    }
    const side = Math.min(AVATAR_SIZE, meta.width, meta.height)
    const data = await image.rotate().resize(side, side, { fit: "cover", position: "centre" }).webp({ quality: 82 }).toBuffer()
    return { ok: true, data }
  } catch {
    return { ok: false, error: "This image couldn't be read. Try saving it again as JPEG or PNG." }
  }
}

/** A short-lived link to one stored avatar, or null (no picture, or not readable by this user). */
export async function signAvatar(db: DbClient, path: string | null | undefined): Promise<string | null> {
  if (!path) return null
  const { data } = await db.storage.from(AVATAR_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS)
  return data?.signedUrl ?? null
}

/** Links for many avatars at once, keyed by path. Missing or unreadable ones are left out. */
export async function signAvatars(db: DbClient, paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => !!p))]
  if (unique.length === 0) return new Map()
  const { data } = await db.storage.from(AVATAR_BUCKET).createSignedUrls(unique, SIGNED_URL_SECONDS)
  return new Map((data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl] as const] : [])))
}

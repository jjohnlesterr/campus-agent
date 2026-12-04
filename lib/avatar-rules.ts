// Profile picture limits, shared by the browser check and the server (the server is authoritative).

/** Largest original upload accepted. */
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024

/** Stored pictures are square and at most this many pixels on a side. */
export const AVATAR_SIZE = 512

/** Accepted originals. SVG and anything else are refused, whatever the file name says. */
export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const

/** `accept` attribute for the file picker. */
export const AVATAR_ACCEPT = AVATAR_TYPES.join(",")

export const AVATAR_TYPE_ERROR = "Choose a JPEG, PNG or WebP image."
export const AVATAR_SIZE_ERROR = "Choose an image of 2 MB or less."

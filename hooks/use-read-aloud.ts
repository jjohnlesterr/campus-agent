"use client"

import { useCallback, useEffect, useSyncExternalStore } from "react"

import { getSpeakingId, isReadAloudSupported, readAloud, stopReadAloud, subscribeReadAloud } from "@/lib/speech/read-aloud"

const noSubscription = () => () => {}

/**
 * Read-aloud state for one answer. `supported` is false on the server and in browsers
 * without speech synthesis, so the control renders only after hydration and only where it
 * works. Unmounting while this answer is being read (leaving the page) stops it.
 */
export function useReadAloud(id: string) {
  const supported = useSyncExternalStore(noSubscription, isReadAloudSupported, () => false)
  const speaking = useSyncExternalStore(subscribeReadAloud, () => getSpeakingId() === id, () => false)

  useEffect(
    () => () => {
      if (getSpeakingId() === id) stopReadAloud()
    },
    [id],
  )

  const play = useCallback((text: string) => readAloud(id, text), [id])
  return { supported, speaking, play, stop: stopReadAloud }
}

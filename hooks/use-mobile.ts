import * as React from "react"

import { MOBILE_VIEWPORT_MEDIA_QUERY } from "@/lib/mobile-viewport"

const MOBILE_QUERY = MOBILE_VIEWPORT_MEDIA_QUERY

function subscribe(callback: () => void) {
  const mql = window.matchMedia(MOBILE_QUERY)
  mql.addEventListener("change", callback)
  return () => mql.removeEventListener("change", callback)
}

function getSnapshot() {
  return window.matchMedia(MOBILE_QUERY).matches
}

export function useIsMobile() {
  return React.useSyncExternalStore(subscribe, getSnapshot, () => false)
}

"use client"

import { useEffect, useRef } from "react"
import { decodeBlurHash } from "fast-blurhash"

import { BoundedRowCache } from "./row-cache-lru"

const BLURHASH_PIXEL_CACHE_MAX_ENTRIES = 256
const blurhashPixelCache = new BoundedRowCache<string, Uint8ClampedArray>(
  BLURHASH_PIXEL_CACHE_MAX_ENTRIES,
)

type BlurhashCanvasProps = {
  blurhash: string
  width?: number
  height?: number
  className?: string
}

export function BlurhashCanvas({ blurhash, width = 32, height = 32, className }: BlurhashCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext("2d")
    if (!ctx) return

    try {
      const cacheKey = `${blurhash}:${width}x${height}`
      let pixels = blurhashPixelCache.get(cacheKey)
      if (!pixels) {
        pixels = decodeBlurHash(blurhash, width, height)
        blurhashPixelCache.set(cacheKey, pixels)
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const imageData = new ImageData(pixels as any, width, height)
      ctx.putImageData(imageData, 0, 0)
    } catch (error) {
      console.error("Failed to decode blurhash:", error)
    }
  }, [blurhash, width, height])

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className={className}
      aria-hidden="true"
      data-testid="blurhash-canvas"
    />
  )
}

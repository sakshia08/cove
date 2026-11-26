import { db } from '../db'
import { newId } from './id'

export const ATTACHMENT_SCHEME = 'cove-img:'
const MAX_DIMENSION = 2000
const KEEP_ORIGINAL_BELOW_BYTES = 400_000

export async function saveImage(file: Blob): Promise<string> {
  const blob = await shrink(file)
  const id = newId()
  await db.attachments.add({ id, blob, type: blob.type, createdAt: Date.now() })
  return ATTACHMENT_SCHEME + id
}

async function shrink(file: Blob): Promise<Blob> {
  if (file.size < KEEP_ORIGINAL_BELOW_BYTES || file.type === 'image/gif' || file.type === 'image/svg+xml') return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    return out && out.size < file.size ? out : file
  } catch {
    return file
  }
}

const urlCache = new Map<string, string>()

export async function resolveImageSrc(src: string): Promise<string> {
  if (!src.startsWith(ATTACHMENT_SCHEME)) return src
  const id = src.slice(ATTACHMENT_SCHEME.length)
  const cached = urlCache.get(id)
  if (cached) return cached
  const attachment = await db.attachments.get(id)
  if (!attachment) return ''
  const url = URL.createObjectURL(attachment.blob)
  urlCache.set(id, url)
  return url
}

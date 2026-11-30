import { ContentPackError, decodeContentPack } from '@mutts/core/library/content-pack'

const maxBytes = 5 * 1024 * 1024

export async function readContentPack(file: Blob) {
  if (file.size > maxBytes) throw new ContentPackError('Choose a content pack file of 5 MiB or less.')
  const bytes = await file.arrayBuffer()
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new ContentPackError('This pack file must use UTF-8 text.')
  }
  return decodeContentPack(text)
}

import { isCharacterArt } from '@mutts/core/domain/sheet-validation'

export async function readPortrait(file: File) {
  if (file.size > 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type))
    throw new Error('Choose a PNG, JPEG, WebP, or GIF file of 1 MiB or less.')
  const reader = new FileReader()
  const result = await new Promise<unknown>((resolve, reject) => {
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
  if (!isCharacterArt(result)) throw new Error('Invalid image')
  const image = new Image()
  image.src = result
  await image.decode()
  return result
}

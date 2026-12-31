import {withPlayRead} from './play-read.js'

// Foundry supplies the outer message in chat. Floating prompts need only
// the MUTTS controls, built from the same flags, permissions and receipts.
const renderers = []
export function registerCardContent(hooks, render) {
  renderers.push(render)
  hooks.on('renderChatMessageHTML', (message, element) =>
    withPlayRead(() => render(message, element)))
}

export function promptContent(message) {
  if (!message.visible || !message.isContentVisible) return
  const element = document.createElement('div')
  const content = document.createElement('div')
  content.className = 'message-content'
  element.append(content)
  withPlayRead(() => {
    for (const render of renderers) render(message, element)
  })
  return content
}

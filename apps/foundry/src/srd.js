const { foundry } = globalThis

class MuttsSrd extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: 'mutts-srd',
    window: { title: 'MUTTS SRD', icon: 'fa-solid fa-book-open', resizable: true },
    position: { width: 1000, height: 740 },
  }

  _readerUrl

  async _renderHTML() {
    if (this._readerUrl) return
    const assets = foundry.utils.getRoute('systems/mutts/reader')
    const assetUrl = file => new URL(assets + '/' + file, document.baseURI).href
    // Foundry serves package HTML as plain text. Only the two trusted build assets
    // enter this local document, which has its own viewport and fragment history.
    const page = document.implementation.createHTMLDocument('MUTTS SRD')
    page.documentElement.lang = 'en'
    const styles = page.createElement('link')
    styles.rel = 'stylesheet'
    styles.href = assetUrl('reader.css')
    const script = page.createElement('script')
    script.type = 'module'
    script.src = assetUrl('reader.js')
    const root = page.createElement('div')
    root.id = 'root'
    page.head.append(styles)
    page.body.append(root, script)
    this._readerUrl = URL.createObjectURL(new Blob(['<!doctype html>', page.documentElement.outerHTML], { type: 'text/html' }))
    const frame = document.createElement('iframe')
    frame.title = 'MUTTS SRD'
    frame.src = this._readerUrl + '#/srd'
    return frame
  }

  _replaceHTML(frame, content) {
    if (frame) content.replaceChildren(frame)
  }

  _onClose(options) {
    super._onClose(options)
    if (this._readerUrl) URL.revokeObjectURL(this._readerUrl)
    this._readerUrl = undefined
  }
}

export function registerSrd() {
  const app = new MuttsSrd()
  globalThis.Hooks.on('renderJournalDirectory', (_directory, element) => {
    const header = element.querySelector('.directory-header')
    if (!header || header.querySelector('[data-mutts-srd]')) return
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.muttsSrd = ''
    button.textContent = 'Open MUTTS SRD'
    button.addEventListener('click', async () => {
      if (!app.rendered) {
        await app.render({ force: true, position: {
          width: Math.min(1000, globalThis.innerWidth), height: Math.min(740, globalThis.innerHeight),
        } })
      } else {
        if (app.minimized) await app.maximize()
        app.bringToFront()
      }
    })
    const row = document.createElement('div')
    row.className = 'action-buttons flexrow'
    row.append(button)
    header.append(row)
  })
}

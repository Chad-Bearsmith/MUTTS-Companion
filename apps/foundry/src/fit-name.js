// Resize only the displayed name. Its heading keeps the theme's preferred size.
export function registerFitName() {
  const observer = new globalThis.ResizeObserver(entries => {
    for (const { target, contentRect } of entries) target.fit(contentRect.width)
  })

  class FitName extends globalThis.HTMLElement {
    connectedCallback() {
      observer.observe(this)
    }

    disconnectedCallback() {
      observer.unobserve(this)
      this.availableWidth = undefined
    }

    fit(width) {
      if (!width || !this.isConnected) return
      const style = globalThis.getComputedStyle(this.parentElement)
      const preferred = parseFloat(style.fontSize)
      if (width === this.availableWidth && preferred === this.preferredSize) return
      this.availableWidth = width
      this.preferredSize = preferred
      this.style.fontSize = ''
      // Measure one unbroken line before letting the final size wrap naturally.
      this.style.whiteSpace = 'nowrap'
      const range = this.ownerDocument.createRange()
      range.selectNodeContents(this)
      const naturalWidth = range.getBoundingClientRect().width
      this.style.whiteSpace = ''
      if (naturalWidth > width) {
        const minimum = parseFloat(style.getPropertyValue('--name-min-size'))
        this.style.fontSize = Math.max(minimum, Math.floor(preferred * width / naturalWidth)) + 'px'
      }
    }
  }

  globalThis.customElements.define('mutts-fit-name', FitName)
}

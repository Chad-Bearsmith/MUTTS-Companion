// Resize only the displayed name. Its heading keeps the theme's preferred size.
export function registerFitName() {
  const observer = new globalThis.ResizeObserver(entries => {
    for (const { target, contentRect } of entries) target.fit(contentRect.width)
  })

  class FitName extends globalThis.HTMLElement {
    connectedCallback() {
      observer.observe(this)
      this.onfocus = () => {
        if (this.dataset.tooltipText) globalThis.game.tooltip.activate(this)
      }
      this.onblur = () => {
        if (globalThis.game.tooltip.element === this) globalThis.game.tooltip.deactivate()
      }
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
      const range = this.ownerDocument.createRange()
      range.selectNodeContents(this)
      const naturalWidth = range.getBoundingClientRect().width
      if (naturalWidth > width) {
        const minimum = parseFloat(style.getPropertyValue('--name-min-size'))
        this.style.fontSize = Math.max(minimum, Math.floor(preferred * width / naturalWidth)) + 'px'
      }
      if (range.getBoundingClientRect().width > width) {
        this.dataset.tooltipText = this.textContent
        this.tabIndex = 0
      } else {
        delete this.dataset.tooltipText
        this.removeAttribute('tabindex')
      }
    }
  }

  globalThis.customElements.define('mutts-fit-name', FitName)
}

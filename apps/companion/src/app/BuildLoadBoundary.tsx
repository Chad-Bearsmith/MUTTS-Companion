import { Component } from 'react'
import type { ReactNode } from 'react'

export class BuildLoadBoundary extends Component<{
  children: ReactNode
  updateBlockReason: () => string | null
}, { failed: boolean; reason: string }> {
  state = { failed: false, reason: '' }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return <section className="panel">
      <h2>Build could not open</h2>
      <p>Reload this tab to reopen the editor. If the editor is unavailable offline, reconnect and try again.</p>
      <button type="button" className="primary-button" onClick={() => {
        const reason = this.props.updateBlockReason()
        if (reason) this.setState({ reason })
        else window.location.reload()
      }}>Reload editor</button>
      {this.state.reason && <p role="status">{this.state.reason}</p>}
    </section>
  }
}

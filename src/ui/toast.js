// A single line of status text under the art. Errors stay until the next
// action or until dismissed; plain notices fade after a few seconds.
export class Toast {
  constructor(element) {
    this.element = element
    this.timeout = null
  }

  show(message, { error = false, duration = 3200 } = {}) {
    clearTimeout(this.timeout)
    this.element.textContent = message
    this.element.dataset.kind = error ? 'error' : 'notice'
    this.element.classList.add('visible')
    this.timeout = setTimeout(() => this.hide(), error ? 9000 : duration)
  }

  hide() {
    clearTimeout(this.timeout)
    this.element.classList.remove('visible')
  }
}

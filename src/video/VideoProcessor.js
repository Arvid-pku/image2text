// Plays a video file or a camera stream in a hidden <video> element and
// reports each new frame. Conversion happens in the frame callback on a small
// sample canvas, so the main thread does only a few milliseconds per frame.

export class MediaError extends Error {}

export class VideoProcessor {
  constructor() {
    this.video = document.createElement('video')
    this.video.playsInline = true
    this.video.muted = false
    this.video.preload = 'auto'
    this.video.setAttribute('aria-hidden', 'true')
    this.video.className = 'source-video'
    document.body.appendChild(this.video)
    this.url = null
    this.stream = null
    this.live = false
    this.onFrame = null
    this.onTimeUpdate = null
    this.onEnded = null
    this._loop = this._loop.bind(this)
    this._frameHandle = null
    this.video.addEventListener('ended', () => this.onEnded && this.onEnded())
    this.video.addEventListener('timeupdate', () => {
      if (this.onTimeUpdate) this.onTimeUpdate(this.video.currentTime, this.duration)
    })
  }

  get width() { return this.video.videoWidth }
  get height() { return this.video.videoHeight }
  get duration() { return this.live ? Infinity : this.video.duration || 0 }
  get currentTime() { return this.video.currentTime }
  get playing() { return !this.video.paused && !this.video.ended }

  _wait(events, timeoutMs, failMessage) {
    return new Promise((resolve, reject) => {
      const v = this.video
      const done = (fn, arg) => {
        clearTimeout(timer)
        events.forEach(e => v.removeEventListener(e, ok))
        v.removeEventListener('error', bad)
        fn(arg)
      }
      const ok = () => done(resolve)
      const bad = () => done(reject, new MediaError(failMessage))
      const timer = setTimeout(() => done(reject, new MediaError(failMessage)), timeoutMs)
      events.forEach(e => v.addEventListener(e, ok, { once: true }))
      v.addEventListener('error', bad, { once: true })
    })
  }

  async loadFile(file) {
    this.stop()
    this.live = false
    this.url = URL.createObjectURL(file)
    this.video.muted = false
    this.video.loop = false
    this.video.src = this.url
    const name = file.name || 'This file'
    await this._wait(['loadedmetadata'], 15000, `"${name}" could not be read as a video. The file may be damaged or use a codec this browser cannot play.`)
    if (!this.width || !this.height) {
      throw new MediaError(`"${name}" has no picture that this browser can decode (it may be audio only or use an unsupported codec).`)
    }
    // Make sure a first frame is actually decodable.
    if (this.video.readyState < 2) {
      await this._wait(['loadeddata'], 10000, `"${name}" contains no decodable video frames.`)
    }
    this.video.currentTime = 0
    return { width: this.width, height: this.height, duration: this.duration }
  }

  async loadCamera() {
    this.stop()
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: false
    })
    this.live = true
    this.video.muted = true
    this.video.srcObject = this.stream
    await this.video.play()
    if (!this.width) await this._wait(['loadeddata'], 8000, 'The camera did not deliver a picture.')
    this._startLoop()
    return { width: this.width, height: this.height, duration: Infinity }
  }

  async play() {
    if (this.video.ended) this.video.currentTime = 0
    try {
      await this.video.play()
    } catch {
      // Autoplay with sound can be refused; retry muted.
      this.video.muted = true
      await this.video.play()
    }
    this._startLoop()
  }

  pause() {
    this.video.pause()
  }

  seek(t) {
    if (this.live) return
    this.video.currentTime = Math.max(0, Math.min(this.duration || 0, t))
    // Show the new frame even while paused.
    this.video.addEventListener('seeked', () => this.onFrame && this.onFrame(this.video), { once: true })
  }

  _startLoop() {
    if (this._frameHandle !== null) return
    this._schedule()
  }

  _schedule() {
    const v = this.video
    this._frameHandle = v.requestVideoFrameCallback
      ? v.requestVideoFrameCallback(this._loop)
      : requestAnimationFrame(this._loop)
  }

  _loop() {
    this._frameHandle = null
    if (this.onFrame && this.width) this.onFrame(this.video)
    if (this.live || this.playing) this._schedule()
  }

  // Audio track of a playing file, for recording; null if unavailable.
  audioTracks() {
    try {
      const s = this.video.captureStream ? this.video.captureStream() : this.video.mozCaptureStream?.()
      return s ? s.getAudioTracks() : []
    } catch {
      return []
    }
  }

  stop() {
    this.video.pause()
    if (this.stream) {
      this.stream.getTracks().forEach(t => t.stop())
      this.stream = null
    }
    this.video.srcObject = null
    if (this.url) {
      URL.revokeObjectURL(this.url)
      this.url = null
    }
    this.video.removeAttribute('src')
    this.video.load()
    this.live = false
  }
}

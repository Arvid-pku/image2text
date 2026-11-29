import GIF from 'gif.js'

// Records the visible art as an animated GIF. Frames are copied from the
// live canvas at a fixed rate and scaled so the long side is at most maxSide;
// encoding runs in gif.js web workers.

export function recordGif(sourceCanvas, { durationMs, fps = 12, maxSide = 720, onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    const s = Math.min(1, maxSide / Math.max(sourceCanvas.width, sourceCanvas.height))
    const w = Math.max(1, Math.round(sourceCanvas.width * s))
    const h = Math.max(1, Math.round(sourceCanvas.height * s))
    const frame = document.createElement('canvas')
    frame.width = w
    frame.height = h
    const fctx = frame.getContext('2d', { willReadFrequently: true })
    fctx.imageSmoothingQuality = 'high'

    const gif = new GIF({
      workers: 2,
      quality: 10,
      width: w,
      height: h,
      workerScript: new URL('gif.worker.js', document.baseURI).href
    })
    const delay = Math.round(1000 / fps)
    const total = Math.max(1, Math.round(durationMs / delay))
    let captured = 0

    gif.on('progress', p => onProgress && onProgress(0.5 + p * 0.5, 'encoding'))
    gif.on('finished', blob => resolve(blob))
    gif.on('abort', () => reject(new Error('aborted')))

    const grab = () => {
      if (signal && signal.aborted) {
        reject(new Error('aborted'))
        return
      }
      fctx.drawImage(sourceCanvas, 0, 0, w, h)
      gif.addFrame(fctx, { copy: true, delay })
      captured++
      if (onProgress) onProgress((captured / total) * 0.5, 'recording')
      if (captured >= total) {
        try {
          gif.render()
        } catch (err) {
          reject(err)
        }
      } else {
        setTimeout(grab, delay)
      }
    }
    grab()
  })
}

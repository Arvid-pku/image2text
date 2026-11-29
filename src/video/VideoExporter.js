// Records the canvas with MediaRecorder. Prefers MP4 (H.264) where the
// browser can write it directly, otherwise WebM. Returns null from pickFormat
// when the browser cannot record video at all.

// With an audio track, name the audio codec so that MP4 gets AAC (which
// every player supports) rather than the recorder's default.
const AUDIO_FORMATS = [
  { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
  { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
  { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' }
]

const FORMATS = [
  { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
  { mime: 'video/mp4', ext: 'mp4' },
  { mime: 'video/webm;codecs=vp9', ext: 'webm' },
  { mime: 'video/webm;codecs=vp8', ext: 'webm' },
  { mime: 'video/webm', ext: 'webm' }
]

export function pickFormat(withAudio = false) {
  if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return null
  const list = withAudio ? [...AUDIO_FORMATS, ...FORMATS] : FORMATS
  return list.find(f => MediaRecorder.isTypeSupported(f.mime)) || null
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{durationMs:number, audioTracks?:MediaStreamTrack[], onProgress?:Function, signal?:AbortSignal, stopWhen?:() => boolean}} opts
 */
export function recordVideo(canvas, { durationMs, audioTracks = [], onProgress, signal, stopWhen } = {}) {
  const format = pickFormat(audioTracks.length > 0)
  if (!format) {
    return Promise.reject(new Error('This browser cannot record video from a canvas. Save a GIF instead.'))
  }
  return new Promise((resolve, reject) => {
    const stream = canvas.captureStream(30)
    audioTracks.forEach(t => stream.addTrack(t))
    let recorder
    try {
      recorder = new MediaRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: 6e6 })
    } catch (err) {
      reject(new Error('This browser refused to start a video recording. Save a GIF instead.'))
      return
    }
    const chunks = []
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
    recorder.onerror = e => reject(e.error || new Error('Recording failed.'))
    recorder.onstop = () => {
      clearInterval(timer)
      stream.getVideoTracks().forEach(t => t.stop())
      const blob = new Blob(chunks, { type: format.mime.split(';')[0] })
      if (!blob.size) reject(new Error('The recording is empty.'))
      else resolve({ blob, ext: format.ext })
    }
    const start = performance.now()
    const timer = setInterval(() => {
      const elapsed = performance.now() - start
      if (onProgress) onProgress(Math.min(1, elapsed / durationMs), 'recording')
      const aborted = signal && signal.aborted
      if (elapsed >= durationMs || aborted || (stopWhen && stopWhen())) {
        if (recorder.state !== 'inactive') recorder.stop()
      }
    }, 100)
    recorder.start(250)
  })
}

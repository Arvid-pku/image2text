import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-sans/latin-400.css'
import '@fontsource/ibm-plex-sans/latin-500.css'
import './style.css'

import { initGlyphs, getRamp, getCellAspect, FONT_FAMILY } from './converter/glyphs.js'
import { decodeImage, convert, gridSize, ConvertError } from './converter/index.js'
import { Renderer } from './renderer/index.js'
import { BreathingEffect } from './effects/breathing.js'
import { RippleEffect } from './effects/ripple.js'
import { MagneticEffect } from './effects/magnetic.js'
import { WindEffect } from './effects/wind.js'
import { GlitchEffect } from './effects/glitch.js'
import { SmearEffect } from './effects/smear.js'
import { DriftEffect } from './effects/drift.js'
import { Gallery } from './gallery/index.js'
import { SoundManager } from './sound/index.js'
import { VideoProcessor, MediaError } from './video/VideoProcessor.js'
import { recordGif } from './video/GifExporter.js'
import { recordVideo, pickFormat } from './video/VideoExporter.js'
import { Toast } from './ui/toast.js'

const $ = id => document.getElementById(id)
const canvas = $('canvas')
const stage = $('stage')
const caption = $('caption')

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

const renderer = new Renderer(canvas)
const toast = new Toast($('toast'))
const gallery = new Gallery()
const sound = new SoundManager()
const effects = {
  breathing: new BreathingEffect(),
  ripple: new RippleEffect(),
  magnetic: new MagneticEffect(),
  wind: new WindEffect(),
  glitch: new GlitchEffect(),
  smear: new SmearEffect(),
  drift: new DriftEffect()
}

const state = {
  media: 'image', // 'image' | 'video' | 'camera'
  effect: 'ripple',
  density: 10000,
  video: null, // VideoProcessor while a video or the camera is shown
  videoLevels: null,
  sampler: null,
  recording: false,
  abort: null,
  busyToken: 0
}

const pointer = { x: 0, y: 0, inside: false, down: false, speed: 0, dx: 0, dy: 0, downX: 0, downY: 0, downAt: 0, moved: 0 }

// ---------------------------------------------------------------- layout

function layoutCanvas() {
  const cs = getComputedStyle(stage)
  const w = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
  const h = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
  renderer.layout(Math.max(40, w), Math.max(40, h))
}

// Refit whenever the stage changes size: window resize, or the panel below
// growing when the video bar or gallery controls appear.
let resizeQueued = false
new ResizeObserver(() => {
  if (resizeQueued) return
  resizeQueued = true
  requestAnimationFrame(() => {
    resizeQueued = false
    layoutCanvas()
  })
}).observe(stage)

// ---------------------------------------------------------------- status

function dismissCaption() {
  if (caption.classList.contains('faded')) return
  caption.classList.add('faded')
  // Give the space back to the art once the fade has finished.
  setTimeout(() => caption.classList.add('gone'), reducedMotion.matches ? 0 : 1300)
}

let busyTimer = null
function setBusy(text, { cancel = null, immediate = false } = {}) {
  const token = ++state.busyToken
  clearTimeout(busyTimer)
  const show = () => {
    if (token !== state.busyToken) return
    $('busy-text').textContent = text
    $('busy-cancel').hidden = !cancel
    $('busy-cancel').onclick = cancel
    $('busy').hidden = false
  }
  // Short operations finish before the indicator would flash.
  if (immediate) show()
  else busyTimer = setTimeout(show, 150)
  return token
}

function updateBusy(token, text) {
  if (token === state.busyToken) $('busy-text').textContent = text
}

function clearBusy(token) {
  if (token !== undefined && token !== state.busyToken) return
  state.busyToken++
  clearTimeout(busyTimer)
  $('busy').hidden = true
}

function showError(err) {
  const message = err instanceof ConvertError || err instanceof MediaError
    ? err.message
    : (err && err.message) || 'Something went wrong.'
  toast.show(message, { error: true })
}

// ---------------------------------------------------------------- images

// Character count at which the picture, fitted to the stage, gets cells of a
// target height: about 8 CSS px for letters (small enough for detail, large
// enough to read as letters), 6 px for blocks, which need not be legible.
function suggestDensity(srcW, srcH) {
  const aspect = getCellAspect()
  const cs = getComputedStyle(stage)
  const w = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
  const h = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
  const cellH = currentCharset() === 'blocks' ? 6 : 8
  let rows = h / cellH
  let cols = rows * (srcW / srcH) / aspect
  if (cols * cellH * aspect > w) {
    cols = w / (cellH * aspect)
    rows = cols * (srcH / srcW) * aspect
  }
  return Math.max(1500, Math.min(16000, Math.round((rows * cols) / 500) * 500))
}

function currentCharset() {
  return document.querySelector('input[name="charset"]:checked').value
}

function setDensity(value) {
  state.density = value
  $('detail').value = value
  $('detail-value').textContent = value.toLocaleString('en-US')
}

function regridImage(direction = null) {
  const item = gallery.current
  if (!item) return
  const { width, height } = item.source
  const { cols, rows } = gridSize(width, height, state.density)
  const grid = convert(item.source, width, height, cols, rows)
  const resized = renderer.setGrid(grid)
  if (resized || direction) layoutCanvas()
  if (direction) renderer.startReveal(direction, reducedMotion.matches)
  canvas.setAttribute('aria-label', `${item.name} drawn in text characters`)
  updateGalleryNav()
}

function updateGalleryNav() {
  const nav = $('gallery-nav')
  nav.hidden = state.media !== 'image' || gallery.count < 2
  $('gallery-count').textContent = `${gallery.index + 1} of ${gallery.count}`
}

function stepGallery(delta) {
  if (state.media !== 'image' || !gallery.step(delta)) return
  regridImage(delta > 0 ? 'next' : 'prev')
}

async function openImages(files) {
  leaveVideo()
  const token = setBusy(files.length > 1 ? `Converting ${files.length} images` : 'Converting')
  let opened = 0
  for (const file of files) {
    try {
      const source = await decodeImage(file)
      gallery.add(source, file.name || 'Pasted image')
      opened++
    } catch (err) {
      showError(err)
    }
  }
  clearBusy(token)
  if (opened) {
    regridImage('next')
    dismissCaption()
  }
}

// ---------------------------------------------------------------- video

function formatTime(t) {
  if (!isFinite(t)) return 'live'
  const m = Math.floor(t / 60)
  const s = Math.floor(t % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

function onVideoFrame(video) {
  const { cols, rows } = gridSize(video.videoWidth, video.videoHeight, state.density)
  const grid = convert(video, video.videoWidth, video.videoHeight, cols, rows, {
    mirror: state.media === 'camera',
    levels: state.videoLevels,
    sampler: state.sampler
  })
  state.sampler = grid.sampler
  // The first frame sets the black and white points; later frames move them
  // slowly so that auto-levels does not flicker.
  if (!state.videoLevels) state.videoLevels = { lo: grid.lo, hi: grid.hi }
  if (renderer.setGrid(grid)) layoutCanvas()
}

function showVideoBar(live) {
  $('video-bar').hidden = false
  $('seek').hidden = live
  $('time').textContent = live ? 'Camera' : '0:00 / 0:00'
  $('play').hidden = live
  $('stop-media').textContent = live ? 'Stop camera' : 'Close video'
  updateGalleryNav()
}

function setPlayLabel() {
  $('play').textContent = state.video && state.video.playing ? 'Pause' : 'Play'
}

function attachVideo() {
  const vp = state.video || (state.video = new VideoProcessor())
  vp.onFrame = onVideoFrame
  vp.onTimeUpdate = (t, d) => {
    $('time').textContent = `${formatTime(t)} / ${formatTime(d)}`
    if (d) $('seek').value = Math.round((t / d) * 1000)
  }
  vp.onEnded = setPlayLabel
  vp.video.onplay = vp.video.onpause = setPlayLabel
  return vp
}

async function openVideo(file) {
  const vp = attachVideo()
  const token = setBusy('Loading video', { immediate: true })
  try {
    await vp.loadFile(file)
    state.media = 'video'
    state.videoLevels = null
    // Wait for the first frame at t = 0, then draw it.
    await new Promise(resolve => {
      vp.video.addEventListener('seeked', resolve, { once: true })
      setTimeout(resolve, 1500)
    })
    onVideoFrame(vp.video)
    showVideoBar(false)
    canvas.setAttribute('aria-label', `${file.name} drawn in text characters`)
    dismissCaption()
    clearBusy(token)
    await vp.play()
    setPlayLabel()
  } catch (err) {
    clearBusy(token)
    leaveVideo()
    showError(err instanceof MediaError ? err : new MediaError(`"${file.name}" could not be played as a video.`))
  }
}

async function openCamera() {
  const vp = attachVideo()
  const token = setBusy('Waiting for the camera', { immediate: true })
  try {
    await vp.loadCamera()
    state.media = 'camera'
    state.videoLevels = null
    showVideoBar(true)
    canvas.setAttribute('aria-label', 'Camera picture drawn in text characters')
    dismissCaption()
  } catch (err) {
    leaveVideo()
    const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')
    showError(new MediaError(denied
      ? 'Camera access was blocked. Allow the camera for this page in the browser settings to use it.'
      : 'No camera could be started on this device.'))
  } finally {
    clearBusy(token)
  }
}

function leaveVideo() {
  if (state.media === 'image') return
  if (state.video) state.video.stop()
  state.media = 'image'
  $('video-bar').hidden = true
  if (gallery.current) regridImage('next')
  updateGalleryNav()
}

// ---------------------------------------------------------------- files

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|bmp|svg|ico|heic|heif)$/i
const VIDEO_EXT = /\.(mp4|m4v|webm|mov|ogv|ogg|mkv)$/i

function kindOf(file) {
  if (file.type.startsWith('image/') || (!file.type && IMAGE_EXT.test(file.name))) return 'image'
  if (file.type.startsWith('video/') || (!file.type && VIDEO_EXT.test(file.name))) return 'video'
  return null
}

function openFiles(fileList) {
  const files = [...fileList]
  if (!files.length) return
  const images = files.filter(f => kindOf(f) === 'image')
  const video = files.find(f => kindOf(f) === 'video')
  const rejected = files.filter(f => !kindOf(f))
  if (rejected.length) {
    const name = rejected[0].name || 'This file'
    toast.show(`${name} is not an image or a video. Open a JPEG, PNG, WebP or GIF image, or an MP4 or WebM video.`, { error: true })
  }
  if (video) openVideo(video)
  else if (images.length) openImages(images)
}

$('open-image').addEventListener('click', () => $('image-input').click())
$('open-video').addEventListener('click', () => $('video-input').click())
$('image-input').addEventListener('change', e => { openFiles(e.target.files); e.target.value = '' })
$('video-input').addEventListener('change', e => { openFiles(e.target.files); e.target.value = '' })

if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
  $('camera').hidden = false
  $('camera').addEventListener('click', openCamera)
}

// Drag and drop anywhere on the page.
let dragDepth = 0
const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files')
window.addEventListener('dragenter', e => {
  if (!hasFiles(e)) return
  e.preventDefault()
  dragDepth++
  $('drop-veil').hidden = false
})
window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault() })
window.addEventListener('dragleave', e => {
  if (!hasFiles(e)) return
  dragDepth = Math.max(0, dragDepth - 1)
  if (!dragDepth) $('drop-veil').hidden = true
})
window.addEventListener('drop', e => {
  if (!hasFiles(e)) return
  e.preventDefault()
  dragDepth = 0
  $('drop-veil').hidden = true
  openFiles(e.dataTransfer.files)
})

// Paste an image (or a copied file) anywhere on the page.
window.addEventListener('paste', e => {
  const files = [...(e.clipboardData?.files || [])]
  if (!files.length) return
  e.preventDefault()
  openFiles(files)
})

// ---------------------------------------------------------------- controls

function applyEffect(name) {
  state.effect = name
  const chaos = name === 'chaos'
  effects.ripple.active = name === 'ripple' || chaos
  effects.magnetic.active = name === 'magnetic'
  effects.wind.active = name === 'wind'
  effects.glitch.active = name === 'glitch' || chaos
  effects.smear.active = name === 'smear' || chaos
  effects.ripple.intensity = chaos ? 0.6 : 1
  effects.glitch.intensity = chaos ? 0.7 : 1
  effects.smear.intensity = chaos ? 0.6 : 1
  const breathe = name !== 'still' && !reducedMotion.matches
  if (effects.breathing.active && !breathe) effects.breathing.stop(renderer)
  effects.breathing.active = breathe
  if (name === 'still') {
    // Let characters settle back into place.
    if (renderer.n) { renderer.tx.fill(0); renderer.ty.fill(0); renderer.over.fill(-1) }
    renderer.dirty = true
  }
  // Touch gestures belong to the art only when an effect uses them.
  canvas.style.touchAction = name === 'still' ? 'auto' : 'none'
}

document.querySelectorAll('input[name="effect"]').forEach(input => {
  input.addEventListener('change', () => { applyEffect(input.value); dismissCaption() })
})

document.querySelectorAll('input[name="charset"]').forEach(input => {
  input.addEventListener('change', () => {
    renderer.setRamp(getRamp(input.value))
    // Until the visitor sets Detail, follow the default for this character set.
    const item = gallery.current
    if (!state.detailTouched && state.media === 'image' && item) {
      setDensity(suggestDensity(item.source.width, item.source.height))
      regridImage()
    }
  })
})

function setToggle(button, on) {
  button.setAttribute('aria-pressed', String(on))
}

$('color').addEventListener('click', () => {
  renderer.colorMode = !renderer.colorMode
  renderer.dirty = true
  setToggle($('color'), renderer.colorMode)
})

$('drift').addEventListener('click', () => {
  effects.drift.active = !effects.drift.active
  effects.drift.recordActivity()
  setToggle($('drift'), effects.drift.active)
})

$('sound').addEventListener('click', () => {
  if (sound.enabled) sound.disable()
  else sound.enable()
  setToggle($('sound'), sound.enabled)
})

let detailTimer = null
$('detail').addEventListener('input', e => {
  state.detailTouched = true
  setDensity(+e.target.value)
  clearTimeout(detailTimer)
  detailTimer = setTimeout(() => {
    if (state.media === 'image') regridImage()
    else if (state.video && !state.video.playing) onVideoFrame(state.video.video)
  }, 80)
})

$('prev').addEventListener('click', () => stepGallery(-1))
$('next').addEventListener('click', () => stepGallery(1))

$('play').addEventListener('click', async () => {
  const vp = state.video
  if (!vp) return
  if (vp.playing) vp.pause()
  else await vp.play()
  setPlayLabel()
})
$('seek').addEventListener('input', e => {
  const vp = state.video
  if (vp && vp.duration) vp.seek((e.target.value / 1000) * vp.duration)
})
$('stop-media').addEventListener('click', leaveVideo)

window.addEventListener('keydown', e => {
  const t = e.target
  if (t instanceof HTMLInputElement || t instanceof HTMLButtonElement || t instanceof HTMLSelectElement) return
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (state.media === 'video' && state.video) {
    if (e.code === 'Space') { e.preventDefault(); $('play').click() }
    if (e.key === 'ArrowLeft') { e.preventDefault(); state.video.seek(state.video.currentTime - 5) }
    if (e.key === 'ArrowRight') { e.preventDefault(); state.video.seek(state.video.currentTime + 5) }
  } else if (state.media === 'image') {
    if (e.key === 'ArrowLeft') stepGallery(-1)
    if (e.key === 'ArrowRight') stepGallery(1)
  }
})

// ---------------------------------------------------------------- pointer

function localPoint(e) {
  const rect = canvas.getBoundingClientRect()
  return { x: e.clientX - rect.left, y: e.clientY - rect.top }
}

canvas.addEventListener('pointermove', e => {
  const { x, y } = localPoint(e)
  const dx = pointer.inside ? x - pointer.x : 0
  const dy = pointer.inside ? y - pointer.y : 0
  pointer.x = x
  pointer.y = y
  pointer.inside = true
  pointer.dx += dx
  pointer.dy += dy
  const d = Math.hypot(dx, dy)
  pointer.speed = Math.max(pointer.speed * 0.6, d)
  if (pointer.down) pointer.moved += d
  effects.wind.push(dx, dy)
  effects.drift.recordActivity()
  dismissCaption()
  if (sound.enabled) {
    if (effects.ripple.active && d > 5) sound.playRipple(d)
    if (effects.smear.active && pointer.down) sound.playSmear(dx, dy)
  }
})

canvas.addEventListener('pointerdown', e => {
  const { x, y } = localPoint(e)
  Object.assign(pointer, { x, y, inside: true, down: true, downAt: performance.now(), moved: 0, dx: 0, dy: 0 })
  if (state.effect !== 'still') canvas.setPointerCapture(e.pointerId)
  effects.drift.recordActivity()
})

function endPointer(e, click) {
  if (!pointer.down) return
  pointer.down = false
  if (click && pointer.moved < 8 && performance.now() - pointer.downAt < 500) {
    if (effects.glitch.trigger(pointer.x, pointer.y) && sound.enabled) sound.playGlitch()
  }
  if (e.pointerType !== 'mouse') pointer.inside = false
}

canvas.addEventListener('pointerup', e => endPointer(e, true))
canvas.addEventListener('pointercancel', e => endPointer(e, false))
canvas.addEventListener('pointerleave', () => {
  if (!pointer.down) pointer.inside = false
})

// ---------------------------------------------------------------- export

function download(blob, ext) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `vision2text-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${ext}`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

function sizeLabel(bytes) {
  return bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

// Prepare the source for a timed recording and return its length in ms.
async function startTimedCapture(defaultMs, maxMs) {
  if (state.media === 'video' && state.video) {
    const vp = state.video
    vp.pause()
    vp.seek(0)
    await new Promise(r => setTimeout(r, 150))
    await vp.play()
    setPlayLabel()
    return Math.min(maxMs, (vp.duration || defaultMs / 1000) * 1000)
  }
  return defaultMs
}

async function exportAs(format) {
  if (!renderer.n || state.recording) return
  if (format === 'png') {
    renderer.renderToCanvas(2).toBlob(blob => {
      download(blob, 'png')
      toast.show(`Saved PNG image (${sizeLabel(blob.size)})`)
    }, 'image/png')
  } else if (format === 'txt') {
    const blob = new Blob([renderer.toText()], { type: 'text/plain;charset=utf-8' })
    download(blob, 'txt')
    toast.show(`Saved text file (${sizeLabel(blob.size)})`)
  } else if (format === 'copy') {
    try {
      await navigator.clipboard.writeText(renderer.toText())
      toast.show('Copied as text')
    } catch {
      toast.show('The browser did not allow copying. Save a text file instead.', { error: true })
    }
  } else if (format === 'gif' || format === 'video') {
    if (format === 'video' && !pickFormat()) {
      toast.show('This browser cannot record video from the page. Save an animated GIF instead.', { error: true })
      return
    }
    const controller = new AbortController()
    state.recording = true
    const label = format === 'gif' ? 'GIF' : 'video'
    const token = setBusy(`Recording ${label}`, { cancel: () => controller.abort(), immediate: true })
    try {
      const ms = format === 'gif'
        ? await startTimedCapture(3000, 6000)
        : await startTimedCapture(4000, 60000)
      if (state.media === 'image' && state.effect !== 'still') toast.show('Move across the picture while it records.')
      const onProgress = (p, phase) => updateBusy(token, `${phase === 'encoding' ? 'Encoding' : 'Recording'} ${label} ${Math.round(p * 100)}%`)
      let blob, ext
      if (format === 'gif') {
        blob = await recordGif(canvas, { durationMs: ms, onProgress, signal: controller.signal })
        ext = 'gif'
      } else {
        const vp = state.media === 'video' ? state.video : null
        ;({ blob, ext } = await recordVideo(canvas, {
          durationMs: ms,
          audioTracks: vp ? vp.audioTracks() : [],
          onProgress,
          signal: controller.signal,
          stopWhen: vp ? () => vp.video.ended : null
        }))
      }
      download(blob, ext)
      toast.show(`Saved ${ext.toUpperCase()} (${sizeLabel(blob.size)})`)
    } catch (err) {
      if (controller.signal.aborted) toast.show('Recording cancelled.')
      else showError(err)
    } finally {
      state.recording = false
      clearBusy(token)
    }
  }
}

const saveButton = $('save')
const saveMenu = $('save-menu')

function setMenu(open) {
  saveMenu.hidden = !open
  saveButton.setAttribute('aria-expanded', String(open))
  if (open) saveMenu.querySelector('button').focus()
}

saveButton.addEventListener('click', () => setMenu(saveMenu.hidden))
saveMenu.addEventListener('click', e => {
  const item = e.target.closest('[data-format]')
  if (!item) return
  setMenu(false)
  saveButton.focus()
  exportAs(item.dataset.format)
})
saveMenu.addEventListener('keydown', e => {
  const items = [...saveMenu.querySelectorAll('button')]
  const i = items.indexOf(document.activeElement)
  if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus() }
  if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus() }
})
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !saveMenu.hidden) { setMenu(false); saveButton.focus() }
})
document.addEventListener('pointerdown', e => {
  if (!saveMenu.hidden && !e.target.closest('.save')) setMenu(false)
})

// ---------------------------------------------------------------- loop

const frameTimes = new Float32Array(240)
let frameIndex = 0
let lastTime = performance.now()

function frame(now) {
  const dt = Math.min(100, now - lastTime)
  lastTime = now
  const t0 = performance.now()

  if (renderer.n) {
    const pushes = effects.ripple.active || effects.magnetic.active || effects.wind.active ||
      effects.glitch.bursts.length || effects.drift.active
    if (pushes) {
      renderer.tx.fill(0)
      renderer.ty.fill(0)
      effects.ripple.update(renderer, dt, pointer)
      effects.magnetic.update(renderer, dt, pointer)
      effects.wind.update(renderer, dt)
      effects.glitch.update(renderer, dt, pointer, now)
      effects.drift.update(renderer, dt)
    }
    effects.smear.update(renderer, dt, pointer)
    effects.breathing.update(renderer, dt)
    if (effects.breathing.active) renderer.dirty = true
    renderer.update(dt)
    if (renderer.needsDraw || state.recording) renderer.draw(now)
  }

  pointer.dx = 0
  pointer.dy = 0
  pointer.speed *= Math.pow(0.85, dt / 16.67)

  frameTimes[frameIndex++ % frameTimes.length] = performance.now() - t0
  requestAnimationFrame(frame)
}

// ---------------------------------------------------------------- start

async function start() {
  // Glyph density is measured in the real font, so wait for it (briefly).
  try {
    await Promise.race([
      document.fonts.load(`400 24px ${FONT_FAMILY}`),
      new Promise(r => setTimeout(r, 2500))
    ])
  } catch { /* measure with the fallback font */ }
  initGlyphs()
  renderer.setRamp(getRamp(currentCharset()))


  if (reducedMotion.matches) {
    document.querySelector('input[name="effect"][value="still"]').checked = true
  }
  applyEffect(document.querySelector('input[name="effect"]:checked').value)

  try {
    const res = await fetch('example.jpg')
    if (!res.ok) throw new Error('missing')
    const blob = await res.blob()
    const source = await decodeImage(new File([blob], 'example.jpg', { type: blob.type || 'image/jpeg' }))
    gallery.add(source, 'Portrait')
    setDensity(suggestDensity(source.width, source.height))
    regridImage('next')
  } catch {
    toast.show('Open an image or a video to begin.')
  }
  requestAnimationFrame(frame)
}

start()

// Debug and test hook, only with ?debug in the URL.
if (new URLSearchParams(location.search).has('debug')) {
  window.__v2t = { renderer, state, effects, sound, gallery, frameTimes, pointer }
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {})
  })
}

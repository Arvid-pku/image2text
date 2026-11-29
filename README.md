# Vision2Text

A picture redrawn in characters. Vision2Text turns an image, a video or your
camera into animated ASCII art in the browser, lets you disturb it with the
pointer, and saves the result as PNG, text, an animated GIF or a video.
Everything runs locally in the page; nothing is uploaded.

Live: https://arvid-pku.github.io/image2text/

## Using it

- **Open** an image or a video with the buttons at the top, drag a file onto
  the page, or paste an image (Ctrl/Cmd+V). **Camera** shows your webcam live.
- **Effect** chooses how the art reacts to the pointer: Still, Ripple
  (characters part like water), Magnetic (pulled in; pressed, pushed away),
  Wind (follows your movement), Glitch (click to scramble), Smear (drag like wet
  paint) and Chaos (several at once). With reduced motion set in the system,
  the page starts in Still.
- **Characters** switches between block shades (the default, in colour) and
  letters; **Detail** sets the number of characters (1,500 to 16,000); **Colour**, **Drift** (characters wander
  when left alone) and **Sound** are on/off.
- Several images form a gallery: Previous / Next, or the arrow keys.
- For video: Space plays and pauses, the arrow keys jump 5 seconds.
- **Save**: PNG image (2x), text file, copy as text, animated GIF (3 s of an
  image, up to 6 s of a video) or video (MP4 where the browser can record it,
  otherwise WebM; 4 s of an image or the whole clip up to 60 s).

## How the conversion works

1. The image is decoded and reduced to at most 2048 px by repeated halving
   (area averaging, no nearest-neighbour sampling).
2. Each character cell is the mean of 2 x 4 sub-samples, averaged in linear
   light; its lightness is CIE L*.
3. The tone curve blends an auto-levels stretch (1st to 99th percentile) with a
   clipped histogram equalisation, so light mid-tones such as skin on a snowy
   background keep visible glyphs; an unsharp mask keeps edges such as eyes and
   outlines readable. Nearly flat pictures are left unstretched.
4. The glyph ramp is measured at start-up: every candidate glyph is rendered in
   IBM Plex Mono and its ink coverage counted, so the ramp is ordered by real
   density for the font in use. Block shades are drawn as rectangles snapped to
   device pixels, so they tile without gaps. Cells are as wide and tall as the
   font's character box, so the picture keeps its aspect ratio.
5. The grid depends only on the image and the Detail setting, not on the
   screen's pixel density; the canvas is drawn at devicePixelRatio for sharp
   text.

Videos and the camera are converted frame by frame on a small sample canvas,
so each frame costs a few milliseconds of main-thread time.

## Development

```bash
npm install
npm run dev      # development server
npm run build    # production build in dist/
npm run preview  # serve dist/
```

Pushing to `main` builds and deploys to GitHub Pages
(`.github/workflows/deploy.yml`). The service worker (`public/sw.js`) loads
pages network-first, so a new deploy is visible on the next load, and keeps
hashed build files for offline use.

Code: `src/converter` (decoding, glyph measurement, grid conversion),
`src/renderer` (canvas drawing), `src/effects` (one file per effect),
`src/video` (video and camera input, GIF and video recording), `src/sound`,
`src/gallery`, `src/ui`. Design notes are in `docs/plans`.

## Licence

MIT

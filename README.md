# Full-Page Screenshot → PDF (Chrome extension)

**One click: the whole page, not just the visible part, saved as a PDF. Manifest V3, zero libraries, about 300 lines.**

> Romanian instructions: [README.ro.md](README.ro.md)

## How it works

1. **Measure and freeze.** It injects a script that reads the page height and device pixel ratio, hides every `position: fixed` / `sticky` element (otherwise a sticky header would be stamped onto every slice) and disables page scrolling.
2. **Scroll and capture.** It scrolls one viewport at a time and calls `chrome.tabs.captureVisibleTab`, waiting 550 ms between shots to stay under Chrome's limit of about 2 captures per second. A live progress line ("capturing slice 3/7…") shows in the popup.
3. **Restore.** Hidden elements, overflow and the original scroll position are put back exactly as they were.
4. **Stitch.** All slices are drawn onto one `OffscreenCanvas` at full device resolution. The last, partial slice is cropped from the bottom of its capture so nothing is duplicated.
5. **Write the PDF by hand.** The tall canvas is cut into pages of 4,000 CSS px, each encoded as JPEG (q 0.9) and embedded as an image XObject with `/DCTDecode`. The PDF objects, content streams and xref table are written byte by byte, so the JPEGs go in untouched. Sizes are converted px → pt (÷ DPR, × 0.75).
6. **Download.** MV3 service workers have no `URL.createObjectURL`, so the PDF is handed to `chrome.downloads` as a base64 `data:` URL, then the downloads bar opens with the file highlighted, ready to drag into an email or chat.

Permissions: `activeTab`, `scripting`, `downloads`. Nothing leaves your machine.

## Install

1. Open `chrome://extensions` and turn on **Developer mode**
2. **Load unpacked** → select this folder
3. Pin it from the puzzle-piece menu so the icon stays in the toolbar

Then open any page, click the icon and press **Captează pagina în PDF** (the UI is in Romanian). `chrome://` pages and other extensions cannot be captured; that is a Chrome restriction.

## Files

```
manifest.json   MV3 manifest
background.js   capture, stitching, hand-written PDF builder, download
popup.html/js   button + live progress
```

## License

MIT

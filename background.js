// Captează întreaga pagină (scroll cu scroll) și scoate un PDF, fără librării externe.

const CAPTURE_DELAY_MS = 550; // sub limita Chrome de ~2 capturi/secundă
const MAX_PAGE_HEIGHT_CSS_PX = 4000; // înălțimea unei "felii" = o pagină PDF

// Popup-ul trimite mesajul { type: "capture" } când apeși butonul.
// Răspundem cu { ok: true, downloadId } sau { ok: false, error }.
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "capture") return;

  (async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error("Nu găsesc tab-ul activ.");
      if (!tab.url || tab.url.startsWith("chrome://") || tab.url.startsWith("chrome-extension://")) {
        throw new Error("Chrome nu permite capturi pe pagini chrome:// sau pe alte extensii.");
      }
      const downloadId = await captureFullPage(tab, message.log ? (msg) => {
        chrome.runtime.sendMessage({ type: "progress", text: msg }).catch(() => {});
      } : () => {});
      sendResponse({ ok: true, downloadId });
    } catch (err) {
      console.error("Captură eșuată:", err);
      sendResponse({ ok: false, error: String(err?.message || err) });
    }
  })();

  return true; // răspuns asincron
});

async function exec(tabId, func, args = []) {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  return result;
}

async function captureFullPage(tab, log = () => {}) {
  const tabId = tab.id;
  const windowId = tab.windowId;

  chrome.action.setBadgeText({ tabId, text: "..." });
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#2563eb" });

  log("Măsor pagina...");

  // 1. Măsoară pagina și ascunde elementele fixed/sticky (altfel apar
  //    duplicate — un header fixat ar ieși o dată pe fiecare "felie").
  const metrics = await exec(tabId, () => {
    const de = document.documentElement;
    const scrollHeight = Math.max(de.scrollHeight, document.body.scrollHeight);
    const hidden = [];
    document.querySelectorAll("*").forEach((el) => {
      const pos = getComputedStyle(el).position;
      if (pos === "fixed" || pos === "sticky") {
        hidden.push(el);
        el.dataset.__fpsVis = el.style.visibility || "";
        el.style.visibility = "hidden";
      }
    });
    window.__fpsHidden = hidden;
    window.__fpsOriginalScrollY = window.scrollY;
    window.__fpsOriginalOverflow = de.style.overflow;
    de.style.overflow = "hidden";
    return {
      scrollHeight,
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
      dpr: window.devicePixelRatio || 1,
    };
  });

  const { scrollHeight, viewportHeight, viewportWidth, dpr } = metrics;

  // 2. Derulează și fotografiază, bucată cu bucată.
  const shots = [];
  let y = 0;
  const totalShots = Math.ceil(scrollHeight / viewportHeight);
  let shotIndex = 0;
  while (y < scrollHeight) {
    shotIndex++;
    log(`Captur bucata ${shotIndex}/${totalShots}...`);
    await exec(tabId, (yy) => window.scrollTo(0, yy), [y]);
    await new Promise((r) => setTimeout(r, CAPTURE_DELAY_MS));
    const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: "png" });
    const sliceHeight = Math.min(viewportHeight, scrollHeight - y);
    shots.push({ dataUrl, y, height: sliceHeight });
    y += viewportHeight;
  }

  // 3. Restaurează pagina exact cum era.
  await exec(tabId, () => {
    (window.__fpsHidden || []).forEach((el) => {
      el.style.visibility = el.dataset.__fpsVis || "";
      delete el.dataset.__fpsVis;
    });
    document.documentElement.style.overflow = window.__fpsOriginalOverflow || "";
    window.scrollTo(0, window.__fpsOriginalScrollY || 0);
    delete window.__fpsHidden;
  });

  log("Lipesc capturile...");

  // 4. Lipește toate capturile într-un singur canvas, cât toată pagina.
  const fullWidthPx = Math.round(viewportWidth * dpr);
  const fullHeightPx = Math.round(scrollHeight * dpr);
  const canvas = new OffscreenCanvas(fullWidthPx, fullHeightPx);
  const ctx = canvas.getContext("2d");

  for (const shot of shots) {
    const bitmap = await loadBitmap(shot.dataUrl);
    const drawHeightPx = Math.round(shot.height * dpr);
    // Ultima felie poate fi parțială — luăm doar partea de jos a
    // capturii, care corespunde secțiunii reale rămase din pagină.
    const srcY = Math.max(0, bitmap.height - drawHeightPx);
    ctx.drawImage(
      bitmap,
      0, srcY, bitmap.width, drawHeightPx,
      0, Math.round(shot.y * dpr), fullWidthPx, drawHeightPx
    );
    bitmap.close();
  }

  log("Construiesc PDF-ul...");

  // 5. Taie canvas-ul mare în felii care încap pe o pagină PDF și construiește PDF-ul.
  const sliceHeightPx = Math.round(MAX_PAGE_HEIGHT_CSS_PX * dpr);
  const pages = [];
  for (let sy = 0; sy < fullHeightPx; sy += sliceHeightPx) {
    const h = Math.min(sliceHeightPx, fullHeightPx - sy);
    const pageCanvas = new OffscreenCanvas(fullWidthPx, h);
    pageCanvas.getContext("2d").drawImage(canvas, 0, sy, fullWidthPx, h, 0, 0, fullWidthPx, h);
    const blob = await pageCanvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
    const jpegBytes = new Uint8Array(await blob.arrayBuffer());
    // px -> pt: întâi la px CSS (împărțit la dpr), apoi 96dpi -> 72dpi (x0.75)
    pages.push({
      widthPt: (fullWidthPx / dpr) * 0.75,
      heightPt: (h / dpr) * 0.75,
      widthPx: fullWidthPx,
      heightPx: h,
      jpegBytes,
    });
  }

  log("Salvez PDF-ul...");

  const pdfBytes = buildPdf(pages);
  // Service worker-ul din MV3 nu are URL.createObjectURL (limitare Chrome
  // cunoscută) — folosim un data: URL cu base64 în loc de blob: URL.
  const url = `data:application/pdf;base64,${uint8ToBase64(pdfBytes)}`;

  const filename = `pagina-completa-${sanitizeFilename(tab.title || "screenshot")}-${timestamp()}.pdf`;

  const downloadId = await new Promise((resolve, reject) => {
    chrome.downloads.download({ url, filename, saveAs: false }, (id) => {
      if (chrome.runtime.lastError || id === undefined) {
        reject(new Error(chrome.runtime.lastError?.message || "Descărcarea nu a pornit."));
      } else {
        resolve(id);
      }
    });
  });

  // Deschide bara de descărcări din Chrome cu fișierul evidențiat —
  // exact locul de unde poți să-l tragi direct într-o altă aplicație.
  chrome.downloads.show(downloadId);

  chrome.action.setBadgeText({ tabId, text: "OK" });
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#16a34a" });
  setTimeout(() => chrome.action.setBadgeText({ tabId, text: "" }), 3000);

  return downloadId;
}

async function loadBitmap(dataUrl) {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return createImageBitmap(blob);
}

function uint8ToBase64(bytes) {
  // btoa vrea un "binary string" — construim în bucăți, ca să nu depășim
  // limita de argumente a String.fromCharCode.apply pe array-uri mari.
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function sanitizeFilename(name) {
  return name.replace(/[^a-z0-9-_]+/gi, "-").slice(0, 60);
}

function timestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

// ---------- Construcție manuală de PDF (fără librării externe) ----------
// Un obiect Catalog, un obiect Pages, apoi câte 3 obiecte per pagină
// (Page / Image XObject cu JPEG brut prin /DCTDecode / Content stream).

function buildPdf(pages) {
  const chunks = [];
  const offsets = [];
  let offset = 0;

  function push(bytes) {
    chunks.push(bytes);
    offset += bytes.length;
  }
  function text(str) {
    return new TextEncoder().encode(str);
  }

  push(text("%PDF-1.4\n"));

  const N = pages.length;
  const kids = [];
  for (let i = 0; i < N; i++) kids.push(`${3 + i * 3} 0 R`);

  offsets[0] = offset; // obj 1: Catalog
  push(text(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`));

  offsets[1] = offset; // obj 2: Pages
  push(text(`2 0 obj\n<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${N} >>\nendobj\n`));

  for (let i = 0; i < N; i++) {
    const p = pages[i];
    const pageNum = 3 + i * 3;
    const imgNum = 4 + i * 3;
    const contentNum = 5 + i * 3;

    const contentStr = `q\n${p.widthPt.toFixed(2)} 0 0 ${p.heightPt.toFixed(2)} 0 0 cm\n/Im0 Do\nQ`;
    const contentBytes = text(contentStr);

    offsets[pageNum - 1] = offset;
    push(text(
      `${pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.widthPt.toFixed(2)} ${p.heightPt.toFixed(2)}] ` +
      `/Resources << /XObject << /Im0 ${imgNum} 0 R >> >> /Contents ${contentNum} 0 R >>\nendobj\n`
    ));

    offsets[imgNum - 1] = offset;
    push(text(
      `${imgNum} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.widthPx} /Height ${p.heightPx} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`
    ));
    push(p.jpegBytes);
    push(text("\nendstream\nendobj\n"));

    offsets[contentNum - 1] = offset;
    push(text(`${contentNum} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`));
    push(contentBytes);
    push(text("\nendstream\nendobj\n"));
  }

  const xrefOffset = offset;
  const totalObjects = 2 + N * 3;
  let xref = `xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`;
  for (let i = 0; i < totalObjects; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  push(text(xref));
  push(text(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`));

  return concat(chunks);
}

function concat(chunks) {
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

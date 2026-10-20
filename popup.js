const btn = document.getElementById("go");
const statusEl = document.getElementById("status");

function setStatus(text, kind) {
  statusEl.textContent = text;
  statusEl.className = kind || "";
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "progress") setStatus(message.text);
});

btn.addEventListener("click", () => {
  btn.disabled = true;
  setStatus("Pornesc captura...");

  chrome.runtime.sendMessage({ type: "capture", log: true }, (response) => {
    btn.disabled = false;

    if (chrome.runtime.lastError) {
      setStatus("Eroare: " + chrome.runtime.lastError.message, "error");
      return;
    }
    if (!response?.ok) {
      setStatus("Eroare: " + (response?.error || "necunoscută"), "error");
      return;
    }
    setStatus("Gata! PDF-ul e în bara de descărcări.", "ok");
  });
});

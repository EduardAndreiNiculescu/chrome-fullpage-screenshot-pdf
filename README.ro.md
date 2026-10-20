# Screenshot Pagină Completă → PDF

Extensie Chrome (Manifest V3) fără librării externe. Un click pe iconiță
face un screenshot al **întregii pagini** (nu doar ce se vede în fereastră)
și salvează direct un fișier PDF în Descărcări.

## Instalare (mod dezvoltator)

1. Deschide `chrome://extensions`
2. Activează **Developer mode** (colț dreapta sus)
3. **Load unpacked** → selectează acest folder (`chrome-fullpage-screenshot-pdf`)

### ⚠️ De ce "nu apare" — extensiile noi nu se fixează automat în bară

Chrome ascunde extensiile noi sub iconița de puzzle 🧩 din dreapta sus,
lângă bara de adrese. Ca s-o vezi permanent:

1. Click pe iconița de puzzle 🧩 (dreapta sus, lângă steluța de favorite)
2. Găsește **Screenshot Pagină Completă → PDF** în listă
3. Click pe iconița de pin 📌 de lângă ea

Abia acum apare fix în bară, lângă restul iconițelor.

## Utilizare

Deschide orice pagină web, apasă iconița extensiei — se deschide un
mic panou cu un buton **"Captează pagina în PDF"**. Apasă-l și urmărești
progresul live ("Captur bucata 3/7...", "Construiesc PDF-ul..."). Când
termină, Chrome deschide automat **bara de descărcări** de jos, cu PDF-ul
proaspăt evidențiat — de acolo îl poți trage direct în orice altă
aplicație (Finder/Explorer, email, etc.), exact cum se comportă orice
fișier descărcat normal.

Dacă apare o eroare, textul roșu din panou spune exact ce s-a întâmplat
(ex. pagină `chrome://` nepermisă). Pentru detalii tehnice suplimentare:
`chrome://extensions` → sub extensie → link-ul **"service worker"** →
se deschide consola de unde a pornit eroarea.

## Cum funcționează

- Derulează pagina bucată cu bucată (cât un ecran), face `captureVisibleTab`
  la fiecare poziție, cu o pauză de 550ms între capturi (Chrome limitează
  la ~2 capturi/secundă).
- Ascunde temporar elementele `position: fixed` / `sticky` (headere,
  bannere de cookie-uri) în timpul capturii, ca să nu apară duplicate
  pe fiecare bucată — le restaurează la final.
- Lipește toate bucățile într-un singur canvas, cât toată pagina.
- Taie canvas-ul în felii de maxim 4000px CSS înălțime (limita practică a
  unei pagini PDF) și construiește un PDF manual, obiect cu obiect —
  fiecare felie devine o imagine JPEG încorporată direct (`/DCTDecode`),
  fără nicio librărie externă.

## Limitări cunoscute

- Pagini foarte lungi (peste ~4000px) ies ca PDF cu mai multe pagini,
  fiecare fiind o felie continuă a paginii — nu se rescalează la o
  singură pagină A4.
- Conținut încărcat prin scroll infinit / lazy-load abia la derulare
  s-ar putea să nu prindă tot, dacă apare mai jos decât a ajuns extensia
  să deruleze înainte de a face poza.
- Nu funcționează pe pagini `chrome://`, `chrome-web-store://` etc.
  (Chrome nu permite extensiilor să acceseze aceste pagini).

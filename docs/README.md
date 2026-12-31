# 🐾 Happy New Year 2027 — Chetan ki card

Ek single-page, no-build, no-dependency New Year card website.
Cats + Maggi + cake + thoda sa pyaar. Sab kuch vanilla HTML / CSS / JS — koi npm install nahi.

```
docs/
├── index.html      ← saara content
├── style.css       ← look & feel
├── script.js       ← games, sound, confetti (sab synth, koi mp3 nahi)
└── assets/
    ├── og.jpg      ← WhatsApp / Insta pe link preview image
    └── photo.jpg   ← (optional) apni photo yahan daalo
```

## Kya kya hai isme

**Cover** — starfield, glowing 2027, live countdown (midnight IST tak), floating cats.
Midnight hote hi apne aap fireworks chalu ho jaate hain 🎆

**Scrapbook (6 pages, swipe / arrow keys)**
1. Letter + polaroid photo
2. Cat corner — 6 billiyan, tap karo to meow + sparkle
3. Maggi protocol — 5-step recipe
4. Cake page
5. Ek bouquet (phool + cats)
6. 2027 bucket list — tick karo, localStorage mein save hota hai

**Arcade (3 games)**
- 🍜 **Maggi Studio** — stove → paani → Maggi → masala → 2 min timer → serve. Galat order pe drama.
- 🎂 **Cake Time** — button hold karke candles bujhao, phir cake kaato (confetti guaranteed)
- 🐾 **Catch the Cat** — 20 second, 🐱 = +1, 🥒 = −1 (billi darr jaati hai). Best score save hota hai.
- ✨ **Compliment machine** — 16 Hinglish tareef lines

**Sound** — sab Web Audio API se live generate hota hai (meow, chime, boom). Top-right ke button se on/off. Default off hai (browser rules).

## Naam badalna hai?

Sirf ek line — `script.js` ke sabse upar:

```js
const CONFIG = {
  name: "Chetan",                              // 👈 naam
  year: "2027",
  newYear: "2027-01-01T00:00:00+05:30",        // countdown ka target
  photo: "assets/photo.jpg"                    // apni photo
};
```

Naam aur saal poori site pe (title, letter, finale, footer) apne aap badal jayega.

**Photo lagani hai?** `assets/photo.jpg` naam se photo daal do — polaroid mein apne aap aa jayegi.
File na ho to ek cute doodle placeholder dikhta hai.

## Live karna — 3 tarike (sab free)

### 1. GitHub Pages (recommended — 3 click)
Repo → **Settings** → **Pages** → *Build and deployment*
- Source: **Deploy from a branch**
- Branch: **main** · Folder: **/docs**
- **Save** → 1 minute wait → site live:

`https://antilchetan68-png.github.io/telegram-bot-rag/`

(Site `docs/` folder mein hai isliye folder `/docs` chunna hai — GitHub Pages sirf `/` ya `/docs` allow karta hai.)

### 2. Firebase Hosting (free "Spark" plan)
```bash
npm i -g firebase-tools
firebase login
firebase init hosting      # public directory: docs  (single-page app: No)
firebase deploy
```
Ya `firebase.json` khud bana lo:
```json
{ "hosting": { "public": "docs", "ignore": ["firebase.json", "**/.*", "**/node_modules/**"] } }
```

### 3. Netlify / Vercel drag & drop
`docs` folder ko [app.netlify.com/drop](https://app.netlify.com/drop) pe drag kar do. Bas.

## Chhoti tips
- Phone pe kholo — sab kuch mobile-first banaya gaya hai.
- WhatsApp / Insta preview ke liye `index.html` ka `og:image` absolute URL hai (`.../telegram-bot-rag/assets/og.jpg`). Agar kahin aur host karo to wo URL apni site ka kar dena.
- `prefers-reduced-motion` respect hota hai (jo log animation off rakhte hain unke liye).

— made with 🐾, Maggi & thoda sa pyaar

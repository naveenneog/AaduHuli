# ಆಡು ಹುಲಿ Aadu Huli — tigers & goats

The ancient Karnataka **tigers-and-goats** game, reborn as a glowing, mobile-first **3D** game.
Three tigers hunt; fifteen goats are weak alone but, standing together, can pen the hunters in.
Reconstructed with its **original intent** — an *asymmetric* chase, never a symmetric abstract game.

**Play:** goats place one per turn, then move to adjacent points; tigers move or **jump** a goat to
capture it. Tigers win by taking **6** goats; goats win by **immobilising all three tigers**.

**Four worlds:** `parampare` (the realistic heritage board) · `aranya` (the forest — original) ·
`sahakara` (a farmers' cooperative — modern) · `panchatantra` (a fable). Each re-reads the same
lesson: *united, the weak contain the strong.*

Board: a triangular lattice (6 rows, 21 points). Pure strategy, no dice. Vs an asymmetric AI or local
two-player; a teaching is read aloud on each capture, trap and win.

```bash
npm install && npm run serve   # http://localhost:5178
npm test                       # pure rules + worlds + DOM smoke
npm run qa                     # Playwright 3D smoke (no console errors)
```

3D (Three.js + UnrealBloom), PWA + Android APK (Capacitor 7, JDK 21). Licence: PolyForm Noncommercial
1.0.0. Part of the Traditional Board Games suite. Built with GitHub Copilot CLI.

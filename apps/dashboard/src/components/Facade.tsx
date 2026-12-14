const blocks = [
  { x: 24, y: 120, w: 150, h: 300, cols: 4, rows: 8, solar: false },
  { x: 190, y: 220, w: 176, h: 200, cols: 5, rows: 5, solar: true },
  { x: 382, y: 290, w: 118, h: 130, cols: 3, rows: 3, solar: false }
];

/** Immeuble dont les fenêtres s'allument une à une (même dessin que la page d'accueil du site). */
export default function Facade({ className = "" }: { className?: string }) {
  let n = 0;
  const wins = blocks.flatMap((b) => {
    const gw = (b.w - 20) / b.cols, gh = (b.h - 24) / b.rows;
    return Array.from({ length: b.cols * b.rows }, (_, k) => {
      const c = k % b.cols, r = Math.floor(k / b.cols), i = n++;
      return { x: b.x + 10 + c * gw + 4, y: b.y + 14 + r * gh + 4, w: gw - 8, h: gh - 8, lit: (i * 7 + c * 3 + r) % 5 < 2, d: (0.5 + ((i * 37) % 23) * 0.13).toFixed(2) };
    });
  });
  return (
    <svg className={`fx ${className}`} viewBox="0 0 524 440" role="img" aria-label="Immeuble de logements dont les fenêtres s'allument" preserveAspectRatio="xMidYMax meet">
      <defs><radialGradient id="sunG" cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#F6B91A" stopOpacity=".55" /><stop offset="1" stopColor="#F6B91A" stopOpacity="0" /></radialGradient></defs>
      <circle cx="430" cy="96" r="120" fill="url(#sunG)" />
      <circle cx="430" cy="96" r="34" fill="#F6B91A" />
      {blocks.map((b) => <rect key={b.x} x={b.x} y={b.y} width={b.w} height={b.h} rx="3" className="bd" />)}
      {blocks.filter((b) => b.solar).map((b) => <g key={b.x} className="pv" transform={`translate(${b.x + 14} ${b.y - 30})`}>{[0, 1, 2, 3].map((k) => <path key={k} d={`M${k * 36} 26 l8 -24 h30 l-8 24z`} />)}</g>)}
      {wins.map((w, i) => <rect key={i} className={`wn${w.lit ? " on" : ""}`} x={w.x} y={w.y} width={w.w} height={w.h} rx="2" style={{ ["--d" as string]: `${w.d}s` }} />)}
      <rect x="0" y="420" width="524" height="20" className="gd" />
    </svg>
  );
}

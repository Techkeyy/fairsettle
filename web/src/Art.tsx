import type { ReactNode } from "react";
// Hand-drawn SVG for Fair Settle. Colors come from CSS variables; motion is plain CSS and is switched off
// under prefers-reduced-motion (see styles.css). The hero shows an illustrative amount, labelled as such.

// ---------- How it works: four small drawings ----------

const Frame = ({ children, label }: { children: ReactNode; label: string }) => (
  <svg className="step-art" viewBox="0 0 200 110" role="img" aria-label={label}>
    {children}
  </svg>
);

/** Pay the deposit with one signature. */
export function Art1() {
  return (
    <Frame label="The tenant signs once and the deposit moves into the contract">
      <rect x="10" y="26" width="72" height="58" rx="8" className="sa-box" />
      <path d="M22 62 q8 -18 14 -4 t12 -2 t12 4" className="sa-line sa-anim-a" />
      <text x="22" y="40" className="sa-text">SIGN</text>
      <path d="M90 55 H122" className="sa-dash" />
      <path d="M116 48 L124 55 L116 62" className="sa-line" />
      <rect x="132" y="30" width="58" height="50" rx="6" className="sa-box" />
      <path d="M132 34 L161 58 L190 34" className="sa-line" />
      <text x="161" y="98" textAnchor="middle" className="sa-text">NO GAS</text>
    </Frame>
  );
}

/** Move out, both take photos. */
export function Art2() {
  return (
    <Frame label="Landlord and tenant each add move-out photos">
      <rect x="10" y="18" width="84" height="62" rx="6" className="sa-box" />
      <path d="M18 70 l22 -26 l14 14 l10 -10 l22 22" className="sa-line" />
      <circle cx="74" cy="34" r="5" className="sa-line" />
      <rect x="106" y="18" width="84" height="62" rx="6" className="sa-box" />
      <path d="M114 70 l22 -26 l14 14 l10 -10 l22 22" className="sa-line" />
      <circle cx="170" cy="34" r="5" className="sa-line" />
      <text x="10" y="98" className="sa-text">MOVE-IN</text>
      <text x="106" y="98" className="sa-text">MOVE-OUT</text>
      <rect x="150" y="62" width="40" height="18" rx="3" className="sa-fill sa-anim-b" />
      <text x="170" y="75" textAnchor="middle" className="sa-text" style={{ fill: "var(--bg)" }}>0x4f2a</text>
    </Frame>
  );
}

/** Landlord claims item by item. */
export function Art3() {
  return (
    <Frame label="The landlord lists claim items, each with an amount and its photos">
      <rect x="22" y="10" width="156" height="90" rx="8" className="sa-box" />
      <path d="M36 34 H108 M36 56 H98 M36 78 H116" className="sa-dash" />
      <text x="170" y="38" textAnchor="end" className="sa-num">120</text>
      <text x="170" y="60" textAnchor="end" className="sa-num">45</text>
      <text x="170" y="82" textAnchor="end" className="sa-num">300</text>
      <path d="M126 30 l4 4 l8 -9" className="sa-line" style={{ stroke: "var(--back)" }} />
    </Frame>
  );
}

/** Undisputed returns at once, the referee splits only the rest. */
export function Art4() {
  return (
    <Frame label="The undisputed part returns at once and the referee splits only the rest">
      <rect x="10" y="12" width="128" height="26" rx="5" className="sa-back" />
      <rect x="141" y="12" width="49" height="26" rx="5" className="sa-fill" />
      <text x="20" y="29" className="sa-text" style={{ fill: "#fff" }}>AT ONCE</text>
      <path d="M40 40 V62" className="sa-dash" />
      <path d="M34 56 L40 64 L46 56" className="sa-line" />
      <rect x="14" y="68" width="52" height="30" rx="6" className="sa-back-soft" />
      <path d="M165 40 V60 M142 60 H188 M150 60 l-6 18 h24 z M180 60 l-6 18 h24 z" className="sa-line" transform="translate(-6 0)" />
    </Frame>
  );
}

// Crisp Apple-inspired vector illustrations & circular battery ring renderer
window.AirPodsIcons = {
  batteryColor(pct) {
    if (pct == null) return 'rgba(255,255,255,0.22)';
    if (pct <= 15) return '#ff453a';
    if (pct <= 30) return '#ff9f0a';
    return '#30d158';
  },

  batteryRingSVG(pct, charging = false) {
    const r = 20;
    const c = 2 * Math.PI * r;
    const valid = pct != null && !Number.isNaN(pct);
    const ratio = valid ? Math.max(0, Math.min(100, pct)) / 100 : 0;
    const offset = c * (1 - ratio);
    const color = this.batteryColor(valid ? pct : null);
    const bolt = charging
      ? `<span style="color:#ffd60a;font-size:10px;margin-left:1px">⚡</span>`
      : '';

    return `
      <div class="batt-ring-wrap">
        <svg width="48" height="48" viewBox="0 0 48 48">
          <circle cx="24" cy="24" r="${r}" fill="none" stroke="var(--ring-track, rgba(255,255,255,0.12))" stroke-width="4" />
          <circle cx="24" cy="24" r="${r}" fill="none" stroke="${color}" stroke-width="4"
            stroke-linecap="round"
            stroke-dasharray="${c.toFixed(1)}"
            stroke-dashoffset="${offset.toFixed(1)}"
            transform="rotate(-90 24 24)"
            style="transition: stroke-dashoffset 0.5s cubic-bezier(0.22,1,0.36,1), stroke 0.3s ease;" />
        </svg>
        <div class="batt-ring-val">${valid ? `${pct}%` : '--'}${bolt}</div>
      </div>
    `;
  },

  airpodsSVG(modelType = 'airpods_pro', lidOpen = true) {
    if (modelType === 'airpods_max') {
      return `
        <svg class="airpods-svg" width="110" height="88" viewBox="0 0 110 88" fill="none">
          <defs>
            <linearGradient id="maxMetal" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#f5f6f8"/>
              <stop offset="100%" stop-color="#b8bec8"/>
            </linearGradient>
          </defs>
          <path d="M22 46 C22 14, 88 14, 88 46" stroke="url(#maxMetal)" stroke-width="6.5" stroke-linecap="round"/>
          <path d="M28 42 C28 20, 82 20, 82 42" stroke="rgba(255,255,255,0.35)" stroke-width="2" stroke-dasharray="3 3"/>
          <rect x="14" y="42" width="20" height="34" rx="10" fill="url(#maxMetal)"/>
          <rect x="76" y="42" width="20" height="34" rx="10" fill="url(#maxMetal)"/>
          <rect x="29" y="46" width="5" height="26" rx="2.5" fill="#2c2c32"/>
          <rect x="76" y="46" width="5" height="26" rx="2.5" fill="#2c2c32"/>
        </svg>
      `;
    }

    const ledColor = lidOpen ? '#30d158' : '#8e8e93';
    return `
      <svg class="airpods-svg" width="136" height="86" viewBox="0 0 136 86" fill="none">
        <defs>
          <linearGradient id="podBody" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#ffffff"/>
            <stop offset="65%" stop-color="#e9ecf2"/>
            <stop offset="100%" stop-color="#cfd5df"/>
          </linearGradient>
          <linearGradient id="caseBody" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ffffff"/>
            <stop offset="100%" stop-color="#d5dbe4"/>
          </linearGradient>
        </defs>

        <!-- Left AirPod -->
        <g transform="translate(8, 12)">
          <ellipse cx="14" cy="18" rx="11" ry="12" fill="url(#podBody)"/>
          <ellipse cx="8" cy="18" rx="4.2" ry="6.2" fill="#e5e9f0" stroke="#c3cad6" stroke-width="1"/>
          <rect x="14" y="24" width="6.5" height="28" rx="3.2" fill="url(#podBody)"/>
          <rect x="13" y="13" width="3" height="6" rx="1.5" fill="#2b2d34"/>
        </g>

        <!-- Right AirPod -->
        <g transform="translate(36, 12)">
          <ellipse cx="16" cy="18" rx="11" ry="12" fill="url(#podBody)"/>
          <ellipse cx="22" cy="18" rx="4.2" ry="6.2" fill="#e5e9f0" stroke="#c3cad6" stroke-width="1"/>
          <rect x="9.5" y="24" width="6.5" height="28" rx="3.2" fill="url(#podBody)"/>
          <rect x="14" y="13" width="3" height="6" rx="1.5" fill="#2b2d34"/>
        </g>

        <!-- Charging Case -->
        <g transform="translate(74, 16)">
          <rect x="0" y="10" width="54" height="46" rx="14" fill="url(#caseBody)"/>
          <path d="M1 24 H53" stroke="rgba(0,0,0,0.12)" stroke-width="1.2"/>
          ${lidOpen ? `<rect x="4" y="0" width="46" height="14" rx="7" fill="url(#caseBody)" opacity="0.92"/>` : ''}
          <circle cx="27" cy="34" r="2.6" fill="${ledColor}"/>
          <circle cx="27" cy="34" r="5" fill="${ledColor}" opacity="0.28"/>
        </g>
      </svg>
    `;
  },

  speakerSVG(connected = true) {
    const ledColor = connected ? '#30d158' : '#8e8e93';
    return `
      <svg class="airpods-svg" width="120" height="86" viewBox="0 0 120 86" fill="none">
        <defs>
          <linearGradient id="spkBody" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f2f4f8"/>
            <stop offset="60%" stop-color="#d7dde7"/>
            <stop offset="100%" stop-color="#b4bcc9"/>
          </linearGradient>
          <linearGradient id="spkGrille" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#2c2f38"/>
            <stop offset="100%" stop-color="#1b1d23"/>
          </linearGradient>
        </defs>
        <rect x="16" y="18" width="88" height="50" rx="16" fill="url(#spkBody)"/>
        <rect x="22" y="24" width="76" height="38" rx="11" fill="url(#spkGrille)"/>
        <circle cx="43" cy="43" r="12" stroke="rgba(255,255,255,0.22)" stroke-width="2" fill="rgba(255,255,255,0.06)"/>
        <circle cx="43" cy="43" r="4.5" fill="rgba(255,255,255,0.28)"/>
        <circle cx="77" cy="43" r="12" stroke="rgba(255,255,255,0.22)" stroke-width="2" fill="rgba(255,255,255,0.06)"/>
        <circle cx="77" cy="43" r="4.5" fill="rgba(255,255,255,0.28)"/>
        <circle cx="60" cy="31" r="2.3" fill="${ledColor}"/>
        <circle cx="60" cy="31" r="4.8" fill="${ledColor}" opacity="0.28"/>
      </svg>
    `;
  },

  headphonesSVG(connected = true) {
    const ledColor = connected ? '#30d158' : '#8e8e93';
    return `
      <svg class="airpods-svg" width="110" height="86" viewBox="0 0 110 86" fill="none">
        <defs>
          <linearGradient id="hpMetal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f5f6f8"/>
            <stop offset="100%" stop-color="#b4bcc8"/>
          </linearGradient>
        </defs>
        <path d="M22 46 C22 14, 88 14, 88 46" stroke="url(#hpMetal)" stroke-width="6.5" stroke-linecap="round"/>
        <rect x="14" y="42" width="20" height="34" rx="10" fill="url(#hpMetal)"/>
        <rect x="76" y="42" width="20" height="34" rx="10" fill="url(#hpMetal)"/>
        <rect x="29" y="46" width="5" height="26" rx="2.5" fill="#2c2c32"/>
        <rect x="76" y="46" width="5" height="26" rx="2.5" fill="#2c2c32"/>
        <circle cx="86" cy="68" r="2.2" fill="${ledColor}"/>
      </svg>
    `;
  },
};

import { toggle } from '@ui-sdk/core/toggle';
import { activity } from '../../../registry/activity.js';

const messages = {
  ask: 'What can I help you do?',
  finding: 'Looking for suitable agents…',
  choose: 'Here are the bids. Pick your agent.',
  working: 'Your agent is working…',
  result: 'Your result is ready.'
};
export type Step = keyof typeof messages;

export const companionMarkup = `
  <button class="bot" data-bot type="button" aria-label="Open HirePros assistant" aria-controls="hp-panel" aria-expanded="false" hidden>
    <svg viewBox="0 0 48 48" aria-hidden="true" fill="none">
      <path d="M24 15V8" stroke="#294838" stroke-width="3"/><circle cx="24" cy="7" r="4" fill="#ef9477"/>
      <rect x="4" y="21" width="40" height="13" rx="5" fill="#96ad75"/>
      <rect x="8" y="13" width="32" height="27" rx="10" fill="#edfac1" stroke="#294838" stroke-width="2"/>
      <rect x="12" y="19" width="24" height="13" rx="6" fill="#243f34"/>
      <path d="M17 24v3m13-3v3" stroke="#e4ffb3" stroke-width="3" stroke-linecap="round"/>
      <path d="M22 28q2 2 4 0" stroke="#e4ffb3" stroke-linecap="round"/>
      <path d="M19 35h10" stroke="#96ad75" stroke-width="2" stroke-linecap="round"/>
    </svg><i class="signal" aria-hidden="true"></i>
  </button>`;

export const companionCss = `
  :host{--ink:#243f34;--paper:#fbfbef;--line:#a9b99d;--lime:#d9f26b}
  *,*::before,*::after{box-sizing:border-box}
  .bot{position:fixed;right:14px;bottom:14px;width:52px;height:52px;padding:2px;
    border:2px solid var(--ink);border-radius:19px 19px 10px 19px;
    background:radial-gradient(at top left,#fffde2,#d6e4b3);box-shadow:0 3px 0 #46634a,0 5px 14px #20322129;
    z-index:2147483647;cursor:pointer}
  .bot svg{display:block;width:100%;height:100%}
  .signal{position:absolute;top:-3px;right:-3px;width:11px;height:11px;border:2px solid var(--paper);background:#568559;border-radius:100%}
  .bot[data-step="finding"] .signal,.bot[data-step="working"] .signal{background:#e98649}
  .bot[data-step="result"] .signal{background:#4786b7}
  .bot[aria-expanded="false"]:not([data-step="ask"])::after{content:attr(data-caption);position:absolute;right:57px;bottom:6px;
    padding:5px 9px;border:1px solid var(--line);border-radius:12px;background:var(--paper);color:var(--ink);white-space:nowrap;font:13px Georgia,serif}
  .wrap{right:14px;bottom:80px;width:min(296px,calc(100vw - 28px));max-height:min(60vh,500px);
    background:linear-gradient(115deg,#fffff5,#f3f5e7);border:1px solid var(--line);border-radius:17px 17px 5px 17px;color:var(--ink)}
  .wrap[data-wide="true"]{width:min(540px,calc(100vw - 28px));max-height:calc(100dvh - 96px)}
  .hd{position:sticky;top:0;z-index:1;background:var(--paper);gap:6px}
  .brand{flex:1;font:700 11px/1.2 Menlo,Consolas,monospace;letter-spacing:.08em}
  .hd button{padding:5px;font:600 12px Georgia,serif}
  .step{display:flex;align-items:center;gap:6px;font:bold 18px/1.2 Georgia,serif;margin:0 0 10px}
  .pixel-grid{display:none;grid-template-columns:repeat(3,3px);gap:2px}
  .pixel-grid i{width:3px;height:3px;background:#597246}
  .wrap:is([data-step="finding"],[data-step="working"]) .pixel-grid{display:inline-grid}
  @media(prefers-reduced-motion:no-preference){.pixel-grid i{animation:hp-pulse .75s ease-in-out infinite alternate}
    @keyframes hp-pulse{from{opacity:.2}to{opacity:1}}}
  .wrap:not([data-wide="true"]) .full-only,
  .wrap:not([data-wide="true"]):not([data-step="ask"]) [data-compose],
  .wrap:not([data-wide="true"]):not([data-step="choose"]) :is([data-offers],[data-meta],[data-run]),
  .wrap:not([data-wide="true"]):not([data-step="result"]) :is([data-tool="fill_form"],[data-apply],[data-accept],[data-reject],[data-copy]),
  .wrap:not([data-wide="true"]):not([data-image-result="true"]) [data-tool="upload_thumbnail"],
  .wrap:not([data-wide="true"]):not([data-step="result"]) [data-tool="upload_thumbnail"],
  .wrap:not([data-wide="true"])[data-step="result"] [data-apply]:disabled{display:none}
  .bd textarea{min-height:44px}
  .wrap:not([data-wide="true"]) [data-context]:not([data-notes]){display:none}
  .wrap:not([data-wide="true"]):not([data-step="choose"]) [data-context]{display:none}
  .err:empty,.meta:empty{display:none}
  button:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid #397557;outline-offset:1px}
  @media(max-height:500px){.wrap{max-height:calc(100dvh - 95px)}}
  `;

export function installCompanion(root: ShadowRoot, panel: HTMLElement) {
  const bot = root.querySelector<HTMLButtonElement>('[data-bot]')!;
  const size = root.querySelector<HTMLButtonElement>('[data-size]')!;
  const line = root.querySelector<HTMLElement>('[data-step-text]')!;
  activity(root.querySelector<HTMLElement>('.step')!);
  const mode = toggle({ id: 'hp-wide', onPressedChange(wide) {
    panel.dataset.wide = String(wide);
    size.textContent = wide ? 'Compact' : 'Expand';
    size.setAttribute('aria-pressed', String(wide));
  } });
  size.onclick = () => mode.api.toggle();
  return (step: Step) => {
    if (panel.dataset.step === step) return;
    panel.dataset.step = bot.dataset.step = step;
    bot.dataset.caption = { ask: '', finding: 'Finding agents…', choose: 'Bids ready', working: 'Working…', result: 'Result ready' }[step];
    line.textContent = messages[step];
    bot.title = `HirePros: ${messages[step]}`;
  };
}

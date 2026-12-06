import { toggle } from '@ui-sdk/core/toggle';
import { activity } from '../../../registry/activity.js';
import theme from '../theme.css?inline';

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
  ${theme}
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
  .wrap{right:14px;bottom:80px;width:min(312px,calc(100vw - 28px));max-height:min(62vh,520px);
    background:linear-gradient(115deg,#fffff5,#f3f5e7);border:1px solid var(--line);border-radius:17px 17px 5px 17px;color:var(--ink)}
  .wrap[data-wide="true"]{width:min(840px,calc(100vw - 28px));height:min(660px,calc(100dvh - 56px));max-height:calc(100dvh - 56px);display:flex;flex-direction:column;overflow:hidden}
  .hd{position:sticky;top:0;z-index:2;background:var(--ink);color:var(--paper);gap:6px;flex-shrink:0}
  .brand::before{content:'H';display:inline-grid;place-items:center;width:22px;height:22px;margin-right:7px;border-radius:7px 7px 3px;background:var(--lime);color:var(--ink);font:italic bold 16px Georgia}
  .brand{flex:1;font:700 11px/1.2 Menlo,Consolas,monospace;letter-spacing:.08em}
  .hd button{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border-radius:6px;font:700 13px/1 Menlo,Consolas,monospace}
  .hd button:hover{background:#ffffff1a}
  .hd button svg{display:block;width:15px;height:15px}
  .pane-side{display:flex;flex-direction:column;gap:10px}
  [data-compose]{display:flex;flex-direction:column;gap:10px}
  [data-compose] .row{margin-top:2px}
  .help-box{background:#eef5dc;border:1px solid #9db3a4;border-radius:8px;padding:9px 11px;margin:0;font:11.5px/1.45 Menlo,Consolas,monospace;color:#1c352c}
  .help-box p{margin:0 0 5px}.help-box p:last-child{margin-bottom:0}
  .resp-head,.pane-empty{display:none}
  .wrap[data-wide="true"] .bd{display:grid;grid-template-columns:270px minmax(0,1fr);gap:14px;flex:1;min-height:0;overflow:hidden}
  .wrap[data-wide="true"] .pane-side{overflow-y:auto;padding-right:4px;min-height:0}
  .wrap[data-wide="true"] .pane-main{display:flex;flex-direction:column;min-height:0;background:#fff;border:1px solid #d8dfd2;border-radius:10px;padding:14px}
  .wrap[data-wide="true"] .resp-head{display:flex;justify-content:space-between;align-items:center;gap:8px;padding-bottom:8px;margin-bottom:10px;border-bottom:1px solid #e6ebe0;font:700 10.5px/1 Menlo,Consolas,monospace;letter-spacing:.08em;color:#4c6659;flex-shrink:0}
  .wrap[data-wide="true"] [data-tool="fill_form"]{flex:1;display:flex;flex-direction:column;min-height:0;margin-top:0;padding-top:0;border-top:0}
  .wrap[data-wide="true"] .res{flex:1;max-height:none;min-height:0;overflow:auto;border:0;padding:0;background:transparent;font-size:14px;line-height:1.6}
  .wrap[data-wide="true"] [data-res][hidden] + .pane-empty{display:grid;place-items:center;flex:1;color:#688073;font:12px/1.5 Menlo,Consolas,monospace;text-align:center;padding:24px}
  .wrap[data-wide="true"] .pane-main [data-actions]{flex-shrink:0;margin-top:10px;padding-top:10px;border-top:1px solid #e6ebe0}
  @media(max-width:640px){.wrap[data-wide="true"]{height:calc(100dvh - 48px)}.wrap[data-wide="true"] .bd{grid-template-columns:1fr;overflow-y:auto}.wrap[data-wide="true"] .pane-side{overflow-y:visible}}
  .step{display:flex;align-items:center;gap:6px;font:bold 18px/1.2 Georgia,serif;margin:0}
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
  .bd textarea{min-height:76px;resize:vertical}
  .wrap:not([data-wide="true"]) [data-context]:not([data-notes]){display:none}
  .wrap:not([data-wide="true"]):not([data-step="choose"]) [data-context]{display:none}
  .err:empty,.meta:empty{display:none}
  button:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid #397557;outline-offset:1px}
  @media(max-height:500px){.wrap{max-height:calc(100dvh - 95px)}}
  `;

const expandIcon = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5H13.5V6.5M13.5 2.5L9 7M6.5 13.5H2.5V9.5M2.5 13.5L7 9"/></svg>`;
const compactIcon = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 6.5H9.5V2.5M9.5 6.5L14 2M2.5 9.5H6.5V13.5M6.5 9.5L2 14"/></svg>`;

export function installCompanion(root: ShadowRoot, panel: HTMLElement) {
  const bot = root.querySelector<HTMLButtonElement>('[data-bot]')!;
  const size = root.querySelector<HTMLButtonElement>('[data-size]')!;
  const line = root.querySelector<HTMLElement>('[data-step-text]')!;
  activity(root.querySelector<HTMLElement>('.step')!);
  size.innerHTML = expandIcon;
  const mode = toggle({ id: 'hp-wide', onPressedChange(wide) {
    panel.dataset.wide = String(wide);
    size.innerHTML = wide ? compactIcon : expandIcon;
    size.setAttribute('aria-pressed', String(wide));
    size.setAttribute('aria-label', wide ? 'Compact workspace' : 'Expanded workspace');
    size.title = wide ? 'Compact view' : 'Expand view';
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

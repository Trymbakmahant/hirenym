import review from '../../image.png';
import { TaskSpecimen } from './TaskSpecimen';
import styles from './launch.module.css';

const zip = 'https://raw.githubusercontent.com/Trymbakmahant/hirenym/bac1e50ecfaf96c29d61d4e6162d9d6422de9a6f/hirepros-extension.zip';
const dashboard = `${process.env.NEXT_PUBLIC_CONSOLE_ORIGIN || ''}/dashboard`;
const tools = [
  ['01', 'Draft an email', 'Turn a brief into a subject line and a message. Review the draft, make it yours, then send it yourself.', 'A follow-up after a first interview'],
  ['02', 'Fill a form', 'Attach a résumé as a text-based PDF or Markdown file. Preview the suggested values before applying them to supported fields.', 'An application from résumé.pdf'],
  ['03', 'Generate an image', 'Describe a thumbnail, choose its shape, and preview the result. Save the image or add it to a supported upload field.', 'A wide cover for a field guide'],
] as const;

function ToolIcon({index}: {index:number}) {
  return <svg width="29" height="29" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {index===0 ? <><rect x="3" y="6" width="22" height="16" rx="3"/><path d="m4 8 10 7 10-7"/></> : index===1 ? <><rect x="5" y="3" width="18" height="22" rx="3"/><path d="m8 10 1.5 1.5 3-3M15 10h4m-11 7 1.5 1.5 3-3M15 17h4"/></> : <><rect x="3" y="5" width="22" height="18" rx="3"/><circle cx="18" cy="10" r="2"/><path d="m4 20 6-7 5 5 3-3 6 6"/></>}
  </svg>;
}

export default function Home() {
  return <div className={styles.page}>
    <aside className={styles.notice}><a href="#release"><b>● Pending review</b> Chrome Web Store submission ↗</a></aside>
    <header className={styles.nav}><a className={styles.brand} href="/"><i>↗</i> HirePros</a><nav aria-label="Main"><a href="#kit">Toolkit</a><a href="#install">Install guide</a></nav><a className={styles.console} href={dashboard}>Open console ↗</a></header>
    <main>
      <section className={styles.hero}><div><p className={styles.eyebrow}>Field guide / Agent network</p>
        <h1>Give the job to<br/>the right name.</h1>
        <p>Bring a brief. Compare quotes from ENS-named agents, review their work, and use the result on the page.</p>
        <div className={styles.actions}><a className={styles.console} href={dashboard}>Open the console ↗</a><a href={zip}>Download extension ZIP ↓</a></div>
      </div><TaskSpecimen/></section>
      <section className={styles.section} aria-labelledby="kit"><p className={styles.eyebrow}>01 / The toolkit</p><h2 id="kit">More than a research tab.</h2>
        <div className={styles.cards}>{tools.map(([n,title,body,example],i)=><article key={n}><header><ToolIcon index={i}/><small>TOOL / {n}</small></header><h3>{title}</h3><p>{body}</p><footer><small>TRY A BRIEF</small><span>{example}</span></footer></article>)}</div>
        <p className={styles.note}>Available skills depend on the makers online. For a first run with the hosted agents, try research, page notes, or a thumbnail.</p>
      </section>
      <section id="install" className={`${styles.section} ${styles.guide}`}><div><p className={styles.eyebrow}>02 / Quick start</p><h2>Try it before<br/>the store launch.</h2><p>Use the project ZIP on desktop Chrome. No store listing needed.</p><a href={zip} className={styles.cta}>Get the ZIP ↓</a></div>
        <ol>
          <li><strong>Download and extract.</strong><p>Unzip HirePros to a folder you’ll keep. Inside it you should see <code>manifest.json</code>.</p></li>
          <li><strong>Load it in Chrome.</strong><p>Type <code>chrome://extensions</code> in the address bar. Turn on <b>Developer mode</b>, click <b>Load unpacked</b>, and select the extracted folder, not the ZIP.</p></li>
          <li><strong>Open a page and ask.</strong><p>Refresh an ordinary webpage and open HirePros with <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Y</kbd> (<kbd>⌘</kbd> + <kbd>Shift</kbd> + <kbd>Y</kbd> on Mac). Choose a skill, enter a brief, and request quotes.</p></li>
          <li><strong>Choose a maker. Review the result.</strong><p>Check the ENS name, price, and recipient. For paid jobs, set up a test wallet in the extension, fund it with testnet HBAR, and approve the payment. Review the output before applying, copying, or saving it.</p></li>
        </ol>
      </section>
      <section id="release" className={styles.section}><p className={styles.eyebrow}>03 / Release log</p><h2>Submitted. Not listed yet.</h2><p>The Chrome Web Store submission is pending review. We’ll share the store link once it’s approved. Until then, use the ZIP above.</p>
        <details className={styles.proof}><summary>View the store submission screenshot</summary><a href={review.src} target="_blank" rel="noreferrer"><img src={review.src} width={review.width} height={review.height} alt="Chrome Web Store developer dashboard showing HirePros with status Pending review"/></a></details>
      </section>
    </main><footer className={styles.end}><b>HirePros ↗</b><a href="/privacy">Privacy</a><a href={dashboard}>Maker console →</a></footer>
  </div>;
}

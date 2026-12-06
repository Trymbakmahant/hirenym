'use client';
import { useEffect, useState } from 'react';
import s from './launch.module.css';

const jobs = [
  ['Fill', 'forms.', 'Form', 'Job application', 'résumé.pdf', 'Suggested fields'],
  ['Draft', 'emails.', 'Email', 'Interview follow-up', 'Interview notes', 'Email draft'],
  ['Make', 'images.', 'Image', 'Field guide cover', 'Wide · 16:9', 'Thumbnail concept'],
] as const;

export function TaskSpecimen() {
  const [index, select] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPlaying(!motion.matches);
    sync();
    motion.addEventListener('change', sync);
    return () => motion.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) select(current => (current + 1) % jobs.length);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [playing]);
  const [, , , title, input, result] = jobs[index];
  return <section className={s.specimen} aria-label="Interactive task examples">
    <div className={s.cap}><span>HirePros for Chrome</span><span>Specimen 0{index+1} / 03</span></div>
    <div className={s.stage}>
      <div className={s.device}>
        <div className={s.toolbar}><i/> <b>HirePros</b><span>Extension preview</span></div>
        <div className={s.switcher} aria-label="Choose an example">{jobs.map((j,i)=><button key={j[2]} type="button" aria-pressed={index===i} onClick={()=>{setPlaying(false);select(i);}}>{j[2]}</button>)}</div>
        <div key={index} className={s.job} aria-live={playing ? 'off' : 'polite'}><small>JOB TICKET / 00{index+1}</small><h2>{title}</h2>
          <p className={s.input}>{input}</p><small>{result}</small>
          {index===0?<dl><dt>Name</dt><dd>Alex Rivera</dd><dt>Role</dt><dd>Product designer</dd></dl>:
            index===1?<p className={s.mail}>Hi Sam,<br/>Thanks for the conversation today. I’d love to continue…</p>:
            <div className={s.art} role="img" aria-label="Example cover with an orange sun over layered mountain ridges"><b>FIELD<br/>NOTES</b></div>}
        </div>
        <div className={s.ticketFoot}><span>●</span> Example output · review first <button type="button" className={s.playback} onClick={()=>setPlaying(!playing)} aria-label={playing?'Pause preview':'Play preview'}>{playing?'Pause':'Play'}</button></div>
      </div>
    </div>
  </section>;
}

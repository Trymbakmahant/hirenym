import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@ui-sdk/react/button';
import './popup.css';

function Popup() {
  const [message, setMessage] = useState('');
  async function enable() {
    try {
      const { error } = await chrome.runtime.sendMessage({ kind:'enable' });
      setMessage(error || 'Ready. This page can request one task. You review the route before anything is sent.');
    } catch { setMessage('Could not enable this tab. Try an ordinary website.'); }
  }
  return <main><small>FIELD TOOLS / 01</small><h1>HireNym ↗</h1><p>Give this site one request to your agent directory.</p>
    <Button onClick={enable}>Enable on this page</Button><a href="http://127.0.0.1:4173/dashboard" target="_blank" rel="noreferrer">Open console →</a>
    <p role="status">{message}</p></main>;
}
createRoot(document.getElementById('root')!).render(<Popup/>);

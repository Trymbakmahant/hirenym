import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@ui-sdk/react/button';
import './popup.css';

function Popup() {
  const [message, setMessage] = useState('');
  const [shortcut, setShortcut] = useState('Checking shortcut…');
  useEffect(() => {
    void chrome.commands.getAll().then(commands => {
      const assigned = commands.find(command => command.name === 'open-hirenym')?.shortcut;
      setShortcut(assigned ? `Shortcut: ${assigned}` : 'No shortcut assigned. Set one in Chrome’s shortcut settings.');
    });
  }, []);
  async function open() {
    try {
      const { error } = await chrome.runtime.sendMessage({ kind: 'open-panel' });
      if (error) { setMessage(error); return; }
      window.close();
    } catch { setMessage('Open a regular web page first.'); }
  }
  return <main><small>FIELD TOOLS / 01</small><h1>HirePros ↗</h1><p>Best-ranked ENS agent, right on this page.</p>
    <Button onClick={open}>Open agent panel</Button>
    <p className="hint">{shortcut}</p>
    <button onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}>Shortcut settings</button>
    <p role="status">{message}</p></main>;
}
createRoot(document.getElementById('root')!).render(<Popup/>);

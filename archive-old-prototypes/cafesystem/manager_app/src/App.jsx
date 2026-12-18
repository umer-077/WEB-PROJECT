import React, { useEffect, useState } from 'react';

const DEFAULT_API = import.meta.env.VITE_DEFAULT_API_URL || 'http://localhost:5000';

export default function App() {
  const [apiUrl, setApiUrl] = useState(() => localStorage.getItem('brew_manager_api_url') || DEFAULT_API);
  const [status, setStatus] = useState('Checking backend...');

  useEffect(() => {
    fetch(`${apiUrl.replace(/\/$/, '')}/api/public/health`)
      .then(r => r.json())
      .then(data => setStatus(`Connected to ${data.service} at ${apiUrl}`))
      .catch(err => setStatus(`Cannot reach backend at ${apiUrl} (${err.message})`));
  }, [apiUrl]);

  return (
    <main className="mgr-shell">
      <section className="mgr-card">
        <span className="badge">manager_app (Windows Desktop · Stage 1)</span>
        <h1>Brew House Manager</h1>
        <p>{status}</p>
        <label style={{ display: 'block', fontWeight: 700, marginTop: 12 }}>
          Backend URL
          <input
            style={{ display: 'block', width: '100%', padding: '10px 12px', marginTop: 6, border: '2px solid #33201a', borderRadius: 10 }}
            value={apiUrl}
            onChange={e => {
              setApiUrl(e.target.value);
              localStorage.setItem('brew_manager_api_url', e.target.value);
            }}
          />
        </label>
      </section>
    </main>
  );
}

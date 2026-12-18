import React, { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useParams, useSearchParams } from 'react-router-dom';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

function StageOneCustomerShell() {
  const { tableNumber } = useParams();
  const [params] = useSearchParams();
  const key = params.get('k') || '';
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch(`${API_BASE}/api/public/cafe-info`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(data => setInfo(data.settings))
      .catch(err => setError(err.message));
  }, []);

  return (
    <main className="shell">
      <section className="sketch-card">
        <span className="pill">customer_app · Stage 1 Connected</span>
        <h1>{info?.cafeName || 'Brew House'}</h1>
        <p>Table route ready: <strong>Table #{tableNumber || '5'}</strong> (key: <code>{key || 'none'}</code>)</p>
        {error ? (
          <p style={{ color: '#b83a26', fontWeight: 700 }}>Backend connection error: {error}</p>
        ) : info ? (
          <p>Connected to backend API! Currency: <strong>{info.currency}</strong> · Tax: <strong>{info.taxPercentage}%</strong> · WiFi: <strong>{info.wifiName}</strong></p>
        ) : (
          <p>Connecting to backend API...</p>
        )}
      </section>
    </main>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/t/5?k=a8f3c2" replace />} />
      <Route path="/t/:tableNumber" element={<StageOneCustomerShell />} />
      <Route path="*" element={<Navigate to="/t/5?k=a8f3c2" replace />} />
    </Routes>
  );
}

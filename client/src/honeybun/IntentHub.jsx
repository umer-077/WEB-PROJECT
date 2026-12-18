import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { FALLBACK_TABLES } from '../lib/defaultMenu.js';
import { DoodleButton } from './Shapes.jsx';

export function getTimeOfDayContext(now = new Date()) {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) {
    return {
      period: 'morning',
      greeting: 'Good morning, Lahore',
      recommendation: 'Fresh espresso shots & warm butter croissants are pulling now.',
      suggestedFilter: 'hot',
    };
  }
  if (hour >= 12 && hour < 18) {
    return {
      period: 'afternoon',
      greeting: 'Afternoon cool-down',
      recommendation: 'Beat the Lahore heat with Iced Lattes, Cold Brew & café bowls.',
      suggestedFilter: 'iced',
    };
  }
  if (hour >= 18) {
    return {
      period: 'evening',
      greeting: 'Evening lounge open late',
      recommendation: 'Specialty Vienna & Irish coffees, shared Table Tabs & cozy seats until late.',
      suggestedFilter: 'all',
    };
  }
  return {
    period: 'late',
    greeting: 'Brewing again at 8:00am',
    recommendation: 'Pre-book tomorrow’s window table or schedule an office coffee box.',
    suggestedFilter: 'all',
  };
}

export function readReturningGuestState() {
  try {
    const basket = JSON.parse(sessionStorage.getItem('brew-house-basket') || '[]');
    const basketCount = Array.isArray(basket) ? basket.reduce((s, l) => s + Number(l.quantity || 0), 0) : 0;
    const basketTotal = Array.isArray(basket) ? basket.reduce((s, l) => s + Number(l.unitPrice || 0) * Number(l.quantity || 0), 0) : 0;
    const lastOrder = JSON.parse(sessionStorage.getItem('brew-house-last-order') || 'null');
    const savedTable = sessionStorage.getItem('brew-house-table') || '';
    const savedKey = sessionStorage.getItem('brew-house-table-key') || '';
    return { basketCount, basketTotal, lastOrder, savedTable, savedKey };
  } catch {
    return { basketCount: 0, basketTotal: 0, lastOrder: null, savedTable: '', savedKey: '' };
  }
}

const INTENTS = [
  { id: 'explore', label: 'Explore Menu', short: 'Explore' },
  { id: 'table', label: 'At a Table (NFC / QR)', short: 'At a Table' },
  { id: 'reserve', label: 'Book a Seat', short: 'Book Seat' },
  { id: 'group', label: 'Office / Group', short: 'Group Box' },
];

export function IntentHub({
  activeIntent,
  onIntentChange,
  moodFilter,
  onMoodFilterChange,
}) {
  const [selectedTable, setSelectedTable] = useState(5);
  const [wifiCopied, setWifiCopied] = useState(false);
  const timeCtx = useMemo(() => getTimeOfDayContext(), []);
  const tableObj = FALLBACK_TABLES.find((t) => t.tableNumber === Number(selectedTable)) || FALLBACK_TABLES[4];
  const tableUrl = `/t/${tableObj.tableNumber}?k=${encodeURIComponent(tableObj.nfcKey)}&via=qr`;

  function copyWifi() {
    navigator.clipboard?.writeText('FreshBeans2026').catch(() => {});
    setWifiCopied(true);
    window.setTimeout(() => setWifiCopied(false), 2000);
  }

  return (
    <section className="hb-intent-hub" aria-label="Choose what brings you to Brew House">
      <div className="hb-intent-top-row">
        <div>
          <span className="hb-pill-pistachio">{timeCtx.greeting}</span>
          <p className="hb-intent-sub">{timeCtx.recommendation}</p>
        </div>

        <div className="hb-intent-tabs" role="tablist" aria-label="Visitor intent">
          {INTENTS.map((item) => {
            const active = activeIntent === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`hb-intent-tab ${active ? 'is-active' : ''}`}
                onClick={() => onIntentChange(item.id)}
              >
                {active && (
                  <motion.span
                    layoutId="hb-intent-pill-bg"
                    className="hb-intent-tab-bg"
                    transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                  />
                )}
                <span className="hb-intent-tab-label">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <AnimatePresence mode="wait">
        {activeIntent === 'explore' && (
          <motion.div
            key="intent-explore"
            className="hb-intent-panel"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ type: 'spring', duration: 0.42, bounce: 0.2 }}
          >
            <div className="hb-intent-panel-copy">
              <strong>Filter our Signature Pours by craving:</strong>
              <div className="hb-mood-chip-row" role="group" aria-label="Filter signature drinks">
                {[
                  ['all', 'All picks'],
                  ['iced', 'Iced & chilled'],
                  ['hot', 'Hot espresso'],
                  ['sweet', 'Creamy & sweet'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`hb-mood-chip ${moodFilter === key ? 'is-active' : ''}`}
                    onClick={() => onMoodFilterChange(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <DoodleButton shape="ticket" tone="cherry" compact to="/menu">
              Full Menu →
            </DoodleButton>
          </motion.div>
        )}

        {activeIntent === 'table' && (
          <motion.div
            key="intent-table"
            className="hb-intent-panel"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ type: 'spring', duration: 0.42, bounce: 0.2 }}
          >
            <div className="hb-intent-panel-copy">
              <strong>Sitting inside Brew House? No NFC needed — pick your table &amp; grab Wi-Fi:</strong>
              <div className="hb-intent-table-controls">
                <label className="hb-intent-select">
                  <span>Table</span>
                  <select value={selectedTable} onChange={(e) => setSelectedTable(Number(e.target.value))}>
                    {FALLBACK_TABLES.map((t) => (
                      <option key={t.tableNumber} value={t.tableNumber}>
                        Table #{t.tableNumber} ({t.area} · {t.seats}p)
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="hb-intent-wifi-chip" onClick={copyWifi}>
                  Wi-Fi: <code>BrewHouse_Guest_5G</code> · Pass: <strong>FreshBeans2026</strong> ({wifiCopied ? 'Copied!' : 'Copy'})
                </button>
              </div>
            </div>
            <DoodleButton shape="ticket" tone="cherry" compact to={tableUrl}>
              Start Table Order →
            </DoodleButton>
          </motion.div>
        )}

        {activeIntent === 'reserve' && (
          <motion.div
            key="intent-reserve"
            className="hb-intent-panel"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ type: 'spring', duration: 0.42, bounce: 0.2 }}
          >
            <div className="hb-intent-panel-copy">
              <strong>Sunlit window desks, indoor booths &amp; patio tables — zero deposit:</strong>
              <div className="hb-intent-perks-row">
                <span>Power outlets at windows</span>
                <span>Free 5G Wi-Fi</span>
                <span>Instant WhatsApp booking code</span>
              </div>
            </div>
            <DoodleButton shape="ticket" tone="cherry" compact to="/reserve">
              Reserve a Seat →
            </DoodleButton>
          </motion.div>
        )}

        {activeIntent === 'group' && (
          <motion.div
            key="intent-group"
            className="hb-intent-panel"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ type: 'spring', duration: 0.42, bounce: 0.2 }}
          >
            <div className="hb-intent-panel-copy">
              <strong>Office coffee flasks, iced latte crates &amp; pastry boxes for 6–80 guests:</strong>
              <div className="hb-intent-perks-row">
                <span>Boxes from Rs 6.5k</span>
                <span>5% PRA GST on Card &amp; Raast</span>
                <span>24 hrs notice</span>
              </div>
            </div>
            <DoodleButton shape="ticket" tone="cherry" compact href="#pre-order">
              Request Group Box →
            </DoodleButton>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

export function ReturningGuestStrip() {
  const state = useMemo(() => readReturningGuestState(), []);
  if (!state.basketCount && !state.lastOrder && !state.savedTable) return null;

  const tableHref = state.savedTable
    ? (state.savedKey
      ? `/t/${state.savedTable}?k=${encodeURIComponent(state.savedKey)}&via=qr`
      : `/table?table=${encodeURIComponent(state.savedTable)}&via=qr`)
    : '/table';

  return (
    <div className="hb-returning-strip" role="region" aria-label="Resume your Brew House session">
      {state.basketCount > 0 ? (
        <Link to={tableHref} className="hb-returning-pill">
          <span className="hb-status-dot open" aria-hidden="true" />
          <span>Resume basket ({state.basketCount} {state.basketCount === 1 ? 'item' : 'items'} · Rs {state.basketTotal.toLocaleString()}) →</span>
        </Link>
      ) : state.lastOrder?.id ? (
        <Link to={`/order/${encodeURIComponent(state.lastOrder.id)}${state.lastOrder.token ? `?token=${encodeURIComponent(state.lastOrder.token)}` : ''}`} className="hb-returning-pill">
          <span className="hb-status-dot open" aria-hidden="true" />
          <span>Track live order {state.lastOrder.orderNumber || ''} →</span>
        </Link>
      ) : (
        <Link to={tableHref} className="hb-returning-pill">
          <span className="hb-status-dot open" aria-hidden="true" />
          <span>Resume Live Table Menu →</span>
        </Link>
      )}
    </div>
  );
}

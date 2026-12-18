import React, { useState } from 'react';
import { api } from '../lib/api.js';
import { DoodleButton } from './Shapes.jsx';

export function EnquiryForm({ mode = 'cake' }) {
  const isCatering = mode === 'catering';
  const [form, setForm] = useState({
    name: '',
    contact: '',
    headcount: isCatering ? '15' : '',
    details: '',
    date: '',
    time: '10:00',
    allergies: '',
  });
  const [status, setStatus] = useState('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const minDate = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  })();

  function update(key, val) {
    setForm((cur) => ({ ...cur, [key]: val }));
    if (status === 'error') setStatus('idle');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');

    const cleanName = form.name.trim();
    const cleanContact = form.contact.trim();
    const cleanDetails = form.details.trim();

    if (!cleanName || !cleanContact || !cleanDetails || !form.date) {
      setStatus('error');
      setErrorMsg('Please fill in all required fields before sending your request.');
      return;
    }

    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanContact);
    const isPhone = /^[+0-9 ()-]{7,24}$/.test(cleanContact);
    if (!isEmail && !isPhone) {
      setStatus('error');
      setErrorMsg('Please enter a valid email address or phone number.');
      return;
    }

    if (form.date < minDate) {
      setStatus('error');
      setErrorMsg(`Please pick a date on or after ${minDate}.`);
      return;
    }

    if (isCatering) {
      const count = Number(form.headcount);
      if (!form.headcount || !Number.isInteger(count) || count < 6 || count > 200) {
        setStatus('error');
        setErrorMsg('Estimated headcount must be a whole number between 6 and 200 guests.');
        return;
      }
    }

    setStatus('loading');
    const summary = `[${isCatering ? 'Event Coffee Enquiry' : 'Group Coffee Order'}] Date: ${form.date} @ ${form.time}${isCatering && form.headcount ? ` · Guests: ${form.headcount}` : ''} · Contact: ${cleanContact} · Details: ${cleanDetails}${form.allergies.trim() ? ` · Allergies: ${form.allergies.trim()}` : ''}`;

    try {
      await api('/api/feedback', {
        method: 'POST',
        body: {
          customerName: cleanName,
          phone: isEmail ? '' : cleanContact.slice(0, 24),
          rating: 5,
          comment: summary.slice(0, 1000),
        },
      });
      setStatus('success');
    } catch (err) {
      setStatus('error');
      setErrorMsg(err?.message || 'Unable to send your enquiry right now. Please try again or reach us by phone.');
    }
  }

  if (status === 'success') {
    return (
      <div className="hb-form-card hb-form-success" role="status" aria-live="polite">
        <span className="hb-pill-pistachio">Enquiry received</span>
        <h3>Thanks, {form.name}!</h3>
        <p>
          We’ve noted your {isCatering ? 'event' : 'group coffee'} request for <strong>{form.date}</strong> around <strong>{form.time}</strong>.
          Nothing is charged online — our team will reply within one working day to confirm your slot.
        </p>
        <DoodleButton
          shape="ticket"
          tone="vanilla"
          compact
          onClick={() => {
            setForm({ name: '', contact: '', headcount: isCatering ? '15' : '', details: '', date: '', time: '10:00', allergies: '' });
            setStatus('idle');
          }}
        >
          Send another request
        </DoodleButton>
      </div>
    );
  }

  return (
    <form className="hb-form-card" onSubmit={handleSubmit} noValidate>
      <h3>{isCatering ? 'Tell us about your event' : 'Book a group coffee order'}</h3>
      <p className="hb-form-disclaimer">Six quick questions, nothing is charged online.</p>

      {status === 'error' && (
        <div className="hb-form-alert" role="alert">
          {errorMsg}
        </div>
      )}

      <label className="hb-field" htmlFor={`${mode}-name`}>
        <span>Your name (required)</span>
        <input
          id={`${mode}-name`}
          name="name"
          type="text"
          required
          value={form.name}
          onChange={(e) => update('name', e.target.value)}
          placeholder="Ayesha Khan"
          autoComplete="name"
        />
      </label>

      <label className="hb-field" htmlFor={`${mode}-contact`}>
        <span>Email or phone (required)</span>
        <input
          id={`${mode}-contact`}
          name="contact"
          type="text"
          required
          value={form.contact}
          onChange={(e) => update('contact', e.target.value)}
          placeholder="ayesha@example.com or +92 300 4128901"
          autoComplete="tel"
        />
      </label>

      {isCatering && (
        <label className="hb-field" htmlFor={`${mode}-headcount`}>
          <span>Estimated headcount (required)</span>
          <input
            id={`${mode}-headcount`}
            name="headcount"
            type="number"
            min="6"
            max="200"
            required
            value={form.headcount}
            onChange={(e) => update('headcount', e.target.value)}
            placeholder="15"
          />
        </label>
      )}

      <label className="hb-field" htmlFor={`${mode}-details`}>
        <span>{isCatering ? 'Event & spread details (required)' : 'What you’d like (required)'}</span>
        <textarea
          id={`${mode}-details`}
          name="details"
          required
          rows={2}
          value={form.details}
          onChange={(e) => update('details', e.target.value)}
          placeholder={isCatering ? 'Office Coffee & Croissant Box + 12 Iced Latte bottles for 10am' : 'Office coffee flask for 10, plus warm butter croissants'}
        />
      </label>

      <div className="hb-form-row">
        <label className="hb-field" htmlFor={`${mode}-date`}>
          <span>Collection date (required)</span>
          <input
            id={`${mode}-date`}
            name="date"
            type="date"
            required
            min={minDate}
            value={form.date}
            onChange={(e) => update('date', e.target.value)}
          />
        </label>
        <label className="hb-field" htmlFor={`${mode}-time`}>
          <span>Preferred time</span>
          <select id={`${mode}-time`} name="time" value={form.time} onChange={(e) => update('time', e.target.value)}>
            <option value="09:00">9:00am</option>
            <option value="10:00">10:00am</option>
            <option value="11:30">11:30am</option>
            <option value="13:00">1:00pm</option>
            <option value="16:00">4:00pm</option>
            <option value="19:00">7:00pm</option>
          </select>
        </label>
      </div>

      <label className="hb-field" htmlFor={`${mode}-allergies`}>
        <span>Allergies and notes</span>
        <textarea
          id={`${mode}-allergies`}
          name="allergies"
          rows={2}
          value={form.allergies}
          onChange={(e) => update('allergies', e.target.value)}
          placeholder="Anything we should know, like oat milk or a nut allergy"
        />
      </label>

      <DoodleButton shape="ticket" tone="cherry" fullWidth type="submit" disabled={status === 'loading'}>
        {status === 'loading' ? 'Sending request…' : 'Send request →'}
      </DoodleButton>

      <p className="hb-form-foot-note">
        We reply within one working day. Nothing is charged online, and your slot isn’t booked until we confirm.
      </p>
    </form>
  );
}

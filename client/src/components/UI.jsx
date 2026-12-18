import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';

function deriveFieldName(label, fallbackId) {
  const slug = String(label || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || fallbackId;
}

export function Button({ children, className = '', variant = 'primary', ...props }) {
  return <button className={`button button-${variant} ${className}`} {...props}>{children}</button>;
}

export function Field({ label, hint, className = '', id, name, ...props }) {
  const autoId = useId();
  const fieldId = id || autoId;
  const fieldName = name || deriveFieldName(label, fieldId);
  return (
    <label className={`field ${className}`} htmlFor={fieldId}>
      <span className="field-label">{label}</span>
      <input id={fieldId} name={fieldName} {...props} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function SelectField({ label, children, className = '', id, name, ...props }) {
  const autoId = useId();
  const fieldId = id || autoId;
  const fieldName = name || deriveFieldName(label, fieldId);
  return (
    <label className={`field ${className}`} htmlFor={fieldId}>
      <span className="field-label">{label}</span>
      <select id={fieldId} name={fieldName} {...props}>{children}</select>
    </label>
  );
}

export function TextAreaField({ label, className = '', id, name, ...props }) {
  const autoId = useId();
  const fieldId = id || autoId;
  const fieldName = name || deriveFieldName(label, fieldId);
  return (
    <label className={`field ${className}`} htmlFor={fieldId}>
      <span className="field-label">{label}</span>
      <textarea id={fieldId} name={fieldName} {...props} />
    </label>
  );
}

export function Notice({ children, tone = 'info', onClose }) {
  if (!children) return null;
  return <div className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
    <span>{children}</span>{onClose && <button className="notice-close" onClick={onClose} aria-label="Dismiss">×</button>}
  </div>;
}

export function Loading({ label = 'Loading…' }) {
  return <div className="loading" role="status"><span className="spinner" />{label}</div>;
}

export function Modal({ title, onClose, children, wide = false }) {
  const cardRef = useRef(null);

  // Trap keyboard focus inside open modal & support Escape to close
  useEffect(() => {
    const prevFocused = document.activeElement;
    const card = cardRef.current;
    const focusables = () =>
      Array.from(
        card?.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) || []
      );

    const first = focusables()[0];
    if (first && typeof first.focus === 'function') {
      first.focus({ preventScroll: true });
    }

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = focusables();
      if (list.length === 0) return;
      const head = list[0];
      const tail = list[list.length - 1];
      if (e.shiftKey && document.activeElement === head) {
        e.preventDefault();
        tail.focus();
      } else if (!e.shiftKey && document.activeElement === tail) {
        e.preventDefault();
        head.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (prevFocused && typeof prevFocused.focus === 'function') {
        prevFocused.focus({ preventScroll: true });
      }
    };
  }, [onClose]);

  const modalNode = (
    <motion.div
      className="modal-backdrop hb-portal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      onMouseDown={(event) => event.target === event.currentTarget && onClose?.()}
    >
      <motion.section
        ref={cardRef}
        className={`modal-card hb-portal-card ${wide ? 'modal-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        initial={{ opacity: 0, y: 26, scale: 0.93 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 18, scale: 0.95 }}
        transition={{ type: 'spring', duration: 0.48, bounce: 0.24 }}
      >
        <div className="modal-heading"><h2>{title}</h2><button type="button" className="icon-button" onClick={onClose} aria-label="Close dialog">×</button></div>
        {children}
      </motion.section>
    </motion.div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}

export function EmptyState({ icon = '☕', title, children, action }) {
  return <div className="empty-state"><span className="empty-icon" aria-hidden="true">{icon}</span><h3>{title}</h3>{children && <p>{children}</p>}{action}</div>;
}

export function PageTitle({ eyebrow, title, subtitle, action }) {
  return <div className="page-title"><div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{action}</div>;
}

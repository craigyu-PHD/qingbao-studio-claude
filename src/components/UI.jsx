import React, { useEffect, useRef } from 'react';
import { X, AlertTriangle, Info, CheckCircle2, Loader2 } from 'lucide-react';

export function Button({ children, icon: Icon, variant = 'secondary', className = '', busy, ...props }) {
  return <button className={`btn btn-${variant} ${className}`} {...props} disabled={props.disabled || busy}>{busy ? <Loader2 size={17} className="spin" /> : Icon ? <Icon size={17} aria-hidden="true" /> : null}{children}</button>;
}
export function Field({ label, hint, required, children, className = '' }) {
  return <label className={`field ${className}`}><span className="field-label">{label}{required && <span className="required">必要</span>}</span>{children}{hint && <span className="field-hint">{hint}</span>}</label>;
}
export function Notice({ children, type = 'info', title, className = '' }) {
  const Icon = type === 'success' ? CheckCircle2 : type === 'danger' || type === 'warning' ? AlertTriangle : Info;
  return <div className={`notice notice-${type} ${className}`} role={type === 'danger' ? 'alert' : undefined}><Icon size={19} aria-hidden="true"/><div>{title && <strong>{title}</strong>}{children}</div></div>;
}
export function Empty({ icon: Icon, title, children, action }) {
  return <div className="empty"><div className="empty-icon">{Icon && <Icon size={25}/>}</div><h3>{title}</h3><p>{children}</p>{action}</div>;
}
export function Dialog({ title, subtitle, onClose, children, wide = false }) {
  const ref = useRef(null);
  const titleId = React.useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    const cancel = e => { e.preventDefault(); closeRef.current(); };
    dialog.addEventListener('cancel', cancel);
    return () => { dialog.removeEventListener('cancel', cancel); dialog.close(); };
  }, []);
  return <dialog ref={ref} className={`dialog ${wide ? 'dialog-wide' : ''}`} aria-labelledby={titleId} onClick={e => { if (e.target === ref.current && e.clientX && e.clientY) { const r = ref.current.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose(); } }}>
    <header className="dialog-header"><div><h2 id={titleId}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button className="icon-btn" aria-label="關閉對話框" onClick={onClose}><X size={21}/></button></header>
    <div className="dialog-content">{children}</div>
  </dialog>;
}
export function SectionHead({ kicker, title, children, action }) {
  return <header className="section-head"><div>{kicker && <span className="eyebrow">{kicker}</span>}<h2>{title}</h2>{children && <p>{children}</p>}</div>{action}</header>;
}
export function Tag({ children, tone = '' }) { return <span className={`tag ${tone ? `tag-${tone}` : ''}`}>{children}</span>; }
export function Confirm({ title, message, onConfirm, onClose, label = '確認', danger = false }) {
  return <Dialog title={title} onClose={onClose}><p className="confirm-text">{message}</p><div className="dialog-actions"><Button onClick={onClose}>取消</Button><Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>{label}</Button></div></Dialog>;
}
export async function copyText(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  const area = document.createElement('textarea'); area.value = text; document.body.append(area); area.select();
  const result = document.execCommand('copy'); area.remove();
  if (!result) throw new Error('瀏覽器未允許複製，請手動選取文字複製。');
}

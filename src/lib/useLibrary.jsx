import { useEffect, useRef, useState } from 'react';
import { STORAGE_KEY, makeDoc, parseBackup, fingerprint, emptyReview } from './core.mjs';

function initialize() {
  const d = makeDoc();
  const fallback = { schemaVersion: 1, activeId: d.id, documents: [d] };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return { library: raw ? parseBackup(raw) : fallback, error: '', raw: raw || '' };
  } catch (error) {
    return { library: fallback, error: `無法讀取已存資料：${error.message}。原始儲存內容會保留，不會被新稿覆寫。`, raw: '' };
  }
}
export function useLibrary() {
  const [initial] = useState(initialize);
  const [library, setLibrary] = useState(initial.library);
  const [saveState, setSaveState] = useState(initial.error ? 'blocked' : 'saved');
  const [storageError, setStorageError] = useState(initial.error);
  const [conflict, setConflict] = useState(false);
  const [lastSaved, setLastSaved] = useState(null);
  const savedRaw = useRef(initial.raw);
  const live = useRef(library);
  const blocked = useRef(!!initial.error);
  live.current = library;
  blocked.current = !!storageError || conflict;
  function persist(value, force = false) {
    const raw = JSON.stringify(value);
    try {
      // Check again at the write boundary; a storage event may still be queued in another tab.
      if (!force && (localStorage.getItem(STORAGE_KEY) || '') !== savedRaw.current) {
        blocked.current = true; setConflict(true); setSaveState('blocked'); return;
      }
      localStorage.setItem(STORAGE_KEY, raw);
      savedRaw.current = raw; setSaveState('saved'); setLastSaved(new Date());
    } catch { setSaveState('error'); setStorageError('瀏覽器儲存空間不足或禁止儲存。目前修改仍留在此頁，請立刻匯出 JSON 備份，勿關閉頁面。'); }
  }
  useEffect(() => {
    if (blocked.current) return;
    setSaveState('saving');
    const timer = setTimeout(() => persist(library), 450);
    return () => clearTimeout(timer);
  }, [library, conflict, storageError]);
  useEffect(() => {
    function onStorage(e) {
      if ((e.key === STORAGE_KEY || e.key === null) && (e.newValue || '') !== savedRaw.current) { blocked.current = true; setConflict(true); setSaveState('blocked'); }
    }
    function beforeUnload(e) {
      if (blocked.current) { e.preventDefault(); e.returnValue = ''; return; }
      try {
        if ((localStorage.getItem(STORAGE_KEY) || '') !== savedRaw.current) { e.preventDefault(); e.returnValue = ''; return; }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(live.current));
      } catch { e.preventDefault(); e.returnValue = ''; }
    }
    window.addEventListener('storage', onStorage); window.addEventListener('beforeunload', beforeUnload);
    return () => { window.removeEventListener('storage', onStorage); window.removeEventListener('beforeunload', beforeUnload); };
  }, []);
  const doc = library.documents.find(d => d.id === library.activeId) || library.documents[0];
  function updateDoc(patch, targetId = doc.id) {
    setLibrary(previous => ({ ...previous, documents: previous.documents.map(d => {
      if (d.id !== targetId) return d;
      const next = { ...d, ...(typeof patch === 'function' ? patch(d) : patch), updatedAt: new Date().toISOString() };
      if (fingerprint(d) !== fingerprint(next)) next.review = emptyReview();
      return next;
    }) }));
  }
  function updateReview(patch) {
    updateDoc(d => ({ review: { ...d.review, ...(typeof patch === 'function' ? patch(d.review) : patch), fingerprint: fingerprint(d) } }));
  }
  function selectDoc(id) { setLibrary(prev => ({ ...prev, activeId: id })); }
  function addDoc(d = makeDoc()) {
    if (library.documents.length >= 100) throw new Error('最多保留100篇稿件，請先備份並移除不需要的稿件。');
    setLibrary(prev => ({ ...prev, activeId: d.id, documents: [d, ...prev.documents] }));
  }
  function deleteDoc(id) {
    setLibrary(prev => {
      let documents = prev.documents.filter(d => d.id !== id);
      if (!documents.length) documents = [makeDoc()];
      return { ...prev, documents, activeId: prev.activeId === id ? documents[0].id : prev.activeId };
    });
  }
  function loadOtherTab() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) throw new Error('另一頁已移除儲存內容。請先備份本頁，再選擇保留本頁。');
    const data = parseBackup(raw); savedRaw.current = raw; setLibrary(data); setConflict(false); setStorageError('');
  }
  function keepLocal() { setConflict(false); setStorageError(''); persist(live.current, true); }
  function retryStorage() { setStorageError(''); persist(live.current, true); }
  return { library, setLibrary, doc, updateDoc, updateReview, addDoc, deleteDoc, selectDoc, saveState, storageError, conflict, lastSaved, loadOtherTab, keepLocal, retryStorage };
}

import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import HoverTip from './components/HoverTip.jsx';
import { STORAGE_KEY } from './lib/core.mjs';
import { cloud, readRecovery } from './lib/host-bridge.mjs';
import './workbench.css';
import './standalone.css';
import './claude-theme.css';
import './desk.css';
import './atelier.css';

class ErrorBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  backup = () => {
    try {
      const raw = readRecovery(localStorage) || (!cloud && localStorage.getItem(STORAGE_KEY)) || '{}';
      const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = '青報寫作室_緊急原始備份.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch { alert('無法讀取瀏覽器資料。請保留此頁，勿清除瀏覽器儲存空間。'); }
  };
  render() {
    return this.state.failed ? <main style={{ maxWidth: 700, margin: '12vh auto', padding: 30 }}><h1>工作台暫時無法顯示。</h1><p style={{ margin: '18px 0' }}>已儲存的稿件不會被刪除。請先下載原始備份，再重新整理頁面；不要清除瀏覽器資料。</p><div className="button-row"><button className="btn btn-primary" onClick={this.backup}>下載已儲存的原始備份</button><button className="btn btn-secondary" onClick={() => location.reload()}>重新整理</button></div></main> : this.props.children;
  }
}
createRoot(document.getElementById('root')).render(<><ErrorBoundary><App/></ErrorBoundary><HoverTip/></>);

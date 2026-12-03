import React from 'react';
import { ArrowUp, ArrowDown, ArrowUpRight, Settings2 } from 'lucide-react';
import { Field, Button } from './UI.jsx';
import { normalizeProviderOrder, providerDraftStatus, providerTestStatus } from '../lib/provider-order.mjs';

export default function ProviderRelayPanel({ providers=[], order, enabled={}, keys={}, accounts={}, removed={}, readonly=false, saving=false, onMove, onEnabled, onKey, onAccount, onRemove, onTest, testingId, testResults={}, hasUnsavedChanges=false, configVersion }) {
  const ids = normalizeProviderOrder(order,providers), byId = new Map(providers.map(provider => [provider.id,provider]));
  const savedOrder = providers.map(p => p.id);
  const changed = hasUnsavedChanges || ids.some((id,index) => id !== savedOrder[index]) || providers.some(p => (enabled[p.id] ?? p.enabled) !== p.enabled) || [keys,accounts].some(values => Object.values(values).some(value => typeof value === 'string' && value.trim())) || Object.values(removed).some(Boolean);
  const count = providers.filter(p => p.automatic !== false && p.configured && !removed[p.credentialId || p.id] && (enabled[p.id] ?? p.enabled)).length;
  const credentialSlots = new Map();
  for (const id of ids) { const p = byId.get(id), owner = p.credentialId || p.id; if (!credentialSlots.has(owner)) credentialSlots.set(owner, id); }
  if (!providers.length) return <p className="provider-empty" role="status">尚未取得模型設定，請等待載入。</p>;
  return <section className="provider-relay-panel" aria-label={readonly ? '免費模型狀態' : 'API接力管理'}>
    <p className="provider-draft-note" role="status">{readonly ? `${count} 個模型已配置並啟用；此數量不代表連線測試通過。` : `${count} 個模型已配置並啟用${changed ? '（目前草稿）' : '（已儲存設定）'}。同平台模型共用帳號與額度，配置及啟用不代表實測通過。排序及啟用變更儲存後的新任務或續跑生效；目前模型呼叫保持原設定。`}</p>
    {!readonly && onTest && changed && <p className="provider-test-warning" role="status">請先儲存或取消草稿，再測試已保存的連線設定。</p>}
    <div className="provider-grid provider-relay-grid">{ids.map((id,index) => {
      const p = byId.get(id), owner = p.credentialId || id, status = providerDraftStatus(p,enabled,removed), active = enabled[id] ?? p.enabled;
      const test = providerTestStatus(p, testResults[id], { changed, configVersion });
      const testable = !!onTest && p.configured && p.automatic !== false && !saving && !testingId && !changed;
      const testLabel = ({'not-tested':'尚未測試',available:'單次測試通過',quota:'額度或速率受限',busy:'服務忙碌',auth:'憑證或權限無效',config:'設定待檢查',manual:'不加入免費接力',timeout:'連線逾時',transport:'連線失敗',schema:'回覆格式異常',cancelled:'測試已停止'}[test?.status] || '連線測試未完成');
      const state = p.automatic === false ? 'manual' : !active ? 'disabled' : p.configured && !removed[owner] ? 'configured' : 'unconfigured';
      return <article className="provider-card provider-relay-card" key={id} data-provider-id={id} data-provider-state={state}>
        <header><div className="provider-heading"><b><span className="provider-number">{String(index+1).padStart(2,'0')}</span>{p.name}</b></div><span className={active && p.configured && !removed[owner] && p.automatic !== false ? 'configured provider-draft-status' : 'provider-draft-status'}>{status}</span>
        </header>
        <div className="provider-relay-meta"><div className="provider-model-detail"><small>{p.model}</small><span className={'provider-kind kind-'+p.freeKind}>{p.freeLabel || (p.freeKind==='free'?'免費額度':p.freeKind==='card-trial'?'需付款資料 · 僅手動':'限評估／原型')}</span></div>
          {!readonly && <div className="provider-row-controls">
            {p.automatic !== false && <label className="provider-enable"><input type="checkbox" aria-label={`${p.name} 參與接力`} checked={!!active} disabled={saving} onChange={e=>onEnabled?.(id,e.target.checked)}/>參與接力</label>}
            {onTest && <button type="button" className="provider-test-button" aria-label={`${p.name} 測試連線`} disabled={!testable} title={changed ? "請先儲存或取消草稿" : p.automatic === false ? "手動服務不執行自動連線測試" : !p.configured ? "請先儲存有效金鑰" : "只測試這個模型，不啟用接力"} onClick={() => { if (testable) onTest(id); }}>{testingId===id ? "測試中…" : "測試連線"}</button>}
            <div className="provider-order-actions" role="group" aria-label={`${p.name} 接力順序`}><button type="button" aria-label={`${p.name} 上移`} title="接力順序上移" disabled={saving || index===0} onClick={()=>onMove?.(id,-1)}><ArrowUp size={16}/></button><button type="button" aria-label={`${p.name} 下移`} title="接力順序下移" disabled={saving || index===ids.length-1} onClick={()=>onMove?.(id,1)}><ArrowDown size={16}/></button></div>
          </div>}
        </div>
        {!readonly && <div className="provider-test-result" role="status" data-test-status={test.status}><strong>{testLabel}</strong><span>{test.model || p.model}{Number.isFinite(test.latencyMs) ? ` · ${Math.round(test.latencyMs)} ms` : ""}{Number.isInteger(test.httpStatus) ? ` · HTTP ${test.httpStatus}` : ''}</span>{test.checkedAt && <small>測試時間：{test.checkedAt}</small>}{test.description && <p>{test.description}</p>}</div>}
        {p.sharedQuotaLabel && <p className="provider-readonly-limit">{p.sharedQuotaLabel}；{p.credentialId === "claude" ? "依 Anthropic 帳號實際用量計費，系統不查詢帳單或剩餘額度。" : "免費資格依擁有者聲明，系統未查詢帳單或剩餘額度。"}</p>}
        {!readonly && credentialSlots.get(owner) === id && <details className="provider-credentials"><summary>{p.providerName || p.name} 共用金鑰與服務資料{removed[owner] ? ' · 同平台金鑰將移除' : ''}</summary><p>{p.limit}</p><Field label={`${p.providerName || p.name} API 金鑰`}><input type="password" autoComplete="off" disabled={saving} value={keys[owner] || ''} placeholder={p.configured?'留空保留原金鑰':'輸入此服務金鑰'} onChange={e=>onKey?.(owner,e.target.value)}/></Field>{p.requirements?.accountId && <Field label={`${p.providerName || p.name} 帳號 ID`}><input autoComplete="off" disabled={saving} value={accounts[owner]||''} placeholder={p.accountConfigured?'留空保留既有帳號':'32 字元帳號 ID'} onChange={e=>onAccount?.(owner,e.target.value)}/></Field>}<div className="provider-credential-actions"><a href={p.signupUrl} target="_blank" rel="noopener noreferrer">帳號與金鑰入口 <ArrowUpRight size={12}/></a>{p.configured && <button type="button" disabled={saving} onClick={()=>onRemove?.(owner,!removed[owner])}>{removed[owner]?'保留原金鑰':'移除共用金鑰'}</button>}</div></details>}
        {readonly && <p className="provider-readonly-limit">{p.limit}</p>}
      </article>;
    })}</div>
  </section>;
}

export function ProviderSettingsEntry({readonly=false,onOpen}) {
  return <div className="setting-row provider-settings-entry"><div><b>{readonly ? "免費模型狀態" : "API 接力管理"}</b><p>{readonly ? "查看共用免費模型的配置與接力順序。" : "啟用或停用既有模型，調整接力順序；所有變更儲存後才生效。"}</p></div><Button icon={Settings2} onClick={onOpen}>{readonly ? "查看模型" : "管理接力"}</Button></div>;
}

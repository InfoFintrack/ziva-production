import React, { useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import {
  scanJobCard, getClaimAvailability, getAllocations, createAllocation, updateAllocation,
  createStitcher, logPaymentEntry, getCMTRates,
} from '../api';
import { matchStitcher, buildScanLines, lineBlockers } from '../scanMatching';

// Job-card scan for the Cutting (Zain) Payment Log.
// Reads each card with AI, shows a review table, and only saves after "Submit card".
// Reads: worker, PO, received description, received qty, receive date. Rates come from ProdFlow.

const MAX_B64 = 3900000;
const PHONE_REGEX = /^\d{4}-\d{7}$/;
const SPEC = { shirt: 'Shirt', trouser: 'Trouser', dupatta: 'Dupatta' };

async function fileToPages(file) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const src = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
    return src.getPageIndices().map(i => async () => {
      const one = await PDFDocument.create();
      const [page] = await one.copyPages(src, [i]);
      one.addPage(page);
      return { data: await one.saveAsBase64(), media_type: 'application/pdf' };
    });
  }
  return [async () => {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1], media_type: 'image/jpeg' };
  }];
}

const groupKey = l => `${l.po_number}|${l.component}`;

async function availability(po_number, stitcher_code, operation) {
  const r = await getClaimAvailability({ po_number, stitcher_code, department: 'Stitching', operation });
  if (!r.success) throw new Error(r.message || 'Could not check balances.');
  return {
    accepted: Math.min(...r.operations.map(o => Number(o.accepted))),
    claimed: Math.max(...r.operations.map(o => Number(o.claimed))),
    claimable: Math.min(...r.operations.map(o => Number(o.claimable))),
  };
}

export default function ScanJobCards({ stitchers, pos, today, colorFor, onSubmitted, onStitcherAdded }) {
  const [file, setFile] = useState(null);
  const [cards, setCards] = useState([]);
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const patchCard = (page, fn) => setCards(prev => prev.map(c => (c.page === page ? { ...c, ...fn(c) } : c)));

  // Preview: approved rate + what will happen (claim only / record return / new allocation)
  async function plan(card) {
    const code = card.newWorker ? null : card.stitcherCode;
    const rates = {};
    const groups = {};
    for (const l of card.lines) if (l.po_number && l.operation) {
      if (!(l.po_number in rates)) {
        const r = await getCMTRates(`?status=Approved&po_number=${encodeURIComponent(l.po_number)}`);
        rates[l.po_number] = r.success && r.rates.length ? r.rates[0] : null;
      }
      (groups[groupKey(l)] = groups[groupKey(l)] || []).push(l);
    }
    const info = {};
    for (const [k, ls] of Object.entries(groups)) {
      const received = ls.reduce((s, l) => s + Number(l.qty || 0), 0);
      let bal = { accepted: 0, claimed: 0, claimable: 0 };
      let err = null;
      if (code) { try { bal = await availability(ls[0].po_number, code, ls[0].operation); } catch (e) { err = e.message; } }
      const addAccepted = Math.max(0, received - bal.accepted);
      const toClaim = Math.max(0, received - bal.claimed);
      info[k] = { ...bal, received, addAccepted, toClaim, err };
    }
    const lines = card.lines.map(l => {
      const rateRow = rates[l.po_number];
      const rate = rateRow ? Number(rateRow[l.component] || 0) : 0;
      const g = info[groupKey(l)];
      const blocking = [...l.blocking.filter(b => !b.startsWith('No approved rate') && !b.startsWith('Balance'))];
      if (l.po_number && l.operation && !rate) blocking.push('No approved rate for this PO and garment');
      if (g?.err) blocking.push(`Balance check: ${g.err}`);
      return { ...l, rate, blocking, include: l.include && !blocking.length };
    });
    return { lines, groupInfo: info };
  }

  async function readAll() {
    if (!file) return;
    setBusy(true); setError(''); setCards([]);
    try {
      const pages = await fileToPages(file);
      for (let i = 0; i < pages.length; i++) {
        setProgress(`Reading card ${i + 1} of ${pages.length}…`);
        const page = i + 1;
        let card;
        try {
          const { data, media_type } = await pages[i]();
          if (data.length > MAX_B64) throw new Error('Page is too large — rescan at lower quality.');
          let res = await scanJobCard(data, media_type);
          for (let attempt = 1; !res.success && res.retry && attempt <= 6; attempt++) {
            // free AI tier allows only a few pages per minute: wait and try again
            for (let s = 20; s > 0; s--) { setProgress(`Free AI limit reached — card ${i + 1} of ${pages.length}, retrying in ${s}s…`); await new Promise(r => setTimeout(r, 1000)); }
            setProgress(`Reading card ${i + 1} of ${pages.length}…`);
            res = await scanJobCard(data, media_type);
          }
          if (!res.success) throw new Error(res.message || 'Could not read this page.');
          const m = matchStitcher(res.card, stitchers);
          const { lines, skipped } = buildScanLines(res.card, pos, today);
          const firstGarment = lines.find(l => SPEC[l.component])?.component;
          card = {
            page, scan: res.card, match: m, stitcherCode: m.stitcher?.stitcher_code || '',
            newWorker: !m.stitcher, newName: res.card.worker_name || '', newPhone: '',
            newSpec: SPEC[firstGarment] || 'Mixed', lines, skipped, status: 'review',
          };
          card = { ...card, ...(await plan(card)) };
        } catch (e) {
          card = { page, status: 'failed', error: e.message, lines: [], skipped: [] };
        }
        setCards(prev => [...prev, card]);
      }
    } catch (e) {
      setError(e.message || 'Could not open this file.');
    }
    setProgress(''); setBusy(false);
  }

  async function changeWorker(card, value) {
    const next = value === '__new'
      ? { ...card, newWorker: true, stitcherCode: '' }
      : { ...card, newWorker: false, stitcherCode: value };
    patchCard(card.page, () => ({ ...next, status: 'planning' }));
    const p = await plan(next);
    patchCard(card.page, () => ({ ...p, status: 'review' }));
  }

  const editLine = (card, key, field, value) => patchCard(card.page, c => ({
    lines: c.lines.map(l => (l.key === key ? { ...l, [field]: value } : l)),
  }));

  async function submitCard(card) {
    patchCard(card.page, () => ({ status: 'saving', result: null }));
    const done = [];
    try {
      let code = card.stitcherCode;
      if (card.newWorker) {
        if (!card.newName.trim() || !PHONE_REGEX.test(card.newPhone)) throw new Error('Enter the new worker\'s name and phone (0300-1234567).');
        const r = await createStitcher({ name: card.newName.trim(), phone: card.newPhone, specialization: card.newSpec, worker_type: 'Stitching' });
        if (!r.success) throw new Error(r.message || 'Could not add the worker.');
        code = r.stitcher.stitcher_code;
        done.push(`Added worker ${r.stitcher.name} (${code})`);
        onStitcherAdded && onStitcherAdded(r.stitcher);
        patchCard(card.page, () => ({ newWorker: false, stitcherCode: code }));
      }
      if (!code) throw new Error('Choose the worker first.');
      const lines = card.lines.filter(l => l.include && !lineBlockers(l, today).length && !l.result?.ok);
      const groups = {};
      lines.forEach(l => { (groups[groupKey(l)] = groups[groupKey(l)] || []).push(l); });
      const status = {};
      for (const ls of Object.values(groups)) {
        const { po_number, component, operation } = ls[0];
        try {
          const received = ls.reduce((s, l) => s + Number(l.qty), 0);
          let bal = await availability(po_number, code, operation);
          // 1) make ProdFlow's accepted pieces match the card (only ever adds the difference)
          let short = received - bal.accepted;
          if (short > 0) {
            const ar = await getAllocations(`?stitcher_code=${encodeURIComponent(code)}&module_type=Stitching&po_number=${encodeURIComponent(po_number)}`);
            const open = (ar.allocations || [])
              .filter(a => String(a.component).trim().toLowerCase() === component)
              .map(a => ({ id: a.id, left: Number(a.qty_allocated) - Number(a.qty_returned) }))
              .filter(a => a.left > 0);
            for (const a of open) {
              if (short <= 0) break;
              const d = Math.min(a.left, short);
              const u = await updateAllocation({ id: a.id, qty_returned_delta: d, qty_accepted_delta: d, qty_rework_delta: 0, qty_rejected_delta: 0, source: 'scan' });
              if (!u.success) throw new Error(u.message || 'Could not record received pieces.');
              done.push(`PO ${po_number} ${operation}: recorded ${d} received pieces`);
              short -= d;
            }
            if (short > 0) {
              const c = await createAllocation({ po_number, component, stitcher_code: code, qty_allocated: short, allocation_date: ls[0].date, remarks: `From scanned job card (page ${card.page})`, module_type: 'Stitching', source: 'scan' });
              if (!c.success) throw new Error(c.message || 'Could not create the allocation.');
              const u = await updateAllocation({ id: c.allocation.id, qty_returned_delta: short, qty_accepted_delta: short, qty_rework_delta: 0, qty_rejected_delta: 0, source: 'scan' });
              if (!u.success) throw new Error(u.message || 'Allocation created but received pieces could not be recorded.');
              done.push(`PO ${po_number} ${operation}: new allocation of ${short} pieces`);
            }
            bal = await availability(po_number, code, operation);
          }
          // 2) claim only what has not been claimed before (never pays twice)
          let remaining = Math.min(bal.claimable, Math.max(0, received - bal.claimed));
          for (const l of ls) {
            const qty = Math.min(Number(l.qty), remaining);
            if (qty <= 0) { status[l.key] = { ok: true, text: 'Already claimed earlier — skipped' }; continue; }
            const color = colorFor ? colorFor(po_number, 'Stitching', operation) : '';
            const p = await logPaymentEntry({ entry_date: l.date, po_number, stitcher_code: code, department: 'Stitching', operation, qty_claimed: qty, ...(color ? { color } : {}) });
            if (!p.success) throw new Error(p.message || 'Payment entry failed.');
            remaining -= qty;
            status[l.key] = { ok: true, text: qty < Number(l.qty) ? `Claimed ${qty} of ${l.qty}` : `Claimed ${qty}` };
          }
        } catch (e) {
          ls.forEach(l => { if (!status[l.key]) status[l.key] = { ok: false, text: e.message }; });
        }
      }
      const failed = Object.values(status).filter(s => !s.ok).length;
      patchCard(card.page, c => ({
        status: failed ? 'partial' : 'saved',
        lines: c.lines.map(l => (status[l.key] ? { ...l, result: status[l.key] } : l)),
        result: { ok: !failed, text: [...done, failed ? `${failed} row(s) need attention` : 'Card saved'].join(' · ') },
      }));
      onSubmitted && onSubmitted();
    } catch (e) {
      patchCard(card.page, () => ({ status: 'review', result: { ok: false, text: e.message } }));
    }
  }

  const cell = { padding: '8px', borderBottom: '1px solid #d0d7de', fontSize: '13px', verticalAlign: 'top' };
  const head = { ...cell, fontWeight: 700, background: '#f6f8fa', textAlign: 'left' };

  return (
    <div>
      <div className="card" style={{ marginBottom: '16px' }}>
        <h3 style={{ marginTop: 0 }}>Scan Job Cards</h3>
        <p style={{ color: '#59636e', fontSize: '13px', marginTop: 0 }}>
          Upload the scanned stitcher job cards (PDF or photo). Each card is read for the worker, PO, received item,
          received quantity and receive date. Nothing is saved until you check a card and press <b>Submit card</b>.
          Payment is always at ProdFlow's approved rate.
        </p>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={e => { setFile(e.target.files[0] || null); setCards([]); }} disabled={busy} style={{ width: 'auto' }} />
          <button className="btn" style={{ width: 'auto' }} onClick={readAll} disabled={!file || busy}>{busy ? 'Reading…' : 'Read cards'}</button>
          {progress && <span style={{ color: '#59636e', fontSize: '13px' }}>{progress}</span>}
        </div>
        {error && <div className="alert alert-error" style={{ marginTop: '12px' }}>{error}</div>}
      </div>

      {cards.map(card => (
        <div className="card" key={card.page} style={{ marginBottom: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
            <h4 style={{ margin: 0 }}>Page {card.page}{card.scan ? ` — ${card.scan.worker_name || 'name unreadable'}${card.scan.worker_code ? ` (${card.scan.worker_code})` : ''}` : ''}</h4>
            {card.status === 'saved' && <span className="badge badge-accepted">Saved</span>}
            {card.status === 'partial' && <span className="badge badge-partial">Partly saved</span>}
          </div>

          {card.status === 'failed' ? <div className="alert alert-error" style={{ marginTop: '10px' }}>{card.error}</div> : <>
            <div className="form-grid" style={{ marginTop: '12px' }}>
              <div className="form-group">
                <label>Worker in ProdFlow</label>
                <select value={card.newWorker ? '__new' : card.stitcherCode} disabled={['saving', 'saved'].includes(card.status)} onChange={e => changeWorker(card, e.target.value)}>
                  <option value="">— Choose worker —</option>
                  {stitchers.map(s => <option key={s.stitcher_code} value={s.stitcher_code}>{s.stitcher_code} — {s.name}</option>)}
                  <option value="__new">+ Add as new worker</option>
                </select>
                {card.match?.note && !card.newWorker && <small style={{ color: '#9a6700' }}>{card.match.note}</small>}
              </div>
              {card.newWorker && <>
                <div className="form-group"><label>New worker name</label><input value={card.newName} onChange={e => patchCard(card.page, () => ({ newName: e.target.value }))} /></div>
                <div className="form-group"><label>Phone (required)</label><input placeholder="0300-1234567" value={card.newPhone} onChange={e => patchCard(card.page, () => ({ newPhone: e.target.value }))} /></div>
                <div className="form-group"><label>Specialization</label>
                  <select value={card.newSpec} onChange={e => patchCard(card.page, () => ({ newSpec: e.target.value }))}>
                    {['Shirt', 'Trouser', 'Dupatta', 'Mixed'].map(s => <option key={s}>{s}</option>)}
                  </select></div>
              </>}
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr>
                  <th style={head}></th><th style={head}>Sr</th><th style={head}>PO</th><th style={head}>Item</th>
                  <th style={head}>Received qty</th><th style={head}>Receive date</th><th style={head}>Rate</th>
                  <th style={head}>What will happen</th>
                </tr></thead>
                <tbody>
                  {card.lines.map(l => {
                    const g = card.groupInfo?.[groupKey(l)];
                    const blockers = lineBlockers(l, today);
                    const plan = blockers.length ? '—' : card.newWorker
                      ? 'New worker → new allocation → claim'
                      : [g?.addAccepted > 0 ? `record ${g.addAccepted} received` : null, g?.toClaim > 0 ? 'claim' : 'already claimed — skip'].filter(Boolean).join(' → ');
                    const locked = ['saving', 'saved'].includes(card.status) || !!l.result?.ok;
                    const bg = blockers.length ? '#ffebe9' : l.flags.length ? '#fff8c5' : 'transparent';
                    const notes = blockers.length + l.flags.length > 0;
                    return (
                      <React.Fragment key={l.key}>
                      <tr style={{ background: bg }}>
                        <td style={notes ? { ...cell, borderBottom: 'none' } : cell}><input type="checkbox" checked={l.include && !blockers.length} disabled={locked || !!blockers.length} onChange={e => editLine(card, l.key, 'include', e.target.checked)} style={{ width: 'auto' }} /></td>
                        <td style={cell}>{l.sr ?? ''}</td>
                        <td style={cell}>{l.po_number || <span style={{ color: '#cf222e' }}>{l.scannedPo || '?'}</span>}</td>
                        <td style={cell}>{l.operation || '?'}</td>
                        <td style={cell}><input type="number" min="1" value={l.qty} disabled={locked} onChange={e => editLine(card, l.key, 'qty', e.target.value)} style={{ width: '80px' }} /></td>
                        <td style={cell}><input type="date" max={today} value={l.date} disabled={locked} onChange={e => editLine(card, l.key, 'date', e.target.value)} style={{ width: '150px' }} /></td>
                        <td style={cell}>{l.rate ? `PKR ${l.rate}` : '—'}</td>
                        <td style={cell}>{l.result ? <span style={{ color: l.result.ok ? '#1a7f37' : '#cf222e' }}>{l.result.text}</span> : plan}</td>
                      </tr>
                      {notes && <tr style={{ background: bg }}><td style={cell}></td><td style={{ ...cell, fontSize: '12px' }} colSpan={7}>
                        {blockers.map(b => <div key={b} style={{ color: '#cf222e' }}>✕ {b}</div>)}
                        {l.flags.map(f => <div key={f} style={{ color: '#9a6700' }}>⚠ {f}</div>)}
                      </td></tr>}
                      </React.Fragment>
                    );
                  })}
                  {!card.lines.length && <tr><td style={cell} colSpan={8}>No received rows found on this card.</td></tr>}
                </tbody>
              </table>
            </div>
            {card.skipped?.length > 0 && <p style={{ color: '#59636e', fontSize: '12px' }}>Not received yet (ignored): {card.skipped.map(s => `Sr ${s.sr ?? '?'} PO ${s.po || '?'}`).join(', ')}</p>}
            {card.result && <div className={`alert ${card.result.ok ? 'alert-success' : 'alert-warning'}`} style={{ marginTop: '10px' }}>{card.result.text}</div>}
            {card.status !== 'saved' && (
              <button className="btn btn-success" style={{ width: 'auto', marginTop: '10px' }}
                disabled={['saving', 'planning'].includes(card.status) || !card.lines.some(l => l.include && !lineBlockers(l, today).length && !l.result?.ok)}
                onClick={() => submitCard(card)}>
                {card.status === 'saving' ? 'Saving…' : 'Submit card'}
              </button>
            )}
          </>}
        </div>
      ))}
    </div>
  );
}

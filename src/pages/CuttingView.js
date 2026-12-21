/* eslint-disable react-hooks/exhaustive-deps */
import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import { submitAcceptance, getRecords, getDropdowns, getPOs, submitCMTRate, getCMTRates, approveCMTRate, getStitchers, createStitcher, updateStitcher, logPaymentEntry, getPaymentEntries, getAllocations } from '../api';
import { ColourInput } from './PPView';
import ProdFlowLogo from '../components/ProdFlowLogo';
import PoweredByFintrack from '../components/PoweredByFintrack';
import {groupAllocations,prepareBulkClaims} from '../bulkClaims';
import ClaimAvailabilityNotice from '../components/ClaimAvailabilityNotice';
import useClaimAvailability from '../useClaimAvailability';
import ScanJobCards from '../components/ScanJobCards';
import { getScanAccess } from '../api';

// ── CMT Rate form constants ──────────────────────────────────────────────────

const ALL_RATE_KEYS = [
  'cutting', 'shirt', 'trouser', 'trouser_safety', 'dupatta', 'patching',
  'fs_clipping', 'fs_heming', 'fs_tussling', 'fs_pressing',
  'ft_clipping', 'ft_heming', 'ft_pressing', 'ft_patching',
  'fd_heming', 'fd_tussling', 'fd_pressing', 'fd_patching',
  'quality_packing',
];

const EMPTY_CMT_FORM = {
  po_number: '',
  color_design: '',
  remarks: '',
  cutting: '', shirt: '', trouser: '', trouser_safety: '', dupatta: '', patching: '',
  fs_clipping: '', fs_heming: '', fs_tussling: '', fs_pressing: '',
  ft_clipping: '', ft_heming: '', ft_pressing: '', ft_patching: '',
  fd_heming: '', fd_tussling: '', fd_pressing: '', fd_patching: '',
  quality_packing: '',
};

const SEC_B = [
  { key: 'cutting',  label: 'Cutting' },
  { key: 'shirt',    label: 'Shirt' },
  { key: 'trouser',  label: 'Trouser' },
  { key: 'trouser_safety', label: 'Safety Trouser' },
  { key: 'dupatta',  label: 'Dupatta' },
  { key: 'patching', label: 'Patching' },
];

const SEC_C_SHIRT   = [
  { key: 'fs_clipping', label: 'Clipping' },
  { key: 'fs_heming',   label: 'Heming' },
  { key: 'fs_tussling', label: 'Tussling' },
  { key: 'fs_pressing', label: 'Pressing' },
];
const SEC_C_TROUSER = [
  { key: 'ft_clipping', label: 'Clipping' },
  { key: 'ft_heming',   label: 'Heming' },
  { key: 'ft_pressing', label: 'Pressing' },
  { key: 'ft_patching', label: 'Patching' },
];
const SEC_C_DUPATTA = [
  { key: 'fd_heming',   label: 'Heming' },
  { key: 'fd_tussling', label: 'Tussling' },
  { key: 'fd_pressing', label: 'Pressing' },
  { key: 'fd_patching', label: 'Patching' },
];

// ── Stitcher constants ───────────────────────────────────────────────────────
const PHONE_REGEX = /^\d{4}-\d{7}$/;
const SPECIALIZATIONS = ['Shirt', 'Trouser', 'Dupatta', 'Mixed'];


const EMPTY_STITCHER_FORM = {
  name: '', phone: '', cnic: '', specialization: '', date_joined: '',
};

// ── Payment Log constants ────────────────────────────────────────────────────

const PL_TODAY = new Date().toISOString().split('T')[0];

const PL_DEPARTMENTS = ['Stitching', 'Cutting', 'Finishing Shirt', 'Finishing Trouser', 'Finishing Dupatta'];

const PL_OPERATION_OPTIONS = {
  'Stitching':          ['Shirt', 'Trouser', 'Dupatta', 'Shirt Patching', 'Trouser Patching', 'Dupatta Patching', 'Trouser Safety'],
  'Cutting':            ['Shirt', 'Trouser', 'Dupatta'],
  'Finishing Shirt':    ['Clipping', 'Heming', 'Tussling', 'Pressing'],
  'Finishing Trouser':  ['Clipping', 'Heming', 'Pressing', 'Patching'],
  'Finishing Dupatta':  ['Heming', 'Tussling', 'Pressing', 'Patching'],
};

const PL_DEPT_OP_TO_RATE_FIELD = {
  'Stitching|Shirt':              'shirt',
  'Stitching|Trouser':            'trouser',
  'Stitching|Dupatta':            'dupatta',
  'Stitching|Shirt Patching': 'patching',
  'Stitching|Trouser Patching': 'patching',
  'Stitching|Trouser Safety':   'trouser_safety',
  'Stitching|Dupatta Patching':           'patching',
  'Cutting|Shirt':                'cutting',
  'Cutting|Trouser':              'cutting',
  'Cutting|Dupatta':              'cutting',
  'Cutting|Patching':             'patching',
  'Finishing Shirt|Clipping':     'fs_clipping',
  'Finishing Shirt|Heming':       'fs_heming',
  'Finishing Shirt|Tussling':     'fs_tussling',
  'Finishing Shirt|Pressing':     'fs_pressing',
  'Finishing Trouser|Clipping':   'ft_clipping',
  'Finishing Trouser|Heming':     'ft_heming',
  'Finishing Trouser|Pressing':   'ft_pressing',
  'Finishing Trouser|Patching':   'ft_patching',
  'Finishing Dupatta|Heming':     'fd_heming',
  'Finishing Dupatta|Tussling':   'fd_tussling',
  'Finishing Dupatta|Pressing':   'fd_pressing',
  'Finishing Dupatta|Patching':   'fd_patching',
};

const PL_EMPTY_FORM = {
  payroll_week: '',
  entry_date:    PL_TODAY,
  po_number:     '',
  stitcher_code: '',
  department:    '',
  operation:     '',
  qty_claimed:   '',
  color:         '',
  remarks:       '',
};

function deriveColor(pos, po_number, department, operation) {
  const po = pos.find(p => p.po_number === po_number);
  if (!po || !department) return '';
  if (department === 'Stitching') {
    if (operation === 'Shirt')   return po.shirt_colour  || '';
    if (operation === 'Trouser') return po.trouser_colour || '';
    if (operation === 'Dupatta') return po.dupatta_colour || '';
    return '';
  }
  if (department.includes('Shirt'))   return po.shirt_colour  || '';
  if (department.includes('Trouser')) return po.trouser_colour || '';
  if (department.includes('Dupatta')) return po.dupatta_colour || '';
  return '';
}

function componentToDeptOp(component) {
  switch ((component || '').toLowerCase()) {
    case 'shirt':    return { dept: 'Stitching', op: 'Shirt' };
    case 'trouser':  return { dept: 'Stitching', op: 'Trouser' };
    case 'dupatta':  return { dept: 'Stitching', op: 'Dupatta' };
    case 'shirt patching': return { dept: 'Stitching', op: 'Shirt Patching' };
    case 'trouser patching': return { dept: 'Stitching', op: 'Trouser Patching' };
    case 'trouser safety':   return { dept: 'Stitching', op: 'Trouser Safety' };
    case 'dupatta patching': return { dept: 'Stitching', op: 'Dupatta Patching' };
    default:         return { dept: '', op: '' };
  }
}

function PaymentStatusBadge({ status }) {
  const cfg = {
    Pending:  { bg: '#fef3c7', color: '#9a6700' },
    Verified: { bg: '#dbeafe', color: '#4a7cc9' },
    Paid:     { bg: '#dcfce7', color: '#1a7f37' },
  };
  const s = cfg[status] || cfg.Pending;
  return (
    <span style={{
      padding: '3px 10px', borderRadius: '20px', fontSize: '12px',
      fontWeight: '700', textTransform: 'uppercase', background: s.bg, color: s.color,
    }}>
      {status || 'Pending'}
    </span>
  );
}

// ── Helpers ─────────────────────────────────────────────────────────────────

const isStitchingWorker = (worker) =>
  !worker.worker_type || worker.worker_type === 'Stitching';
const hasPOComponentQty = (po, component) =>
  Number(po?.[`${component.toLowerCase()}_qty`] || 0) > 0;

const sectionHeader = (text) => (
  <div style={{
    marginTop: '24px',
    marginBottom: '12px',
    paddingBottom: '8px',
    borderBottom: '1px solid #d0d7de',
  }}>
    <p style={{
      fontSize: '13px',
      fontWeight: '700',
      color: '#1f2328',
      textTransform: 'uppercase',
      letterSpacing: '0.5px',
      margin: 0,
    }}>
      {text}
    </p>
  </div>
);

const subHeader = (text) => (
  <p style={{
    fontSize: '12px',
    fontWeight: '600',
    color: '#59636e',
    textTransform: 'uppercase',
    letterSpacing: '0.4px',
    marginTop: '16px',
    marginBottom: '8px',
  }}>
    {text}
  </p>
);

const getCMTStatusBadge = (status) => {
  switch (status) {
    case 'Draft':            return { cls: 'badge badge-pending', style: undefined };
    case 'Pending_Accounts': return { cls: 'badge badge-issued',  style: undefined };
    case 'Pending_CEO':      return { cls: 'badge', style: { background: '#9a6700', color: 'white' } };
    case 'Approved':         return { cls: 'badge', style: { background: '#1a7f37', color: 'white' } };
    case 'Rejected':         return { cls: 'badge', style: { background: '#cf222e', color: 'white' } };
    default:                 return { cls: 'badge badge-pending', style: undefined };
  }
};

// ── Component ────────────────────────────────────────────────────────────────

function CuttingView({ user, onLogout }) {
  // ── Existing acceptance state (unchanged) ──────────────────────────────
  const [records, setRecords] = useState([]);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [dropdowns, setDropdowns] = useState({ fabricConditions: [] });
  const [form, setForm] = useState({
    qtyReceived: '',
    fabricCondition: '',
    acceptanceRemarks: ''
  });
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState(null);
  const [tab, setTab] = useState('pending');

  // ── Top-level tab state ────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState('acceptance');

  // ── CMT Rates state ────────────────────────────────────────────────────
  const [activePOs, setActivePOs] = useState([]);
  const [posLoadError, setPosLoadError] = useState(null);
  const [cmtForm, setCMTForm] = useState(EMPTY_CMT_FORM);
  const [colorDesignLocked, setColorDesignLocked] = useState(false);
  const [cmtSubmitting, setCMTSubmitting] = useState(false);
  const [cmtMessage, setCMTMessage] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [submissionsLoading, setSubmissionsLoading] = useState(false);
  const [editingRateId, setEditingRateId] = useState(null);
  const cmtFormRef    = useRef(null);
  const cmtColourRef  = useRef(null);

  // ── Stitchers state ────────────────────────────────────────────────────
  const [stitchers, setStitchers] = useState([]);
  const [stitchersLoading, setStitchersLoading] = useState(false);
  const [stitcherForm, setStitcherForm] = useState(EMPTY_STITCHER_FORM);
  const [stitcherSubmitting, setStitcherSubmitting] = useState(false);
  const [stitcherMessage, setStitcherMessage] = useState(null);
  const [stitcherPhoneError, setStitcherPhoneError] = useState('');
  const [stitcherSearch, setStitcherSearch] = useState('');
  const [stitcherStatusFilter, setStitcherStatusFilter] = useState('Active');

  // Stitcher edit modal
  const [stEditModal, setStEditModal] = useState(null);
  const [stEditForm, setStEditForm] = useState({ name: '', phone: '', specialization: '', status: 'Active' });
  const [stEditSaving, setStEditSaving] = useState(false);
  const [stEditErr, setStEditErr] = useState(null);

  // ── Payment Log state ──────────────────────────────────────────────────
  const [plPos,            setPlPos]            = useState([]);
  const [plApprovedSet,    setPlApprovedSet]    = useState(new Set());
  const [plStitchers,      setPlStitchers]      = useState([]);
  const [plDataLoading,    setPlDataLoading]    = useState(false);
  const [plPoRateData,     setPlPoRateData]     = useState(null);
  const [plRateLoading,    setPlRateLoading]    = useState(false);
  const [plRateError,      setPlRateError]      = useState('');
  const [plForm,           setPlForm]           = useState(PL_EMPTY_FORM);
  const [plSubmitting,     setPlSubmitting]     = useState(false);
  const [plFormMsg,        setPlFormMsg]        = useState(null);
  const [plEntries,        setPlEntries]        = useState([]);
  const [plEntriesLoading, setPlEntriesLoading] = useState(false);
  const [plSubTab,         setPlSubTab]         = useState('log');
  // Job-card scan tab: shown only when Vercel SCAN_UPLOAD_USERS includes this login
  const [scanAllowed,      setScanAllowed]      = useState(false);
  useEffect(() => { getScanAccess().then(r => setScanAllowed(!!r?.allowed)).catch(() => {}); }, []);
  const [plSelectedOps,    setPlSelectedOps]    = useState([]);
  const [claimRefresh, setClaimRefresh] = useState(0);
  const claimStatus = useClaimAvailability(plForm.po_number, plForm.stitcher_code, plForm.department, plSelectedOps, claimRefresh);
  const claimReady = claimStatus.rows.length === plSelectedOps.length && plSelectedOps.length > 0
    && !claimStatus.loading && !claimStatus.error && Number(plForm.qty_claimed) > 0
    && Number(plForm.qty_claimed) <= claimStatus.limit;

  // ── Stitcher Dashboard state ───────────────────────────────────────────
  const [sdStitcher,  setSdStitcher]  = useState('');
  const [sdDateFrom,  setSdDateFrom]  = useState('');
  const [sdDateTo,    setSdDateTo]    = useState('');
  const [sdLoading,   setSdLoading]   = useState(false);
  const [sdEntries,   setSdEntries]   = useState([]);
  const [sdLoaded,    setSdLoaded]    = useState(false);

  // ── Bulk Entry state ───────────────────────────────────────────────────
  const [plEntryMode,    setPlEntryMode]    = useState('single');
  const [bulkStitcher,   setBulkStitcher]   = useState('');
  const [bulkLoading,    setBulkLoading]    = useState(false);
  const [bulkRows,       setBulkRows]       = useState([]);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkMsg,        setBulkMsg]        = useState(null);
  const [bulkProgress,   setBulkProgress]   = useState('');

  // ── Data loaders ───────────────────────────────────────────────────────

  useEffect(() => {
    loadData();
    loadActivePOs();
    loadSubmissions();
    loadStitchers();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [recordsRes, dropdownsRes] = await Promise.all([
        getRecords(),
        getDropdowns()
      ]);
      if (recordsRes.success) {
        setRecords(recordsRes.records.reverse());
      }
      if (dropdownsRes.success) {
        setDropdowns({ fabricConditions: dropdownsRes.fabricConditions });
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Failed to load records.' });
    }
    setLoading(false);
  };

  const loadActivePOs = async () => {
    setPosLoadError(null);
    try {
      const res = await getPOs();
      if (res.success) {
        setActivePOs(res.pos.filter(p => p.status === 'Active'));
      } else {
        setPosLoadError('Failed to load POs. Please refresh the page.');
      }
    } catch {
      setPosLoadError('Failed to load POs. Please refresh the page.');
    }
  };

  const loadSubmissions = async () => {
    setSubmissionsLoading(true);
    try {
      const res = await getCMTRates();
      if (res.success) {
        // API has no ?submitted_by= filter — filter client-side by name
        setSubmissions(res.rates.filter(r => r.submitted_by === user.name));
      }
    } catch {
      // silently fail — table will remain empty
    }
    setSubmissionsLoading(false);
  };

  // ── Existing acceptance handlers (unchanged) ───────────────────────────

  const pendingRecords   = records.filter(r => r.Issue_Status === 'Issued' && !r.Acceptance_Status && r.Receiving_Vendor === 'Cutting');
  const completedRecords = records.filter(r => r.Acceptance_Status);
  const historyRecords   = records.filter(r => r.Accepted_By === user.name);

  const handleSelect = (record) => {
    setSelectedRecord(record);
    setForm({ qtyReceived: '', fabricCondition: '', acceptanceRemarks: '' });
    setMessage(null);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm(prev => ({ ...prev, [name]: value }));
  };

  const getDiscrepancyPreview = () => {
    if (!selectedRecord || !form.qtyReceived) return null;
    const diff = Number(selectedRecord.Qty_Issued) - Number(form.qtyReceived);
    return diff;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.qtyReceived || !form.fabricCondition) {
      setMessage({ type: 'error', text: 'Please fill all required fields.' });
      return;
    }
    setSubmitting(true);
    setMessage(null);
    try {
      const result = await submitAcceptance({
        recordId: selectedRecord.Record_ID,
        qtyReceived: form.qtyReceived,
        fabricCondition: form.fabricCondition,
        acceptanceRemarks: form.acceptanceRemarks,
        acceptedBy: user.name
      });
      if (result.success) {
        let msg = `✓ Accepted successfully!`;
        if (result.discrepancy > 0) {
          msg = `⚠ Accepted with discrepancy of ${result.discrepancy} ${selectedRecord.Unit}. Status: ${result.acceptanceStatus}`;
        }
        setMessage({ type: result.discrepancy > 0 ? 'warning' : 'success', text: msg });
        setSelectedRecord(null);
        loadData();
      } else {
        setMessage({ type: 'error', text: result.message });
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Submission failed. Please try again.' });
    }
    setSubmitting(false);
  };

  const getStatusBadge = (status) => {
    const map = {
      'Issued': 'badge-issued',
      'Accepted': 'badge-accepted',
      'Partial': 'badge-partial',
      'Rejected': 'badge-rejected'
    };
    return `badge ${map[status] || 'badge-pending'}`;
  };

  const discrepancyPreview = getDiscrepancyPreview();

  // ── CMT Rates handlers ─────────────────────────────────────────────────

  const handlePOSelect = (e) => {
    const val = e.target.value;
    const selected = activePOs.find(p => p.po_number === val);
    if (selected) {
      const hasColor = !!selected.color_design;
      setCMTForm(prev => ({
        ...prev,
        po_number: val,
        color_design: selected.color_design || '',
      }));
      setColorDesignLocked(hasColor);
    } else {
      setCMTForm(prev => ({ ...prev, po_number: val, color_design: '' }));
      setColorDesignLocked(false);
    }
  };

  const handleCMTChange = (e) => {
    const { name, value } = e.target;
    setCMTForm(prev => ({ ...prev, [name]: value }));
  };

  // Live total — recalculated on every render from current cmtForm
  const cmtTotal = ALL_RATE_KEYS.reduce(
    (sum, k) => sum + (Number(cmtForm[k]) || 0),
    0
  );

  const handleEditRate = (r) => {
    const prefilledForm = {
      po_number:    r.po_number,
      color_design: r.color_design || '',
      remarks:      r.remarks || '',
    };
    ALL_RATE_KEYS.forEach(k => {
      prefilledForm[k] = r[k] != null ? String(r[k]) : '0';
    });
    setCMTForm(prefilledForm);
    setColorDesignLocked(!!r.color_design);
    setEditingRateId(r.id);
    setCMTMessage(null);
    if (cmtFormRef.current) {
      cmtFormRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleCancelEdit = () => {
    setEditingRateId(null);
    setCMTForm(EMPTY_CMT_FORM);
    setColorDesignLocked(false);
    setCMTMessage(null);
  };

  const handleCMTSubmit = async (e) => {
    e.preventDefault();
    if (!cmtForm.po_number) {
      setCMTMessage({ type: 'error', text: 'PO Number is required.' });
      return;
    }
    // Validate colour field if visible and filled
    if (!colorDesignLocked && cmtForm.color_design && cmtColourRef.current) {
      const colourValid = cmtColourRef.current.validate();
      if (!colourValid) {
        setCMTMessage({ type: 'error', text: 'Please enter a full colour/design name, e.g. Red or Navy Blue (at least 3 characters).' });
        return;
      }
    }

    const hasAnyRate = ALL_RATE_KEYS.some(k => Number(cmtForm[k]) > 0);
    if (!hasAnyRate) {
      setCMTMessage({ type: 'error', text: 'At least one rate field must be greater than 0.' });
      return;
    }

    setCMTSubmitting(true);
    setCMTMessage(null);

    try {
      if (editingRateId) {
        const payload = { id: editingRateId, action: 'resubmit', color_design: cmtForm.color_design || null };
        ALL_RATE_KEYS.forEach(k => { payload[k] = cmtForm[k] !== '' ? Number(cmtForm[k]) : 0; });
        const res = await approveCMTRate(payload);
        if (res.success) {
          setCMTMessage({ type: 'success', text: res.message || '✓ Revision submitted for approval; approved versions remain locked.' });
          setCMTForm(EMPTY_CMT_FORM);
          setColorDesignLocked(false);
          setEditingRateId(null);
          loadSubmissions();
        } else {
          setCMTMessage({ type: 'error', text: res.message || 'Update failed.' });
        }
      } else {
        const payload = {
          po_number:    cmtForm.po_number,
          color_design: cmtForm.color_design || undefined,
          remarks:      cmtForm.remarks      || undefined,
          status:       'Pending_Accounts',
        };
        ALL_RATE_KEYS.forEach(k => { payload[k] = cmtForm[k] !== '' ? Number(cmtForm[k]) : 0; });
        const res = await submitCMTRate(payload);
        if (res.success) {
          setCMTMessage({
            type: 'success',
            text: `✓ CMT rates for ${cmtForm.po_number} submitted successfully. Pending Accounts review.`,
          });
          setCMTForm(EMPTY_CMT_FORM);
          setColorDesignLocked(false);
          loadSubmissions();
        } else {
          setCMTMessage({ type: 'error', text: res.message || 'Submission failed.' });
        }
      }
    } catch {
      setCMTMessage({ type: 'error', text: 'Submission failed. Please try again.' });
    }
    setCMTSubmitting(false);
  };

  // ── Stitcher handlers ──────────────────────────────────────────────────

  const loadStitchers = async () => {
    setStitchersLoading(true);
    try {
      const res = await getStitchers();
      if (res.success) setStitchers(res.stitchers.filter(isStitchingWorker));
    } catch { /* silently fail */ }
    setStitchersLoading(false);
  };

  const handleStitcherFormChange = (e) => {
    const { name, value } = e.target;
    setStitcherForm(prev => ({ ...prev, [name]: value }));
  };

  const handlePhoneChange = (e) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 11);
    let formatted = digits;
    if (digits.length > 4) {
      formatted = digits.slice(0, 4) + '-' + digits.slice(4);
    }
    setStitcherForm(prev => ({ ...prev, phone: formatted }));
    if (stitcherPhoneError) setStitcherPhoneError('');
  };

  const handleCNICChange = (e) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 13);
    let formatted = digits;
    if (digits.length > 5) {
      formatted = digits.slice(0, 5) + '-' + digits.slice(5);
    }
    if (digits.length > 12) {
      formatted = digits.slice(0, 5) + '-' + digits.slice(5, 12) + '-' + digits.slice(12);
    }
    setStitcherForm(prev => ({ ...prev, cnic: formatted }));
  };

  const handleStitcherSubmit = async (e) => {
    e.preventDefault();
    // Phone validation
    if (!stitcherForm.phone || !PHONE_REGEX.test(stitcherForm.phone)) {
      setStitcherPhoneError('Phone number required in format XXXX-XXXXXXX');
      return;
    }
    setStitcherSubmitting(true);
    setStitcherMessage(null);
    try {
      const res = await createStitcher({
        name:           stitcherForm.name,
        phone:          stitcherForm.phone,
        cnic:           stitcherForm.cnic  || undefined,
        specialization: stitcherForm.specialization,
        date_joined:    stitcherForm.date_joined || undefined,
        worker_type:    'Stitching',
      });
      if (res.success) {
        setStitcherMessage({ type: 'success', text: `✓ Stitcher ${res.stitcher.stitcher_code} — ${res.stitcher.name} added successfully.` });
        setStitcherForm(EMPTY_STITCHER_FORM);
        setStitcherPhoneError('');
        loadStitchers();
      } else {
        setStitcherMessage({ type: 'error', text: res.message || 'Failed to add stitcher.' });
      }
    } catch {
      setStitcherMessage({ type: 'error', text: 'Submission failed. Please try again.' });
    }
    setStitcherSubmitting(false);
  };

  const filteredStitchers = stitchers.filter(s => {
    const matchSearch = !stitcherSearch.trim() ||
      s.name?.toLowerCase().includes(stitcherSearch.toLowerCase()) ||
      s.stitcher_code?.toLowerCase().includes(stitcherSearch.toLowerCase());
    const matchStatus = stitcherStatusFilter === 'All' || s.status === stitcherStatusFilter;
    return matchSearch && matchStatus;
  });

  // ── Payment Log data loaders ──────────────────────────────────────────

  const plLoadDropdowns = async () => {
    setPlDataLoading(true);
    try {
      const [posRes, ratesRes, stitchersRes] = await Promise.all([
        getPOs(),
        getCMTRates('?status=Approved'),
        getStitchers(true),
      ]);
      if (posRes.success)       setPlPos(posRes.pos);
      if (ratesRes.success)     setPlApprovedSet(new Set(ratesRes.rates.map(r => r.po_number)));
      if (stitchersRes.success) setPlStitchers(stitchersRes.stitchers.filter(isStitchingWorker));
    } catch { /* silently fail */ }
    setPlDataLoading(false);
  };

  const plLoadMyEntries = async () => {
    setPlEntriesLoading(true);
    try {
      const res = await getPaymentEntries(`?submitted_by=${encodeURIComponent(user.name)}`);
      if (res.success) setPlEntries(res.payments);
    } catch { /* silently fail */ }
    setPlEntriesLoading(false);
  };

  useEffect(() => {
    plLoadDropdowns();
    plLoadMyEntries();
  }, []);

  useEffect(() => {
    const requestedPO = plForm.po_number;
    if (!requestedPO) {
      setPlPoRateData(null);
      setPlRateError('');
      setPlRateLoading(false);
      return;
    }
    let isCurrentRequest = true;
    setPlRateLoading(true);
    setPlPoRateData(null);
    setPlRateError('');
    getCMTRates(`?status=Approved&po_number=${encodeURIComponent(requestedPO)}`)
      .then(res => {
        if (!isCurrentRequest) return;
        const matchingRate = res.success && Array.isArray(res.rates)
          ? res.rates.find(rate => rate.po_number === requestedPO && rate.status === 'Approved')
          : null;
        if (matchingRate) {
          setPlPoRateData(matchingRate);
        } else {
          setPlRateError('No approved rate found for this PO');
        }
      })
      .catch(() => {
        if (isCurrentRequest) setPlRateError('Rate lookup failed');
      })
      .finally(() => {
        if (isCurrentRequest) setPlRateLoading(false);
      });
    return () => { isCurrentRequest = false; };
  }, [plForm.po_number]);

  // Payment Log derived values
  const plEligiblePOs = plPos.filter(p => p.status === 'Active' && plApprovedSet.has(p.po_number));
  const selectedPaymentPO = plPos.find(p => p.po_number === plForm.po_number);
  const plDepartments = PL_DEPARTMENTS.filter(d =>
    !plForm.po_number ||
    !d.includes('Dupatta') ||
    hasPOComponentQty(selectedPaymentPO, 'dupatta')
  );
  const plOperations = (PL_OPERATION_OPTIONS[plForm.department] || []).filter(op =>
    !plForm.po_number ||
    op !== 'Dupatta' ||
    hasPOComponentQty(selectedPaymentPO, 'dupatta')
  );

  // Multi-op derived values: per-op rates and combined total
  // For Cutting dept, all ops share the same 'cutting' rate, so group them into one line
  const plOpRates = (() => {
    if (plForm.department === 'Cutting' && plSelectedOps.length > 0) {
      const rf = plPoRateData ? PL_DEPT_OP_TO_RATE_FIELD[`Cutting|${plSelectedOps[0]}`] : null;
      const rate = rf && plPoRateData ? Number(plPoRateData[rf] || 0) : 0;
      const qty = Number(plForm.qty_claimed) || 0;
      return [{ op: plSelectedOps.join(', '), rate, amount: rate * qty }];
    }
    return plSelectedOps.map(op => {
      const rf = plPoRateData ? PL_DEPT_OP_TO_RATE_FIELD[`${plForm.department}|${op}`] : null;
      const rate = rf && plPoRateData ? Number(plPoRateData[rf] || 0) : 0;
      const qty = Number(plForm.qty_claimed) || 0;
      return { op, rate, amount: rate * qty };
    });
  })();
  const plCombinedTotal = plOpRates.reduce((s, r) => s + r.amount, 0);


  const plHandleFormChange = (e) => {
    const { name, value } = e.target;
    const patch = { [name]: value };
    if (name === 'department') {
      patch.operation = '';
      setPlSelectedOps([]);
    }
    if (name === 'po_number') {
      const nextPO = plPos.find(p => p.po_number === value);
      const nextHasDupatta = hasPOComponentQty(nextPO, 'dupatta');
      if (!nextHasDupatta && (plForm.department.includes('Dupatta') || plSelectedOps.includes('Dupatta'))) {
        patch.department = '';
        patch.operation = '';
        setPlSelectedOps([]);
      }
    }
    if (['po_number', 'department'].includes(name)) {
      const newPO   = name === 'po_number'  ? value : plForm.po_number;
      const newDept = name === 'department' ? value : plForm.department;
      patch.color = deriveColor(plPos, newPO, newDept, '');
    }
    setPlForm(prev => ({ ...prev, ...patch }));
    if (plFormMsg) setPlFormMsg(null);
  };

  const plToggleOp = (op) => {
    setPlSelectedOps(prev =>
      prev.includes(op) ? prev.filter(o => o !== op) : [...prev, op]
    );
    if (plFormMsg) setPlFormMsg(null);
  };

  const plHandleSubmit = async (e) => {
    e.preventDefault();
    if (!plForm.po_number || !plForm.stitcher_code || !plForm.department || !plForm.qty_claimed) {
      setPlFormMsg({ type: 'error', text: 'All required fields must be filled.' });
      return;
    }
    if (plSelectedOps.length === 0) {
      setPlFormMsg({ type: 'error', text: 'Select at least one operation.' });
      return;
    }
    if (plRateError || !plPoRateData) {
      setPlFormMsg({ type: 'error', text: 'Cannot submit — no approved rate found for this PO.' });
      return;
    }
    if (!claimReady) {
      setPlFormMsg({ type: 'error', text: claimStatus.error || `Only ${claimStatus.limit} pieces are claimable across the selected operations. Check the accepted balance above.` });
      return;
    }
    // Validate each selected op has a valid rate
    for (const op of plSelectedOps) {
      const rf = PL_DEPT_OP_TO_RATE_FIELD[`${plForm.department}|${op}`];
      const rate = rf ? Number(plPoRateData[rf] || 0) : 0;
      if (!rate) {
        setPlFormMsg({ type: 'error', text: `No rate found for ${plForm.department} — ${op}. Check CMT rates.` });
        return;
      }
    }
    setPlSubmitting(true);
    setPlFormMsg(null);
    let submitted = 0;
    const failures = [];

    // For Cutting dept, all ops share the same rate — submit ONE entry with combined component
    if (plForm.department === 'Cutting') {
      try {
        const color = deriveColor(plPos, plForm.po_number, plForm.department, plSelectedOps[0]);
        const res = await logPaymentEntry({
          entry_date:    plForm.entry_date || PL_TODAY,
          po_number:     plForm.po_number,
          stitcher_code: plForm.stitcher_code,
          department:    plForm.department,
          operation:     plSelectedOps.join(', '),
          qty_claimed:   Number(plForm.qty_claimed),
          payroll_week: plForm.payroll_week || undefined,
          ...(color            ? { color }            : {}),
          ...(plForm.remarks   ? { remarks: plForm.remarks } : {}),
        });
        if (res.success) submitted++;
        else failures.push(`${plSelectedOps.join(', ')}: ${res.message || res.error || 'Payment was not accepted.'}`);
      } catch (error) {
        failures.push(`${plSelectedOps.join(', ')}: ${error.message || 'Request failed.'}`);
      }
    } else {
      // For other depts (Stitching, Finishing), each op has a different rate — submit separately
      for (const op of plSelectedOps) {
        try {
          const color = deriveColor(plPos, plForm.po_number, plForm.department, op);
          const res = await logPaymentEntry({
            entry_date:    plForm.entry_date || PL_TODAY,
            po_number:     plForm.po_number,
            stitcher_code: plForm.stitcher_code,
            department:    plForm.department,
            operation:     op,
            qty_claimed:   Number(plForm.qty_claimed),
          payroll_week: plForm.payroll_week || undefined,
            ...(color            ? { color }            : {}),
            ...(plForm.remarks   ? { remarks: plForm.remarks } : {}),
          });
          if (res.success) submitted++;
          else failures.push(`${op}: ${res.message || res.error || 'Payment was not accepted.'}`);
        } catch (error) {
          failures.push(`${op}: ${error.message || 'Request failed.'}`);
        }
      }
    }
    setPlSubmitting(false);
    setClaimRefresh(value => value + 1);
    if (failures.length === 0) {
      setPlFormMsg({ type: 'success', text: `✓ ${submitted} entr${submitted === 1 ? 'y' : 'ies'} logged successfully.` });
      setPlForm(prev => ({ ...PL_EMPTY_FORM, po_number: prev.po_number }));
      setPlSelectedOps([]);
      plLoadMyEntries();
    } else {
      if (plForm.department !== 'Cutting') setPlSelectedOps(plSelectedOps.filter(op => failures.some(failure => failure.startsWith(`${op}:`))));
      if (submitted > 0) plLoadMyEntries();
      setPlFormMsg({ type: 'error', text: `${submitted} submitted, ${failures.length} failed. ${failures.join(' ')}` });
    }
  };

  const sdHandleLoad = async () => {
    if (!sdStitcher) return;
    setSdLoading(true);
    setSdLoaded(false);
    try {
      let params = `?stitcher_name=${encodeURIComponent(sdStitcher)}`;
      if (sdDateFrom) params += `&date_from=${sdDateFrom}`;
      if (sdDateTo)   params += `&date_to=${sdDateTo}`;
      const res = await getPaymentEntries(params);
      setSdEntries(res.success ? res.payments.filter(e => e.stitcher_name === sdStitcher) : []);
    } catch {
      setSdEntries([]);
    }
    setSdLoading(false);
    setSdLoaded(true);
  };

  const sdHandleExport = () => {
    const today = new Date().toISOString().slice(0, 10);
    const sorted = [...sdEntries].sort((a, b) => new Date(b.entry_date) - new Date(a.entry_date));
    const totalQty    = sdEntries.reduce((s, e) => s + Number(e.qty_claimed || 0), 0);
    const totalAmount = sdEntries.reduce((s, e) => s + Number(e.amount || 0), 0);
    const wsData = [
      [`Stitcher: ${sdStitcher}`],
      [`Period: ${sdDateFrom || 'All'} to ${sdDateTo || 'All'}`],
      [`Generated: ${today}`],
      [],
      ['Date', 'PO Number', 'Collection', 'Component', 'Department', 'Operation', 'Qty Claimed', 'Rate (PKR)', 'Amount (PKR)'],
      ...sorted.map(e => {
        const po = plPos.find(p => p.po_number === e.po_number);
        return [
          e.entry_date ? String(e.entry_date).slice(0, 10) : '',
          e.po_number,
          po?.collection_name || '—',
          e.component || '',
          e.department || '',
          e.operation  || '',
          Number(e.qty_claimed || 0),
          Number(e.rate        || 0),
          Number(e.amount      || 0),
        ];
      }),
      [],
      [`Total Pieces: ${totalQty}`, '', '', '', '', '', '', `Total Amount: PKR ${totalAmount.toLocaleString()}`],
    ];
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Stitcher Performance');
    XLSX.writeFile(wb, `${sdStitcher.replace(/\s+/g, '_')}_Performance_${today}.xlsx`);
  };

  const loadBulkRows = async (stitcherCode) => {
    setBulkLoading(true);
    setBulkRows([]);
    setBulkMsg(null);
    try {
      const allocRes = await getAllocations(
        `?stitcher_code=${encodeURIComponent(stitcherCode)}&module_type=Stitching`
      );
      if (!allocRes.success || !allocRes.allocations.length) {
        setBulkMsg({ type: 'warning', text: 'No stitching allocations found. Ask the Supervisor to allocate and accept returned work after recording cuts.' });
        setBulkLoading(false);
        return;
      }
      const uniquePOs = [...new Set(allocRes.allocations.map(a => a.po_number))];
      const rateMap = {};
      await Promise.all(uniquePOs.map(async (po) => {
        const r = await getCMTRates(`?status=Approved&po_number=${encodeURIComponent(po)}`);
        if (r.success && r.rates.length > 0) rateMap[po] = r.rates[0];
      }));
      const loggedSet = new Set(
        plEntries
          .filter(e => e.stitcher_code === stitcherCode)
          .map(e => `${e.po_number}|${(e.component || '').toLowerCase()}`)
      );
      const rows = groupAllocations(allocRes.allocations).map(a => {
        const { dept, op } = componentToDeptOp(a.component);
        const rateField = dept && op ? PL_DEPT_OP_TO_RATE_FIELD[`${dept}|${op}`] : null;
        const rateObj = rateMap[a.po_number] || null;
        const rate = rateField && rateObj ? Number(rateObj[rateField] || 0) : null;
        const qty = Number(a.qty_accepted || 0);
        return {
          allocationId: a.id,
          po_number:    a.po_number,
          component:    a.component,
          stitcher_code: a.stitcher_code,
          stitcher_name: a.stitcher_name,
          qty_accepted: qty,
          department:   dept,
          operation:    op,
          qty_claimed:  String(qty),
          rate,
          rateObj,
          amount:       rate ? qty * rate : 0,
          alreadyLogged: loggedSet.has(`${a.po_number}|${(a.component || '').toLowerCase()}`),
        };
      });
      setBulkRows(await prepareBulkClaims(rows));
    } catch (error) {
      setBulkMsg({ type: 'error', text: error.message || 'Failed to load allocations.' });
    }
    setBulkLoading(false);
  };

  const bulkHandleRowChange = (index, field, value) => {
    setBulkRows(prev => {
      const rows = [...prev];
      const row = { ...rows[index], [field]: value };
      if (field === 'department') {
        row.operation = '';
        row.rate = null;
        row.amount = 0;
      }
      if (field === 'operation') {
        const rateKey = `${row.department}|${value}`;
        const rateField = PL_DEPT_OP_TO_RATE_FIELD[rateKey];
        row.rate = rateField && row.rateObj ? Number(row.rateObj[rateField] || 0) : null;
        const qty = Number(row.qty_claimed) || 0;
        row.amount = row.rate ? qty * row.rate : 0;
      }
      if (field === 'qty_claimed') {
        const qty = Number(value) || 0;
        row.amount = row.rate ? qty * row.rate : 0;
      }
      rows[index] = row;
      return rows;
    });
  };

  const bulkHandleSubmitAll = async () => {
    const toSubmit = bulkRows.filter(r =>
      r.qty_claimed && Number(r.qty_claimed) > 0 && r.department && r.operation && r.rate
    );
    if (!toSubmit.length) {
      setBulkMsg({ type: 'error', text: 'No valid rows to submit. Ensure department, operation, and qty are filled.' });
      return;
    }
    setBulkSubmitting(true);
    setBulkMsg(null);
    let submitted = 0;
    let failed = 0;
    for (let i = 0; i < toSubmit.length; i++) {
      setBulkProgress(`${i + 1}/${toSubmit.length}`);
      const row = toSubmit[i];
      try {
        const color = deriveColor(plPos, row.po_number, row.department, row.operation);
        const res = await logPaymentEntry({
          entry_date:    PL_TODAY,
          po_number:     row.po_number,
          stitcher_code: row.stitcher_code,
          department:    row.department,
          operation:     row.operation,
          qty_claimed:   Number(row.qty_claimed),
          ...(color ? { color } : {}),
        });
        if (res.success) submitted++;
        else failed++;
      } catch {
        failed++;
      }
    }
    setBulkSubmitting(false);
    setBulkProgress('');
    setBulkMsg({
      type: failed === 0 ? 'success' : 'warning',
      text: `${submitted} entr${submitted === 1 ? 'y' : 'ies'} submitted${failed > 0 ? `, ${failed} failed` : ''}.`,
    });
    if (submitted > 0) {
      plLoadMyEntries();
      loadBulkRows(bulkStitcher);
    }
  };

  const plSubTabStyle = (tab) => ({
    padding: '10px 24px', border: 'none', background: 'none', cursor: 'pointer',
    fontSize: '14px', fontWeight: '600',
    color: plSubTab === tab ? '#0f3460' : '#888',
    borderBottom: plSubTab === tab ? '3px solid #0f3460' : '3px solid transparent',
    marginBottom: '-2px', transition: 'color 0.15s',
  });


  // ── Render ─────────────────────────────────────────────────────────────

  return (
    <div className="app-container">
      <nav className="navbar">
        <ProdFlowLogo height={32} />
        <div className="user-info">
          <span>Welcome, {user.name}</span>
          <span className="role-badge">Cutting Department</span>
          <button className="btn btn-danger btn-small" onClick={onLogout}>
            Logout
          </button>
        </div>
      </nav>

      <div className="main-content">

        {/* ── TOP-LEVEL TAB SWITCHER (PPView.js pattern) ──────────────── */}
        <div style={{
          display: 'flex',
          gap: '0',
          marginBottom: '24px',
          borderBottom: '1px solid #d0d7de',
        }}>
          {[
            { key: 'acceptance', label: 'Fabric Acceptance' },
            { key: 'cmt',        label: 'CMT Rates' },
            { key: 'stitchers',  label: 'Stitchers' },
            { key: 'paylog',     label: 'Payment Log' },
          ].map(t => (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              style={{
                padding: '10px 24px',
                border: 'none',
                background: 'none',
                cursor: 'pointer',
                fontSize: '14px',
                fontWeight: '600',
                color: activeTab === t.key ? '#0f3460' : '#888',
                borderBottom: activeTab === t.key
                  ? '3px solid #0f3460'
                  : '3px solid transparent',
                marginBottom: '-2px',
                transition: 'color 0.15s',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* ── TAB 1: FABRIC ACCEPTANCE (existing content, untouched) ───── */}
        {activeTab === 'acceptance' && (
          <>
            {message && !selectedRecord && (
              <div className={`alert alert-${message.type}`}>{message.text}</div>
            )}

            {/* ACCEPTANCE FORM */}
            {selectedRecord && (
              <div className="card">
                <h3>Accept Fabric — {selectedRecord.Record_ID}</h3>

                {message && (
                  <div className={`alert alert-${message.type}`}>{message.text}</div>
                )}

                {/* READ ONLY PP DETAILS */}
                <div style={{
                  background: '#f6f8fa',
                  border: '1px solid #d0d7de',
                  borderRadius: '8px',
                  padding: '16px',
                  marginBottom: '20px'
                }}>
                  <p style={{ fontSize: '12px', fontWeight: '700', color: '#1f2328', marginBottom: '12px', textTransform: 'uppercase' }}>
                    Issued By PP Department — Read Only
                  </p>
                  <div className="form-grid">
                    {[
                      ['PO Number', selectedRecord.PO_Number],
                      ['Lot Number', selectedRecord.Lot_Number],
                      ['Garment Type', selectedRecord.Garment_Type],
                      ['Fabric Name', selectedRecord.Fabric_Name],
                      ['Fabric Color', selectedRecord.Fabric_Color],
                      ['No. of Thaan', selectedRecord.No_of_Thaan],
                      ['Qty Issued', `${selectedRecord.Qty_Issued} ${selectedRecord.Unit}`],
                      ['Issued By', selectedRecord.Issued_By],
                      ['Accessories', (() => {
                        try {
                          const items = selectedRecord.Accessories ? JSON.parse(selectedRecord.Accessories) : [];
                          return items.length > 0
                            ? items.map(a => `${a.type}: ${a.qty} ${a.unit}`).join(', ')
                            : 'None';
                        } catch { return 'None'; }
                      })()],
                      ['Laces', (() => {
                        try {
                          const items = selectedRecord.Laces ? JSON.parse(selectedRecord.Laces) : [];
                          return items.length > 0
                            ? items.map(l => `${l.laceType}: ${l.qty} ${l.unit}`).join(', ')
                            : 'None';
                        } catch { return 'None'; }
                      })()],
                    ].map(([label, value]) => (
                      <div className="form-group" key={label}>
                        <label>{label}</label>
                        <input type="text" value={value || '—'} disabled className="auto-field" />
                      </div>
                    ))}
                  </div>
                </div>

                {/* CUTTING FIELDS */}
                <form onSubmit={handleSubmit}>
                  <div className="form-grid">
                    <div className="form-group">
                      <label>Qty Received *</label>
                      <input
                        type="number"
                        name="qtyReceived"
                        placeholder={`Expected: ${selectedRecord.Qty_Issued}`}
                        value={form.qtyReceived}
                        onChange={handleChange}
                        min="0"
                      />
                    </div>

                    <div className="form-group">
                      <label>Discrepancy</label>
                      <input
                        type="text"
                        value={
                          discrepancyPreview === null ? 'Fill qty received' :
                          discrepancyPreview === 0 ? '✓ No discrepancy' :
                          `⚠ ${discrepancyPreview} ${selectedRecord.Unit} short`
                        }
                        disabled
                        className="auto-field"
                        style={{
                          color: discrepancyPreview > 0 ? '#e74c3c' :
                                 discrepancyPreview === 0 ? '#2ecc71' : '#0f3460'
                        }}
                      />
                    </div>

                    <div className="form-group">
                      <label>Fabric Condition *</label>
                      <select
                        name="fabricCondition"
                        value={form.fabricCondition}
                        onChange={handleChange}
                      >
                        <option value="">Select condition</option>
                        {dropdowns.fabricConditions.map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>

                    <div className="form-group">
                      <label>Remarks</label>
                      <input
                        type="text"
                        name="acceptanceRemarks"
                        placeholder="Required if discrepancy exists"
                        value={form.acceptanceRemarks}
                        onChange={handleChange}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '12px', marginTop: '8px' }}>
                    <button
                      type="submit"
                      className="btn btn-success"
                      disabled={submitting}
                      style={{ flex: 1 }}
                    >
                      {submitting ? 'Submitting...' : 'Confirm Acceptance'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => setSelectedRecord(null)}
                      style={{ flex: 1 }}
                      disabled={submitting}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* TABS */}
            <div className="card">
              <div style={{ display: 'flex', gap: '8px', marginBottom: '20px' }}>
                <button
                  className={`btn btn-small ${tab === 'pending' ? 'btn-primary' : ''}`}
                  onClick={() => setTab('pending')}
                  style={{ width: 'auto', background: tab === 'pending' ? '#0f3460' : '#e0e7ff', color: tab === 'pending' ? 'white' : '#0f3460' }}
                >
                  Pending ({pendingRecords.length})
                </button>
                <button
                  className={`btn btn-small`}
                  onClick={() => setTab('completed')}
                  style={{ width: 'auto', background: tab === 'completed' ? '#0f3460' : '#e0e7ff', color: tab === 'completed' ? 'white' : '#0f3460' }}
                >
                  Completed ({completedRecords.length})
                </button>
                <button
                  className={`btn btn-small`}
                  onClick={() => setTab('history')}
                  style={{ width: 'auto', background: tab === 'history' ? '#0f3460' : '#e0e7ff', color: tab === 'history' ? 'white' : '#0f3460' }}
                >
                  My History ({historyRecords.length})
                </button>
                <button
                  className="btn btn-small"
                  onClick={loadData}
                  style={{ width: 'auto', background: '#ffffff', color: '#1f2328', marginLeft: 'auto' }}
                >
                  ↻ Refresh
                </button>
              </div>

              {loading ? (
                <div className="loading">
                  <div className="spinner"></div>
                  Loading records...
                </div>
              ) : tab === 'pending' ? (
                pendingRecords.length === 0 ? (
                  <p style={{ color: '#59636e', textAlign: 'center', padding: '20px' }}>
                    No pending records. All fabric accounted for.
                  </p>
                ) : (
                  <div className="table-container">
                    <table>
                      <thead>
                        <tr>
                          <th>Record ID</th>
                          <th>Date</th>
                          <th>PO</th>
                          <th>Lot</th>
                          <th>Fabric</th>
                          <th>Qty Issued</th>
                          <th>Issued By</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingRecords.map((r, i) => (
                          <tr key={i}>
                            <td>{r.Record_ID}</td>
                            <td>{r.Issue_Date}</td>
                            <td>{r.PO_Number}</td>
                            <td>{r.Lot_Number}</td>
                            <td>{r.Fabric_Name} — {r.Fabric_Color}</td>
                            <td>{r.Qty_Issued} {r.Unit}</td>
                            <td>{r.Issued_By}</td>
                            <td>
                              <button
                                className="btn btn-success btn-small"
                                onClick={() => handleSelect(r)}
                              >
                                Accept
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : tab === 'completed' ? (
                completedRecords.length === 0 ? (
                  <p style={{ color: '#59636e', textAlign: 'center', padding: '20px' }}>
                    No completed records yet.
                  </p>
                ) : (
                  <div className="table-container">
                    <table>
                      <thead>
                        <tr>
                          <th>Record ID</th>
                          <th>Date</th>
                          <th>PO</th>
                          <th>Lot</th>
                          <th>Qty Issued</th>
                          <th>Qty Received</th>
                          <th>Discrepancy</th>
                          <th>Condition</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {completedRecords.map((r, i) => (
                          <tr key={i}>
                            <td>{r.Record_ID}</td>
                            <td>{r.Issue_Date ? new Date(r.Issue_Date).toLocaleDateString('en-GB') : '—'}</td>
                            <td>{r.PO_Number}</td>
                            <td>{r.Lot_Number}</td>
                            <td>{r.Qty_Issued}</td>
                            <td>{r.Qty_Received}</td>
                            <td className={Number(r.Discrepancy) > 0 ? 'discrepancy-flag' : ''}>
                              {Number(r.Discrepancy) > 0 ? `⚠ ${r.Discrepancy}` : '✓ 0'}
                            </td>
                            <td>{r.Fabric_Condition}</td>
                            <td>
                              <span className={getStatusBadge(r.Acceptance_Status)}>
                                {r.Acceptance_Status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
                historyRecords.length === 0 ? (
                  <p style={{ color: '#59636e', textAlign: 'center', padding: '20px' }}>
                    No records accepted by you yet.
                  </p>
                ) : (
                  <div className="table-container">
                    <table>
                      <thead>
                        <tr>
                          <th>Record ID</th>
                          <th>Date</th>
                          <th>PO</th>
                          <th>Lot</th>
                          <th>Qty Issued</th>
                          <th>Qty Received</th>
                          <th>Discrepancy</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {historyRecords.map((r, i) => (
                          <tr key={i}>
                            <td>{r.Record_ID}</td>
                            <td>{r.Issue_Date ? new Date(r.Issue_Date).toLocaleDateString('en-GB') : '—'}</td>
                            <td>{r.PO_Number}</td>
                            <td>{r.Lot_Number}</td>
                            <td>{r.Qty_Issued} {r.Unit}</td>
                            <td>{r.Qty_Received} {r.Unit}</td>
                            <td className={Number(r.Discrepancy) > 0 ? 'discrepancy-flag' : ''}>
                              {Number(r.Discrepancy) > 0 ? `⚠ ${r.Discrepancy}` : '✓ 0'}
                            </td>
                            <td>
                              <span className={getStatusBadge(r.Acceptance_Status)}>
                                {r.Acceptance_Status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </div>
          </>
        )}

        {/* ── TAB 2: CMT RATES ────────────────────────────────────────── */}
        {activeTab === 'cmt' && (
          <>
            {/* SUBMIT RATES FORM */}
            <div className="card" ref={cmtFormRef}>
              <h3>{editingRateId ? 'Revise CMT Rates' : 'Submit CMT Rates'}</h3><p>Approved versions are permanently locked. Saving changes creates a new version for Accounts and CEO approval inside ProdFlow.</p>

              {cmtMessage && (
                <div className={`alert alert-${cmtMessage.type}`}>
                  {cmtMessage.text}
                </div>
              )}

              {posLoadError && (
                <div className="alert alert-error">{posLoadError}</div>
              )}

              <form onSubmit={handleCMTSubmit}>

                {/* SECTION A — HEADER */}
                {sectionHeader('Section A — Header')}

                <div className="form-grid">
                  <div className="form-group">
                    <label>PO Number *</label>
                    {editingRateId ? (
                      <input
                        type="text"
                        value={cmtForm.po_number}
                        disabled
                        className="auto-field"
                      />
                    ) : (
                      <select
                        name="po_number"
                        value={cmtForm.po_number}
                        onChange={handlePOSelect}
                      >
                        <option value="">Select active PO</option>
                        {activePOs.map(p => (
                          <option key={p.po_number} value={p.po_number}>
                            {p.po_number}{p.buyer_name ? ` — ${p.buyer_name}` : ''}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="form-group">
                    <label>Color / Design</label>
                    <ColourInput
                      ref={cmtColourRef}
                      value={cmtForm.color_design}
                      onChange={(v) => setCMTForm(prev => ({ ...prev, color_design: v }))}
                      placeholder="e.g. Black Karundi"
                      disabled={colorDesignLocked}
                    />
                  </div>

                  <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                    <label>Remarks</label>
                    <textarea
                      name="remarks"
                      placeholder="Optional notes"
                      value={cmtForm.remarks}
                      onChange={handleCMTChange}
                      rows={2}
                    />
                  </div>
                </div>

                {/* SECTION B — CUTTING & STITCHING RATES */}
                {sectionHeader('Section B — Cutting & Stitching Rates')}

                <div className="form-grid">
                  {SEC_B.map(({ key, label }) => (
                    <div className="form-group" key={key}>
                      <label>{label} (PKR)</label>
                      <input
                        type="number"
                        name={key}
                        placeholder="0"
                        value={cmtForm[key]}
                        onChange={handleCMTChange}
                        min="0"
                      />
                    </div>
                  ))}
                </div>

                {/* SECTION C — FINISHING RATES */}
                {sectionHeader('Section C — Finishing Rates')}

                {subHeader('Shirt Finishing')}
                <div className="form-grid">
                  {SEC_C_SHIRT.map(({ key, label }) => (
                    <div className="form-group" key={key}>
                      <label>{label} (PKR)</label>
                      <input
                        type="number"
                        name={key}
                        placeholder="0"
                        value={cmtForm[key]}
                        onChange={handleCMTChange}
                        min="0"
                      />
                    </div>
                  ))}
                </div>

                {subHeader('Trouser Finishing')}
                <div className="form-grid">
                  {SEC_C_TROUSER.map(({ key, label }) => (
                    <div className="form-group" key={key}>
                      <label>{label} (PKR)</label>
                      <input
                        type="number"
                        name={key}
                        placeholder="0"
                        value={cmtForm[key]}
                        onChange={handleCMTChange}
                        min="0"
                      />
                    </div>
                  ))}
                </div>

                {subHeader('Dupatta Finishing')}
                <div className="form-grid">
                  {SEC_C_DUPATTA.map(({ key, label }) => (
                    <div className="form-group" key={key}>
                      <label>{label} (PKR)</label>
                      <input
                        type="number"
                        name={key}
                        placeholder="0"
                        value={cmtForm[key]}
                        onChange={handleCMTChange}
                        min="0"
                      />
                    </div>
                  ))}
                </div>

                {/* SECTION D — OVERHEAD */}
                {sectionHeader('Section D — Overhead')}

                <div className="form-grid">
                  <div className="form-group">
                    <label>Quality & Packing (PKR)</label>
                    <input
                      type="number"
                      name="quality_packing"
                      placeholder="0"
                      value={cmtForm.quality_packing}
                      onChange={handleCMTChange}
                      min="0"
                    />
                  </div>

                  <div className="form-group">
                    <label>Total (PKR) — Auto</label>
                    <input
                      type="text"
                      value={cmtTotal.toLocaleString()}
                      disabled
                      className="auto-field"
                    />
                  </div>
                </div>

                <div style={{ marginTop: '24px', display: 'flex', gap: '12px' }}>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={cmtSubmitting}
                    style={{ flex: 1 }}
                  >
                    {cmtSubmitting
                      ? (editingRateId ? 'Updating...' : 'Submitting...')
                      : (editingRateId ? 'Update & Resubmit' : 'Submit CMT Rates')}
                  </button>
                  {editingRateId && (
                    <button
                      type="button"
                      className="btn"
                      onClick={handleCancelEdit}
                      disabled={cmtSubmitting}
                      style={{ flex: 1, background: '#ddf4ff', color: '#1f2328' }}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            </div>

            {/* MY SUBMISSIONS TABLE */}
            <div className="card">
              <h3>My Submissions</h3>
              {submissionsLoading ? (
                <div className="loading">
                  <div className="spinner"></div>
                  Loading submissions...
                </div>
              ) : submissions.length === 0 ? (
                <p style={{ color: '#59636e', textAlign: 'center', padding: '20px' }}>
                  No submissions yet.
                </p>
              ) : (
                <div className="table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>PO Number</th>
                        <th>Color / Design</th>
                        <th>Total (PKR)</th>
                        <th>Submitted Date</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {submissions.map((r, i) => {
                        const badge = getCMTStatusBadge(r.status);
                        const rejectionRemarks = r.accounts_remarks || r.ceo_remarks;
                        return (
                          <tr key={i}>
                            <td>{r.po_number} · v{r.version || 1}</td>
                            <td>{r.color_design || '—'}</td>
                            <td>{r.total != null ? Number(r.total).toLocaleString() : '—'}</td>
                            <td>{r.submitted_at ? new Date(r.submitted_at).toLocaleDateString('en-GB') : '—'}</td>
                            <td>
                              <span className={badge.cls} style={badge.style}>
                                {r.status}
                              </span>
                              {r.status === 'Rejected' && rejectionRemarks && (
                                <p style={{
                                  fontSize: '11px',
                                  color: '#cf222e',
                                  marginTop: '4px',
                                  fontStyle: 'italic',
                                  whiteSpace: 'normal',
                                }}>
                                  {rejectionRemarks}
                                </p>
                              )}
                            </td>
                            <td>
                              <button
                                className="btn btn-small"
                                onClick={() => handleEditRate(r)}
                                style={{ width: 'auto', background: '#ddf4ff', color: '#1f2328' }}
                              >
                                {r.status === 'Approved' ? 'Create revision' : 'Edit draft'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {/* ── TAB 3: STITCHERS ────────────────────────────────────────── */}
        {activeTab === 'stitchers' && (
          <>
            {/* ADD STITCHER FORM */}
            <div className="card">
              <h3>Add Stitcher</h3>

              {stitcherMessage && (
                <div className={`alert alert-${stitcherMessage.type}`}>{stitcherMessage.text}</div>
              )}

              <form onSubmit={handleStitcherSubmit}>
                <div className="form-grid">
                  <div className="form-group">
                    <label>Name *</label>
                    <input
                      type="text"
                      name="name"
                      placeholder="Full name"
                      value={stitcherForm.name}
                      onChange={handleStitcherFormChange}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label>Phone *</label>
                    <input
                      type="text"
                      name="phone"
                      placeholder="0300-1234567"
                      value={stitcherForm.phone}
                      onChange={handlePhoneChange}
                      style={stitcherPhoneError ? { bordercolor: '#cf222e' } : {}}
                    />
                    {stitcherPhoneError && (
                      <p style={{ fontSize: '12px', color: '#cf222e', marginTop: '4px', fontWeight: '600' }}>
                        {stitcherPhoneError}
                      </p>
                    )}
                  </div>

                  <div className="form-group">
                    <label>CNIC</label>
                    <input
                      type="text"
                      name="cnic"
                      placeholder="00000-0000000-0"
                      value={stitcherForm.cnic}
                      onChange={handleCNICChange}
                    />
                  </div>

                  <div className="form-group">
                    <label>Specialization *</label>
                    <select
                      name="specialization"
                      value={stitcherForm.specialization}
                      onChange={handleStitcherFormChange}
                      required
                    >
                      <option value="">Select specialization</option>
                      {SPECIALIZATIONS.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label>Date Joined</label>
                    <input
                      type="date"
                      name="date_joined"
                      value={stitcherForm.date_joined}
                      onChange={handleStitcherFormChange}
                    />
                  </div>
                </div>

                <div style={{ marginTop: '20px' }}>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={stitcherSubmitting}
                  >
                    {stitcherSubmitting ? 'Adding...' : 'Add Stitcher'}
                  </button>
                </div>
              </form>
            </div>

            {/* STITCHERS TABLE */}
            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
                <h3 style={{ margin: 0, borderBottom: 'none', padding: 0 }}>All Stitchers</h3>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    placeholder="Search by name or code..."
                    value={stitcherSearch}
                    onChange={e => setStitcherSearch(e.target.value)}
                    style={{ padding: '7px 12px', border: '1px solid #d0d7de', borderRadius: '8px', fontSize: '13px', width: '200px' }}
                  />
                  <select
                    value={stitcherStatusFilter}
                    onChange={e => setStitcherStatusFilter(e.target.value)}
                    style={{ padding: '7px 10px', border: '1px solid #d0d7de', borderRadius: '8px', fontSize: '13px' }}
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                    <option value="All">All</option>
                  </select>
                  <button
                    className="btn btn-small"
                    onClick={loadStitchers}
                    style={{ width: 'auto', background: '#ffffff', color: '#1f2328' }}
                  >
                    ↻ Refresh
                  </button>
                </div>
              </div>

              {stitchersLoading ? (
                <div className="loading"><div className="spinner"></div>Loading stitchers...</div>
              ) : filteredStitchers.length === 0 ? (
                <p style={{ color: '#59636e', textAlign: 'center', padding: '20px' }}>
                  {stitchers.length === 0 ? 'No stitchers yet.' : 'No results match your search.'}
                </p>
              ) : (
                <div className="table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Name</th>
                        <th>Specialization</th>
                        <th>Phone</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredStitchers.map(s => (
                        <tr key={s.id}>
                          <td>{s.stitcher_code}</td>
                          <td>{s.name}</td>
                          <td>{s.specialization}</td>
                          <td>{s.phone}</td>
                          <td>
                            <span className={`badge ${s.status === 'Active' ? 'badge-accepted' : 'badge-rejected'}`}>
                              {s.status}
                            </span>
                          </td>
                          <td>
                            <button className="btn btn-small" onClick={() => {
                              setStEditForm({ name: s.name || '', phone: s.phone || '', specialization: s.specialization || '', status: s.status || 'Active' });
                              setStEditModal(s); setStEditErr(null);
                            }} style={{ background: '#fff8c5', color: '#9a6700', width: 'auto' }}>Edit</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Stitcher Edit Modal */}
            {stEditModal && (
              <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) setStEditModal(null); }}>
                <div className="modal-card" style={{ maxWidth: '440px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '20px' }}>
                    <h3 style={{ margin: 0, fontSize: '18px', fontWeight: '700', color: '#1f2328' }}>Edit Stitcher — {stEditModal.stitcher_code}</h3>
                    <button onClick={() => setStEditModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '20px', color: '#59636e', lineHeight: 1, padding: '0 4px' }}>✕</button>
                  </div>
                  {stEditErr && <div className="alert alert-error">{stEditErr}</div>}
                  <div className="form-group">
                    <label>Name *</label>
                    <input type="text" value={stEditForm.name} onChange={e => setStEditForm(prev => ({ ...prev, name: e.target.value }))} />
                  </div>
                  <div className="form-group">
                    <label>Phone</label>
                    <input type="text" value={stEditForm.phone} onChange={e => {
                      const d = e.target.value.replace(/\D/g, '').slice(0, 11);
                      setStEditForm(prev => ({ ...prev, phone: d.length <= 4 ? d : d.slice(0, 4) + '-' + d.slice(4) }));
                    }} placeholder="0300-1234567" />
                  </div>
                  <div className="form-grid" style={{ marginBottom: 0 }}>
                    <div className="form-group">
                      <label>Specialization</label>
                      <select value={stEditForm.specialization} onChange={e => setStEditForm(prev => ({ ...prev, specialization: e.target.value }))}>
                        <option value="Mixed">Mixed</option>
                        <option value="Shirt">Shirt</option>
                        <option value="Trouser">Trouser</option>
                        <option value="Dupatta">Dupatta</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label>Status</label>
                      <select value={stEditForm.status} onChange={e => setStEditForm(prev => ({ ...prev, status: e.target.value }))}>
                        <option value="Active">Active</option>
                        <option value="Inactive">Inactive</option>
                      </select>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '12px', marginTop: '16px' }}>
                    <button className="btn btn-primary" disabled={stEditSaving} style={{ flex: 1 }} onClick={async () => {
                      if (!stEditForm.name.trim()) { setStEditErr('Name is required.'); return; }
                      setStEditSaving(true); setStEditErr(null);
                      try {
                        const res = await updateStitcher({ id: stEditModal.id, ...stEditForm });
                        if (res.success) {
                          setStEditModal(null);
                          setStitcherMessage({ type: 'success', text: `✓ Stitcher "${stEditForm.name}" updated.` });
                          loadStitchers();
                        } else { setStEditErr(res.message || 'Save failed.'); }
                      } catch { setStEditErr('Request failed.'); }
                      setStEditSaving(false);
                    }}>{stEditSaving ? 'Saving...' : 'Save Changes'}</button>
                    <button className="btn btn-danger" onClick={() => setStEditModal(null)} disabled={stEditSaving} style={{ flex: 1 }}>Cancel</button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* ── TAB 4: PAYMENT LOG ──────────────────────────────────────── */}
        {activeTab === 'paylog' && (
          <>
            {/* Sub-tab bar */}
            <div style={{ display: 'flex', gap: '0', marginBottom: '24px', borderBottom: '1px solid #d0d7de' }}>
              <button style={plSubTabStyle('log')}       onClick={() => setPlSubTab('log')}>Log Entry</button>
              <button style={plSubTabStyle('entries')}   onClick={() => setPlSubTab('entries')}>My Entries</button>
              <button style={plSubTabStyle('dashboard')} onClick={() => setPlSubTab('dashboard')}>Stitcher Dashboard</button>
              {scanAllowed && <button style={plSubTabStyle('scan')} onClick={() => setPlSubTab('scan')}>Scan Job Cards</button>}
            </div>

            {/* ── Sub-tab 1: Log Entry ─────────────────────────────────── */}
            {plSubTab === 'log' && (
              <>
                {/* Single / Bulk toggle */}
                <div style={{ display: 'flex', gap: '0', marginBottom: '16px', borderBottom: '1px solid #d0d7de' }}>
                  {[
                    { key: 'single', label: 'Single Entry' },
                    { key: 'bulk',   label: 'Bulk Entry'   },
                  ].map(m => (
                    <button
                      key={m.key}
                      onClick={() => setPlEntryMode(m.key)}
                      style={{
                        padding: '8px 20px', border: 'none', background: 'none', cursor: 'pointer',
                        fontSize: '14px', fontWeight: '600',
                        color: plEntryMode === m.key ? '#0f3460' : '#888',
                        borderBottom: plEntryMode === m.key ? '3px solid #0f3460' : '3px solid transparent',
                        marginBottom: '-2px',
                      }}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {/* ── SINGLE ENTRY FORM ── */}
                {plEntryMode === 'single' && (
                  <div className="card">
                    <h3>Log Payment Entry</h3>

                    {plDataLoading ? (
                      <div className="loading"><div className="spinner" />Loading...</div>
                    ) : (
                      <form onSubmit={plHandleSubmit}>
                        <div className="form-grid">

                          <div className="form-group">
                            <label>Entry Date *</label>
                        <input
                          type="date"
                          name="entry_date"
                          value={plForm.entry_date}
                          onChange={plHandleFormChange}
                          max={PL_TODAY}
                        />
                      </div>

                      <div className="form-group">
                        <label>PO Number *</label>
                        <select name="po_number" value={plForm.po_number} onChange={plHandleFormChange} required>
                          <option value="">Select PO...</option>
                          {plEligiblePOs.length === 0
                            ? <option disabled value="">No POs with approved rates available</option>
                            : plEligiblePOs.map(p => (
                                <option key={p.po_number} value={p.po_number}>
                                  {p.po_number} — {p.collection_name}
                                </option>
                              ))
                          }
                        </select>
                      </div>

                      <div className="form-group">
                        <label>Stitcher *</label>
                        <select name="stitcher_code" value={plForm.stitcher_code} onChange={plHandleFormChange} required>
                          <option value="">Select stitcher...</option>
                          {plStitchers.map(s => (
                            <option key={s.stitcher_code} value={s.stitcher_code}>
                              {s.stitcher_code} — {s.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="form-group">
                        <label>Department *</label>
                        <select name="department" value={plForm.department} onChange={plHandleFormChange} required>
                          <option value="">Select department...</option>
                          {plDepartments.map(d => <option key={d} value={d}>{d}</option>)}
                        </select>
                      </div>

                      <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                        <label>Operations * <span style={{ fontWeight: '400', color: '#59636e', fontSize: '12px' }}>(select all that apply)</span></label>
                        {!plForm.department ? (
                          <p style={{ color: '#59636e', fontStyle: 'italic', fontSize: '13px', margin: '8px 0 0' }}>Select a department first</p>
                        ) : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '8px' }}>
                            {plOperations.map(op => {
                              const isChecked = plSelectedOps.includes(op);
                              const rf = plPoRateData ? PL_DEPT_OP_TO_RATE_FIELD[`${plForm.department}|${op}`] : null;
                              const rate = rf && plPoRateData ? Number(plPoRateData[rf] || 0) : null;
                              return (
                                <label
                                  key={op}
                                  style={{
                                    display: 'flex', alignItems: 'center', gap: '8px',
                                    padding: '8px 14px', borderRadius: '8px', cursor: 'pointer',
                                    border: isChecked ? '2px solid #0f3460' : '2px solid #e8e8e8',
                                    background: isChecked ? '#f0f4ff' : '#fafafa',
                                    fontWeight: isChecked ? '700' : '400',
                                    fontSize: '14px', color: '#1f2328',
                                    transition: 'all 0.15s', userSelect: 'none',
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => plToggleOp(op)}
                                    style={{ accentcolor: '#1f2328', width: '15px', height: '15px' }}
                                  />
                                  {op}
                                  {rate !== null && plPoRateData && (
                                    <span style={{ fontSize: '12px', color: '#59636e', fontWeight: '400' }}>
                                      &nbsp;@ PKR {rate.toLocaleString()}
                                    </span>
                                  )}
                                  {plRateLoading && <span style={{ fontSize: '11px', color: '#59636e' }}>…</span>}
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <label>Payroll week ending Saturday (optional)<input type="date" value={plForm.payroll_week} onChange={e=>setPlForm({...plForm,payroll_week:e.target.value})}/><small>Keep the actual work date above. For late claims, choose a later open payroll week.</small></label>
                      <div className="form-group">
                        <label>Qty Claimed *</label>
                        <input
                          type="number"
                          name="qty_claimed"
                          value={plForm.qty_claimed}
                          onChange={plHandleFormChange}
                          min="1"
                          max={claimStatus.rows.length ? claimStatus.limit : undefined}
                          required
                          placeholder="Pieces"
                        />
                        <small style={{ color: '#59636e' }}>Stitching needs accepted returns for this worker and operation; Cutting needs recorded cut output. Claim only the balance after earlier claims.</small>
                      </div>

                      <div style={{ gridColumn: '1 / -1' }}>
                        <ClaimAvailabilityNotice status={claimStatus} department={plForm.department} quantity={plForm.qty_claimed} onRetry={() => setClaimRefresh(value => value + 1)} />
                      </div>

                      {/* Per-op breakdown + combined total */}
                      {plSelectedOps.length > 0 && plPoRateData && plForm.qty_claimed && (
                        <div style={{ gridColumn: '1 / -1', background: '#ffffff', border: '1px solid #d0d7de', borderRadius: '8px', padding: '14px 16px' }}>
                          <p style={{ fontWeight: '700', fontSize: '12px', color: '#1f2328', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '10px' }}>Breakdown</p>
                          {plOpRates.map(({ op, rate, amount }) => (
                            <div key={op} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', marginBottom: '6px', color: '#1f2328' }}>
                              <span>{op} — {plForm.qty_claimed} pcs × PKR {rate.toLocaleString()}</span>
                              <span style={{ fontWeight: '600' }}>PKR {amount.toLocaleString()}</span>
                            </div>
                          ))}
                          <div style={{ borderTop: '1px solid #d0d7de', marginTop: '8px', paddingTop: '8px', display: 'flex', justifyContent: 'space-between', fontWeight: '700', fontSize: '15px', color: '#1f2328' }}>
                            <span>Combined Total</span>
                            <span>PKR {plCombinedTotal.toLocaleString()}</span>
                          </div>
                        </div>
                      )}

                      {plRateError && (
                        <div style={{ gridColumn: '1 / -1' }}>
                          <p style={{ color: '#cf222e', fontWeight: '600', fontSize: '13px' }}>⚠ No approved CMT rate found for this PO. Cannot log entries.</p>
                        </div>
                      )}

                      <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                        <label>Remarks</label>
                        <input
                          type="text"
                          name="remarks"
                          value={plForm.remarks}
                          onChange={plHandleFormChange}
                          placeholder="Optional notes"
                        />
                      </div>

                    </div>

                    {plFormMsg && (
                      <div className={`alert alert-${plFormMsg.type === 'error' ? 'error' : 'success'}`}
                           style={{ marginTop: '8px' }}>
                        {plFormMsg.text}
                      </div>
                    )}

                    <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <button
                        type="submit"
                        className="btn btn-primary"
                        disabled={plSubmitting || !!plRateError || !claimReady}
                        style={{ maxWidth: '220px' }}
                      >
                        {plSubmitting
                          ? 'Submitting...'
                          : plSelectedOps.length > 1
                            ? `Submit ${plSelectedOps.length} Entries`
                            : 'Submit Entry'}
                      </button>
                      {plCombinedTotal > 0 && (
                        <span style={{ fontSize: '15px', fontWeight: '700', color: '#1f2328' }}>
                          Total: PKR {plCombinedTotal.toLocaleString()}
                        </span>
                      )}
                    </div>
                  </form>
                    )}
                  </div>
                )}

                {/* ── BULK ENTRY ── */}
                {plEntryMode === 'bulk' && (
                  <div className="card">
                    <h3>Bulk Entry</h3>

                    <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-end', marginBottom: '20px', flexWrap: 'wrap' }}>
                      <div className="form-group" style={{ marginBottom: 0, minWidth: '220px' }}>
                        <label>Select Stitcher</label>
                        <select value={bulkStitcher} onChange={e => setBulkStitcher(e.target.value)}>
                          <option value="">Select stitcher...</option>
                          {plStitchers.map(s => (
                            <option key={s.stitcher_code} value={s.stitcher_code}>
                              {s.stitcher_code} — {s.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        className="btn btn-primary btn-small"
                        onClick={() => loadBulkRows(bulkStitcher)}
                        disabled={!bulkStitcher || bulkLoading}
                        style={{ minWidth: '80px' }}
                      >
                        {bulkLoading ? 'Loading...' : 'Load'}
                      </button>
                    </div>

                    {bulkMsg && (
                      <div className={`alert alert-${bulkMsg.type}`} style={{ marginBottom: '16px' }}>
                        {bulkMsg.text}
                      </div>
                    )}

                    {bulkLoading ? (
                      <div className="loading"><div className="spinner" />Loading allocations...</div>
                    ) : bulkRows.length > 0 ? (
                      <>
                        <div className="table-container" style={{ marginBottom: '16px' }}>
                          <table>
                            <thead>
                              <tr>
                                <th>PO</th>
                                <th>Component</th>
                                <th>Department</th>
                                <th>Operation</th>
                                <th>Accepted / claimable</th>
                                <th>Qty to Pay</th>
                                <th>Rate (PKR)</th>
                                <th>Amount (PKR)</th>
                                <th>Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {bulkRows.map((row, i) => (
                                <tr key={i} style={row.alreadyLogged ? { background: '#fff8c5' } : {}}>
                                  <td>{row.po_number}</td>
                                  <td style={{ textTransform: 'capitalize' }}>{row.component}</td>
                                  <td>
                                    <select
                                      value={row.department}
                                      disabled
                                      onChange={e => bulkHandleRowChange(i, 'department', e.target.value)}
                                      style={{ padding: '4px 8px', fontSize: '13px', border: '1px solid #d0d7de', borderRadius: '6px', minWidth: '150px' }}
                                    >
                                      <option value="">Select...</option>
                                      {PL_DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
                                    </select>
                                  </td>
                                  <td>
                                    <select
                                      value={row.operation}
                                      onChange={e => bulkHandleRowChange(i, 'operation', e.target.value)}
                                      disabled
                                      style={{ padding: '4px 8px', fontSize: '13px', border: '1px solid #d0d7de', borderRadius: '6px', minWidth: '120px' }}
                                    >
                                      <option value="">Select...</option>
                                      {(PL_OPERATION_OPTIONS[row.department] || []).map(op => (
                                        <option key={op} value={op}>{op}</option>
                                      ))}
                                    </select>
                                  </td>
                                  <td style={{ textAlign: 'right' }}>{row.qty_accepted} / {row.claimable}</td>
                                  <td>
                                    <input
                                      type="number"
                                      value={row.qty_claimed}
                                      onChange={e => bulkHandleRowChange(i, 'qty_claimed', e.target.value)}
                                      min="0"
                                      max={row.claimable}
                                      style={{ width: '80px', padding: '4px 8px', border: '1px solid #d0d7de', borderRadius: '6px', fontSize: '13px' }}
                                    />
                                  </td>
                                  <td style={{ textAlign: 'right' }}>
                                    {row.rate !== null ? Number(row.rate).toLocaleString() : '—'}
                                  </td>
                                  <td style={{ textAlign: 'right', fontWeight: '600' }}>
                                    {row.rate !== null ? Number(row.amount || 0).toLocaleString() : '—'}
                                  </td>
                                  <td>
                                    {row.alreadyLogged ? (
                                      <span style={{ padding: '3px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: '700', background: '#fff8c5', color: '#9a6700' }}>
                                        Already Logged
                                      </span>
                                    ) : (
                                      <span style={{ padding: '3px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: '700', background: '#dafbe1', color: '#1a7f37' }}>
                                        Pending
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr style={{ fontWeight: '700', background: '#ddf4ff' }}>
                                <td colSpan={5} style={{ textAlign: 'right' }}>TOTAL</td>
                                <td style={{ textAlign: 'right' }}>
                                  {bulkRows.reduce((s, r) => s + (Number(r.qty_claimed) || 0), 0).toLocaleString()}
                                </td>
                                <td>—</td>
                                <td style={{ textAlign: 'right' }}>
                                  {bulkRows.reduce((s, r) => s + (Number(r.amount) || 0), 0).toLocaleString()}
                                </td>
                                <td />
                              </tr>
                            </tfoot>
                          </table>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                          <button
                            className="btn btn-primary"
                            onClick={bulkHandleSubmitAll}
                            disabled={bulkSubmitting}
                            style={{ maxWidth: '180px' }}
                          >
                            {bulkSubmitting ? `Submitting ${bulkProgress}...` : 'Submit All'}
                          </button>
                        </div>
                      </>
                    ) : null}
                  </div>
                )}
              </>
            )}

            {/* ── Sub-tab 3: Stitcher Dashboard ────────────────────────── */}
            {plSubTab === 'scan' && scanAllowed && (
              <ScanJobCards
                stitchers={plStitchers}
                pos={plPos}
                today={PL_TODAY}
                colorFor={(po, dept, op) => deriveColor(plPos, po, dept, op)}
                onSubmitted={plLoadMyEntries}
                onStitcherAdded={st => setPlStitchers(prev => [...prev, st])}
              />
            )}

            {plSubTab === 'dashboard' && (
              <div className="stitcher-dashboard-print">
                <div className="card">
                  <h3>Stitcher Performance Dashboard</h3>
                  <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                    <div className="form-group" style={{ marginBottom: 0, minWidth: '220px' }}>
                      <label>Select Stitcher</label>
                      <select value={sdStitcher} onChange={e => setSdStitcher(e.target.value)}>
                        <option value="">Select stitcher...</option>
                        {plStitchers.map(s => (
                          <option key={s.stitcher_code} value={s.name}>
                            {s.stitcher_code} — {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label>Date From</label>
                      <input type="date" value={sdDateFrom} onChange={e => setSdDateFrom(e.target.value)} />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label>Date To</label>
                      <input type="date" value={sdDateTo} onChange={e => setSdDateTo(e.target.value)} />
                    </div>
                    <button
                      className="btn btn-primary btn-small"
                      onClick={sdHandleLoad}
                      disabled={!sdStitcher || sdLoading}
                      style={{ minWidth: '80px' }}
                    >
                      {sdLoading ? 'Loading...' : 'Load'}
                    </button>
                  </div>
                </div>

                {!sdStitcher ? (
                  <div className="card">
                    <p style={{ color: '#59636e', textAlign: 'center', padding: '32px' }}>
                      Select a stitcher to view their performance
                    </p>
                  </div>
                ) : sdLoading ? (
                  <div className="loading"><div className="spinner" />Loading...</div>
                ) : sdLoaded && sdEntries.length === 0 ? (
                  <div className="card">
                    <p style={{ color: '#59636e', textAlign: 'center', padding: '32px' }}>No entries found for this stitcher.</p>
                  </div>
                ) : sdLoaded && sdEntries.length > 0 ? (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px', marginBottom: '24px' }}>
                      {[
                        { label: 'Total POs',      value: new Set(sdEntries.map(e => e.po_number)).size,                                         color: '#1f2328' },
                        { label: 'Total Pieces',   value: sdEntries.reduce((s, e) => s + Number(e.qty_claimed || 0), 0).toLocaleString(),        color: '#1f2328' },
                        { label: 'Total Earnings', value: `PKR ${sdEntries.reduce((s, e) => s + Number(e.amount || 0), 0).toLocaleString()}`,    color: '#1a7f37' },
                      ].map(c => (
                        <div key={c.label} className="card" style={{ marginBottom: 0, textAlign: 'center' }}>
                          <p style={{ fontSize: '12px', color: '#59636e', fontWeight: '600', textTransform: 'uppercase', marginBottom: '8px' }}>{c.label}</p>
                          <p style={{ fontSize: '26px', fontWeight: '700', color: c.color }}>{c.value}</p>
                        </div>
                      ))}
                    </div>

                    <div className="card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
                        <h3 style={{ margin: 0, borderBottom: 'none', padding: 0 }}>
                          Breakdown — {sdStitcher}
                          {(sdDateFrom || sdDateTo) && (
                            <span style={{ fontSize: '13px', fontWeight: '400', color: '#59636e', marginLeft: '8px' }}>
                              {sdDateFrom || 'All'} to {sdDateTo || 'Now'}
                            </span>
                          )}
                        </h3>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            className="btn btn-small"
                            onClick={sdHandleExport}
                            style={{ width: 'auto', background: '#1a7f37', color: 'white' }}
                          >
                            ↓ Excel
                          </button>
                          <button
                            className="btn btn-small"
                            onClick={() => window.print()}
                            style={{ width: 'auto', background: '#4a7cc9', color: 'white' }}
                          >
                            Print
                          </button>
                        </div>
                      </div>
                      <div className="table-container">
                        <table>
                          <thead>
                            <tr>
                              <th>Code</th>
                              <th>Date</th>
                              <th>PO Number</th>
                              <th>Collection</th>
                              <th>Component</th>
                              <th>Color</th>
                              <th>Department</th>
                              <th>Operation</th>
                              <th>Qty Claimed</th>
                              <th>Rate (PKR)</th>
                              <th>Amount (PKR)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {[...sdEntries].sort((a, b) => new Date(b.entry_date) - new Date(a.entry_date)).map(e => {
                              const po = plPos.find(p => p.po_number === e.po_number);
                              return (
                                <tr key={e.id}>
                                  <td>{e.stitcher_code}</td>
                                  <td>{e.entry_date ? String(e.entry_date).slice(0, 10) : '—'}</td>
                                  <td>{e.po_number}</td>
                                  <td>{po?.collection_name || '—'}</td>
                                  <td style={{ textTransform: 'capitalize' }}>{e.component || '—'}</td>
                                  <td>{e.color || '—'}</td>
                                  <td>{e.department}</td>
                                  <td>{e.operation}</td>
                                  <td>{Number(e.qty_claimed || 0).toLocaleString()}</td>
                                  <td>{Number(e.rate || 0).toLocaleString()}</td>
                                  <td>{Number(e.amount || 0).toLocaleString()}</td>
                                </tr>
                              );
                            })}
                            <tr style={{ fontWeight: '700', background: '#ddf4ff' }}>
                              <td colSpan={8} style={{ textAlign: 'right' }}>TOTAL</td>
                              <td>{sdEntries.reduce((s, e) => s + Number(e.qty_claimed || 0), 0).toLocaleString()}</td>
                              <td>—</td>
                              <td>{sdEntries.reduce((s, e) => s + Number(e.amount || 0), 0).toLocaleString()}</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                ) : null}
              </div>
            )}

            {/* ── Sub-tab 2: My Entries ────────────────────────────────── */}
            {plSubTab === 'entries' && (
              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '10px' }}>
                  <h3 style={{ margin: 0, borderBottom: 'none', padding: 0 }}>My Entries</h3>
                  <button
                    className="btn btn-primary btn-small"
                    onClick={plLoadMyEntries}
                    disabled={plEntriesLoading}
                  >
                    {plEntriesLoading ? 'Loading...' : 'Refresh'}
                  </button>
                </div>

                {plEntriesLoading ? (
                  <div className="loading"><div className="spinner" />Loading entries...</div>
                ) : plEntries.length === 0 ? (
                  <p style={{ color: '#59636e', textAlign: 'center', padding: '24px' }}>No entries yet.</p>
                ) : (
                  <div className="table-container">
                    <table>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>PO</th>
                          <th>Collection</th>
                          <th>Stitcher</th>
                          <th>Department</th>
                          <th>Operation</th>
                          <th>Color</th>
                          <th>Qty</th>
                          <th>Rate</th>
                          <th>Amount</th>
                          <th>Week Ending</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {plEntries.map(e => {
                          const po = plPos.find(p => p.po_number === e.po_number);
                          return (
                            <tr key={e.id}>
                              <td>{e.entry_date ? String(e.entry_date).slice(0, 10) : '—'}</td>
                              <td>{e.po_number}</td>
                              <td>{po?.collection_name || '—'}</td>
                              <td>{e.stitcher_name || e.stitcher_code}</td>
                              <td>{e.department}</td>
                              <td>{e.operation}</td>
                              <td>{e.color || '—'}</td>
                              <td>{e.qty_claimed}</td>
                              <td>PKR {Number(e.rate || 0).toLocaleString()}</td>
                              <td>PKR {Number(e.amount || 0).toLocaleString()}</td>
                              <td>{e.week_ending ? String(e.week_ending).slice(0, 10) : '—'}</td>
                              <td><PaymentStatusBadge status={e.payment_status} /></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        <PoweredByFintrack />
      </div>
    </div>
  );
}

export default CuttingView;

const BASE_URL = '';

const getToken = () => sessionStorage.getItem('zivaToken');

const authFetch = async (url, options = {}) => {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getToken()}`,
      ...(options.headers || {}),
    },
  });
  if (res.status === 401) {
    sessionStorage.clear();
    window.location.href = '/';
    return { success: false, message: 'Session expired. Please log in again.' };
  }
  return res.json();
};

const post = (path, body) =>
  authFetch(`${BASE_URL}${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
  });

export const loginUser = (name, passcode) =>
  fetch(`${BASE_URL}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, passcode: passcode.toString() }),
  }).then((r) => r.json());

export const submitIssuance = (formData) =>
  post('/api/issuance', formData);

export const submitAcceptance = (formData) =>
  post('/api/acceptance', formData);

export const adminOverride = (recordId, field, newValue, adminName) =>
  post('/api/override', { recordId, field, newValue, adminName });

export const getRecords = () =>
  authFetch(`${BASE_URL}/api/records`);

export const getFinancialAudit = before => authFetch(`/api/records?type=financial_audit${before ? '&before='+encodeURIComponent(before) : ''}`);
export const getProductionFlow = () => authFetch('/api/records?type=production_flow');
export const recordProductionFlow = data => post('/api/records?type=production_flow', data);

export const getDropdowns = () =>
  authFetch(`${BASE_URL}/api/dropdowns`);

export const getUsers = () =>
  authFetch(`${BASE_URL}/api/users`);

export const addUser = (userData) =>
  post('/api/users', userData);

export const editUser = ({ userId, name, passcode, role }) =>
  authFetch(`/api/users?id=${encodeURIComponent(userId)}`, {
    method: 'PUT',
    body: JSON.stringify({ name, passcode, role }),
  });

export const deactivateUser = (userId, currentStatus) =>
  authFetch(`/api/users?id=${encodeURIComponent(userId)}`, {
    method: 'PUT',
    body: JSON.stringify({ currentStatus }),
  });

export const addDropdownValue = (field, value) =>
  post('/api/dropdowns', { field: field.toLowerCase(), value });

export const removeDropdownValue = (field, value) =>
  authFetch(`/api/dropdowns?field=${field.toLowerCase()}&value=${encodeURIComponent(value)}`, {
    method: 'DELETE',
  });

// PO Master
export const getPOs = () => authFetch('/api/po-master');
export const createPO = (data) => post('/api/po-master', data);
export const updatePO = (data) => authFetch('/api/po-master', { method: 'PUT', body: JSON.stringify(data) });

// CMT Rates
export const getCMTRates = (params = '') => authFetch(`/api/cmt-rates${params}`, { cache: 'no-store' });
export const submitCMTRate = (data) => post('/api/cmt-rates', data);
export const approveCMTRate = (data) => authFetch('/api/cmt-rates', { method: 'PUT', body: JSON.stringify(data) });

// Stitchers
export const getStitchers = (queryOrActiveOnly = '') => {
  let qs = '';
  if (queryOrActiveOnly === true) qs = '?active=true';
  else if (typeof queryOrActiveOnly === 'string') qs = queryOrActiveOnly;
  return authFetch(`/api/stitchers${qs}`);
};
export const createStitcher = (data) => post('/api/stitchers', data);
export const updateStitcher = (data) => authFetch('/api/stitchers', { method: 'PUT', body: JSON.stringify(data) });

// Allocations
export const getAllocations = (params = '') => authFetch(`/api/allocations${params}`);
export const createAllocation = (data) => post('/api/allocations', data);
export const updateAllocation = (data) => authFetch('/api/allocations', { method: 'PUT', body: JSON.stringify(data) });

// PO Accessories (merged into po-master via ?type=accessories)
export const getPoAccessories = (poNumber) =>
  authFetch(`/api/po-master?type=accessories&po_number=${encodeURIComponent(poNumber)}`);
export const addPoAccessory = (data) => post('/api/po-master?type=accessories', data);
export const deletePoAccessories = (poNumber) =>
  authFetch(`/api/po-master?type=accessories&po_number=${encodeURIComponent(poNumber)}`, { method: 'DELETE' });

// Fabric Issuance Log (merged into po-master via ?type=issuance_log)
export const getFabricIssuanceLog = (poNumber) =>
  authFetch(`/api/po-master?type=issuance_log&po_number=${encodeURIComponent(poNumber)}`);
export const getFinishingIntakeLog = (params = '') =>
  authFetch(`/api/po-master?type=issuance_log${params}`);
export const logFabricIssuance = (data) => post('/api/po-master?type=issuance_log', data);

// CMT Payments
export const getCMTPayments = (params = '') => authFetch(`/api/cmt-payments${params}`);
export const submitPayment = (data) => post('/api/cmt-payments', data);
export const updatePayment = (data) => authFetch('/api/cmt-payments', { method: 'PUT', body: JSON.stringify(data) });
export const logPaymentEntry = (data) => post('/api/cmt-payments', data);
export const getPaymentEntries = (params = '') => authFetch(`/api/cmt-payments${params}`);
// Job-card scan (only for logins listed in Vercel SCAN_UPLOAD_USERS)
export const getScanAccess = () => authFetch('/api/cmt-payments?type=scan_access');
export const scanJobCard = (data, media_type) => post('/api/cmt-payments?type=scan_card', { data, media_type });

export const getClaimAvailability = ({ po_number, stitcher_code, department, operation }) =>
  authFetch(`/api/cmt-payments?${new URLSearchParams({ type: 'claimable', po_number, stitcher_code, department, operation })}`);

// Advances (routed via cmt-payments?type=advance)
export const addAdvance = (data) =>
  authFetch('/api/cmt-payments?type=advance', { method: 'POST', body: JSON.stringify(data) });
export const getAdvances = (params = '') => {
  const q = params.replace(/^\?/, '');
  return authFetch(`/api/cmt-payments?type=advance${q ? '&' + q : ''}`);
};
export const getAdvanceLedger = () => authFetch('/api/cmt-payments?type=advance_ledger');
export const setAdvanceOpening = data => post('/api/cmt-payments?type=advance_ledger', data);

export const getControls = () => authFetch('/api/records?type=controls');
export const controlAction = data => post('/api/records?type=controls',data);

export const getAllocationCapacity = data => authFetch(`/api/allocations?${new URLSearchParams({type:'capacity',...data})}`);

import { parseCardDate, matchStitcher, buildScanLines, lineBlockers, digits, nameSimilarity } from './scanMatching';

const stitchers = [
  { stitcher_code: '0028', name: 'Qamber Abbas' },
  { stitcher_code: '0072', name: 'Muhammad Zeeshan' },
  { stitcher_code: '0011', name: 'Imran Yaseen' },
];
const pos = [{ po_number: 'PO-363' }, { po_number: 'PO-338' }, { po_number: 'PO-332' }];

test('card dates are day-month-year and future dates are caught', () => {
  expect(parseCardDate('15-12-26', '2026-12-21')).toEqual({ iso: '2026-12-15', problem: null });
  expect(parseCardDate('15-12-27', '2026-12-21').problem).toMatch(/future/);
  expect(parseCardDate('31-02-26', '2026-12-21').problem).toMatch(/not a real date/);
  expect(parseCardDate('', '2026-12-21').iso).toBeNull();
});

test('workers match by name and card code together', () => {
  expect(digits('Z-28')).toBe('28');
  expect(matchStitcher({ worker_name: 'Qamber Abbas', worker_code: 'Z-28' }, stitchers).stitcher.stitcher_code).toBe('0028');
  expect(matchStitcher({ worker_name: 'M. Zeeshan', worker_code: 'Z-72' }, stitchers).stitcher.stitcher_code).toBe('0072');
  expect(matchStitcher({ worker_name: 'Sajjad Ali', worker_code: 'Z-76' }, stitchers).stitcher).toBeNull();
  expect(nameSimilarity('Imran Yasin', 'Imran Yaseen')).toBeGreaterThan(0.8);
  expect(matchStitcher({ worker_name: 'Imran Yasin', worker_code: 'Z-11' }, stitchers).confidence).toBe('high');
});

test('scanned rows become claim lines; problems block, ditto marks warn', () => {
  const card = { rows: [
    { sr: 1, po_number: '363', garment: 'trouser', received_qty: 120, recv_date: '15-12-26', ditto: [], uncertain: [] },
    { sr: 2, po_number: '338', garment: 'shirt', received_qty: 32, recv_date: '15-12-27', ditto: [], uncertain: [] },
    { sr: 3, po_number: '332', garment: 'dupatta', received_qty: 5, recv_date: '16-12-26', ditto: ['recv_date'], uncertain: ['received_qty'] },
    { sr: 4, po_number: '999', garment: 'dupatta', received_qty: 10, recv_date: '16-12-26', ditto: [], uncertain: [] },
    { sr: 5, po_number: '363', garment: 'trouser', received_qty: null, recv_date: null, ditto: [], uncertain: [] },
  ] };
  const { lines, skipped } = buildScanLines(card, pos, '2026-12-21');
  expect(lines).toHaveLength(4);
  expect(lines[0]).toMatchObject({ po_number: 'PO-363', operation: 'Trouser', qty: '120', date: '2026-12-15', include: true });
  expect(lines[1].include).toBe(false);
  expect(lineBlockers(lines[1], '2026-12-21')[0]).toMatch(/future/);
  expect(lineBlockers({ ...lines[1], date: '2026-12-15' }, '2026-12-21')).toEqual([]);
  expect(lines[2].include).toBe(true);
  expect(lines[2].flags).toHaveLength(2);
  expect(lines[3].blocking[0]).toMatch(/PO 999 not found/);
  expect(skipped).toHaveLength(1);
});

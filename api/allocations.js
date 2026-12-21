const { getPool } = require('./_lib/db');
const { authenticateToken } = require('./_lib/auth');

const { requireControls, controlTransaction } = require('./_lib/controls');
const { canScan } = require('./_lib/scanAccess');
const ALLOWED_ROLES = ['Supervisor', 'Admin', 'Finishing'];
const LIVE_STATUS = `CASE WHEN qty_allocated <= qty_returned THEN 'Complete'
  WHEN allocation_date::date < CURRENT_DATE - 14 THEN 'Overdue'
  ELSE 'In Progress' END`;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const user = authenticateToken(req, res);
  if (!user) return;

  const pool = getPool();

  if (req.method === 'GET' && req.query.type === 'capacity') {
    try {
      await requireControls(pool);
      const component=String(req.query.component || '').trim().toLowerCase();
      const garment=component.split(' ')[0];
      if (!['shirt','trouser','dupatta'].includes(garment)) return res.status(400).json({success:false,message:'Choose a garment.'});
      const cut=await pool.query("SELECT COALESCE(SUM(quantity),0) qty FROM production_stage_events WHERE po_number=$1 AND component=$2 AND event_type='Cut'",[req.query.po_number,garment]);
      const assigned=await pool.query("SELECT COALESCE(SUM(qty_allocated),0) qty FROM stitcher_allocations WHERE po_number=$1 AND lower(trim(component))=$2 AND COALESCE(module_type,'Stitching')=$3",[req.query.po_number,component,req.query.module_type || 'Stitching']);
      return res.json({success:true,cut:Number(cut.rows[0].qty),allocated:Number(assigned.rows[0].qty),available:Math.max(0,Number(cut.rows[0].qty)-Number(assigned.rows[0].qty))});
    } catch(error) { return res.status(503).json({success:false,message:error.message}); }
  }

  if (req.method === 'GET') {
    await pool.query(`ALTER TABLE stitcher_allocations ADD COLUMN IF NOT EXISTS module_type VARCHAR(50) DEFAULT 'Stitching'`).catch(() => {});
    try {
      const conditions = [];
      const values = [];
      let paramIdx = 1;

      if (req.query.po_number) {
        conditions.push(`po_number = $${paramIdx++}`);
        values.push(req.query.po_number);
      }
      if (req.query.stitcher_code) {
        conditions.push(`stitcher_code = $${paramIdx++}`);
        values.push(req.query.stitcher_code);
      }
      if (req.query.stitcher_name) {
        conditions.push(`stitcher_name = $${paramIdx++}`);
        values.push(req.query.stitcher_name);
      }
      if (req.query.status) {
        conditions.push(`${LIVE_STATUS} = $${paramIdx++}`);
        values.push(req.query.status);
      }
      if (req.query.module_type) {
        conditions.push(`module_type = $${paramIdx++}`);
        values.push(req.query.module_type);
      }

      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const { rows } = await pool.query(
        `SELECT *, ${LIVE_STATUS} AS status, qty_rework + COALESCE((SELECT SUM(quantity) FROM allocation_rework_events r WHERE r.allocation_id=stitcher_allocations.id::text),0) AS qty_rework_total FROM stitcher_allocations ${where} ORDER BY created_at DESC`,
        values
      );
      return res.json({ success: true, allocations: rows });
    } catch (err) {
      console.error('Allocations GET error:', err.message);
      return res.status(500).json({ success: false, message: err.code === 'P0001' || err.status === 400 ? err.message : 'Server error.' });
    }

  } else if (req.method === 'POST') {
    // Cutting may allocate only through the job-card scan, and only while the scan is switched on.
    const scanCutting = user.role === 'Cutting' && canScan(user) && req.body?.source === 'scan';
    if (!ALLOWED_ROLES.includes(user.role) && !scanCutting) {
      return res.status(403).json({ success: false, error: 'Access denied' });
    }

    const { po_number, component, stitcher_code, qty_allocated, allocation_date, remarks } = req.body;
    const module_type = scanCutting ? 'Stitching' : req.body.module_type;
    if ((user.role==='Finishing' && module_type!=='Finishing') || (user.role==='Supervisor' && module_type && module_type!=='Stitching')) return res.status(403).json({success:false,message:'Allocate only within your own production module.'});

    if (!po_number || !component || !stitcher_code || !qty_allocated) {
      return res.json({ success: false, message: 'po_number, component, stitcher_code, and qty_allocated are required.' });
    }

    try {
      await requireControls(pool);
      // Verify po_number exists in cmt_rates with status='Approved'
      const { rows: rateCheck } = await pool.query(
        `SELECT id FROM cmt_rates WHERE po_number = $1 AND status = 'Approved' AND in_app_approved=TRUE`,
        [po_number]
      );
      if (!rateCheck.length) {
        return res.json({ success: false, message: 'No approved CMT rates found for this PO number.' });
      }

      // Look up stitcher by stitcher_code
      const { rows: stitcherRows } = await pool.query(
        `SELECT id, name FROM stitchers WHERE stitcher_code = $1`,
        [stitcher_code]
      );
      if (!stitcherRows.length) {
        return res.json({ success: false, message: 'Stitcher not found for the given stitcher_code.' });
      }
      const stitcher = stitcherRows[0];

      const { rows } = await pool.query(
        `INSERT INTO stitcher_allocations
           (allocation_date, po_number, component, stitcher_id, stitcher_code, stitcher_name,
            qty_allocated, qty_returned, qty_accepted, qty_rework, qty_rejected,
            status, remarks, allocated_by, module_type, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 0, 0, 0, 'In Progress', $8, $9, $10, NOW())
         RETURNING *`,
        [
          allocation_date || new Date().toISOString().split('T')[0],
          po_number,
          component,
          stitcher.id,
          stitcher_code,
          stitcher.name,
          qty_allocated,
          remarks || null,
          user.name,
          module_type || 'Stitching',
        ]
      );

      return res.json({ success: true, allocation: rows[0] });
    } catch (err) {
      console.error('Allocations POST error:', err.message);
      return res.status(500).json({ success: false, message: err.code === 'P0001' || err.status === 400 ? err.message : 'Server error.' });
    }

  } else if (req.method === 'PUT') {
    const scanCutting = user.role === 'Cutting' && canScan(user) && req.body?.source === 'scan' && req.body?.action !== 'accept_rework';
    if (!ALLOWED_ROLES.includes(user.role) && !scanCutting) {
      return res.status(403).json({ success: false, error: 'Access denied' });
    }

    const { id, qty_returned_delta, qty_accepted_delta, qty_rework_delta, qty_rejected_delta, remarks } = req.body;
    if (!id) {
      return res.json({ success: false, message: 'id is required.' });
    }

    if (req.body.action === 'accept_rework') {
      try {
        await requireControls(pool);
        const quantity=Number(req.body.quantity);
        if(!Number.isInteger(quantity) || quantity<=0 || !String(req.body.reason || '').trim()) return res.status(400).json({success:false,message:'Enter whole accepted rework pieces and a verification note.'});
        await controlTransaction(pool,user,async client=>{
          const source=await client.query('SELECT * FROM stitcher_allocations WHERE id=$1',[id]);
          if(!source.rows.length) throw Object.assign(new Error('Allocation not found.'),{status:400});
          if(user.role!=='Admin' && (source.rows[0].module_type || 'Stitching')!==(user.role==='Finishing'?'Finishing':'Stitching')) throw Object.assign(new Error('Only the responsible production module can accept this rework.'),{status:400});
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`production:${source.rows[0].po_number}`]);
          await client.query("SELECT set_config('app.accept_rework',$1,true)",[String(id)]);
          const result=await client.query('UPDATE stitcher_allocations SET qty_accepted=qty_accepted+$1,qty_rework=qty_rework-$1,last_updated_by=$2,last_updated_at=NOW() WHERE id=$3 AND qty_rework>=$1',[quantity,user.name,id]);
          if(!result.rowCount) throw Object.assign(new Error('Rework balance changed. Refresh and try again.'),{status:400});
          await client.query('INSERT INTO allocation_rework_events(allocation_id,quantity,reason,accepted_by) VALUES($1,$2,$3,$4)',[String(id),quantity,req.body.reason.trim(),user.name]);
        });
        return res.json({success:true});
      } catch(error) {return res.status(error.status===400 || error.code==='P0001'?400:500).json({success:false,message:error.status===400 || error.code==='P0001'?error.message:'Rework acceptance failed.'});}
    }

    try {
      await requireControls(pool);
      // Fetch current row
      const { rows: current } = await pool.query(
        `SELECT qty_allocated, qty_returned, qty_accepted, qty_rework, qty_rejected, allocation_date, module_type
         FROM stitcher_allocations WHERE id = $1`,
        [id]
      );
      if (!current.length) {
        return res.json({ success: false, message: 'Allocation not found.' });
      }

      const row = current[0];
      if(user.role!=='Admin' && (row.module_type || 'Stitching')!==(user.role==='Finishing'?'Finishing':'Stitching')) return res.status(403).json({success:false,message:'Update returns only within your production module.'});
      const deltaReturned = Number(qty_returned_delta  || 0);
      const deltaAccepted = Number(qty_accepted_delta  || 0);
      const deltaRework   = Number(qty_rework_delta    || 0);
      const deltaRejected = Number(qty_rejected_delta  || 0);

      if (![deltaReturned,deltaAccepted,deltaRework,deltaRejected].every(n => Number.isInteger(n) && n >= 0)) return res.status(400).json({success:false,message:'Return quantities must be nonnegative whole pieces.'});
      const newQtyReturned = Number(row.qty_returned || 0) + deltaReturned;

      if (newQtyReturned > Number(row.qty_allocated)) {
        return res.status(400).json({ success: false, message: 'Returned quantity would exceed allocated quantity.' });
      }
      if (deltaAccepted + deltaRework + deltaRejected !== deltaReturned) {
        return res.json({ success: false, message: 'qty_accepted + qty_rework + qty_rejected must equal qty_returned delta.' });
      }

      // Delta update — accumulate into existing values
      const setClauses = [
        `qty_returned = qty_returned + $1`,
        `qty_accepted = qty_accepted + $2`,
        `qty_rework   = qty_rework   + $3`,
        `qty_rejected = qty_rejected + $4`,
        `last_updated_by = $5`,
        `last_updated_at = NOW()`,
      ];
      const values = [deltaReturned, deltaAccepted, deltaRework, deltaRejected, user.name];

      if (remarks !== undefined) {
        values.push(remarks);
        setClauses.push(`remarks = $${values.length}`);
      }

      values.push(id);
      const whereParam = `$${values.length}`;

      const updated = await pool.query(
        `UPDATE stitcher_allocations SET ${setClauses.join(', ')} WHERE id = ${whereParam} AND qty_returned + $1 <= qty_allocated`,
        values
      );

      if (updated.rowCount === 0) return res.status(400).json({success:false,message:'Allocation changed or returned quantity exceeds the balance. Refresh and retry.'});
      // Auto-update status based on new remaining quantity
      const newRemaining = Number(row.qty_allocated) - newQtyReturned;
      let newStatus;
      if (newRemaining === 0) {
        newStatus = 'Complete';
      } else {
        const allocationDate = new Date(row.allocation_date);
        const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
        newStatus = allocationDate < fourteenDaysAgo ? 'Overdue' : 'In Progress';
      }

      await pool.query(
        `UPDATE stitcher_allocations SET status = $1 WHERE id = $2`,
        [newStatus, id]
      );

      return res.json({ success: true });
    } catch (err) {
      console.error('Allocations PUT error:', err.message);
      return res.status(500).json({ success: false, message: err.code === 'P0001' || err.status === 400 ? err.message : 'Server error.' });
    }

  } else {
    return res.status(405).json({ success: false, message: 'Method not allowed.' });
  }
}

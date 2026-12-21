-- Safety Trouser (Dec 2026)
-- Adds a "Safety Trouser" stitching rate: extra work on trousers, paid on top of the normal Trouser rate.
-- Works like Trouser Patching: allocation component 'trouser safety', payment operation 'Trouser Safety',
-- limited by trouser cut pieces and by each worker's accepted 'trouser safety' allocation.
-- RUN THIS ONCE IN SUPABASE -> SQL EDITOR *BEFORE* PUSHING THE CODE.
-- Safe to run more than once. Existing rates get 0 for the new column, so nothing changes for old POs.

BEGIN;

ALTER TABLE cmt_rates ADD COLUMN IF NOT EXISTS trouser_safety NUMERIC(10,2) NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION guard_allocation_cut_cap() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE garment TEXT; allocated NUMERIC; ceiling NUMERIC;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Allocation deletion is disabled; retain production history'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('production:'||NEW.po_number));
 NEW.component:=lower(trim(NEW.component));
 NEW.module_type:=COALESCE(NEW.module_type,'Stitching');
 IF NEW.module_type NOT IN ('Stitching','Finishing') OR (NEW.module_type='Stitching' AND NEW.component !~ '^((shirt|trouser|dupatta)( patching)?|trouser safety)$') OR (NEW.module_type='Finishing' AND NEW.component !~ '^(shirt|trouser|dupatta) (patching|clipping|heming|tussling|pressing)$') THEN RAISE EXCEPTION 'Choose the correct garment operation and production module'; END IF;
 garment:=split_part(NEW.component,' ',1);
 IF garment NOT IN ('shirt','trouser','dupatta') OR NEW.component !~ '^((shirt|trouser|dupatta)( (patching|clipping|heming|tussling|pressing))?|trouser safety)$' THEN
  RAISE EXCEPTION 'Choose a garment and operation. Legacy bare patching must be reconciled.';
 END IF;
 IF TG_OP='UPDATE' AND (NEW.po_number<>OLD.po_number OR NEW.component<>lower(trim(OLD.component)) OR NEW.stitcher_code<>OLD.stitcher_code OR NEW.module_type IS DISTINCT FROM OLD.module_type) THEN RAISE EXCEPTION 'Allocation identity cannot change'; END IF;
 IF TG_OP='UPDATE' AND (NEW.qty_accepted<OLD.qty_accepted OR NEW.qty_returned<OLD.qty_returned OR (NEW.qty_rework<OLD.qty_rework AND NOT(COALESCE(current_setting('app.accept_rework',true),'')=NEW.id::text AND NEW.qty_returned=OLD.qty_returned AND NEW.qty_allocated=OLD.qty_allocated AND NEW.qty_accepted-OLD.qty_accepted=OLD.qty_rework-NEW.qty_rework)) OR NEW.qty_rejected<OLD.qty_rejected) THEN RAISE EXCEPTION 'Production returns are cumulative; historic accepted output cannot be reduced'; END IF;
 IF NEW.qty_allocated IS NULL OR NEW.qty_returned IS NULL OR NEW.qty_accepted IS NULL OR NEW.qty_rework IS NULL OR NEW.qty_rejected IS NULL THEN RAISE EXCEPTION 'Allocation quantities cannot be blank'; END IF;
 IF NEW.qty_allocated<=0 OR NEW.qty_allocated<>trunc(NEW.qty_allocated) OR LEAST(NEW.qty_returned,NEW.qty_accepted,NEW.qty_rework,NEW.qty_rejected)<0 OR
  NEW.qty_returned<>trunc(NEW.qty_returned) OR NEW.qty_accepted<>trunc(NEW.qty_accepted) OR NEW.qty_rework<>trunc(NEW.qty_rework) OR NEW.qty_rejected<>trunc(NEW.qty_rejected) OR
  NEW.qty_returned>NEW.qty_allocated OR NEW.qty_accepted+NEW.qty_rework+NEW.qty_rejected<>NEW.qty_returned THEN RAISE EXCEPTION 'Return whole pieces; accepted + rework + rejected must equal returned and stay within allocation'; END IF;
 ceiling:=cut_pieces(NEW.po_number,garment);
 SELECT COALESCE(SUM(qty_allocated),0) INTO allocated FROM stitcher_allocations
  WHERE po_number=NEW.po_number AND lower(trim(component))=NEW.component AND COALESCE(module_type,'Stitching')=COALESCE(NEW.module_type,'Stitching') AND id IS DISTINCT FROM NEW.id;
 IF allocated+NEW.qty_allocated>ceiling THEN RAISE EXCEPTION 'Only % % pieces were cut; this operation already has % allocated. Record verified cuts in Production flow first.',ceiling,garment,allocated; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION guard_payment_controls() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE g TEXT; ceiling NUMERIC; claimed NUMERIC; accepted NUMERIC; worker_claimed NUMERIC; allocation_key TEXT; effective_component TEXT; effective_operation TEXT; mapped TEXT; run payroll_runs; r cmt_rates; rate_field TEXT; expected_rate NUMERIC;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Payment history cannot be deleted'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('payroll:'||NEW.week_ending::text));
 SELECT * INTO run FROM payroll_runs WHERE week_ending=NEW.week_ending;
 IF TG_OP='UPDATE' THEN
  IF OLD.payment_status='Paid' THEN RAISE EXCEPTION 'Paid entries are immutable'; END IF;
  IF NEW.week_ending IS DISTINCT FROM OLD.week_ending OR NEW.po_number<>OLD.po_number OR NEW.stitcher_code<>OLD.stitcher_code OR NEW.department<>OLD.department OR NEW.operation<>OLD.operation OR NEW.component IS DISTINCT FROM OLD.component OR NEW.rate<>OLD.rate OR NEW.rate_version_id IS DISTINCT FROM OLD.rate_version_id THEN RAISE EXCEPTION 'Claim identity and locked rate cannot change'; END IF;
 END IF;
 IF run.status IN ('Pending_CEO','Approved','Paid') THEN
  IF TG_OP='INSERT' OR current_setting('app.payroll_payout',true) IS DISTINCT FROM NEW.week_ending::text OR run.status<>'Approved' OR NEW.payment_status<>'Paid' OR
    (to_jsonb(NEW)-ARRAY['payment_status','payment_date']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['payment_status','payment_date']) THEN
   RAISE EXCEPTION 'This payroll week is frozen for CEO approval or already approved. Put late work in a later open payroll week.';
  END IF;
 END IF;
 IF NEW.payment_status='Paid' AND (TG_OP='INSERT' OR OLD.payment_status<>'Verified' OR run.status IS DISTINCT FROM 'Approved' OR current_setting('app.payroll_payout',true) IS DISTINCT FROM NEW.week_ending::text) THEN RAISE EXCEPTION 'Use the CEO-approved payroll payout in Controls to mark payments paid'; END IF;
 IF TG_OP='INSERT' AND NEW.payment_status<>'Pending' THEN RAISE EXCEPTION 'New claims must start Pending'; END IF;
 IF NEW.qty_claimed IS NULL OR NEW.rate IS NULL OR NEW.amount IS NULL OR NEW.week_ending IS NULL THEN RAISE EXCEPTION 'Claim quantity, rate, amount and payroll week are required'; END IF;
 IF NEW.component IS NULL OR length(trim(NEW.component))=0 THEN RAISE EXCEPTION 'A claim must identify its garment'; END IF;
 IF NEW.qty_claimed<=0 OR NEW.qty_claimed<>trunc(NEW.qty_claimed) OR NEW.rate<=0 OR NEW.amount<0 OR NEW.amount<>round(NEW.qty_claimed*NEW.rate,2) THEN RAISE EXCEPTION 'Whole-piece claim and locked rate must determine the amount'; END IF;
 IF TG_OP='INSERT' THEN
  SELECT * INTO r FROM cmt_rates WHERE id::text=NEW.rate_version_id AND status='Approved' AND in_app_approved AND po_number=NEW.po_number;
  IF r.id IS NULL THEN RAISE EXCEPTION 'An approved rate version must be attached to each new claim'; END IF;
  rate_field:=CASE WHEN NEW.department='Cutting' THEN 'cutting'
   WHEN NEW.department='Stitching' THEN CASE WHEN lower(NEW.operation) LIKE '%patching' THEN 'patching' WHEN lower(trim(NEW.operation))='trouser safety' THEN 'trouser_safety' ELSE lower(NEW.operation) END
   ELSE CASE NEW.department WHEN 'Finishing Shirt' THEN 'fs_' WHEN 'Finishing Trouser' THEN 'ft_' WHEN 'Finishing Dupatta' THEN 'fd_' ELSE '' END||lower(NEW.operation) END;
  expected_rate:=(to_jsonb(r)->>rate_field)::numeric;
  IF expected_rate IS NULL OR expected_rate<=0 OR expected_rate<>NEW.rate THEN RAISE EXCEPTION 'Claim rate does not match its approved rate version'; END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('production:'||NEW.po_number));
 effective_component:=lower(trim(NEW.component)); effective_operation:=lower(trim(NEW.operation));
 IF NEW.department='Stitching' AND effective_component='patching' THEN
  SELECT garment INTO mapped FROM patching_links WHERE payment_id=NEW.id::text;
  IF mapped IS NULL THEN RAISE EXCEPTION 'Admin must link historical patching to its garment in Controls before payroll approval'; END IF;
  effective_component:=mapped||' patching'; effective_operation:=mapped||' patching';
 END IF;
 IF NEW.department='Stitching' AND effective_operation LIKE '%patching' AND EXISTS(SELECT 1 FROM cmt_payments p LEFT JOIN patching_links l ON l.payment_id=p.id::text WHERE p.po_number=NEW.po_number AND p.department='Stitching' AND lower(trim(p.component))='patching' AND l.payment_id IS NULL) THEN RAISE EXCEPTION 'Unlinked historical patching on this PO needs Admin reconciliation in Controls'; END IF;
 FOR g IN SELECT trim(v) FROM unnest(string_to_array(CASE WHEN NEW.department='Cutting' THEN NEW.component ELSE split_part(effective_component,' ',1) END,',')) v LOOP
  IF g NOT IN ('shirt','trouser','dupatta') OR effective_operation='patching' AND NEW.department IN ('Cutting','Stitching') THEN RAISE EXCEPTION 'Patching must name its garment'; END IF;
  ceiling:=cut_pieces(NEW.po_number,g);
  IF NEW.department='Cutting' THEN
   SELECT COALESCE(SUM(quantity),0) INTO accepted FROM production_stage_events WHERE po_number=NEW.po_number AND component=g AND event_type='Cut' AND worker_code=NEW.stitcher_code;
   SELECT COALESCE(SUM(qty_claimed),0), COALESCE(SUM(qty_claimed) FILTER(WHERE stitcher_code=NEW.stitcher_code),0) INTO claimed,worker_claimed FROM cmt_payments WHERE po_number=NEW.po_number AND department='Cutting' AND lower(operation) LIKE '%'||g||'%' AND id IS DISTINCT FROM NEW.id;
  ELSE
   allocation_key:=CASE WHEN NEW.department LIKE 'Finishing%' THEN g||' '||lower(NEW.operation) ELSE effective_component END;
   SELECT COALESCE(SUM(qty_accepted),0) INTO accepted FROM stitcher_allocations WHERE po_number=NEW.po_number AND stitcher_code=NEW.stitcher_code AND lower(trim(component))=allocation_key AND COALESCE(module_type,'Stitching')=CASE WHEN NEW.department LIKE 'Finishing%' THEN 'Finishing' ELSE 'Stitching' END;
   SELECT COALESCE(SUM(qty_claimed),0), COALESCE(SUM(qty_claimed) FILTER(WHERE stitcher_code=NEW.stitcher_code),0) INTO claimed,worker_claimed FROM cmt_payments p LEFT JOIN patching_links l ON l.payment_id=p.id::text WHERE p.po_number=NEW.po_number AND lower(trim(p.department))=lower(trim(NEW.department)) AND (CASE WHEN p.department='Stitching' AND lower(trim(p.component))='patching' THEN l.garment||' patching' ELSE lower(trim(p.operation)) END)=effective_operation AND p.id IS DISTINCT FROM NEW.id;
  END IF;
  IF claimed+NEW.qty_claimed>ceiling THEN RAISE EXCEPTION '%: all claims for this operation must stay within % actual cut pieces',g,ceiling; END IF;
  IF worker_claimed+NEW.qty_claimed>accepted THEN RAISE EXCEPTION '%: worker has only % unclaimed accepted pieces',g,GREATEST(0,accepted-worker_claimed); END IF;
 END LOOP;
 RETURN NEW;
END $$;

COMMIT;

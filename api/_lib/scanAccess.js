// Job-card scan access. Switched on only by Vercel env vars:
//   GEMINI_API_KEY     - free AI reading key from Google AI Studio (used first if set), or
//   ANTHROPIC_API_KEY  - paid Claude key (used if no Gemini key)
//   SCAN_UPLOAD_USERS  - comma-separated ProdFlow login names allowed to scan (e.g. "Zain")
// Delete SCAN_UPLOAD_USERS (and redeploy) to switch the feature off for everyone.
const scanUsers = () => String(process.env.SCAN_UPLOAD_USERS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const hasKey = () => !!(process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY);
const canScan = user => hasKey() && scanUsers().includes(String(user?.name || '').trim().toLowerCase());
module.exports = { canScan };

// Models sometimes append the revision to the part number ("164-3579-920 A" for part 164-3579-920, Rev A).
// The revision lives in its own field and must not become part of the identity used for duplicate
// detection and Odoo history, so a trailing separator + the same revision token is removed.
export function stripRevisionSuffix(partNumber, revision) {
  const pn = String(partNumber ?? "").trim();
  const rev = String(revision ?? "").trim().replace(/^rev\.?\s*/i, "");
  if (!pn || !rev || rev === "0") return pn || null;
  if (!/^[A-Za-z]{1,2}\d{0,2}$/.test(rev)) return pn;
  const m = pn.match(/^(.*\S)[\s_-]+(?:rev\.?\s*)?([A-Za-z]{1,2}\d{0,2})$/i);
  if (m && m[2].toUpperCase() === rev.toUpperCase() && /[0-9]/.test(m[1])) return m[1];
  return pn;
}

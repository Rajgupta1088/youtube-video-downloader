// Populate only for items the operator has permission to deliver to all site visitors.
export function permitted(site, id, env = process.env) {
  if (!id || !site || typeof id !== "string") return false;
  return (env.AUTHORIZED_MEDIA_IDS || "")
    .split(",")
    .some((entry) => entry.trim() === site + ":" + id);
}

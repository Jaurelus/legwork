// Cheap title gate so we only store wanted roles (keeps DB small + ranking relevant).
// The patterns below are the fallback for people who haven't listed their own target roles.
const TECH = /(software|developer|engineer|\bswe\b|\bsde\b|programmer|full[- ]?stack|front[- ]?end|back[- ]?end|devops|\bsre\b|reliability|data scientist|data analyst|machine learning|\bml\b|platform|cloud|security|\bqa\b|\bsdet\b|mobile|\bios\b|android|\bweb\b)/i;
const NOT_SOFTWARE = /(mechanical|electrical|civil|chemical|manufacturing|sales engineer|field engineer|hardware|facilities|structural|process engineer|industrial|nuclear|aerospace engineer|systems engineer(?!.*software)|support engineer|customer engineer|solutions engineer|recruit|account executive|account manager|sales|business development|technical operations|program manager|marketing|legal|counsel|finance|accountant|designer)/i;

export function isTechTitle(title = '') {
  return TECH.test(title) && !NOT_SOFTWARE.test(title);
}

const words = (text) => String(text || '').toLowerCase().split(/[^a-z0-9+#]+/).filter(Boolean);

/** True when every word of one wanted role appears in the title. Longer words also match endings ("nurse" finds "Nurses"). */
export function matchesRoles(title, roles = []) {
  const have = words(title);
  return roles.some((role) => {
    const need = words(role);
    return need.length > 0 && need.every((n) => have.some((h) => h === n || (n.length >= 4 && h.startsWith(n))));
  });
}

/** Is this a title the person wants? With no roles chosen, falls back to the software filter above. */
export function wantsTitle(title = '', roles = []) {
  return roles?.length ? matchesRoles(title, roles) : isTechTitle(title);
}

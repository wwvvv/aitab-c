export function resumeCreatorLogin(location, storage) {
  const current = new URL(location.href);
  if (current.searchParams.get('login') !== 'creator') return;
  const key = 'aitab-creator-return';
  const destination = storage.getItem(key);
  storage.removeItem(key);
  let target;
  try { target = new URL(destination ?? '/creator/', current.origin); }
  catch { return; }
  if (target.origin !== current.origin || target.protocol !== current.protocol || target.username || target.password) return;
  if (!target.pathname.startsWith('/creator/') || /%(?:2f|5c|25)/i.test(target.pathname)) return;
  location.replace(target.href);
}

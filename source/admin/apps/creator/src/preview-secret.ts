let secret = '';

export function collectPreviewSecret() {
  if (!/^\/creator\/preview\/[A-Za-z0-9_-]+$/.test(location.pathname)) return;
  secret = decodeURIComponent(location.hash.slice(1));
  history.replaceState(history.state, '', location.pathname + location.search);
}

export function takePreviewSecret() {
  const value = secret;
  secret = '';
  return value;
}

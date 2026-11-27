export function getAppCenterApp(appId, catalog) {
  return Array.isArray(catalog) ? catalog.find(app => app.id === appId) ?? null : null;
}

export function resolveAppCenterTarget() {
  return null;
}

export function collectAppCenterIds(navConfig) {
  const ids = new Set();
  function visit(entries) {
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      if (entry.component === 'appcenterapp' && typeof entry.config?.appId === 'string' && entry.config.appId) {
        ids.add(entry.config.appId);
      }
      visit(entry.children);
    }
  }
  visit(navConfig);
  return ids;
}

// Native apps may be added any number of times, so "present" means at least one
// desktop item (at any depth) still uses the component.
export function collectAppCenterComponents(navConfig) {
  const components = new Set();
  function visit(entries) {
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      if (typeof entry.component === 'string' && entry.component && entry.component !== 'appcenterapp') components.add(entry.component);
      visit(entry.children);
    }
  }
  visit(navConfig);
  return components;
}

// Use the saved instance, preferring the current group, including its folders.
export function findAppCenterWidget(navConfig, component, activeGroupId) {
  if (!Array.isArray(navConfig) || !component || component === 'appcenterapp') return null;
  function visit(entries) {
    if (!Array.isArray(entries)) return null;
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      if (entry.component === component) return entry;
      const nested = visit(entry.children);
      if (nested) return nested;
    }
    return null;
  }
  const current = navConfig.find(group => group?.id == activeGroupId);
  return visit(current?.children) || visit(navConfig);
}

export function createAppCenterDesktopItem() {
  throw new Error('APP_CENTER_APP_UNAVAILABLE');
}

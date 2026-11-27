// Client registry: which clients exist, which device classes they cover, and
// whether they may be offered as a download.
//
// `status` is the only switch that decides whether a download button exists.
// 'planned' rows are listed so the UI can say the version is not out yet, but
// they carry no downloadUrl, and `downloadable` is false. A planned client that
// rendered a download button would send users to a link that does not resolve.
//
// Nothing here is derived from the request. A caller cannot widen its own
// candidate set by claiming a device; it names a device class and gets the rows
// that cover it.

const REGISTRY = [
  {id: 'web', devices: ['desktop', 'tablet'], status: 'planned', entryUrl: 'https://web.aitab.de', downloadUrl: null},
  {id: 'pwa', devices: ['desktop', 'tablet', 'mobile'], status: 'planned', entryUrl: 'https://web.aitab.de', downloadUrl: null},
  {id: 'android', devices: ['mobile'], status: 'planned', entryUrl: null, downloadUrl: null},
  {id: 'ios', devices: ['mobile'], status: 'planned', entryUrl: null, downloadUrl: null},
  {id: 'chrome-extension', devices: ['desktop'], status: 'planned', entryUrl: null, downloadUrl: null},
  {id: 'edge-extension', devices: ['desktop'], status: 'planned', entryUrl: null, downloadUrl: null},
  {id: 'windows', devices: ['desktop'], status: 'planned', entryUrl: null, downloadUrl: null},
  {id: 'macos', devices: ['desktop'], status: 'planned', entryUrl: null, downloadUrl: null},
];

export const DEVICES = ['desktop', 'tablet', 'mobile'];

const RELEASED = 'released';

function view(row) {
  const released = row.status === RELEASED;
  return {
    id: row.id,
    status: row.status,
    devices: [...row.devices],
    entryUrl: released ? row.entryUrl : null,
    // Two guards on the same field: a planned row has no URL, and the boolean
    // makes the intent explicit for a UI that only reads the flag.
    downloadUrl: released ? row.downloadUrl : null,
    downloadable: released && typeof row.downloadUrl === 'string' && row.downloadUrl.length > 0,
  };
}

export function clientsForDevice(device) {
  if (!DEVICES.includes(device)) return [];
  return REGISTRY.filter((row) => row.devices.includes(device)).map(view);
}

// Whether a released client exists for this device class. Drives the choice
// between client_required and client_not_released: a device with no released
// client gets a neutral notice, not a download prompt.
export function hasReleasedClient(device) {
  if (!DEVICES.includes(device)) return false;
  return REGISTRY.some((row) => row.devices.includes(device) && row.status === RELEASED);
}

export function deviceFromHint(hint) {
  const value = typeof hint === 'string' ? hint.trim().toLowerCase() : '';
  return DEVICES.includes(value) ? value : '';
}

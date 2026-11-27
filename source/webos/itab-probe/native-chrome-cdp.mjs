/** Local isolated Chromium endpoint parsing; Node 24's Fetch port contract. */
const blocked = new Set([1,7,9,11,13,15,17,19,20,21,22,23,25,37,42,43,53,69,77,79,87,95,
  101,102,103,104,109,110,111,113,115,117,119,123,135,137,139,143,161,179,389,427,465,
  512,513,514,515,526,530,531,532,540,548,554,556,563,587,601,636,989,990,993,995,
  1719,1720,1723,2049,3659,4045,4190,5060,5061,6000,6566,6665,6666,6667,6668,6669,6679,6697,10080])
export function parseDevToolsPort(text) {
  const [port, endpoint] = String(text).trim().split(/\r?\n/)
  if (!/^\d{1,5}$/.test(port || '') || !/^\/devtools\/browser\/[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(endpoint || '')) return 0
  const number = Number(port)
  return number >= 1 && number <= 65535 ? number : 0
}
export function assertFetchDevToolsPort(port) {
  if (port < 1024 || blocked.has(port)) {
    const error = Error('Isolated Chromium selected a Fetch-reserved debugging port: ' + port)
    error.code = 'DTAB_DEBUG_PORT_RESERVED'
    throw error
  }
}

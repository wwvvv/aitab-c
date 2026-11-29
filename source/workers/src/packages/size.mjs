export const MAX_PACKAGE_BYTES = 32 * 1024 * 1024;
export const PACKAGE_SIZE_LABEL = `${MAX_PACKAGE_BYTES / (1024 * 1024)} MiB（${MAX_PACKAGE_BYTES.toLocaleString('en-US')} 字节）`;

export function assertPackageSize(bytes) {
  if (bytes > MAX_PACKAGE_BYTES) throw Object.assign(new Error(`包体积不能超过 ${PACKAGE_SIZE_LABEL}`), {status:413, code:'PACKAGE_TOO_LARGE'});
}

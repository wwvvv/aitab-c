import logo from './logo.svg?url';
export {logo};
export {default as StatusTag} from './StatusTag.vue';
export const theme = { colorPrimary: '#395fa8' };
export function formatBytes(bytes?: number | null) {
  if(bytes == null) return '—';
  return bytes < 1024 ? bytes+' B' : bytes < 1048576 ? (bytes/1024).toFixed(1)+' KiB' : (bytes/1048576).toFixed(2)+' MiB';
}
export function apiError(cause: any) {
  const response=cause?.response;
  return Object.assign(new Error(response?.data?.error?.message ?? cause?.message ?? '请求失败，请重试'),{status:response?.status});
}

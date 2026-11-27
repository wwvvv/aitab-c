import {nativeIconComponents} from './app-icons.mjs';

export const appCoverUrls=Object.freeze(Object.fromEntries(nativeIconComponents.map(component=>[component,`/ddli.cn/app-covers/${component}.webp`])));
export function appCoverUrl(component) {
  return Object.hasOwn(appCoverUrls,component)?appCoverUrls[component]:'';
}

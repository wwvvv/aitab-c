const trusted=['https://aitab.ddli.cn','https://aitab.de','https://web.aitab.de','https://cdn.aitab.de','https://ddli.cn','https://www.ddli.cn',...['localhost','127.0.0.1'].flatMap(h=>['18139','8787','5173'].map(p=>'http://'+h+':'+p))];
export const publicOrigins=origin=>new Set([...trusted,origin]);

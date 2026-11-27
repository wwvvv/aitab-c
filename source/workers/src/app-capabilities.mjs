const none=Object.freeze([]);
const capabilities=Object.freeze({
 reader:Object.freeze(['storage.book']),
 wallpaper:Object.freeze(['storage.wallpaper']),
 gallery:Object.freeze(['gallery.manage']),
 'ai-image':Object.freeze(['storage.media']),
});
export const applicationCapabilities=component=>Object.hasOwn(capabilities,component)?capabilities[component]:none;

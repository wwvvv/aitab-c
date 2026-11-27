// Mirror async-init's locale and the original theme/layout controller's defaults.
// The caller owns this hydrated copy; never pass a wire sync baseline here.
export function initializeNativePreferences(config,{language,dark}){
 if(!config.lang||config.lang==='auto')config.lang=language;
 if(config.theme?.system)config.theme={...config.theme,mode:dark?'dark':'light'};
 if(config.sidebar)config.sidebar={...config.sidebar,placement:['bottom','right'].includes(config.sidebar.placement)?'bottom':'top'};
 return config;
}

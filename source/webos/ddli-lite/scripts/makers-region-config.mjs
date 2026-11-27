export const mainlandRegions=['ap-guangzhou','ap-shanghai','ap-nanjing','ap-beijing','ap-chengdu']
export const overseasRegions=['ap-singapore','ap-hongkong','ap-bangkok','ap-jakarta','ap-seoul','ap-tokyo','eu-frankfurt','na-ashburn','na-siliconvalley']
// CLI 1.6.40 canonical structure; omit regions unless explicitly selected.
export function cloudConfig({mainlandRegion,overseasRegion}={}){
 const regions={}
 for(const [key,value,allowed] of [['mainland',mainlandRegion,mainlandRegions],['overseas',overseasRegion,overseasRegions]]){
  if(value!==undefined){if(!allowed.includes(value))throw Error('INVALID_FUNCTION_REGION');regions[key]=[value]}
 }
 return {maxDuration:30,...(Object.keys(regions).length?{regions}:{})}
}

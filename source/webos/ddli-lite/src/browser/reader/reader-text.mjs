// TXT parsing has no HTML execution and works in both Node tests and the browser.
export function decodeReaderText(bytes){
 let text,encoding='UTF-8';
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{text=new TextDecoder('gb18030',{fatal:true}).decode(bytes);encoding='GB18030';}
 text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
 if(!text.trim()||text.includes('\0'))throw Error('TXT 内容为空或不是有效文本');
 return {text,encoding};
}
export function readerTextChapters(text){
 // A heading is a short standalone line, not a sentence beginning with 第…章.
 const pattern=/^(?:第[零〇一二三四五六七八九十百千万两0-9０-９]+[章回节卷部篇][ \t:：、.-]?[^\n:：。！？]{0,60}|(?:序章|序言|楔子|尾声|后记|番外)[ \t:：、.-]?[^\n:：。！？]{0,60}|chapter[ \t]+[0-9ivxlcdm]+[^\n:。！？]{0,60})[ \t]*$/gim;
 const starts=[...text.matchAll(pattern)].slice(0,2000).map(m=>({label:m[0].trim(),start:m.index}));
 if(!starts.length||starts[0].start>0)starts.unshift({label:starts.length?'前言':'正文',start:0});
 const chapters=[];
 for(let i=0;i<starts.length;i++){
  const end=starts[i+1]?.start??text.length;
  if(!text.slice(starts[i].start,end).trim())continue;
  for(let start=starts[i].start,n=0;start<end;n++){
   let stop=Math.min(start+16000,end);if(stop<end){const newline=text.lastIndexOf('\n',stop);if(newline>start+8000)stop=newline+1;}
   chapters.push({label:starts[i].label+(n?`（续 ${n}）`:''),start,end:stop});start=stop;
  }
 }
 return chapters;
}

DELETE FROM public_widgets
WHERE json_type(original,'$.iframeSrc')='text'
 AND json_extract(original,'$.iframeSrc')<>''
 AND (
  substr(json_extract(original,'$.iframeSrc'),1,1)<>'/'
  OR substr(json_extract(original,'$.iframeSrc'),1,2)='//'
  OR instr(json_extract(original,'$.iframeSrc'),char(92))>0
  OR instr(json_extract(original,'$.iframeSrc'),char(0))>0
  OR json_extract(original,'$.iframeSrc') GLOB ('*['||char(1)||'-'||char(32)||char(127)||']*')
 );
DELETE FROM app_center_stats WHERE app_key NOT IN (SELECT 'widget-'||id FROM public_widgets);
DELETE FROM app_center_ratings WHERE app_key NOT IN (SELECT 'widget-'||id FROM public_widgets);

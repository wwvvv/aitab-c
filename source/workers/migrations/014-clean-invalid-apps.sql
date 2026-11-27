DELETE FROM app_center_apps;
DELETE FROM public_widgets
WHERE json_extract(original,'$.component') IN (
 'imgCompress','timestamp','chinaedu','qwertyLearner','encryptionTools','colorAvatar',
 'relationship','webGradients','ip','uppercase','xiayigejiaqi','multiavatar',
 '2048','aibot','aippt','audioConvert','audioCut','dino','drinkWater',
 'games','gallery','pdfConvert','videoConvert','videoCut'
);
DELETE FROM app_center_stats WHERE app_key NOT IN (SELECT 'widget-'||id FROM public_widgets);
DELETE FROM app_center_ratings WHERE app_key NOT IN (SELECT 'widget-'||id FROM public_widgets);

'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {encodePaidPreview}=require('./encode-paid-preview');

async function importAdditionalPaidPreviews(root=path.join(__dirname,'..','web')){
 const privateRoot=path.join(root,'..','private-routine-videos');
 const destination=path.join(root,'assets','paid-previews-v3');
 await fs.mkdir(privateRoot,{recursive:true});
 await fs.mkdir(destination,{recursive:true});
 for(const slug of ['call-me-maybe-poker-face','tell-me-why-trust-me','calm-down-crazy-in-love']){
  const source=path.join(root,'assets','individual-previews',slug+'.mp4');
  const privateSource=path.join(privateRoot,slug+'.mp4');
  if(slug!=='call-me-maybe-poker-face')await fs.copyFile(source,privateSource);
  await fs.copyFile(path.join(root,'assets','individual-previews',slug+'.jpg'),path.join(privateRoot,slug+'.jpg'));
  if(slug==='call-me-maybe-poker-face')await fs.copyFile(source,path.join(destination,slug+'.mp4'));
  else await encodePaidPreview(privateSource,path.join(destination,slug+'.mp4'));
  await fs.copyFile(path.join(privateRoot,slug+'.jpg'),path.join(destination,slug+'.jpg'));
  await fs.copyFile(path.join(destination,slug+'.mp4'),source);
  const filename=path.join(root,'routines',slug,'index.html');
  const html=await fs.readFile(filename,'utf8');
  await fs.writeFile(filename,html.replaceAll('/assets/individual-previews/'+slug,'/assets/paid-previews-v3/'+slug));
 }
}
module.exports={importAdditionalPaidPreviews};

'use strict';
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const exec=promisify(execFile);

async function encodePaidPreview(source,destination){
 await exec('ffmpeg',['-v','error','-y','-threads','2','-i',source,'-t','20',
  '-map','0:v:0','-map','0:a:0?',
  '-vf',"scale=w='min(iw,960)':h='min(ih,960)':force_original_aspect_ratio=decrease:force_divisible_by=2,gblur=sigma=8:enable='gte(t,5)'",
  '-c:v','libx264','-threads','2','-preset','fast','-crf','23','-pix_fmt','yuv420p',
  '-c:a','aac','-b:a','128k','-movflags','+faststart',destination],{timeout:180000});
}
module.exports={encodePaidPreview};

import {inspectImage} from '../public/image.js';
import {MAX_IMAGE_BYTES} from '../public/model.js';
export function imageInput(value){
  if(!value||!['image/jpeg','image/png'].includes(value.mime)||typeof value.base64!=='string'||value.base64.length>Math.ceil(MAX_IMAGE_BYTES/3)*4||!value.base64.length||! /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value.base64))throw new Error('3MB 이하의 JPEG·PNG 이미지가 필요합니다.');
  const bytes=Buffer.from(value.base64,'base64');
  if(bytes.length>MAX_IMAGE_BYTES||bytes.toString('base64')!==value.base64)throw new Error('이미지 인코딩이 올바르지 않습니다.');
  const info=inspectImage(bytes);
  if(info.mime!==value.mime||info.width>1600||info.height>1600)throw new Error('이미지 형식이 다르거나 1600px 크기를 초과했습니다.');
  if(info.mime==='image/jpeg'&&(bytes.at(-2)!==255||bytes.at(-1)!==217))throw new Error('JPEG 파일이 잘렸습니다.');
  if(info.mime==='image/png'&&(bytes.length<45||bytes.subarray(-8,-4).toString('ascii')!=='IEND'))throw new Error('PNG 파일이 잘렸습니다.');
  return {mime:info.mime,base64:value.base64};
}

export function inspectImage(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<24)throw new Error('이미지 파일이 너무 짧거나 손상되었습니다.');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let width,height,mime;
  if([137,80,78,71,13,10,26,10].every((value,index)=>bytes[index]===value)){
    if(view.getUint32(8)!==13||String.fromCharCode(...bytes.slice(12,16))!=='IHDR')throw new Error('PNG 헤더가 올바르지 않습니다.');
    width=view.getUint32(16);height=view.getUint32(20);mime='image/png';
  }else if(bytes[0]===255&&bytes[1]===216){
    let offset=2;
    while(offset+4<=bytes.length){
      if(bytes[offset]!==255)throw new Error('JPEG 헤더가 올바르지 않습니다.');
      while(bytes[offset]===255)offset++;
      const marker=bytes[offset++];if(marker===217||marker===218)break;
      const size=view.getUint16(offset);if(size<2||offset+size>bytes.length)throw new Error('JPEG 정보가 잘렸습니다.');
      if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){
        if(size<8)throw new Error('JPEG 크기 정보가 올바르지 않습니다.');
        height=view.getUint16(offset+3);width=view.getUint16(offset+5);mime='image/jpeg';break;
      }
      offset+=size;
    }
  }
  if(!mime||!width||!height||width>12000||height>12000||width*height>24000000)throw new Error('JPEG·PNG 사진만 지원하며 최대 2,400만 화소까지 사용할 수 있습니다.');
  return {width,height,mime};
}

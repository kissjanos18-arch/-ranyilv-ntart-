function myshiftJobFileSize(bytes){
 const n=Number(bytes)||0;
 return n<1024*1024?Math.max(1,Math.round(n/1024))+" KB":(n/1024/1024).toFixed(1)+" MB";
}
async function myshiftJobFileToStoredBytes(file){
 if(typeof Blob!=="undefined"&&file instanceof Blob)return file.arrayBuffer();
 if(file instanceof ArrayBuffer)return file.slice(0);
 if(ArrayBuffer.isView(file))return file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength);
 throw new TypeError("A JOB FILE mellékletnek Blob vagy bináris adatnak kell lennie.");
}
function myshiftJobFileToBlob(value,type){
 if(typeof Blob!=="undefined"&&value instanceof Blob)return value;
 if(value instanceof ArrayBuffer||ArrayBuffer.isView(value))return new Blob([value],{type:typeof type==="string"&&type?type:"application/octet-stream"});
 return null;
}
window.myshiftJobFileSize = myshiftJobFileSize;
window.MYSHIFT_PERSONAL_FILE_UTILS = Object.freeze({
 myshiftJobFileSize,
 myshiftJobFileToStoredBytes,
 myshiftJobFileToBlob
});

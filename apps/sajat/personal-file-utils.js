function myshiftJobFileSize(bytes){
 const n=Number(bytes)||0;
 return n<1024*1024?Math.max(1,Math.round(n/1024))+" KB":(n/1024/1024).toFixed(1)+" MB";
}
window.myshiftJobFileSize = myshiftJobFileSize;
window.MYSHIFT_PERSONAL_FILE_UTILS = Object.freeze({ myshiftJobFileSize });

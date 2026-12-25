/** Verify the HttpOnly cookie on a fresh request before committing UI login state. */
export async function verifyLoginSession(path, expectedUserId, loginResponse, fetcher=fetch) {
  if(!['/api/auth/session','/api/auth/customer-session','/api/auth/me'].includes(path)||
     typeof expectedUserId!=='string'||!expectedUserId)throw Error('Phản hồi đăng nhập thiếu định danh.');
  const response=await fetcher(path,{credentials:'same-origin',cache:'no-store',redirect:'error'});
  if(!response.ok)throw Error(response.status===401||response.status===403
    ? 'Đăng nhập chưa tạo được phiên hợp lệ ('+response.status+'). Kiểm tra cookie, quyền và nguồn dữ liệu.'
    : 'Không thể xác minh phiên đăng nhập ('+response.status+'). Kiểm tra kết nối máy chủ.');
  const body=await response.json();
  const actual=body?.userId??body?.user?.user_id;
  if(actual!==expectedUserId)throw Error('Phiên đăng nhập không khớp tài khoản. Vui lòng đăng nhập lại.');
  const before=loginResponse?.headers.get('x-greenplus-provider'),after=response.headers.get('x-greenplus-provider');
  const version=loginResponse?.headers.get('x-greenplus-routing-version'),nextVersion=response.headers.get('x-greenplus-routing-version');
  if((before&&before!==after)||(version&&version!==nextVersion))throw Error('Nguồn dữ liệu đã thay đổi khi đăng nhập. Vui lòng thử lại.');
}

// Only challenge after the server verified the primary credential.
export function needsOtp(status, message) {
  return status === 401 && ['MFA code required or invalid', 'MFA code already used'].includes(message);
}
export function loginFeedback(status, message) {
  if (needsOtp(status, message)) return 'Nhập mã 6 chữ số từ ứng dụng xác thực. Nếu mã đã dùng, hãy đợi mã mới.';
  if (status === 503) return 'Dịch vụ đăng nhập chưa sẵn sàng. Vui lòng thử lại hoặc liên hệ quản trị viên.';
  if (status === 429) return 'Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.';
  return message || 'Không thể đăng nhập.';
}

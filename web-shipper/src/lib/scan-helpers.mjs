// Match the existing full order-code contract; never guess from a short code,
// execute QR content or navigate to a URL embedded in a QR image.
export function parseOrderCode(value) {
  if (typeof value !== "string" || value.length > 128) return null;
  const code = value.trim().replace(/^greenplus:\/?\/?/i, "");
  return /^[A-Za-z0-9_-]{1,100}$/.test(code) ? code : null;
}

export function cameraErrorMessage(error) {
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError")
    return "Chưa được cấp quyền camera. Bạn có thể cho phép camera trong trình duyệt, chọn ảnh QR hoặc nhập mã bên dưới.";
  if (error?.name === "NotFoundError")
    return "Không tìm thấy camera. Hãy chọn ảnh QR hoặc nhập mã bên dưới.";
  if (error?.name === "NotReadableError")
    return "Camera đang bận hoặc chưa mở được. Hãy đóng ứng dụng đang dùng camera rồi thử lại, hoặc nhập mã bên dưới.";
  return "Không mở được camera. Hãy thử lại, chọn ảnh QR hoặc nhập mã bên dưới.";
}

export type UserStatus = "active" | "inactive" | "banned" | "suspended";

export type RegisterInput = {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
};

export type SignInInput = {
  otp?: string;
  email: string;
  password: string;
};

export type UpdateProfileInput = {
  userId: string;
  name: string;
  email: string;
  phone: string;
  address?: string;
  latitude?: number | null;
  longitude?: number | null;
  imageUrl?: string;
};

export type UploadProfileImageInput = {
  userId: string;
  file: File;
};

export type UploadProfileImageResult = {
  path: string;
  publicUrl: string;
};

export type ChangePasswordInput = {
  userId: string;
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
};

export type UpdateAccountStatusInput = {
  userId: string;
  status: UserStatus;
};

export type UnlockAccountInput = {
  email: string;
  password: string;
};

export type SessionInfo = {
  session_id: string;
  user_id: string;
  login_time: string;
  access_token?: string;
};

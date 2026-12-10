import { storageFor } from "../../../../packages/supabase-shared/src/storage-provider.mjs";
import { identityDb as supabaseServer } from "../../core/identity-db";
import { UserStatus } from "./auth.types";

const PROFILE_IMAGE_BUCKET = "User_Images";

export type UserRow = {
  user_id: string;
  role_id: string | null;
  name: string;
  email: string;
  password: string;
  phone: string | null;
  address: string | null;
  image_url: string | null;
  status: UserStatus;
  created_at: string;
};

export class AuthRepository {
  async findUserByEmail(email: string): Promise<UserRow | null> {
    const { data, error } = await supabaseServer
      .from("users")
      .select(
        "user_id,role_id,name,email,password,phone,address,image_url,status,created_at",
      )
      .ilike("email", email.replace(/[\\%_]/g, "\\$&"))
      .limit(1);

    if (error) {
      throw new Error(error.message);
    }

    const rows = (data ?? []) as UserRow[];
    return rows[0] ?? null;
  }

  async findRoleNameById(roleId: string | null): Promise<string | null> {
    if (!roleId) {
      return null;
    }

    const { data, error } = await supabaseServer
      .from("roles")
      .select("role_name")
      .eq("role_id", roleId)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return data?.role_name ? String(data.role_name) : null;
  }

  async findUserById(userId: string): Promise<UserRow | null> {
    const { data, error } = await supabaseServer
      .from("users")
      .select(
        "user_id,role_id,name,email,password,phone,address,image_url,status,created_at",
      )
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return (data as UserRow | null) ?? null;
  }

  async findCustomerRoleId(): Promise<string | null> {
    const { data, error } = await supabaseServer
      .from("roles")
      .select("role_id")
      .eq("is_customer", true)
      .maybeSingle();

    if (!error && data?.role_id) {
      return String(data.role_id);
    }

    const { data: fallbackData, error: fallbackError } = await supabaseServer
      .from("roles")
      .select("role_id")
      .ilike("role_name", "customer")
      .maybeSingle();

    if (fallbackError) {
      return null;
    }

    return fallbackData?.role_id ? String(fallbackData.role_id) : null;
  }

  async createUser(input: {
    roleId: string | null;
    name: string;
    email: string;
    passwordHash: string;
  }): Promise<UserRow> {
    const insertPayload: {
      role_id?: string;
      name: string;
      email: string;
      password: string;
      status: "active";
    } = {
      name: input.name,
      email: input.email,
      password: input.passwordHash,
      status: "active",
    };

    if (input.roleId) {
      insertPayload.role_id = input.roleId;
    }

    const { data, error } = await supabaseServer
      .from("users")
      .insert(insertPayload)
      .select(
        "user_id,role_id,name,email,password,phone,address,image_url,status,created_at",
      )
      .single();

    if (error) {
      throw new Error(error.message);
    }

    return data as UserRow;
  }

  async updateProfile(input: {
    userId: string;
    name: string;
    email: string;
    phone: string;
    address?: string;
    latitude?: number | null;
    longitude?: number | null;
    imageUrl: string;
  }): Promise<UserRow> {
    const { data, error } = await supabaseServer
      .from("users")
      .update({
        name: input.name,
        email: input.email,
        phone: input.phone,
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
        ...(input.longitude !== undefined
          ? { longitude: input.longitude }
          : {}),
        image_url: input.imageUrl,
      })
      .eq("user_id", input.userId)
      .select(
        "user_id,role_id,name,email,password,phone,address,image_url,status,created_at",
      )
      .single();

    if (error) {
      throw new Error(error.message);
    }

    return data as UserRow;
  }

  async updateStatus(userId: string, status: UserStatus): Promise<UserRow> {
    const { data, error } = await supabaseServer
      .from("users")
      .update({ status })
      .eq("user_id", userId)
      .select(
        "user_id,role_id,name,email,password,phone,address,image_url,status,created_at",
      )
      .single();

    if (error) {
      throw new Error(error.message);
    }

    return data as UserRow;
  }

  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    const { error } = await supabaseServer
      .from("users")
      .update({ password: passwordHash })
      .eq("user_id", userId);

    if (error) {
      throw new Error(error.message);
    }
  }

  async uploadProfileImage(path: string, file: File): Promise<void> {
    const { error } = await storageFor(supabaseServer)
      .from(PROFILE_IMAGE_BUCKET)
      .upload(path, file, {
        contentType: file.type || undefined,
      });

    if (error) {
      throw new Error(error.message);
    }
  }

  getProfileImagePublicUrl(path: string): string {
    const { data } = storageFor(supabaseServer)
      .from(PROFILE_IMAGE_BUCKET)
      .getPublicUrl(path);
    return data.publicUrl;
  }
}

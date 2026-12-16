import { selectBackend } from "../../../../packages/supabase-shared/src/backend-provider.mjs";
import { controlPlaneDb } from "../../core/identity-db";
import {
  CreateUserInput,
  UpdateUserInput,
  UserRow,
} from "./user-management.types";

export class UserManagementRepository {
  private get supabase() {
    return controlPlaneDb();
  }

  async findCustomerRoleId(): Promise<string | null> {
    const { data, error } = await this.supabase
      .from("roles")
      .select("role_id")
      .eq("role_name", "customer")
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return data?.role_id ? String(data.role_id) : null;
  }

  async listUsers(): Promise<UserRow[]> {
    const items: UserRow[] = [];
    for (let page = 0; page < 80; page++) {
      const from = page * 500;
      const { data, error } = await this.supabase
        .from("users")
        .select(
          `
  user_id,
  role_id,
  store_id,
  name,
  email,
  password,
  phone,
  address,
  status,
  created_at,
  image_url,
  roles(
    role_name,
    is_customer,
    is_admin,
    is_manager,
    is_employee,
    is_shipper
  )
`,
        )
        .order("created_at", { ascending: false })
        .order("user_id", { ascending: true })
        .range(from, from + 499);
      if (error) throw new Error(error.message);
      items.push(...((data ?? []) as UserRow[]));
      if ((data ?? []).length < 500) return items;
    }
    throw new Error(
      "Too many users to enumerate safely; switch to server pagination",
    );
  }

  async findById(userId: string): Promise<UserRow | null> {
    const { data, error } = await this.supabase
      .from("users")
      .select(
        `
  user_id,
  role_id,
  store_id,
  name,
  email,
  password,
  phone,
  address,
  status,
  created_at,
  image_url,
  roles(
    role_name,
    is_customer,
    is_admin,
    is_manager,
    is_employee,
    is_shipper
  )
`,
      )
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return (data as UserRow | null) ?? null;
  }

  async findByEmail(email: string): Promise<UserRow | null> {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      return null;
    }

    const { data, error } = await this.supabase
      .from("users")
      .select(
        `
  user_id,
  role_id,
  store_id,
  name,
  email,
  password,
  phone,
  address,
  status,
  created_at,
  image_url,
  roles(
    role_name,
    is_customer,
    is_admin,
    is_manager,
    is_employee,
    is_shipper
  )
`,
      )
      .eq("email", normalizedEmail)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return (data as UserRow | null) ?? null;
  }

  async createUser(
    input: CreateUserInput & { passwordHash: string },
  ): Promise<UserRow> {
    const { data, error } = await this.supabase
      .from("users")
      .insert({
        role_id: input.roleId ?? (await this.findCustomerRoleId()),
        store_id: input.storeId ?? null,
        name: input.name,
        email: input.email,
        password: input.passwordHash,
        phone: input.phone?.trim() || null,
        address: input.address?.trim() || null,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        image_url: input.imageUrl?.trim() || null,
        status: input.status ?? "active",
      })
      .select(
        `
  user_id,
  role_id,
  store_id,
  name,
  email,
  password,
  phone,
  address,
  status,
  created_at,
  image_url,
  roles(
    role_name,
    is_customer,
    is_admin,
    is_manager,
    is_employee,
    is_shipper
  )
`,
      )
      .single();

    if (error) {
      throw new Error(error.message);
    }

    return data as UserRow;
  }

  async updateUser(input: UpdateUserInput): Promise<UserRow | null> {
    const docker = selectBackend() === "docker-multitenant";
    const hasScopeChange =
      typeof input.roleId !== "undefined" || typeof input.storeId !== "undefined";
    if (docker && hasScopeChange) {
      const { data: scopeOk, error: scopeError } = await this.supabase.rpc(
        "gp_admin_set_user_scope",
        {
          p_user_id: input.userId,
          p_role_id: input.roleId ?? null,
          p_store_id: input.storeId ?? null,
          p_set_role: typeof input.roleId !== "undefined",
          p_set_store: typeof input.storeId !== "undefined",
        },
      );
      if (scopeError) {
        throw new Error(scopeError.message);
      }
      if (!scopeOk) {
        return null;
      }
    }

    const payload: Record<string, string | number | boolean | null> = {};

    if (!docker && typeof input.roleId !== "undefined") payload.role_id = input.roleId;
    if (!docker && typeof input.storeId !== "undefined") payload.store_id = input.storeId;
    if (typeof input.name !== "undefined") payload.name = input.name.trim();
    if (typeof input.email !== "undefined") {
      payload.email = input.email.trim().toLowerCase();
      payload.google_subject = null;
    }
    if (typeof input.phone !== "undefined")
      payload.phone = input.phone.trim() || null;
    if (typeof input.address !== "undefined")
      payload.address = input.address.trim() || null;
    if (typeof input.latitude !== "undefined")
      payload.latitude = input.latitude;
    if (typeof input.longitude !== "undefined")
      payload.longitude = input.longitude;
    if (typeof input.imageUrl !== "undefined")
      payload.image_url = input.imageUrl.trim() || null;
    if (typeof input.status !== "undefined") { payload.status = input.status; payload.self_locked = false; }

    if (docker && Object.keys(payload).length === 0) {
      return this.findById(input.userId);
    }

    const { data, error } = await this.supabase
      .from("users")
      .update(payload)
      .eq("user_id", input.userId)
      .select(
        `
  user_id,
  role_id,
  store_id,
  name,
  email,
  password,
  phone,
  address,
  status,
  created_at,
  image_url,
  roles(
    role_name,
    is_customer,
    is_admin,
    is_manager,
    is_employee,
    is_shipper
  )
`,
      )
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return (data as UserRow | null) ?? null;
  }

  async deleteUser(userId: string): Promise<boolean> {
    if (selectBackend() === "docker-multitenant") {
      const { data, error } = await this.supabase.rpc("gp_admin_delete_user", {
        p_user_id: userId,
      });
      if (error) {
        throw new Error(error.message);
      }
      return Boolean(data);
    }
    const { data, error } = await this.supabase
      .from("users")
      .delete()
      .eq("user_id", userId)
      .select("user_id")
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return Boolean(data?.user_id);
  }
}

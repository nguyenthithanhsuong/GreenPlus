"use client";

import Link from "next/link";
import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  Database,
  Edit,
  HardDrive,
  Info,
  Layers,
  Mail,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Store,
  Trash2,
  X,
} from "lucide-react";
import AdminShell from "../shared/AdminShell";
import { usePermissions } from "@/lib/usePermissions";
import ConfirmActionDialog from "../users/ConfirmActionDialog";
import type {
  StoreBackendMode,
  StoreDisplayTier,
  StoreListInfrastructure,
  StoreProvisioningStatus,
  StoreRoutingStatus,
  StoreRow,
  StoreStatus,
  StoreTierCounts,
} from "../../backend/modules/stores/stores-management.types";
import type { UserSummary } from "../../backend/modules/users/user-management.types";

type StoreGeoMatch = { address: string; latitude: number; longitude: number };
type TierFilter = "all" | "basic" | "pro" | "enterprise" | "unknown";
type TenantStatusFilter = "all" | "active" | "provisioned" | "suspended" | "issue";

type StoreFormState = {
  name: string;
  description: string;
  address: string;
  ward: string;
  district: string;
  city: string;
  phone: string;
  email: string;
  managerId: string;
  status: StoreStatus;
  tier: "basic" | "pro" | "enterprise" | "";
  latitude: string;
  longitude: string;
  openingTime: string;
  closingTime: string;
};

const emptyForm = (managerId = ""): StoreFormState => ({
  name: "",
  description: "",
  address: "",
  ward: "",
  district: "",
  city: "",
  phone: "",
  email: "",
  managerId,
  status: "active",
  tier: "",
  latitude: "",
  longitude: "",
  openingTime: "",
  closingTime: "",
});

const TIER_OPTIONS: Array<{
  value: "basic" | "pro" | "enterprise";
  label: string;
  model: string;
  detail: string;
}> = [
  {
    value: "basic",
    label: "Basic",
    model: "Shared DB / Shared Schema",
    detail: "Dùng chung cơ sở dữ liệu và schema public (cách ly theo store_id + RLS).",
  },
  {
    value: "pro",
    label: "Pro",
    model: "Shared DB / Separate Schema",
    detail: "Cấp phát schema PostgreSQL riêng (pro_<id>) + PostgREST riêng.",
  },
  {
    value: "enterprise",
    label: "Enterprise",
    model: "Database per Tenant",
    detail: "Cấp phát container PostgreSQL 17, volume dữ liệu và PostgREST riêng biệt.",
  },
];

function formatTime(value: string | null): string {
  if (!value) return "-";
  return value.length >= 5 ? value.slice(0, 5) : value;
}

function formatCoordinate(value: number | null): string {
  if (value === null || Number.isNaN(value)) return "-";
  return value
    .toFixed(6)
    .replace(/\.0+$/, "")
    .replace(/(\.\d*?[1-9])0+$/, "$1");
}

function shortId(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}

function getStatusChip(status: StoreStatus) {
  if (status === "active") {
    return {
      border: "border-emerald-200",
      bg: "bg-emerald-50",
      text: "text-emerald-700",
      dot: "bg-emerald-500",
      label: "Đang hoạt động",
    };
  }
  if (status === "inactive") {
    return {
      border: "border-amber-200",
      bg: "bg-amber-50",
      text: "text-amber-700",
      dot: "bg-amber-500",
      label: "Tạm ngưng",
    };
  }
  return {
    border: "border-slate-200",
    bg: "bg-slate-50",
    text: "text-slate-700",
    dot: "bg-slate-500",
    label: "Đã đóng",
  };
}

function getTierBadge(
  backendMode: StoreBackendMode,
  tier: StoreDisplayTier | undefined,
  commercialTier?: string | null,
) {
  if (backendMode === "supabase-online") {
    return {
      border: "border-sky-200",
      bg: "bg-sky-50",
      text: "text-sky-800",
      label: commercialTier
        ? `Không áp dụng (Online: ${commercialTier})`
        : "Không áp dụng (Shared)",
    };
  }
  if (tier === "basic") {
    return {
      border: "border-slate-200",
      bg: "bg-slate-100",
      text: "text-slate-800",
      label: "Basic",
    };
  }
  if (tier === "pro") {
    return {
      border: "border-indigo-200",
      bg: "bg-indigo-50",
      text: "text-indigo-800",
      label: "Pro",
    };
  }
  if (tier === "enterprise") {
    return {
      border: "border-emerald-200",
      bg: "bg-emerald-50",
      text: "text-emerald-800",
      label: "Enterprise",
    };
  }
  return {
    border: "border-rose-200",
    bg: "bg-rose-50",
    text: "text-rose-800",
    label: "Chưa rõ",
  };
}

function getTenantStateChip(
  provisioningStatus: StoreProvisioningStatus | undefined,
  routingStatus: StoreRoutingStatus | undefined,
) {
  if (routingStatus === "healthy" && provisioningStatus === "active") {
    return {
      border: "border-emerald-200",
      bg: "bg-emerald-50",
      text: "text-emerald-700",
      label: "Đang hoạt động",
      needsRepair: false,
    };
  }
  if (provisioningStatus === "provisioned" || provisioningStatus === "provisioning") {
    return {
      border: "border-amber-200",
      bg: "bg-amber-50",
      text: "text-amber-800",
      label: provisioningStatus === "provisioning" ? "Đang cấp phát" : "Chưa kích hoạt",
      needsRepair: true,
    };
  }
  if (provisioningStatus === "suspended" || routingStatus === "suspended") {
    return {
      border: "border-slate-200",
      bg: "bg-slate-100",
      text: "text-slate-700",
      label: "Tạm ngưng",
      needsRepair: false,
    };
  }
  if (routingStatus === "sync_mismatch") {
    return {
      border: "border-amber-300",
      bg: "bg-amber-50",
      text: "text-amber-900",
      label: "Lỗi đồng bộ",
      needsRepair: true,
    };
  }
  if (provisioningStatus === "failed") {
    return {
      border: "border-rose-200",
      bg: "bg-rose-50",
      text: "text-rose-800",
      label: "Cấp phát lỗi",
      needsRepair: true,
    };
  }
  if (provisioningStatus === "unregistered" || routingStatus === "unregistered") {
    return {
      border: "border-rose-200",
      bg: "bg-rose-50",
      text: "text-rose-800",
      label: "Chưa đăng ký",
      needsRepair: true,
    };
  }
  return {
    border: "border-slate-200",
    bg: "bg-slate-50",
    text: "text-slate-600",
    label: "Không áp dụng",
    needsRepair: false,
  };
}

function assignmentLabel(kind: StoreRow["assignment_kind"]): string {
  if (kind === "shared") return "Dùng chung (Shared schema)";
  if (kind === "fixed") return "Slot cố định (Fixed)";
  if (kind === "dynamic") return "Cấp phát động (Dynamic)";
  return "Chưa xác định";
}

const PAGE_SIZE = 10;

const StoreManagement = () => {
  const { hasPermission, loading: permLoading } = usePermissions();
  const canModify =
    !permLoading &&
    (hasPermission("stores.create") || hasPermission("stores.update"));
  const [stores, setStores] = useState<StoreRow[]>([]);
  const [backendMode, setBackendMode] = useState<StoreBackendMode | null>(null);
  const [isolationSummary, setIsolationSummary] = useState("");
  const [tierCounts, setTierCounts] = useState<StoreTierCounts>({
    all: 0,
    basic: 0,
    pro: 0,
    enterprise: 0,
    unknown: 0,
  });
  const [infrastructure, setInfrastructure] =
    useState<StoreListInfrastructure | null>(null);
  const [infraOpen, setInfraOpen] = useState(false);

  const [users, setUsers] = useState<UserSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [retryingStoreId, setRetryingStoreId] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [verifiedAddress, setVerifiedAddress] = useState("");
  const [verifiedInput, setVerifiedInput] = useState("");
  const [locationCandidates, setLocationCandidates] = useState<StoreGeoMatch[]>([]);
  const [lookupInput, setLookupInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [tierFilter, setTierFilter] = useState<TierFilter>("all");
  const [businessFilter, setBusinessFilter] = useState<"all" | StoreStatus>("all");
  const [tenantFilter, setTenantFilter] = useState<TenantStatusFilter>("all");
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingStore, setEditingStore] = useState<StoreRow | null>(null);
  const [detailStore, setDetailStore] = useState<StoreRow | null>(null);
  const [retryTierPick, setRetryTierPick] = useState<
    Record<string, "basic" | "pro" | "enterprise">
  >({});
  const [pendingDeleteStore, setPendingDeleteStore] = useState<StoreRow | null>(
    null,
  );
  const [form, setForm] = useState<StoreFormState>(emptyForm());

  const isDocker = backendMode === "docker-multitenant";

  const loadStores = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/stores", { cache: "no-store", signal: AbortSignal.timeout(15_000) });
      const payload = (await response.json()) as {
        items?: StoreRow[];
        backendMode?: StoreBackendMode;
        isolationSummary?: string;
        tierCounts?: StoreTierCounts;
        infrastructure?: StoreListInfrastructure | null;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(payload.error ?? "Không thể tải danh sách cửa hàng");
      }
      if (!Array.isArray(payload.items) || !payload.tierCounts || !payload.isolationSummary ||
          (payload.backendMode !== "docker-multitenant" && payload.backendMode !== "supabase-online")) {
        throw new Error("Không thể xác minh dữ liệu cửa hàng.");
      }
      setStores(payload.items);
      setBackendMode(payload.backendMode);
      setIsolationSummary(payload.isolationSummary);
      setTierCounts(payload.tierCounts);
      setInfrastructure(payload.infrastructure ?? null);
    } catch (loadError) {
      setStores([]);
      setBackendMode(null);
      setIsolationSummary("");
      setInfrastructure(null);
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Không thể tải danh sách cửa hàng",
      );
    } finally {
      setLoading(false);
    }
  };

  const loadUsers = async () => {
    try {
      const response = await fetch("/api/users", { cache: "no-store" });
      const payload = (await response.json()) as {
        items?: UserSummary[];
        error?: string;
      };
      if (!response.ok) {
        throw new Error(payload.error ?? "Không thể tải danh sách quản lý");
      }
      setUsers(payload.items ?? []);
    } catch {
      setUsers([]);
    }
  };

  useEffect(() => {
    void Promise.all([loadStores(), loadUsers()]);
  }, []);

  const managerNameById = useMemo(
    () => new Map(users.map((user) => [user.user_id, user.name])),
    [users],
  );

  const managerOptions = useMemo(() => {
    return [...users]
      .filter(
        (user) =>
          user.role_name?.trim().toLowerCase() === "manager" &&
          user.status === "active",
      )
      .sort((left, right) => left.name.localeCompare(right.name));
  }, [users]);

  const getManagerDisplayName = useCallback(
    (managerId: string) =>
      managerNameById.get(managerId) ?? managerId ?? "Chưa có",
    [managerNameById],
  );

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const filteredStores = useMemo(() => {
    const query = deferredSearchQuery.trim().toLowerCase();
    return stores.filter((store) => {
      if (businessFilter !== "all" && store.status !== businessFilter) {
        return false;
      }
      if (isDocker) {
        const isIssue =
          store.tier === null ||
          store.tier === undefined ||
          store.routing_status === "sync_mismatch" ||
          store.routing_status === "unregistered" ||
          store.provisioning_status === "failed" ||
          store.provisioning_status === "unregistered";
        if (tierFilter === "unknown" && !isIssue) return false;
        if (
          tierFilter !== "all" &&
          tierFilter !== "unknown" &&
          store.tier !== tierFilter
        ) {
          return false;
        }
        if (tenantFilter === "active" && store.routing_status !== "healthy") {
          return false;
        }
        if (
          tenantFilter === "provisioned" &&
          store.provisioning_status !== "provisioned" &&
          store.provisioning_status !== "provisioning"
        ) {
          return false;
        }
        if (
          tenantFilter === "suspended" &&
          store.provisioning_status !== "suspended"
        ) {
          return false;
        }
        if (tenantFilter === "issue" && !isIssue) {
          return false;
        }
      }
      if (!query) return true;
      const haystack = [
        store.store_id,
        store.name,
        store.description ?? "",
        store.address,
        store.ward ?? "",
        store.district ?? "",
        store.city ?? "",
        store.phone ?? "",
        store.email ?? "",
        getManagerDisplayName(store.manager_id),
        store.status,
        store.tier ?? "",
        store.tenant_slot ?? "",
        store.schema_label ?? "",
        store.database_label ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [
    businessFilter,
    deferredSearchQuery,
    getManagerDisplayName,
    isDocker,
    stores,
    tenantFilter,
    tierFilter,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredStores.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginatedStores = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredStores.slice(start, start + PAGE_SIZE);
  }, [currentPage, filteredStores]);

  useEffect(() => {
    setPage(1);
  }, [deferredSearchQuery, tierFilter, businessFilter, tenantFilter]);

  const stats = useMemo(
    () => ({
      total: stores.length,
      active: stores.filter((store) => store.status === "active").length,
      inactive: stores.filter((store) => store.status === "inactive").length,
      closed: stores.filter((store) => store.status === "closed").length,
    }),
    [stores],
  );

  const openCreateForm = () => {
    setEditingStore(null);
    setForm(emptyForm());
    setVerifiedAddress("");
    setVerifiedInput("");
    setLocationCandidates([]);
    setLookupInput("");
    setFormOpen(true);
    setSuccessMessage(null);
  };

  const openEditForm = (store: StoreRow) => {
    setEditingStore(store);
    setVerifiedAddress("");
    setVerifiedInput("");
    setLocationCandidates([]);
    setLookupInput("");
    setForm({
      name: store.name,
      description: store.description ?? "",
      address: store.address,
      ward: store.ward ?? "",
      district: store.district ?? "",
      city: store.city ?? "",
      phone: store.phone ?? "",
      email: store.email ?? "",
      managerId: store.manager_id,
      status: store.status,
      tier: store.tier ?? "",
      latitude: store.latitude === null ? "" : String(store.latitude),
      longitude: store.longitude === null ? "" : String(store.longitude),
      openingTime: store.opening_time ? store.opening_time.slice(0, 5) : "",
      closingTime: store.closing_time ? store.closing_time.slice(0, 5) : "",
    });
    setFormOpen(true);
    setSuccessMessage(null);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingStore(null);
    setForm(emptyForm());
  };

  const locationInput = [form.address, form.ward, form.district, form.city]
    .filter(Boolean)
    .join(", ");

  const chooseStoreLocation = (geo: StoreGeoMatch) => {
    if (lookupInput !== locationInput) return;
    const sameCoordinatesDifferentStore = stores.find(
      (store) =>
        store.store_id !== editingStore?.store_id &&
        store.latitude !== null &&
        store.longitude !== null &&
        Number(store.latitude) === geo.latitude &&
        Number(store.longitude) === geo.longitude &&
        [store.address, store.ward, store.district, store.city]
          .filter(Boolean)
          .join(", ")
          .toLocaleLowerCase("vi") !== locationInput.toLocaleLowerCase("vi"),
    );
    if (sameCoordinatesDifferentStore) {
      setError(
        `Vị trí này đã gắn với ${sameCoordinatesDifferentStore.name} ở địa chỉ khác. Hãy chọn đúng ghim cửa hàng.`,
      );
      return;
    }
    setForm((current) => ({
      ...current,
      latitude: String(geo.latitude),
      longitude: String(geo.longitude),
    }));
    setVerifiedAddress(geo.address);
    setVerifiedInput(lookupInput);
    setError(null);
  };

  const checkStoreAddress = async () => {
    setLocating(true);
    setError(null);
    setVerifiedAddress("");
    setVerifiedInput("");
    setLocationCandidates([]);
    setLookupInput(locationInput);
    setForm((current) => ({ ...current, latitude: "", longitude: "" }));
    try {
      const response = await fetch(
        `/api/location?q=${encodeURIComponent(locationInput)}`,
      );
      const payload = (await response.json()) as {
        items?: Array<{ latitude: number; longitude: number; address: string }>;
        error?: string;
      };
      if (!response.ok || !payload.items?.length) {
        throw new Error(payload.error || "Không xác định được tọa độ địa chỉ");
      }
      setLocationCandidates(
        payload.items.filter(
          (item) =>
            Number.isFinite(item.latitude) && Number.isFinite(item.longitude),
        ),
      );
    } catch (locErr) {
      setVerifiedAddress("");
      setLocationCandidates([]);
      setError(
        locErr instanceof Error
          ? locErr.message
          : "Không xác minh được địa chỉ",
      );
    } finally {
      setLocating(false);
    }
  };

  const submitForm = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isDocker && !editingStore && !form.tier) {
      setError("Vui lòng chọn gói lưu trữ Tenant (Basic, Pro hoặc Enterprise).");
      return;
    }
    if (
      !verifiedAddress ||
      verifiedInput !== locationInput ||
      !form.latitude ||
      !form.longitude
    ) {
      setError(
        "Hãy xác minh địa chỉ cửa hàng để tự động lấy tọa độ trước khi lưu.",
      );
      return;
    }
    const manager = users.find((user) => user.user_id === form.managerId);
    const differentOwnedStore = stores.find(
      (store) =>
        store.manager_id === form.managerId &&
        store.store_id !== editingStore?.store_id,
    );
    if (
      manager &&
      (!editingStore || editingStore.manager_id !== form.managerId) &&
      ((manager.store_id && manager.store_id !== editingStore?.store_id) ||
        differentOwnedStore)
    ) {
      const ok = window.confirm(
        `Manager ${manager.name} đang được liên kết với một cửa hàng khác. Bạn muốn đổi cửa hàng mặc định sang cửa hàng này? Quyền quản lý cửa hàng cũ sẽ chưa tự bị thu hồi.`,
      );
      if (!ok) return;
    }
    setSaving(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const bodyPayload: Record<string, unknown> = {
        name: form.name,
        description: form.description,
        address: form.address,
        ward: form.ward,
        district: form.district,
        city: form.city,
        phone: form.phone,
        email: form.email,
        managerId: form.managerId,
        status: form.status,
        latitude: form.latitude,
        longitude: form.longitude,
        openingTime: form.openingTime,
        closingTime: form.closingTime,
      };
      if (isDocker && !editingStore) {
        bodyPayload.tier = form.tier;
      }

      const response = await fetch(
        editingStore ? `/api/stores/${editingStore.store_id}` : "/api/stores",
        {
          method: editingStore ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bodyPayload),
        },
      );

      const payload = (await response.json()) as StoreRow & {
        error?: string;
        provisioningError?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error ?? "Không thể lưu thông tin cửa hàng");
      }

      if (response.status === 202 || payload.provisioningError) {
        setError(
          `Đã tạo bản ghi cửa hàng nhưng cấp phát hạ tầng chưa hoàn tất: ${
            payload.provisioningError ?? "Cần thử cấp phát lại"
          }`,
        );
      } else {
        setSuccessMessage(
          editingStore
            ? "Đã cập nhật cửa hàng."
            : isDocker
              ? `Đã tạo cửa hàng mới và cấp phát gói ${form.tier.toUpperCase()}.`
              : "Đã tạo cửa hàng mới.",
        );
      }
      closeForm();
      await loadStores();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Không thể lưu thông tin cửa hàng",
      );
    } finally {
      setSaving(false);
    }
  };

  const retryProvisionStore = async (
    store: StoreRow,
    tierOverride?: "basic" | "pro" | "enterprise",
  ) => {
    const selectedTier =
      tierOverride ?? store.tier ?? retryTierPick[store.store_id] ?? "basic";
    setRetryingStoreId(store.store_id);
    setError(null);
    setSuccessMessage(null);
    try {
      const response = await fetch(`/api/stores/${store.store_id}/provision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier: selectedTier }),
      });
      const payload = (await response.json()) as StoreRow & { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "Đồng bộ / cấp phát thất bại");
      }
      setSuccessMessage(
        `Đã đồng bộ tenant ${store.name} (${(payload.tier ?? selectedTier).toUpperCase()}).`,
      );
      if (detailStore?.store_id === store.store_id) {
        setDetailStore(payload);
      }
      await loadStores();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đồng bộ / cấp phát thất bại");
    } finally {
      setRetryingStoreId(null);
    }
  };

  const deleteStore = async (store: StoreRow) => {
    setSaving(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const response = await fetch(`/api/stores/${store.store_id}`, {
        method: "DELETE",
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "Không thể xóa cửa hàng");
      }
      setPendingDeleteStore(null);
      setSuccessMessage(`Đã xóa cửa hàng ${store.name}.`);
      await loadStores();
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Không thể xóa cửa hàng",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminShell
      fullWidth
      title="Quản lý cửa hàng"
      description="Quản lý danh sách cửa hàng, mô hình lưu trữ tenant và phân công Manager."
      searchPlaceholder="Tìm kiếm cửa hàng..."
      pageActions={
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
              isDocker
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-sky-200 bg-sky-50 text-sky-800"
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            {backendMode === null
              ? loading ? "Đang xác minh nguồn dữ liệu…" : "Chưa xác minh nguồn dữ liệu"
              : isDocker ? "Docker Multi-tenancy" : "Supabase Online"}
          </span>
          <button
            type="button"
            onClick={() => void loadStores()}
            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-60"
            disabled={loading || saving}
          >
            <RefreshCw className="h-4 w-4" />
            Tải lại
          </button>
          {backendMode === "supabase-online" && process.env.NEXT_PUBLIC_GREENPLUS_TENANCY_DEMO === "true" && (
            <Link
              href="/settings/tenant-demo"
              className="inline-flex items-center rounded-xl border border-emerald-300 px-4 py-2 text-sm font-semibold text-emerald-800"
            >
              Docker 3-tier demo
            </Link>
          )}
          {!permLoading && hasPermission("stores.create") && (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-2 rounded-xl bg-[#059669] px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#047857] disabled:opacity-60"
              disabled={!backendMode || loading || saving}
            >
              <Plus className="h-4 w-4" />
              Thêm cửa hàng
            </button>
          )}
        </div>
      }
    >
      <div className="w-full min-w-0 space-y-6">
        {backendMode && <div
          className={`flex flex-col justify-between gap-2 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center ${
            isDocker
              ? "border-emerald-200 bg-emerald-50/60 text-emerald-900"
              : "border-sky-200 bg-sky-50/60 text-sky-900"
          }`}
        >
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 shrink-0" />
            <span>
              <strong>Mô hình hạ tầng hiện tại:</strong> {isolationSummary}
            </span>
          </div>
          <span className="text-xs opacity-80">
            Phạm vi hiển thị: {tierCounts.all} cửa hàng được cấp quyền
          </span>
        </div>}

        {error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}

        {successMessage ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {successMessage}
          </div>
        ) : null}

        {isDocker ? (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            {(
              [
                {
                  key: "all" as const,
                  label: "Tất cả cửa hàng",
                  sub: "Toàn bộ phạm vi được phép",
                  count: tierCounts.all,
                  border: "border-gray-200",
                  iconBg: "bg-gray-100 text-gray-700",
                  Icon: Store,
                },
                {
                  key: "basic" as const,
                  label: "Basic",
                  sub: "Shared DB / Schema",
                  count: tierCounts.basic,
                  border: "border-slate-200",
                  iconBg: "bg-slate-100 text-slate-700",
                  Icon: Layers,
                },
                {
                  key: "pro" as const,
                  label: "Pro",
                  sub: "Separate Schema",
                  count: tierCounts.pro,
                  border: "border-indigo-200",
                  iconBg: "bg-indigo-50 text-indigo-700",
                  Icon: HardDrive,
                },
                {
                  key: "enterprise" as const,
                  label: "Enterprise",
                  sub: "Database per Tenant",
                  count: tierCounts.enterprise,
                  border: "border-emerald-200",
                  iconBg: "bg-emerald-50 text-emerald-700",
                  Icon: Database,
                },
                {
                  key: "unknown" as const,
                  label: "Chưa rõ / Lỗi đồng bộ",
                  sub: "Cần kiểm tra đồng bộ",
                  count: tierCounts.unknown,
                  border: "border-rose-200",
                  iconBg: "bg-rose-50 text-rose-700",
                  Icon: AlertTriangle,
                },
              ] as const
            ).map(({ key, label, sub, count, border, iconBg, Icon }) => {
              const active = tierFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTierFilter(key)}
                  className={`rounded-xl border bg-white p-4 text-left shadow-sm transition-all ${
                    active
                      ? "border-emerald-500 ring-2 ring-emerald-500/20"
                      : `${border} hover:border-gray-300`
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`rounded-xl p-2.5 ${iconBg}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-gray-800">
                        {label}
                      </p>
                      <p className="truncate text-xs text-gray-500">{sub}</p>
                      <p className="mt-1 text-2xl font-bold text-gray-900">
                        {count}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <div className="rounded-xl border border-gray-100 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-4">
                <div className="rounded-full bg-gray-50 p-3">
                  <Store className="h-6 w-6 text-gray-600" />
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-500">
                    Tổng cửa hàng
                  </p>
                  <p className="text-2xl font-bold text-gray-900">{stats.total}</p>
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-emerald-100 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-4">
                <div className="rounded-full bg-emerald-50 p-3">
                  <Building2 className="h-6 w-6 text-emerald-600" />
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-500">
                    Đang hoạt động
                  </p>
                  <p className="text-2xl font-bold text-gray-900">{stats.active}</p>
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-amber-100 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-4">
                <div className="rounded-full bg-amber-50 p-3">
                  <Clock3 className="h-6 w-6 text-amber-600" />
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-500">Tạm ngưng</p>
                  <p className="text-2xl font-bold text-gray-900">{stats.inactive}</p>
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-slate-100 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-4">
                <div className="rounded-full bg-slate-50 p-3">
                  <Trash2 className="h-6 w-6 text-slate-600" />
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-500">Đã đóng</p>
                  <p className="text-2xl font-bold text-gray-900">{stats.closed}</p>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="rounded-2xl border border-gray-100 bg-white shadow-sm">
          <div className="flex flex-col gap-4 border-b border-gray-100 p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="text-lg font-bold text-gray-900">
                  Danh sách cửa hàng
                </h2>
                <p className="text-sm text-gray-500">
                  {isDocker
                    ? "Hiển thị gói lưu trữ, mô hình cách ly dữ liệu, trạng thái đồng bộ tenant và thông tin vận hành."
                    : "Quản lý thông tin địa chỉ, liên hệ và thời gian hoạt động (Shared DB / Shared Schema)."}
                </p>
              </div>
              <div className="relative w-full max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  type="text"
                  placeholder="Tìm theo tên, ID, địa chỉ, gói, slot..."
                  className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50 pl-10 pr-4 text-sm text-gray-800 placeholder-gray-400 focus:border-emerald-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {isDocker && (
                <select
                  aria-label="Lọc theo gói"
                  value={tierFilter}
                  onChange={(e) => setTierFilter(e.target.value as TierFilter)}
                  className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="all">Gói: Tất cả ({tierCounts.all})</option>
                  <option value="basic">Basic ({tierCounts.basic})</option>
                  <option value="pro">Pro ({tierCounts.pro})</option>
                  <option value="enterprise">
                    Enterprise ({tierCounts.enterprise})
                  </option>
                  <option value="unknown">
                    Chưa xác định / Lỗi đồng bộ ({tierCounts.unknown})
                  </option>
                </select>
              )}

              <select
                aria-label="Lọc theo trạng thái cửa hàng"
                value={businessFilter}
                onChange={(e) =>
                  setBusinessFilter(e.target.value as "all" | StoreStatus)
                }
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">Trạng thái cửa hàng: Tất cả</option>
                <option value="active">Đang hoạt động</option>
                <option value="inactive">Tạm ngưng</option>
                <option value="closed">Đã đóng</option>
              </select>

              {isDocker && (
                <select
                  aria-label="Lọc theo trạng thái tenant"
                  value={tenantFilter}
                  onChange={(e) =>
                    setTenantFilter(e.target.value as TenantStatusFilter)
                  }
                  className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="all">Trạng thái tenant: Tất cả</option>
                  <option value="active">Đang hoạt động</option>
                  <option value="provisioned">Đang / Chưa kích hoạt</option>
                  <option value="suspended">Tạm ngưng</option>
                  <option value="issue">Chưa đăng ký / Lỗi đồng bộ</option>
                </select>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-100 bg-gray-50/60 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-4 font-medium">Cửa hàng</th>
                  <th className="px-4 py-4 font-medium">Gói / Tier</th>
                  <th className="px-4 py-4 font-medium">Mô hình lưu trữ</th>
                  <th className="px-4 py-4 font-medium">Địa chỉ & Liên hệ</th>
                  <th className="px-4 py-4 font-medium">Quản lý</th>
                  <th className="px-4 py-4 font-medium">Trạng thái cửa hàng</th>
                  {isDocker && (
                    <th className="px-4 py-4 font-medium">Trạng thái tenant</th>
                  )}
                  <th className="px-4 py-4 text-right font-medium">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td
                      className="px-5 py-12 text-center text-gray-500"
                      colSpan={isDocker ? 8 : 7}
                    >
                      Đang tải danh sách cửa hàng...
                    </td>
                  </tr>
                ) : backendMode === null || paginatedStores.length === 0 ? (
                  <tr>
                    <td
                      className="px-5 py-12 text-center text-gray-500"
                      colSpan={isDocker ? 8 : 7}
                    >
                      {backendMode === null ? "Danh sách cửa hàng chưa được xác minh." : searchQuery.trim() ||
                      tierFilter !== "all" ||
                      businessFilter !== "all" ||
                      tenantFilter !== "all"
                        ? "Không tìm thấy cửa hàng phù hợp bộ lọc."
                        : "Chưa có cửa hàng nào."}
                    </td>
                  </tr>
                ) : (
                  paginatedStores.map((store) => {
                    const statusChip = getStatusChip(store.status);
                    const tierBadge = getTierBadge(
                      backendMode,
                      store.tier,
                      store.commercial_tier,
                    );
                    const tenantChip = getTenantStateChip(
                      store.provisioning_status,
                      store.routing_status,
                    );
                    return (
                      <tr
                        key={store.store_id}
                        className="border-b border-gray-50 transition-colors hover:bg-gray-50/60"
                      >
                        <td className="px-4 py-4 align-top">
                          <div className="flex flex-col gap-1">
                            <p className="font-semibold text-gray-900">
                              {store.name}
                            </p>
                            <p className="font-mono text-xs text-gray-500">
                              {shortId(store.store_id)}
                            </p>
                            {store.description && (
                              <p className="line-clamp-2 text-xs text-gray-500">
                                {store.description}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-4 align-top">
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${tierBadge.border} ${tierBadge.bg} ${tierBadge.text}`}
                          >
                            {tierBadge.label}
                          </span>
                        </td>
                        <td className="px-4 py-4 align-top text-xs text-gray-700">
                          <div className="flex flex-col gap-1">
                            <span className="font-medium text-gray-900">
                              {store.isolation_model ?? "Shared DB / Shared Schema"}
                            </span>
                            {isDocker && store.schema_label && (
                              <span className="font-mono text-[11px] text-gray-500">
                                {store.database_label}/{store.schema_label}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-4 align-top text-gray-700">
                          <div className="flex flex-col gap-1 text-xs">
                            <span className="text-sm text-gray-800">
                              {store.address}
                            </span>
                            <span className="text-gray-500">
                              {[store.ward, store.district, store.city]
                                .filter(Boolean)
                                .join(", ") || "Chưa có khu vực"}
                            </span>
                            <span className="text-gray-500">
                              <MapPin className="mr-1 inline-block h-3.5 w-3.5 align-[-2px] text-gray-400" />
                              {formatCoordinate(store.latitude)},{" "}
                              {formatCoordinate(store.longitude)}
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-gray-600">
                              <Phone className="h-3 w-3 text-gray-400" />
                              {store.phone || "Chưa có"} ·{" "}
                              <Mail className="h-3 w-3 text-gray-400" />
                              {store.email || "Chưa có"}
                            </span>
                            <span className="text-gray-500">
                              {formatTime(store.opening_time)} –{" "}
                              {formatTime(store.closing_time)}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-4 align-top text-gray-700">
                          <div className="flex flex-col gap-1">
                            <span className="font-medium text-gray-900">
                              {getManagerDisplayName(store.manager_id)}
                            </span>
                            <span className="font-mono text-xs text-gray-500">
                              {shortId(store.manager_id)}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-4 align-top">
                          <span
                            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${statusChip.border} ${statusChip.bg} ${statusChip.text}`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${statusChip.dot}`}
                            />
                            {statusChip.label}
                          </span>
                        </td>
                        {isDocker && (
                          <td className="px-4 py-4 align-top">
                            <div className="flex flex-col items-start gap-2">
                              <span
                                className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${tenantChip.border} ${tenantChip.bg} ${tenantChip.text}`}
                              >
                                {tenantChip.label}
                              </span>
                              {tenantChip.needsRepair &&
                                store.can_manage_tier &&
                                !permLoading &&
                                hasPermission("stores.update") && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {!store.tier && (
                                      <select
                                        aria-label={`Chọn gói cho ${store.name}`}
                                        value={
                                          retryTierPick[store.store_id] ?? "basic"
                                        }
                                        onChange={(e) =>
                                          setRetryTierPick((prev) => ({
                                            ...prev,
                                            [store.store_id]: e.target.value as
                                              | "basic"
                                              | "pro"
                                              | "enterprise",
                                          }))
                                        }
                                        className="rounded border border-gray-300 bg-white px-2 py-1 text-xs"
                                      >
                                        <option value="basic">Basic</option>
                                        <option value="pro">Pro</option>
                                        <option value="enterprise">
                                          Enterprise
                                        </option>
                                      </select>
                                    )}
                                    <button
                                      type="button"
                                      disabled={retryingStoreId === store.store_id}
                                      onClick={() => void retryProvisionStore(store)}
                                      className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                                    >
                                      {retryingStoreId === store.store_id
                                        ? "Đang đồng bộ..."
                                        : "Đồng bộ / Cấp phát"}
                                    </button>
                                  </div>
                                )}
                            </div>
                          </td>
                        )}
                        <td className="px-4 py-4 align-top text-right">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {isDocker && store.can_manage_tier && (
                              <button
                                type="button"
                                onClick={() => setDetailStore(store)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                              >
                                <Info className="h-3.5 w-3.5" />
                                Chi tiết tenant
                              </button>
                            )}
                            {!permLoading && hasPermission("stores.update") && (
                              <button
                                type="button"
                                onClick={() => openEditForm(store)}
                                disabled={saving}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                <Edit className="h-3.5 w-3.5" />
                                Sửa
                              </button>
                            )}
                            {!permLoading && hasPermission("stores.delete") && (
                              <button
                                type="button"
                                onClick={() => setPendingDeleteStore(store)}
                                disabled={saving}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Xóa
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {filteredStores.length > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-gray-100 px-5 py-3 text-sm text-gray-600">
              <span>
                Hiển thị {(currentPage - 1) * PAGE_SIZE + 1}–
                {Math.min(currentPage * PAGE_SIZE, filteredStores.length)} /{" "}
                {filteredStores.length} cửa hàng
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  Trước
                </button>
                <span className="text-xs font-medium">
                  Trang {currentPage}/{totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  Sau
                </button>
              </div>
            </div>
          )}
        </div>

        {isDocker && infrastructure && (
          <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
            <button
              type="button"
              onClick={() => setInfraOpen((v) => !v)}
              className="flex w-full items-center justify-between px-5 py-4 text-left"
            >
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold text-gray-900">
                  <Server className="h-4 w-4 text-emerald-700" />
                  Hạ tầng Tenant &amp; Slot dự phòng (Platform Admin)
                </h3>
                <p className="text-xs text-gray-500">
                  Slot trống chưa gán ({infrastructure.spareSlots.length}) · Bản
                  ghi mồ côi ({infrastructure.orphanedTenants.length}) — tách biệt
                  khỏi danh sách cửa hàng đang kinh doanh.
                </p>
              </div>
              {infraOpen ? (
                <ChevronDown className="h-4 w-4 text-gray-500" />
              ) : (
                <ChevronRight className="h-4 w-4 text-gray-500" />
              )}
            </button>
            {infraOpen && (
              <div className="space-y-4 border-t border-gray-100 p-5 text-sm">
                <div>
                  <h4 className="mb-2 font-semibold text-gray-800">
                    Slot cố định chưa gán cửa hàng
                  </h4>
                  {infrastructure.spareSlots.length === 0 ? (
                    <p className="text-xs text-gray-500">
                      Không có slot cố định trống.
                    </p>
                  ) : (
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                      {infrastructure.spareSlots.map((slot) => (
                        <div
                          key={slot.slot}
                          className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-3 text-xs"
                        >
                          <p className="font-semibold text-gray-900">
                            {slot.slot} ({slot.tier.toUpperCase()})
                          </p>
                          <p className="mt-1 font-mono text-gray-600">
                            {slot.databaseKey} / {slot.schema}
                          </p>
                          <p className="mt-1 text-gray-500">
                            Trạng thái: Hạ tầng dự phòng chưa gán
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {infrastructure.orphanedTenants.length > 0 && (
                  <div>
                    <h4 className="mb-2 font-semibold text-rose-800">
                      Bản ghi Catalog thiếu Store trong Control Plane
                    </h4>
                    <div className="space-y-2">
                      {infrastructure.orphanedTenants.map((orphan) => (
                        <div
                          key={orphan.storeId}
                          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900"
                        >
                          <span className="font-mono">{orphan.storeId}</span> ·{" "}
                          {orphan.tier} · {orphan.slot} · {orphan.registryStatus}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </div>

      <ConfirmActionDialog
        open={Boolean(pendingDeleteStore)}
        title="Xác nhận xóa cửa hàng"
        message={
          pendingDeleteStore
            ? `Bạn có chắc muốn xóa cửa hàng ${pendingDeleteStore.name}?${
                isDocker &&
                pendingDeleteStore.tier &&
                pendingDeleteStore.tier !== "basic"
                  ? " Tài nguyên database/schema riêng của Pro/Enterprise sẽ được chuyển sang trạng thái tạm ngưng (không tự xóa dữ liệu vật lý)."
                  : ""
              }`
            : ""
        }
        confirmLabel="Xóa cửa hàng"
        confirmVariant="danger"
        loading={saving}
        onCancel={() => setPendingDeleteStore(null)}
        onConfirm={() => {
          if (!pendingDeleteStore) return;
          void deleteStore(pendingDeleteStore);
        }}
      />

      {detailStore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-900">
                  Chi tiết Tenant: {detailStore.name}
                </h3>
                <p className="mt-1 font-mono text-xs text-gray-500">
                  {detailStore.store_id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailStore(null)}
                className="rounded-full bg-gray-100 p-1.5 text-gray-500 hover:bg-gray-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-gray-500">Gói / Tier</dt>
                <dd className="font-semibold text-gray-900">
                  {detailStore.tier
                    ? detailStore.tier.toUpperCase()
                    : "Chưa xác định"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Mô hình lưu trữ</dt>
                <dd className="font-semibold text-gray-900">
                  {detailStore.isolation_model}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Trạng thái Registry</dt>
                <dd className="font-semibold text-gray-900">
                  {detailStore.provisioning_status}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Phân bổ Slot</dt>
                <dd className="font-semibold text-gray-900">
                  {assignmentLabel(detailStore.assignment_kind)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Slot</dt>
                <dd className="font-mono text-xs text-gray-800">
                  {detailStore.tenant_slot ?? "Chưa gán"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Database / Schema</dt>
                <dd className="font-mono text-xs text-gray-800">
                  {detailStore.database_label ?? "-"} /{" "}
                  {detailStore.schema_label ?? "-"}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-gray-500">
                  Trạng thái đồng bộ Projection &amp; Định tuyến
                </dt>
                <dd className="mt-1 flex items-center gap-2 font-medium text-gray-900">
                  {detailStore.routing_status === "healthy" ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      Đã đồng bộ và định tuyến hoạt động (projected:{" "}
                      {detailStore.projected_status ?? "active"})
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      {detailStore.routing_status} (projectionSynced:{" "}
                      {String(detailStore.projection_synced)})
                    </>
                  )}
                </dd>
              </div>
            </dl>
            <div className="mt-6 flex justify-end gap-2 border-t border-gray-100 pt-4">
              {detailStore.routing_status !== "healthy" && (
                <button
                  type="button"
                  disabled={retryingStoreId === detailStore.store_id}
                  onClick={() => void retryProvisionStore(detailStore)}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {retryingStoreId === detailStore.store_id
                    ? "Đang đồng bộ..."
                    : "Đồng bộ / Cấp phát lại"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailStore(null)}
                className="rounded-lg border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-700"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {formOpen ? (
        <div className="fixed inset-0 z-50">
          <button
            type="button"
            className="absolute inset-0 bg-black/35"
            onClick={closeForm}
            aria-label="Đóng"
          />

          <aside className="absolute right-0 top-0 h-full w-full max-w-3xl bg-white shadow-2xl transition-transform duration-300">
            <div className="flex h-full flex-col">
              <div className="flex items-center justify-between border-b border-gray-100 p-6">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-2xl font-bold text-gray-900">
                      {editingStore ? "Chỉnh sửa cửa hàng" : "Thêm cửa hàng mới"}
                    </h2>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                        isDocker
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : "border-sky-200 bg-sky-50 text-sky-800"
                      }`}
                    >
                      {isDocker ? "Docker Multi-tenancy" : "Supabase Online"}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-gray-500">
                    {isDocker
                      ? "Chọn gói lưu trữ vật lý (Basic / Pro / Enterprise) khi tạo cửa hàng và xác minh vị trí."
                      : "Cập nhật thông tin vận hành trên Supabase Online (Shared DB / Shared Schema)."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeForm}
                  className="rounded-full bg-gray-50 p-2 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6">
                <form
                  className="space-y-5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submitForm(event);
                  }}
                >
                  {isDocker && !editingStore && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                      <label className="mb-2 block text-sm font-bold text-gray-900">
                        Gói lưu trữ Tenant (Tier){" "}
                        <span className="text-red-500">*</span>
                      </label>
                      <div className="grid gap-3 md:grid-cols-3">
                        {TIER_OPTIONS.map((opt) => {
                          const selected = form.tier === opt.value;
                          return (
                            <label
                              key={opt.value}
                              className={`cursor-pointer rounded-xl border p-3 transition-all ${
                                selected
                                  ? "border-emerald-600 bg-white ring-2 ring-emerald-500/20"
                                  : "border-gray-200 bg-white/80 hover:border-gray-300"
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <input
                                  type="radio"
                                  name="dockerTier"
                                  value={opt.value}
                                  checked={selected}
                                  onChange={() =>
                                    setForm((curr) => ({
                                      ...curr,
                                      tier: opt.value,
                                    }))
                                  }
                                />
                                <span className="font-bold text-gray-900">
                                  {opt.label}
                                </span>
                              </div>
                              <p className="mt-1 text-xs font-semibold text-emerald-800">
                                {opt.model}
                              </p>
                              <p className="mt-1 text-xs text-gray-600">
                                {opt.detail}
                              </p>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {isDocker && editingStore && (
                    <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                      <div>
                        <p className="font-bold text-slate-900">
                          Gói hiện tại:{" "}
                          {editingStore.tier
                            ? editingStore.tier.toUpperCase()
                            : "Chưa xác định"}{" "}
                          · {editingStore.isolation_model}
                        </p>
                        <p className="mt-1">
                          Gói vật lý được giữ nguyên khi chỉnh sửa thông tin cửa
                          hàng. Chuyển đổi Basic → Pro → Enterprise yêu cầu quy
                          trình di trú dữ liệu riêng.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-sm font-bold text-gray-800">
                        Tên cửa hàng <span className="text-red-500">*</span>
                      </label>
                      <input
                        value={form.name}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            name: event.target.value,
                          }))
                        }
                        type="text"
                        placeholder="Ví dụ: GreenPlus Quận 7"
                        className="w-full rounded-md border border-gray-300 px-4 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453]"
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-sm font-bold text-gray-800">
                        Trạng thái
                      </label>
                      <select
                        value={form.status}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            status: event.target.value as StoreStatus,
                          }))
                        }
                        className="w-full appearance-none rounded-md border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-800 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453]"
                      >
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                        <option value="closed">Closed</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-sm font-bold text-gray-800">
                      Mô tả
                    </label>
                    <textarea
                      value={form.description}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          description: event.target.value,
                        }))
                      }
                      placeholder="Mô tả ngắn về cửa hàng"
                      rows={3}
                      className="w-full resize-none rounded-md border border-gray-300 px-4 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453]"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-sm font-bold text-gray-800">
                        Địa chỉ <span className="text-red-500">*</span>
                      </label>
                      <input
                        value={form.address}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            address: event.target.value,
                            latitude: "",
                            longitude: "",
                          }))
                        }
                        type="text"
                        placeholder="Số nhà, tên đường"
                        className="w-full rounded-md border border-gray-300 px-4 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453]"
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-sm font-bold text-gray-800">
                        Manager <span className="text-red-500">*</span>
                      </label>
                      <select
                        value={form.managerId}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            managerId: event.target.value,
                          }))
                        }
                        disabled={!canModify}
                        className="w-full rounded-md border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-800 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453] disabled:opacity-60"
                      >
                        <option value="">Chọn manager</option>
                        {managerOptions.map((user) => (
                          <option key={user.user_id} value={user.user_id}>
                            {user.name} {user.email ? `- ${user.email}` : ""}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1.5 text-xs text-gray-500">
                        {form.managerId
                          ? `Đang chọn: ${getManagerDisplayName(form.managerId)}`
                          : "Chọn người quản lý cửa hàng"}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                    <div>
                      <label className="mb-1.5 block text-sm font-bold text-gray-800">
                        Phường / Xã
                      </label>
                      <input
                        value={form.ward}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            ward: event.target.value,
                            latitude: "",
                            longitude: "",
                          }))
                        }
                        type="text"
                        placeholder="Phường / Xã"
                        className="w-full rounded-md border border-gray-300 px-4 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453]"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm font-bold text-gray-800">
                        Quận / Huyện
                      </label>
                      <input
                        value={form.district}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            district: event.target.value,
                            latitude: "",
                            longitude: "",
                          }))
                        }
                        type="text"
                        placeholder="Quận / Huyện"
                        className="w-full rounded-md border border-gray-300 px-4 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453]"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm font-bold text-gray-800">
                        Tỉnh / Thành phố
                      </label>
                      <input
                        value={form.city}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            city: event.target.value,
                            latitude: "",
                            longitude: "",
                          }))
                        }
                        type="text"
                        placeholder="Tỉnh / Thành phố"
                        className="w-full rounded-md border border-gray-300 px-4 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-sm font-bold text-gray-800">
                        Số điện thoại
                      </label>
                      <input
                        value={form.phone}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            phone: event.target.value,
                          }))
                        }
                        type="text"
                        placeholder="Ví dụ: 0901234567"
                        className="w-full rounded-md border border-gray-300 px-4 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453]"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm font-bold text-gray-800">
                        Email
                      </label>
                      <input
                        value={form.email}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            email: event.target.value,
                          }))
                        }
                        type="email"
                        placeholder="store@greenplus.vn"
                        className="w-full rounded-md border border-gray-300 px-4 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453]"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                    <button
                      type="button"
                      disabled={locating || !form.address.trim()}
                      onClick={() => void checkStoreAddress()}
                      className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
                    >
                      {locating
                        ? "Đang xác minh..."
                        : "Xác minh địa chỉ và lấy tọa độ"}
                    </button>
                    <p className="mt-2">
                      {verifiedAddress && verifiedInput === locationInput
                        ? `Đã chọn vị trí: ${verifiedAddress}`
                        : "Tra cứu rồi chọn đúng ghim trên bản đồ. Không tự chọn kết quả đầu tiên."}
                    </p>
                    {locationCandidates.length > 0 && lookupInput === locationInput && (
                      <div
                        className="mt-3 space-y-2"
                        role="group"
                        aria-label="Các vị trí cửa hàng tìm được"
                      >
                        {locationCandidates.map((geo, index) => (
                          <div
                            key={`${geo.latitude}-${geo.longitude}-${index}`}
                            className="rounded-lg border border-emerald-200 bg-white p-2"
                          >
                            <p className="text-xs text-gray-800">{geo.address}</p>
                            <p className="text-xs text-gray-500">
                              {geo.latitude.toFixed(6)}, {geo.longitude.toFixed(6)}
                            </p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <a
                                href={`https://www.openstreetmap.org/?mlat=${geo.latitude}&mlon=${geo.longitude}#map=18/${geo.latitude}/${geo.longitude}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-md border border-emerald-600 px-2 py-1 text-xs font-semibold text-emerald-800"
                              >
                                Xem ghim trên bản đồ
                              </a>
                              <button
                                type="button"
                                onClick={() => chooseStoreLocation(geo)}
                                className="rounded-md bg-emerald-700 px-2 py-1 text-xs font-semibold text-white"
                              >
                                {verifiedAddress === geo.address &&
                                form.latitude === String(geo.latitude) &&
                                form.longitude === String(geo.longitude)
                                  ? "Đã chọn"
                                  : "Chọn vị trí này"}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="mt-1 text-xs">
                      Khi tra cứu, địa chỉ được gửi tới Photon (dịch vụ demo từ
                      OpenStreetMap).
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-sm font-bold text-gray-800">
                        Latitude
                      </label>
                      <input
                        value={form.latitude}
                        readOnly
                        type="number"
                        step="any"
                        placeholder="10.762622"
                        className="w-full rounded-md border border-gray-300 px-4 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453]"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm font-bold text-gray-800">
                        Longitude
                      </label>
                      <input
                        value={form.longitude}
                        readOnly
                        type="number"
                        step="any"
                        placeholder="106.660172"
                        className="w-full rounded-md border border-gray-300 px-4 py-2.5 text-sm text-gray-800 placeholder-gray-400 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-sm font-bold text-gray-800">
                        Giờ mở cửa
                      </label>
                      <input
                        value={form.openingTime}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            openingTime: event.target.value,
                          }))
                        }
                        type="time"
                        className="w-full rounded-md border border-gray-300 px-4 py-2.5 text-sm text-gray-800 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453]"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm font-bold text-gray-800">
                        Giờ đóng cửa
                      </label>
                      <input
                        value={form.closingTime}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            closingTime: event.target.value,
                          }))
                        }
                        type="time"
                        className="w-full rounded-md border border-gray-300 px-4 py-2.5 text-sm text-gray-800 focus:border-[#1da453] focus:outline-none focus:ring-1 focus:ring-[#1da453]"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-3 border-t border-gray-100 pt-4">
                    <button
                      type="button"
                      onClick={closeForm}
                      disabled={saving}
                      className="rounded-md border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                    >
                      Hủy
                    </button>

                    {!permLoading &&
                      ((editingStore && hasPermission("stores.update")) ||
                        (!editingStore && hasPermission("stores.create"))) && (
                        <button
                          type="submit"
                          disabled={saving}
                          className="rounded-md bg-[#1da453] px-4 py-2 text-sm font-semibold text-white hover:bg-[#178546] disabled:opacity-60"
                        >
                          {saving
                            ? isDocker && !editingStore
                              ? "Đang cấp phát tenant..."
                              : "Đang lưu..."
                            : editingStore
                              ? "Cập nhật"
                              : "Tạo cửa hàng"}
                        </button>
                      )}
                  </div>
                </form>
              </div>
            </div>
          </aside>
        </div>
      ) : null}
    </AdminShell>
  );
};

export default StoreManagement;

"use client";

import CompactThemeSwitch from "../shared/CompactThemeSwitch";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import styles from "./Profile.module.css";
import {
  AlertCircle,
  BadgeCheck,
  CheckCircle2,
  Clock3,
  ChevronRight,
  Download,
  Home,
  KeyRound,
  LoaderCircle,
  LogOut,
  Mail,
  Pencil,
  Phone,
  RefreshCw,
  ShieldCheck,
  Truck,
  UserRound,
} from "lucide-react";
import AvailabilitySettings from "./AvailabilitySettings";
import ShipperShell from "../shared/ShipperShell";
import Modal from "../shared/Modal";
import type { Delivery } from "../../lib/delivery-types";

type Profile = {
  user_id: string;
  role_name: "admin" | "shipper";
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  status: string;
  image_url: string | null;
};
type Draft = { name: string; phone: string; address: string };

export default function ProfileScreen() {
  const router = useRouter();
  const verification = useRef<AbortController | null>(null);
  const savingRef = useRef(false);
  const logoutRef = useRef(false);
  const stopDispatchRef = useRef<(() => Promise<boolean>) | null>(null);
  const registerDispatchStop = useCallback((stop: (() => Promise<boolean>) | null) => {
    stopDispatchRef.current = stop;
  }, []);
  const [user, setUser] = useState<Profile | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [editing, setEditing] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [draft, setDraft] = useState<Draft>({
    name: "",
    phone: "",
    address: "",
  });
  const [passwordDraft, setPasswordDraft] = useState({
    currentPassword: "",
    newPassword: "",
    confirm: "",
  });
  const [saving, setSaving] = useState(false);
  const [addressCheck, setAddressCheck] = useState<{
    address: string;
    latitude: number;
    longitude: number;
  } | null>(null);
  const [checkingAddress, setCheckingAddress] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const [me, orders] = await Promise.all([
          fetch("/api/auth/me", { cache: "no-store" }),
          fetch("/api/shipper/deliveries", { cache: "no-store" }),
        ]);
        if (me.status === 401 || orders.status === 401) {
          router.replace("/login");
          return;
        }
        const [authData, orderData] = await Promise.all([
          me.json(),
          orders.json(),
        ]);
        if (!me.ok || !orders.ok)
          throw new Error(
            authData.error || orderData.error || "Không tải được hồ sơ",
          );
        setUser(authData.user);
        setImageFailed(false);
        setDeliveries(Array.isArray(orderData.items) ? orderData.items : []);
        setError("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Không tải được hồ sơ");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [router],
  );
  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  useEffect(() => () => verification.current?.abort(), []);

  function closeEdit() {
    if (savingRef.current) return;
    verification.current?.abort();
    setCheckingAddress(false);
    setEditing(false);
  }
  function closePassword() {
    if (savingRef.current) return;
    setChangingPassword(false);
    setPasswordDraft({ currentPassword: "", newPassword: "", confirm: "" });
    setFormError("");
  }

  function startEdit() {
    if (!user) return;
    setDraft({
      name: user.name,
      phone: user.phone || "",
      address: user.address || "",
    });
    setAddressCheck(null);
    setFormError("");
    setEditing(true);
  }

  async function verifyAddress() {
    verification.current?.abort();
    const controller = new AbortController();
    verification.current = controller;
    setCheckingAddress(true);
    setFormError("");
    try {
      const response = await fetch(
        `/api/location?q=${encodeURIComponent(draft.address)}`,
        { signal: controller.signal },
      );
      const payload = (await response.json()) as {
        items?: Array<{ address: string; latitude: number; longitude: number }>;
        error?: string;
      };
      if (!response.ok || !payload.items?.length)
        throw new Error(payload.error || "Không xác minh được vị trí");
      if (!controller.signal.aborted) setAddressCheck(payload.items[0]);
    } catch (error) {
      if (controller.signal.aborted) return;
      setAddressCheck(null);
      setFormError(
        error instanceof Error ? error.message : "Không xác minh được địa chỉ",
      );
    } finally {
      if (!controller.signal.aborted) setCheckingAddress(false);
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current) return;
    if (draft.address.trim() && !addressCheck) {
      setFormError("Hãy xác minh địa chỉ liên hệ trước khi lưu.");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setFormError("");
    try {
      const response = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const result = await response.json();
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error(result.error || "Không lưu được hồ sơ");
      setUser(result.user);
      setNotice("Đã cập nhật thông tin cá nhân.");
      setEditing(false);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Không lưu được hồ sơ");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current) return;
    if (passwordDraft.newPassword !== passwordDraft.confirm) {
      setFormError("Mật khẩu xác nhận chưa khớp.");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setFormError("");
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: passwordDraft.currentPassword,
          newPassword: passwordDraft.newPassword,
        }),
      });
      const result = await response.json();
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok)
        throw new Error(result.error || "Không đổi được mật khẩu");
      setPasswordDraft({ currentPassword: "", newPassword: "", confirm: "" });
      setNotice("Mật khẩu đã được thay đổi.");
      setChangingPassword(false);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Không đổi được mật khẩu");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function logout() {
    if (logoutRef.current) return;
    logoutRef.current = true;
    setSigningOut(true);
    try {
      await stopDispatchRef.current?.();
      const response = await fetch("/api/auth/sign-out", { method: "POST", signal: AbortSignal.timeout(8000) });
      if (!response.ok)
        throw new Error("Không thể đăng xuất. Vui lòng thử lại.");
      router.replace("/login");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể đăng xuất");
      setConfirmLogout(false);
    } finally {
      logoutRef.current = false;
      setSigningOut(false);
    }
  }

  const completed = deliveries.filter(
    (item) => item.status === "delivered",
  ).length;
  const inProgress = deliveries.filter(
    (item) => item.status === "picked_up" || item.status === "delivering",
  ).length;
  const pending = deliveries.filter(
    (item) => item.status === "assigned",
  ).length;
  const initials =
    user?.name
      ?.trim()
      .split(/\s+/)
      .slice(-2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "GP";

  return (
    <ShipperShell
      title="Cá nhân"
      description="Hồ sơ và hoạt động giao hàng"
      icon="profile"
      action={
        <button
          type="button"
          aria-label="Tải lại hồ sơ"
          className="gp-icon-button"
          disabled={loading || refreshing}
          onClick={() => void load(true)}
        >
          <RefreshCw size={17} className={refreshing ? "animate-spin" : ""} />
        </button>
      }
    >
      {error && (
        <div role="alert" className="gp-alert mb-4">
          <AlertCircle size={18} />
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="gp-success mb-4">
          <CheckCircle2 size={17} />
          {notice}
        </div>
      )}
      <div className={styles.layout} data-shipper-profile>
        <div className={styles.column}>
          <section className={styles.card} aria-label="Tài khoản Shipper">
            <div className={styles.identity}>
              {user?.image_url?.trim() && !imageFailed ? (
                <Image
                  unoptimized
                  width={64}
                  height={64}
                  src={user.image_url}
                  alt={"Ảnh đại diện của " + user.name}
                  onError={() => setImageFailed(true)}
                  className={styles.avatar}
                />
              ) : (
                <div className={styles.avatar} aria-hidden="true">
                  {initials}
                </div>
              )}
              <div className={styles.identityText}>
                <h2>
                  {user?.name ||
                    (loading ? "Đang tải hồ sơ…" : "Shipper GreenPlus")}
                </h2>
                <p>
                  {user?.role_name === "admin"
                    ? "Admin · Chỉ xem giao diện"
                    : "Nhân viên giao hàng GreenPlus"}
                </p>
                {user && (
                  <span className={styles.accountStatus}>
                    <BadgeCheck size={15} aria-hidden="true" />
                    {user.status === "active"
                      ? "Tài khoản đang hoạt động"
                      : "Tài khoản: " + user.status}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={startEdit}
              disabled={!user || user.role_name === "admin"}
              className={styles.editButton}
            >
              <Pencil size={17} aria-hidden="true" /> Chỉnh sửa hồ sơ
            </button>
            <div
              className={styles.stats}
              aria-label="Thống kê đơn được phân công"
            >
              {[
                {
                  label: "Chờ lấy",
                  value: pending,
                  icon: Clock3,
                  tab: "assigned",
                },
                {
                  label: "Đang thực hiện",
                  value: inProgress,
                  icon: Truck,
                  tab: "in_progress",
                },
                {
                  label: "Đã giao",
                  value: completed,
                  icon: CheckCircle2,
                  tab: "delivered",
                },
              ].map(({ label, value, icon: Icon, tab }) => (
                <Link key={tab} href={"/?tab=" + tab} className={styles.stat}>
                  <Icon size={17} aria-hidden="true" />
                  <strong>{loading ? "—" : value}</strong>
                  <span>{label}</span>
                </Link>
              ))}
            </div>
            <p className={styles.caption}>
              Trong tối đa 100 đơn được tải gần nhất.
            </p>
          </section>
          {user?.role_name === "shipper" && <AvailabilitySettings registerStop={registerDispatchStop} />}
          <section className={styles.card} aria-label="Thông tin cá nhân">
            <h2 className={styles.sectionTitle}>
              <UserRound size={19} aria-hidden="true" /> Thông tin cá nhân
            </h2>
            <dl className={styles.info}>
              {[
                { icon: Mail, label: "Email đăng nhập", value: user?.email },
                { icon: Phone, label: "Số điện thoại", value: user?.phone },
                { icon: Home, label: "Địa chỉ liên hệ", value: user?.address },
              ].map(({ icon: Icon, label, value }) => (
                <div key={label}>
                  <dt>
                    <Icon size={16} aria-hidden="true" />
                    {label}
                  </dt>
                  <dd>{value || (loading ? "Đang tải…" : "Chưa cập nhật")}</dd>
                </div>
              ))}
            </dl>
            <p className={styles.caption}>
              Để thay đổi email hoặc quyền tài khoản, hãy liên hệ quản lý
              GreenPlus.
            </p>
          </section>
        </div>
        <div className={styles.column}>
          <CompactThemeSwitch />
          <section className={styles.card} aria-label="Bảo mật tài khoản">
            <h2 className={styles.sectionTitle}>
              <ShieldCheck size={19} aria-hidden="true" /> Tài khoản & bảo mật
            </h2>
            <div className={styles.settingsList}>
              <Link href="/install?returnTo=/profile">
                <Download size={19} aria-hidden="true" />
                <span>
                  Cài ứng dụng Shipper
                  <small>Truy cập nhanh từ màn hình chính</small>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
              <button
                type="button"
                disabled={!user || user.role_name === "admin"}
                onClick={() => {
                  setPasswordDraft({
                    currentPassword: "",
                    newPassword: "",
                    confirm: "",
                  });
                  setFormError("");
                  setChangingPassword(true);
                }}
              >
                <KeyRound size={19} aria-hidden="true" />
                <span>
                  Đổi mật khẩu
                  <small>Sử dụng mật khẩu hiện tại để thay đổi</small>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
              <Link href="/account-security">
                <ShieldCheck size={19} aria-hidden="true" />
                <span>
                  Bảo mật & phiên đăng nhập
                  <small>Xác thực hai lớp, Google và thiết bị</small>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
            </div>
            <button
              type="button"
              onClick={() => setConfirmLogout(true)}
              className={styles.logoutButton}
            >
              <LogOut size={18} aria-hidden="true" /> Đăng xuất
            </button>
          </section>
        </div>
      </div>

      {editing && (
        <Modal
          title="Chỉnh sửa hồ sơ"
          description="Cập nhật thông tin liên hệ"
          icon={Pencil}
          onClose={closeEdit}
          footer={
            <>
              <button
                type="button"
                className="gp-secondary-button"
                disabled={saving}
                onClick={closeEdit}
              >
                Hủy
              </button>
              <button
                type="submit"
                form="gp-profile-edit"
                className="gp-primary-button"
                disabled={saving}
              >
                {saving && <LoaderCircle size={16} className="animate-spin" />}{" "}
                Lưu thay đổi
              </button>
            </>
          }
        >
          <form
            id="gp-profile-edit"
            onSubmit={(event) => void saveProfile(event)}
            className={styles.form}
          >
            <div>
              <label className="gp-label" htmlFor="gp-profile-name">
                Họ và tên
              </label>
              <input
                id="gp-profile-name"
                disabled={saving}
                className="gp-input"
                required
                minLength={2}
                maxLength={100}
                value={draft.name}
                onChange={(e) =>
                  setDraft((old) => ({ ...old, name: e.target.value }))
                }
              />
            </div>
            <div>
              <label className="gp-label" htmlFor="gp-profile-phone">
                Số điện thoại
              </label>
              <input
                id="gp-profile-phone"
                disabled={saving}
                type="tel"
                className="gp-input"
                maxLength={20}
                value={draft.phone}
                onChange={(e) =>
                  setDraft((old) => ({ ...old, phone: e.target.value }))
                }
                placeholder="Ví dụ: 0901234567"
              />
            </div>
            <div>
              <label className="gp-label" htmlFor="gp-profile-address">
                Địa chỉ liên hệ
              </label>
              <textarea
                id="gp-profile-address"
                disabled={saving}
                className="gp-input min-h-24 resize-y"
                maxLength={500}
                value={draft.address}
                onChange={(e) => {
                  verification.current?.abort();
                  setCheckingAddress(false);
                  setDraft((old) => ({ ...old, address: e.target.value }));
                  setAddressCheck(null);
                }}
                placeholder="Địa chỉ của bạn"
              />
            </div>
            <button
              type="button"
              onClick={() => void verifyAddress()}
              disabled={saving || checkingAddress || !draft.address.trim()}
              className="gp-secondary-button w-full disabled:opacity-50"
            >
              {checkingAddress ? "Đang xác minh..." : "Xác minh địa chỉ"}
            </button>
            {addressCheck && (
              <div role="status" className={styles.verified}>
                <strong>Đã xác minh địa chỉ</strong>
                <br />
                {addressCheck.address}
              </div>
            )}
            <p className={styles.caption}>
              Khi tra cứu, địa chỉ liên hệ được gửi tới Photon công cộng · ©
              OpenStreetMap contributors
            </p>
            {formError && (
              <p role="alert" className="gp-alert">
                <AlertCircle size={17} />
                {formError}
              </p>
            )}
            <p className="gp-muted">
              Email và quyền tài khoản do quản lý phụ trách.
            </p>
          </form>
        </Modal>
      )}

      {changingPassword && (
        <Modal
          title="Đổi mật khẩu"
          description="Bảo vệ tài khoản giao hàng của bạn"
          icon={KeyRound}
          onClose={closePassword}
          footer={
            <>
              <button
                type="button"
                className="gp-secondary-button"
                disabled={saving}
                onClick={closePassword}
              >
                Hủy
              </button>
              <button
                type="submit"
                form="gp-change-password"
                disabled={saving}
                className="gp-primary-button"
              >
                {saving && <LoaderCircle size={16} className="animate-spin" />}{" "}
                Đổi mật khẩu
              </button>
            </>
          }
        >
          <form
            id="gp-change-password"
            onSubmit={(event) => void savePassword(event)}
            className="space-y-4"
          >
            <div>
              <label htmlFor="gp-old-password" className="gp-label">
                Mật khẩu hiện tại
              </label>
              <input
                id="gp-old-password"
                disabled={saving}
                maxLength={1024}
                className="gp-input"
                type="password"
                autoComplete="current-password"
                required
                value={passwordDraft.currentPassword}
                onChange={(e) =>
                  setPasswordDraft((s) => ({
                    ...s,
                    currentPassword: e.target.value,
                  }))
                }
              />
            </div>
            <div>
              <label htmlFor="gp-new-password" className="gp-label">
                Mật khẩu mới (ít nhất 8 ký tự)
              </label>
              <input
                id="gp-new-password"
                disabled={saving}
                className="gp-input"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                value={passwordDraft.newPassword}
                onChange={(e) =>
                  setPasswordDraft((s) => ({
                    ...s,
                    newPassword: e.target.value,
                  }))
                }
              />
            </div>
            <div>
              <label htmlFor="gp-confirm-password" className="gp-label">
                Nhập lại mật khẩu mới
              </label>
              <input
                id="gp-confirm-password"
                disabled={saving}
                maxLength={128}
                className="gp-input"
                type="password"
                autoComplete="new-password"
                required
                value={passwordDraft.confirm}
                onChange={(e) =>
                  setPasswordDraft((s) => ({ ...s, confirm: e.target.value }))
                }
              />
            </div>
            {formError && (
              <p role="alert" className="gp-alert">
                <AlertCircle size={17} />
                {formError}
              </p>
            )}
          </form>
        </Modal>
      )}

      {confirmLogout && (
        <Modal
          title="Xác nhận đăng xuất"
          description="Thoát phiên làm việc hiện tại"
          icon={LogOut}
          onClose={() => {
            if (!signingOut) setConfirmLogout(false);
          }}
          footer={
            <>
              <button
                type="button"
                className="gp-secondary-button"
                disabled={signingOut}
                onClick={() => setConfirmLogout(false)}
              >
                Ở lại
              </button>
              <button
                type="button"
                className="gp-danger-button"
                disabled={signingOut}
                onClick={() => void logout()}
              >
                {signingOut ? (
                  <LoaderCircle size={16} className="animate-spin" />
                ) : (
                  <LogOut size={16} />
                )}{" "}
                Đăng xuất
              </button>
            </>
          }
        >
          <p className={styles.description}>
            Bạn sẽ cần đăng nhập lại để xem danh sách giao hàng và hồ sơ.
          </p>
        </Modal>
      )}
    </ShipperShell>
  );
}

"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Camera,
  ChevronRight,
  CircleHelp,
  Headphones,
  History,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  MessageSquareWarning,
  Moon,
  ScanLine,
  ShieldCheck,
  Sun,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import {
  chooseTheme,
  colorSchemeSnapshot,
  preferenceSnapshot,
  resolveTheme,
  serverColorScheme,
  serverPreference,
  subscribeColorScheme,
  subscribePreference,
} from "../../../../packages/support-ui/theme-preference";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import { customerSupportHref } from "../../shared/support-navigation";
import { useAuthStore } from "@/lib/stores/authStore";
import { signOutCustomerSession } from "@/lib/sign-out-customer";
import styles from "./ProfileMenuPage.module.css";

type MenuItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  destructive?: boolean;
};

type MenuGroup = {
  heading: string;
  items: MenuItem[];
};

type ProfileResult = {
  user_id: string;
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  image_url: string | null;
  status: string;
};

const menuGroups: MenuGroup[] = [
  {
    heading: "Tài khoản & Mua sắm",
    items: [
      { title: "Hồ sơ của tôi", href: "/profile/my-profile", icon: UserRound },
      { title: "Sổ địa chỉ giao hàng", href: "/profile/addresses", icon: MapPin },
      { title: "Lịch sử giao dịch", href: "/profile/transaction-history", icon: History },
      { title: "Truy xuất nguồn gốc", href: "/profile/scan-batch", icon: ScanLine },
    ],
  },
  {
    heading: "Hỗ trợ",
    items: [
      { title: "Trung tâm trợ giúp", href: "/help", icon: CircleHelp },
      { title: "Liên hệ cửa hàng", href: "/support/live", icon: Headphones },
      { title: "Phản hồi & Khiếu nại", href: "/profile/complaints", icon: MessageSquareWarning },
    ],
  },
  {
    heading: "Bảo mật & Phiên đăng nhập",
    items: [
      { title: "Đổi mật khẩu", href: "/profile/change-password", icon: KeyRound },
      { title: "Bảo mật & Phiên đăng nhập", href: "/account-security", icon: ShieldCheck },
      { title: "Khóa tài khoản", href: "/profile/lock-account", icon: Lock },
      { title: "Đăng xuất", href: "/login", icon: LogOut, destructive: true },
    ],
  },
];

function CompactThemeSwitch() {
  const preference = useSyncExternalStore(
    subscribePreference,
    preferenceSnapshot,
    serverPreference,
  );
  const systemDark = useSyncExternalStore(
    subscribeColorScheme,
    colorSchemeSnapshot,
    serverColorScheme,
  );
  const isDark =
    preference !== null && resolveTheme(preference, systemDark) === "dark";

  return (
    <div className={styles.themeRow} data-gp-theme-control>
      <div className={styles.themeLabelGroup}>
        {isDark ? (
          <Moon size={19} className={styles.themeIcon} aria-hidden="true" />
        ) : (
          <Sun size={19} className={styles.themeIcon} aria-hidden="true" />
        )}
        <span className={styles.themeLabel}>Chế độ tối</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={isDark}
        aria-label={isDark ? "Tắt chế độ tối" : "Bật chế độ tối"}
        disabled={preference === null}
        className={`${styles.switchTrack}${isDark ? ` ${styles.switchTrackActive}` : ""}`}
        onClick={() => chooseTheme(isDark ? "light" : "dark")}
      >
        <span
          aria-hidden="true"
          className={`${styles.switchThumb}${isDark ? ` ${styles.switchThumbActive}` : ""}`}
        />
      </button>
    </div>
  );
}

export default function ProfileMenuPage() {
  const router = useRouter();
  const initialized = useAuthStore((state) => state.initialized);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const updateUser = useAuthStore((state) => state.updateUser);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const [profile, setProfile] = useState<ProfileResult | null>(null);
  const [logoutError, setLogoutError] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!initialized || !isAuthenticated || !user?.user_id) {
      return;
    }

    const controller = new AbortController();

    const loadProfile = async () => {
      try {
        const response = await fetch(
          `/api/account/profile?userId=${encodeURIComponent(user.user_id)}`,
          {
            signal: controller.signal,
          },
        );
        const data = (await response.json()) as ProfileResult | { error?: string };

        if (!response.ok) {
          return;
        }

        const nextProfile = data as ProfileResult;
        setProfile(nextProfile);
        updateUser({
          name: nextProfile.name,
          email: nextProfile.email,
          phone: nextProfile.phone,
          address: nextProfile.address,
          image_url: nextProfile.image_url,
          status: nextProfile.status,
        });
      } catch (requestError) {
        if ((requestError as Error).name === "AbortError") {
          return;
        }
      }
    };

    void loadProfile();

    return () => {
      controller.abort();
    };
  }, [initialized, isAuthenticated, updateUser, user?.user_id]);

  const displayName = profile?.name ?? user?.name ?? "Tài khoản khách hàng";
  const displayEmail = profile?.email ?? user?.email ?? "";
  const displayPhone = profile?.phone ?? user?.phone ?? "";
  const displayAvatar = profile?.image_url ?? user?.image_url ?? "";

  const handleMenuClick = async (item: MenuItem) => {
    if (!item.destructive) {
      router.push(item.href === "/support/live"
        ? customerSupportHref(item.href, `${location.pathname}${location.search}${location.hash}`)
        : item.href);
      return;
    }
    if (signingOut) return;
    setSigningOut(true);
    setLogoutError("");
    try {
      await signOutCustomerSession();
      clearAuth();
      router.replace("/login");
      router.refresh();
    } catch (error) {
      setLogoutError(
        error instanceof Error ? error.message : "Đăng xuất thất bại.",
      );
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <StorefrontPageHeader
          title="Hồ sơ"
          description="Thông tin cá nhân và các tùy chọn dành cho bạn."
        />

        <main className={styles.main}>
          <div className={styles.layout}>
            <aside className={styles.sidebar}>
              <section className={styles.hero}>
                <Link
                  href="/profile/my-profile"
                  className={styles.avatarLink}
                  aria-label="Đổi ảnh đại diện"
                  title="Đổi ảnh đại diện"
                >
                  <span className={styles.avatar}>
                    {displayAvatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={displayAvatar}
                        alt={displayName}
                        className={styles.avatarImage}
                      />
                    ) : (
                      <UserRound size={42} strokeWidth={1.5} aria-hidden="true" />
                    )}
                  </span>
                  <span className={styles.avatarEditBadge} aria-hidden="true">
                    <Camera size={14} />
                  </span>
                </Link>
                <div className={styles.identity}>
                  <p className={styles.name}>{displayName}</p>
                  {displayEmail && <p className={styles.meta}>{displayEmail}</p>}
                  {displayPhone && <p className={styles.meta}>{displayPhone}</p>}
                </div>
              </section>

              <CompactThemeSwitch />
            </aside>

            <div className={styles.groups}>
              {logoutError ? (
                <p role="alert" className={styles.errorAlert}>
                  {logoutError}
                </p>
              ) : null}

              {menuGroups.map((group) => (
                <section key={group.heading} className={styles.group}>
                  <h2 className={styles.groupTitle}>{group.heading}</h2>
                  <div className={styles.groupList}>
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.title}
                          type="button"
                          className={`${styles.menuCard}${item.destructive ? ` ${styles.destructive}` : ""}`}
                          onClick={() => void handleMenuClick(item)}
                        >
                          <span className={styles.menuCardMain}>
                            <span className={styles.menuIcon} aria-hidden="true">
                              <Icon size={18} strokeWidth={1.9} />
                            </span>
                            <span className={styles.menuLabel}>{item.title}</span>
                          </span>
                          <ChevronRight size={18} className={styles.menuChevron} aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

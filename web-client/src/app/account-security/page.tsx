"use client";

import { useRouter } from "next/navigation";
import CustomerAccountSecurity from "../../../frontend/profile/components/CustomerAccountSecurity";
import { useAuthStore } from "../../lib/stores/authStore";

export default function Page() {
  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);

  return (
    <CustomerAccountSecurity
      onLogin={(data) => {
        setAuth({
          session: data.session,
          user: data.user,
          token: data.session.access_token,
        });
        router.replace("/dashboard");
      }}
    />
  );
}
